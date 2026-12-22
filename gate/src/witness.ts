// A witness for the log's head. The hook signs each line as it writes it (lines.ts), with a key that is a file on
// the developer's own machine: whoever holds that key can rewrite the whole log and sign it again, and nothing on
// that machine alone can show it. A witness outside the machine can. The hook hands the witness the HEAD of each log
// (the last signed line's number and its digest; the digest covers the line before it, and so on back to the first),
// and the witness signs a receipt with its own key and its own clock. When a report is made, each receipt is checked
// against the log as it is now: a line rewritten at or before a witnessed head, or a log cut below one, no longer
// matches, and the report says so.
//
// What goes to the witness: a log's name ("calls" or "decisions"), a line number, a 32-byte digest, this machine's
// public key and a signature by it. Never a line, a command, a path or a prompt.
//
//   a head, as filed      { log, seq, digest, key, sig }       sig: the log's key over WITNESS_REQUEST_TAG and the
//                                                              canonical JSON of { digest, key, log, seq }
//   a receipt             { log, seq, digest, key_fingerprint, witnessed_at, witness, sig }
//                                                              sig: the witness's key over WITNESS_HEAD_TAG and the
//                                                              canonical JSON of the receipt without `sig`
//
// What this does not show, and the report, the page and the README say so:
//   - Lines written after the last witnessed head are not covered. They can still be rewritten or cut.
//   - A receipt fixes the log as it stood when the witness signed it, not as it was written. A rewrite before the
//     witness saw the head is not seen.
//   - Receipts are kept on the developer's machine (witness.jsonl). A report made without the later ones shows fewer
//     witnessed heads, and a rewrite of the lines they covered then does not show. The witness's own list has them all;
//     nothing here asks the witness for it.
//   - The witness is trusted not to sign a false time, and not to be run by the developer.
//   - Today the witness runs in test mode on one machine only, not on a public address.
// Node's own modules only: this is on the hook's path when a witness is configured.
//
// Filing itself (when heads are due, one request with a time limit, one process at a time, the wait after a failure,
// what is written down) is one code path, `fileIfDue` and `fileNow` below, for every place heads go. This file's
// witness is one such place (WITNESS_FILER); an AINRA registrar's log is another (registrar-heads.ts).
import { createHash, sign as edSign } from "node:crypto";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { SIGNED_END_MAX, lastLine, lineHash, loadOrCreateReportKey, privateKey, publicBytes, signedSeq, verifyLines, type LineChain, type LineLog } from "./lines.ts";
import { hybridPublic, verifyPlain } from "./hybrid.ts";

/** The domain tags: a signature over a head request, or over a receipt, can never be taken for one over anything else. */
export const WITNESS_REQUEST_TAG = "WITNESS_HEAD_REQUEST_V1\n";
export const WITNESS_HEAD_TAG = "WITNESS_HEAD_V1\n";
const LOGS: LineLog[] = ["calls", "decisions"];
const LOG_FILE: Record<LineLog, string> = { calls: "calls.jsonl", decisions: "decisions.jsonl" };

/** In the hook's config: `witness: { url, everyLines: 50, everySeconds: 300 }`. */
export interface WitnessConfig {
  /** The witness's address for filing heads, in full: `https://<witness>/v1/witness/heads`. */
  url: string;
  /** File the heads once this many lines were written since the last time. Default 50. */
  everyLines?: number;
  /** Or once this many seconds have passed, when anything was written. Default 300. */
  everySeconds?: number;
  /** How long one request may take before it is given up. Default 1500. */
  timeoutMs?: number;
  /** After a request that failed, do not try again for this long, so a witness that is down costs one call a wait
   *  and not every call. Default 60. */
  retrySeconds?: number;
}
export interface WitnessHead {
  log: LineLog;
  seq: number;
  digest: string;
}
export interface WitnessReceipt extends WitnessHead {
  /** The fingerprint of the key whose log this is. */
  key_fingerprint: string;
  /** Seconds since 1970, by the witness's clock. */
  witnessed_at: number;
  /** The witness key's id: its fingerprint. */
  witness: string;
  sig: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strictB64u = (s: unknown, bytes: number): Buffer | null => {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s)) return null;
  const b = Buffer.from(s, "base64url");
  return b.length === bytes && b.toString("base64url") === s ? b : null;
};
/** Canonical JSON (RFC 8785) of an object whose members are ASCII text and whole numbers: sorted keys, no spaces. */
const canonical = (o: Record<string, string | number>) => `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${JSON.stringify(o[k])}`).join(",")}}`;

/** A key's fingerprint: the RFC 7638 thumbprint of the public key, the value a report shows for its own key. */
export function keyFingerprint(publicKey: Uint8Array): string {
  return createHash("sha256").update(`{"crv":"Ed25519","kty":"OKP","x":"${Buffer.from(publicKey).toString("base64url")}"}`).digest("base64url");
}

/** What the log's key signs to file a head. */
export function witnessRequestBytes(h: WitnessHead & { key: string }): Uint8Array {
  return Buffer.from(WITNESS_REQUEST_TAG + canonical({ digest: h.digest, key: h.key, log: h.log, seq: h.seq }), "utf8");
}
/** A head as it is filed: with the log's public key, and signed by it. */
export function signHead(secret: Uint8Array, head: WitnessHead): WitnessHead & { key: string; sig: string } {
  const body = { log: head.log, seq: head.seq, digest: head.digest, key: Buffer.from(publicBytes(secret)).toString("base64url") };
  return { ...body, sig: edSign(null, witnessRequestBytes(body), privateKey(secret)).toString("base64url") };
}
/** What the witness signs: the tag, then the receipt without its `sig`. */
export function witnessReceiptBytes(r: Omit<WitnessReceipt, "sig">): Uint8Array {
  return Buffer.from(WITNESS_HEAD_TAG + canonical({ digest: r.digest, key_fingerprint: r.key_fingerprint, log: r.log, seq: r.seq, witness: r.witness, witnessed_at: r.witnessed_at }), "utf8");
}
/** A receipt, if `v` is one that `witnessPublic` (32 bytes) signed; otherwise null. Says nothing of whose key that is. */
export function verifyWitnessReceipt(v: unknown, witnessPublic: Uint8Array): WitnessReceipt | null {
  if (!isObject(v) || !LOGS.includes(v.log as LineLog) || !Number.isSafeInteger(v.seq) || (v.seq as number) < 0 || !Number.isSafeInteger(v.witnessed_at) || (v.witnessed_at as number) < 0) return null;
  const sig = strictB64u(v.sig, 64);
  if (!sig || !strictB64u(v.digest, 32) || !strictB64u(v.key_fingerprint, 32) || witnessPublic.length !== 32 || v.witness !== keyFingerprint(witnessPublic)) return null;
  const r = { log: v.log as LineLog, seq: v.seq as number, digest: v.digest as string, key_fingerprint: v.key_fingerprint as string, witnessed_at: v.witnessed_at as number, witness: v.witness as string };
  try {
    return verifyPlain(witnessPublic, witnessReceiptBytes(r), sig) ? { ...r, sig: v.sig as string } : null;
  } catch {
    return null;
  }
}

/** The last line of one of the hook's files, when it is a signed one: its number, its digest and the line itself.
 *  Reads the end of the file only. */
export function lastSignedLine(path: string): { seq: number; digest: string; line: string } | null {
  const last = lastLine(path);
  if (!last || last.open) return null;
  const seq = signedSeq(last.line.subarray(Math.max(0, last.line.length - SIGNED_END_MAX)).toString("latin1"));
  return seq === null ? null : { seq, digest: lineHash(last.line), line: last.line.toString("utf8") };
}
/** The head of one of the hook's files as it is now: the last line's number and digest, when the last line is a
 *  signed one. */
export function logHead(path: string): { seq: number; digest: string } | null {
  const last = lastSignedLine(path);
  return last ? { seq: last.seq, digest: last.digest } : null;
}
/** The heads of both logs in a state folder, without checking the chains. */
export function stateHeads(state: string): WitnessHead[] {
  return LOGS.flatMap((log) => {
    const h = logHead(join(state, LOG_FILE[log]));
    return h ? [{ log, ...h }] : [];
  });
}

// ── filing heads: the one bounded, non-blocking path ─────────────────────────────────────────────────────────────

/** One place heads are filed, and what is kept of its answers. `H` is a head as this place takes it, `K` one answer
 *  worth keeping (a receipt), `F` who answered. */
export interface HeadFiler<H extends WitnessHead, K, F> {
  /** What the other side is called in a message: "witness", "registrar". */
  who: string;
  /** The member of the hook's config that names it, for a message about a bad address. */
  config: string;
  /** Which of the hook's logs it takes heads of. */
  logs: LineLog[];
  /** It keeps one row of heads for a key, so a key may file for one folder only (`otherFolder`). */
  oneFolder?: true;
  /** Its own files in the state folder: what was filed and when, the lock, the kept answers, the failures. */
  files: { state: string; lock: string; kept: string; errors: string };
  /** The head of one log as its file is now, without checking its chain. Reads the end of the file only. */
  quick(log: LineLog, path: string): H | null;
  /** The head of one log whose chain was just checked: `text` is the file, `head` the checked head. */
  checked(log: LineLog, text: string, head: { seq: number; hash: string }): H | null;
  /** One request with `heads`, given up after `timeoutMs`. Never throws: what went wrong is in `errors`, and
   *  `failed` says the other side gave no answer (so the same heads are tried again later). */
  file(url: string, secret: Uint8Array, heads: H[], timeoutMs: number): Promise<{ kept: K[]; from: F | null; errors: string[]; failed: boolean }>;
  /** One kept answer as a line of the kept file, and whether the kept file (its text) already holds it. */
  line(kept: K, from: F): string;
  has(keptText: string, kept: K): boolean;
}
export interface FilerRun<H, K, F> {
  /** The heads that were filed. Empty when nothing was due, or another process was filing at that moment. */
  filed: H[];
  /** The answers that came back, checked, and were written to the kept file. */
  kept: K[];
  /** Who answered, when anyone did. */
  from: F | null;
  /** What went wrong, in words. Each is also a line of the errors file. */
  errors: string[];
}

interface FilerState {
  /** When heads were last filed (milliseconds), and which. */
  at?: number;
  heads?: Partial<Record<LineLog, { seq: number; digest: string }>>;
  /** When a request last failed. */
  failed_at?: number;
}
const readState = (at: string): FilerState => {
  try {
    const v = JSON.parse(readFileSync(at, "utf8"));
    return isObject(v) ? (v as FilerState) : {};
  } catch {
    return {};
  }
};
function writeState(at: string, st: FilerState): void {
  const tmp = `${at}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(st), { mode: 0o600 });
  renameSync(tmp, at);
}
function append(path: string, line: string): void {
  if (!existsSync(path)) writeFileSync(path, "", { mode: 0o600 });
  appendFileSync(path, line + "\n");
}
const whole = (v: unknown, dflt: number, min: number) => (typeof v === "number" && Number.isFinite(v) && v >= min ? v : dflt);

/** Whether the heads are due: something was written since they were last filed, and either enough lines or enough
 *  time has passed. Never while a failed request is still being waited out. */
export function witnessDue(st: FilerState, heads: WitnessHead[], cfg: WitnessConfig, now: number): boolean {
  if (!heads.length) return false;
  if (st.failed_at !== undefined && now - st.failed_at < whole(cfg.retrySeconds, 60, 0) * 1000) return false;
  const moved = heads.reduce((n, h) => {
    const sent = st.heads?.[h.log];
    return n + (!sent ? h.seq + 1 : sent.seq !== h.seq ? Math.abs(h.seq - sent.seq) : sent.digest !== h.digest ? 1 : 0);
  }, 0);
  if (!moved) return false;
  if (st.at === undefined) return true;
  return moved >= whole(cfg.everyLines, 50, 1) || now - st.at >= whole(cfg.everySeconds, 300, 0) * 1000;
}

/** One JSON request with a time limit. Never throws: the answer's status and body (null when it is not JSON), or
 *  why there was none, in words that name `who`. */
export async function askJson(who: string, url: string, o: { method: "GET" | "POST"; body?: unknown; timeoutMs: number }): Promise<{ status: number; body: unknown } | { error: string }> {
  try {
    const res = await fetch(url, { method: o.method, signal: AbortSignal.timeout(o.timeoutMs), headers: { ...(o.body === undefined ? {} : { "content-type": "application/json" }), connection: "close" }, ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }) });
    const text = await res.text();
    try {
      return { status: res.status, body: JSON.parse(text) };
    } catch {
      return { status: res.status, body: null };
    }
  } catch (e) {
    const err = e as Error & { cause?: { code?: string } };
    return { error: err.name === "TimeoutError" || err.name === "AbortError" ? `the ${who} did not answer in ${o.timeoutMs} ms` : `the ${who} could not be reached (${err.cause?.code ?? err.message})` };
  }
}
/** An answer that is no answer to the request, in words: "the witness answered 500: internal error". */
export const answered = (who: string, status: number, body: unknown) => `the ${who} answered ${status}${isObject(body) && typeof body.error === "string" ? `: ${body.error.slice(0, 200)}` : ""}`;

/** One request to the witness with the heads, each signed by the log's key. Never throws: a failure is in `errors`. */
async function fileWithWitness(url: string, secret: Uint8Array, heads: WitnessHead[], timeoutMs: number): Promise<{ kept: WitnessReceipt[]; from: WitnessRun["witness"]; errors: string[]; failed: boolean }> {
  const none = (error: string) => ({ kept: [], from: null, errors: [error], failed: true });
  const res = await askJson("witness", url, { method: "POST", body: { heads: heads.map((h) => signHead(secret, h)) }, timeoutMs });
  if ("error" in res) return none(res.error);
  const { status, body } = res;
  const results = isObject(body) && Array.isArray(body.results) ? body.results : null;
  const key = isObject(body) && isObject(body.witness) ? strictB64u(body.witness.public, 32) : null;
  if ((status !== 200 && status !== 409) || !results || results.length !== heads.length || !key) return none(answered("witness", status, body));
  const fingerprint = keyFingerprint(publicBytes(secret)), errors: string[] = [], receipts: WitnessReceipt[] = [];
  results.forEach((r, i) => {
    const h = heads[i], name = `the ${h.log} log's head (line number ${h.seq})`;
    if (isObject(r) && isObject(r.refusal)) return void errors.push(`the witness refused ${name}: ${typeof r.error === "string" ? r.error.slice(0, 200) : String(r.refusal.reason)}`);
    const receipt = isObject(r) ? verifyWitnessReceipt(r.receipt, key) : null;
    if (!receipt || receipt.log !== h.log || receipt.seq !== h.seq || receipt.digest !== h.digest || receipt.key_fingerprint !== fingerprint) return void errors.push(`the witness's receipt for ${name} does not check: it was not kept`);
    receipts.push(receipt);
  });
  return { kept: receipts, from: { public: key.toString("base64url"), fingerprint: keyFingerprint(key) }, errors, failed: false };
}

/** Our own witness as a place heads are filed: both logs in one request, receipts kept in witness.jsonl. */
export const WITNESS_FILER: HeadFiler<WitnessHead, WitnessReceipt, { public: string; fingerprint: string }> = {
  who: "witness",
  config: "witness.url",
  logs: LOGS,
  oneFolder: true,
  files: { state: "witness-state.json", lock: "witness.lock", kept: "witness.jsonl", errors: "witness-errors.jsonl" },
  quick: (log, path) => {
    const h = logHead(path);
    return h ? { log, ...h } : null;
  },
  checked: (log, _text, head) => ({ log, seq: head.seq, digest: head.hash }),
  file: fileWithWitness,
  line: (receipt, from) => JSON.stringify({ receipt, witness_key: { alg: "Ed25519", public: from.public } }),
  has: (keptText, receipt) => keptText.includes(`"sig":"${receipt.sig}"`), // the witness gave the receipt it had already given
};

/** Holds the filer's lock while `work` runs, so two processes never file at once (their requests could arrive in the
 *  other order, and the older head would be refused). Null when another process holds it. */
async function locked<T>(lockAt: string, waitMs: number, work: () => Promise<T>): Promise<T | null> {
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      closeSync(openSync(lockAt, "wx", 0o600));
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
    try {
      if (Date.now() - statSync(lockAt).mtimeMs > 15_000) {
        unlinkSync(lockAt); // left by a process that was killed
        continue;
      }
    } catch {
      continue; // released in between
    }
    if (Date.now() >= deadline) return null;
    await new Promise((r) => setTimeout(r, 25));
  }
  try {
    return await work();
  } finally {
    try {
      unlinkSync(lockAt);
    } catch {
      /* already gone */
    }
  }
}

/** Why heads of the logs in `state` are not to be filed under the key at `keyAt`, or null. A witness and a registrar
 *  keep one row of heads for a key and refuse one that goes back, so a key that signs the logs of two folders gives
 *  the second one receipts that belong to the first, and an honest record then reads as cut. A key kept inside its
 *  own folder is that folder's. For one kept elsewhere, the first folder that files with it is written down beside
 *  the key, as a hash of its place and nothing else. */
function otherFolder(keyAt: string, state: string): string | null {
  const here = resolve(state), home = dirname(resolve(keyAt)), words = "Use one key for each project when a witness or a registrar is on (the key file is the hook config's reportKey)";
  if (home === here) return null;
  if (LOGS.some((log) => existsSync(join(home, LOG_FILE[log])))) return `not filed: the key at ${keyAt} belongs to another project's folder. ${words}.`;
  const markAt = `${resolve(keyAt)}.folder`, mark = createHash("sha256").update(here, "utf8").digest("hex");
  try {
    writeFileSync(markAt, mark + "\n", { mode: 0o600, flag: "wx" });
    return null;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") return null; // it cannot be written down here, so nothing is known against it
  }
  let kept: string;
  try {
    kept = readFileSync(markAt, "utf8").trim();
  } catch {
    return null; // nor read back
  }
  return kept === mark ? null : `not filed: the key at ${keyAt} already files heads for another folder. ${words}. If this is the same folder, moved, delete ${markAt}.`;
}

/** Files `heads` and keeps what comes back: the answers in the kept file, failures in the errors file, and what was
 *  filed in the state file. Never throws. */
async function fileAndKeep<H extends WitnessHead, K, F>(filer: HeadFiler<H, K, F>, state: string, url: string, secret: Uint8Array, heads: H[], timeoutMs: number, st: FilerState, keyAt: string): Promise<FilerRun<H, K, F>> {
  const now = Date.now();
  const shared = filer.oneFolder ? otherFolder(keyAt, state) : null;
  const r = shared ? { kept: [] as K[], from: null, errors: [shared], failed: true } : await filer.file(url, secret, heads, timeoutMs);
  try {
    mkdirSync(state, { recursive: true, mode: 0o700 });
    const keptAt = join(state, filer.files.kept);
    const keptText = existsSync(keptAt) ? readFileSync(keptAt, "utf8") : "";
    for (const k of r.kept) if (!filer.has(keptText, k)) append(keptAt, filer.line(k, r.from!));
    for (const error of r.errors) append(join(state, filer.files.errors), JSON.stringify({ at: new Date(now).toISOString(), error, heads }));
    // After an answer (kept or a refusal) these heads are not filed again. After a failure they are, once
    // `retrySeconds` have passed.
    writeState(join(state, filer.files.state), r.failed ? { ...st, failed_at: now } : { at: now, heads: { ...st.heads, ...Object.fromEntries(heads.map((h) => [h.log, { seq: h.seq, digest: h.digest }])) } });
  } catch (e) {
    r.errors.push(`the ${filer.who}'s answer could not be written down (${(e as Error).message})`);
  }
  return { filed: heads, kept: r.kept, from: r.from, errors: r.errors };
}

const quickHeads = <H extends WitnessHead>(filer: HeadFiler<H, unknown, unknown>, state: string): H[] =>
  filer.logs.flatMap((log) => {
    const h = filer.quick(log, join(state, LOG_FILE[log]));
    return h ? [h] : [];
  });

/** For the hook, after it has written its lines: files the heads when they are due. One request, given up after
 *  `timeoutMs`. It never throws and never changes a decision; a failure is returned and written down. */
export async function fileIfDue<H extends WitnessHead, K, F>(filer: HeadFiler<H, K, F>, state: string, cfg: WitnessConfig, keyAt: string): Promise<FilerRun<H, K, F>> {
  const nothing: FilerRun<H, K, F> = { filed: [], kept: [], from: null, errors: [] };
  try {
    if (typeof cfg.url !== "string" || !/^https?:\/\//.test(cfg.url)) return { ...nothing, errors: [`"${filer.config}" in the hook's config is not an http(s) address`] };
    const stateAt = join(state, filer.files.state);
    if (!witnessDue(readState(stateAt), quickHeads(filer, state), cfg, Date.now())) return nothing;
    const run = await locked(join(state, filer.files.lock), 0, async () => {
      // Read again under the lock: another call may have filed these heads a moment ago.
      const st = readState(stateAt), heads = quickHeads(filer, state);
      if (!witnessDue(st, heads, cfg, Date.now())) return nothing;
      return fileAndKeep(filer, state, cfg.url, loadOrCreateReportKey(keyAt).secret, heads, whole(cfg.timeoutMs, 1500, 1), st, keyAt);
    });
    return run ?? nothing;
  } catch (e) {
    return { ...nothing, errors: [`the heads could not be filed (${(e as Error).message})`] };
  }
}

/** On demand, for example before making a report: files the head of each log whose chain holds, whether it is due
 *  or not. A log whose chain is broken is not filed, and is named in `errors`. */
export async function fileNow<H extends WitnessHead, K, F>(filer: HeadFiler<H, K, F>, state: string, url: string, o: { keyAt?: string; timeoutMs?: number } = {}): Promise<FilerRun<H, K, F> & { chains: Record<LineLog, LineChain | null> }> {
  const keyAt = o.keyAt ?? join(state, "client-report-key.json"), secret = loadOrCreateReportKey(keyAt).secret;
  const chains = { calls: null, decisions: null } as Record<LineLog, LineChain | null>;
  const errors: string[] = [];
  const run = await locked(join(state, filer.files.lock), 5000, async () => {
    const heads: H[] = [];
    for (const log of filer.logs) {
      if (!existsSync(join(state, LOG_FILE[log]))) continue;
      const text = readFileSync(join(state, LOG_FILE[log]), "utf8");
      const chain = (chains[log] = verifyLines(text, log, hybridPublic(secret)));
      if (chain.break) errors.push(`the ${log} log's chain is broken at line ${chain.break.line}: its head was not filed`);
      else if (chain.head) {
        const head = filer.checked(log, text, chain.head);
        if (head) heads.push(head);
      }
    }
    if (!heads.length) return { filed: [], kept: [], from: null, errors: [] } as FilerRun<H, K, F>;
    return fileAndKeep(filer, state, url, secret, heads, whole(o.timeoutMs, 5000, 1), readState(join(state, filer.files.state)), keyAt);
  });
  if (!run) return { filed: [], kept: [], from: null, errors: [...errors, "another process was filing heads for this folder: try again"], chains };
  return { ...run, errors: [...errors, ...run.errors], chains };
}

export interface WitnessRun {
  /** The heads that were filed. Empty when nothing was due, or another process was filing at that moment. */
  filed: WitnessHead[];
  /** The receipts that came back, checked, and were written to witness.jsonl. */
  receipts: WitnessReceipt[];
  /** The witness key the receipts are under, when the witness answered. */
  witness: { public: string; fingerprint: string } | null;
  /** What went wrong, in words. Each is also a line of witness-errors.jsonl. */
  errors: string[];
}
const asWitnessRun = (r: FilerRun<WitnessHead, WitnessReceipt, { public: string; fingerprint: string }>): WitnessRun => ({ filed: r.filed, receipts: r.kept, witness: r.from, errors: r.errors });

/** For the hook, after it has written its lines: files the heads of both logs with the witness when they are due. */
export async function witnessIfDue(state: string, cfg: WitnessConfig, keyAt: string): Promise<WitnessRun> {
  return asWitnessRun(await fileIfDue(WITNESS_FILER, state, cfg, keyAt));
}

/** On demand (scripts/witness-now.ts), for example before making a report: files the head of each log whose chain
 *  holds with the witness, whether it is due or not. */
export async function witnessNow(state: string, url: string, o: { keyAt?: string; timeoutMs?: number } = {}): Promise<WitnessRun & { chains: Record<LineLog, LineChain | null> }> {
  const run = await fileNow(WITNESS_FILER, state, url, o);
  return { ...asWitnessRun(run), chains: run.chains };
}

// ── the report ────────────────────────────────────────────────────────────────────────────────────────────────

export interface WitnessBreak {
  log: LineLog;
  /** The signed line number the receipt names. */
  seq: number;
  witnessed_at: number;
  /** rewritten: the line at that number is not the one the witness signed for. removed: the log no longer reaches
   *  that number. */
  problem: "rewritten" | "removed";
}
export interface WitnessedLog {
  /** Receipts for this log that are the witness's and for this record's key. */
  heads: number;
  /** The highest line number witnessed, and when. */
  last: { seq: number; witnessed_at: number } | null;
  /** Lines in the file after the last witnessed head that still matches: not covered by any receipt. Every line of
   *  the file, when no witnessed head matches. */
  lines_after: number;
}
/** What a report says of the witness. Checked when the report was made, against the log as it was then. */
export interface ReportWitness {
  /** The witness key the receipts were checked against. Null when there is no receipt. */
  key: { alg: "Ed25519"; public: string; fingerprint: string } | null;
  /** Witnessed heads, both logs. */
  heads: number;
  last_witnessed_at: number | null;
  /** Lines after the last witnessed head, both logs: not covered. */
  not_covered: number;
  logs: { calls: WitnessedLog | null; decisions: WitnessedLog };
  /** Each receipt the log no longer matches. Stated, never left out. */
  breaks: WitnessBreak[];
  /** Lines of witness.jsonl that were not counted: not readable, not signed by this witness key, or for another key. */
  not_counted: number;
  receipts: WitnessReceipt[];
}

/** Every signed line of a log's file as it is now: by its number, its digest and its place in the file; how many
 *  lines the file has; and the highest number a signed line carries (-1 when none is signed). */
export function signedLinesOf(text: string): { signed: Map<number, { digest: string; index: number }[]>; lines: number; top: number } {
  const signed = new Map<number, { digest: string; index: number }[]>();
  let lines = 0, top = -1;
  for (const raw of text.split("\n")) {
    if (!raw.trim()) continue;
    const seq = signedSeq(raw);
    if (seq !== null) (signed.set(seq, [...(signed.get(seq) ?? []), { digest: lineHash(raw), index: lines }]), (top = Math.max(top, seq)));
    lines++;
  }
  return { signed, lines, top };
}

/** Checks the receipts kept in witness.jsonl (`kept`, its text) against the logs as they are now. The witness key
 *  is the one the newest line names; a line under another key is not counted. `texts.calls` is undefined when there
 *  is no call log. */
export function checkWitness(kept: string, texts: { calls?: string; decisions: string }, reportPublic: Uint8Array): ReportWitness {
  const rows: { receipt: unknown; key: string }[] = [];
  let notCounted = 0;
  for (const raw of kept.split("\n")) {
    if (!raw.trim()) continue;
    let v: unknown;
    try {
      v = JSON.parse(raw);
    } catch {
      v = null;
    }
    const key = isObject(v) && isObject(v.witness_key) && v.witness_key.alg === "Ed25519" && strictB64u(v.witness_key.public, 32) ? (v.witness_key.public as string) : null;
    if (key === null) notCounted++;
    else rows.push({ receipt: (v as Record<string, unknown>).receipt, key });
  }
  const witnessKey = rows.length ? rows[rows.length - 1].key : null;
  const fingerprint = keyFingerprint(reportPublic);
  const receipts = new Map<string, WitnessReceipt>();
  for (const row of rows) {
    const r = row.key === witnessKey ? verifyWitnessReceipt(row.receipt, Buffer.from(row.key, "base64url")) : null;
    if (!r || r.key_fingerprint !== fingerprint) notCounted++;
    else receipts.set(`${r.log} ${r.seq} ${r.digest}`, r); // the same receipt kept twice is one receipt
  }
  const all = [...receipts.values()].sort((a, b) => LOGS.indexOf(a.log) - LOGS.indexOf(b.log) || a.seq - b.seq || a.witnessed_at - b.witnessed_at);

  const breaks: WitnessBreak[] = [];
  const oneLog = (log: LineLog): WitnessedLog | null => {
    const mine = all.filter((r) => r.log === log), text = texts[log];
    if (text === undefined && !mine.length) return null;
    const { signed, lines, top } = signedLinesOf(text ?? "");
    let covered = -1; // the place in the file of the last witnessed head that still matches
    for (const r of mine) {
      const at = signed.get(r.seq)?.find((l) => l.digest === r.digest);
      if (at) covered = Math.max(covered, at.index);
      else breaks.push({ log, seq: r.seq, witnessed_at: r.witnessed_at, problem: r.seq > top ? "removed" : "rewritten" });
    }
    const last = mine.at(-1);
    return { heads: mine.length, last: last ? { seq: last.seq, witnessed_at: last.witnessed_at } : null, lines_after: lines - 1 - covered };
  };
  const logs = { calls: oneLog("calls"), decisions: oneLog("decisions")! };
  return {
    key: witnessKey && all.length ? { alg: "Ed25519", public: witnessKey, fingerprint: keyFingerprint(Buffer.from(witnessKey, "base64url")) } : null,
    heads: all.length,
    last_witnessed_at: all.length ? all.reduce((t, r) => Math.max(t, r.witnessed_at), 0) : null,
    not_covered: (logs.calls?.lines_after ?? 0) + logs.decisions.lines_after,
    logs,
    breaks,
    not_counted: notCounted,
    receipts: all,
  };
}

const LOG_NAME: Record<string, string> = { calls: "call log", decisions: "decision log" };
const number = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? String(v) : "not given");
const utc = (seconds: unknown) => (Number.isSafeInteger(seconds) && Math.abs(seconds as number) <= 8.64e12 ? new Date((seconds as number) * 1000).toISOString().replace(".000Z", "Z") : "time not given");
const breakWords = (b: { log: unknown; seq: unknown; witnessed_at: unknown; problem: unknown }) =>
  b.problem === "removed"
    ? `lines removed after they were witnessed: the ${LOG_NAME[String(b.log)] ?? "log"} no longer reaches signed line number ${number(b.seq)}, which the witness signed for at ${utc(b.witnessed_at)}`
    : `rewritten after it was witnessed: signed line number ${number(b.seq)} of the ${LOG_NAME[String(b.log)] ?? "log"} is not the line the witness signed for at ${utc(b.witnessed_at)}`;

export interface WitnessReading {
  /** not-stated: the record was made before heads were witnessed. none: it carries no witnessed head. matches: every
   *  receipt is the witness's and nothing contradicts one. broken: a break is stated, or a receipt does not check. */
  state: "not-stated" | "none" | "matches" | "broken";
  /** The witness key's fingerprint, worked out from the key in the record. */
  fingerprint: string | null;
  /** Receipts whose signature checks here, for this record's key. */
  heads: number;
  last_witnessed_at: number | null;
  /** Those receipts. */
  receipts: WitnessReceipt[];
  /** Lines after the last witnessed head, as the record states them. `verifyClientReport` puts the number its heads
   *  give in the place of one they do not allow. */
  not_covered: number;
  problems: string[];
}

/** Reads what a record says of the witness, as its receiver: each receipt's signature is checked here against the
 *  witness key the record names, and the receipts are compared with the heads the record states for its logs. The
 *  breaks the record itself states are problems. It does not see the lines, and it does not ask the witness. */
export function readWitness(witness: unknown, lines: unknown, recordFingerprint: string): WitnessReading {
  if (!isObject(witness)) return { state: "not-stated", fingerprint: null, heads: 0, last_witnessed_at: null, receipts: [], not_covered: 0, problems: [] };
  const problems: string[] = [];
  const key = isObject(witness.key) && witness.key.alg === "Ed25519" ? strictB64u(witness.key.public, 32) : null;
  const given = Array.isArray(witness.receipts) ? witness.receipts : [];
  const valid = key ? given.flatMap((v) => {
    const r = verifyWitnessReceipt(v, key);
    return r && r.key_fingerprint === recordFingerprint ? [r] : [];
  }) : [];
  if (given.length !== valid.length) problems.push(`${given.length - valid.length} of the record's ${given.length} receipts ${key ? "are not signed by the witness key it names, or are for another key" : "have no witness key to be checked against"}`);
  const stated = Array.isArray(witness.breaks) ? witness.breaks.filter(isObject) : [];
  for (const b of stated) problems.push(`the record says its log was ${breakWords(b as never)}`);
  // What the record's own numbers show, whatever it states: a receipt past the head of a log whose chain holds, or at
  // the head with another digest.
  for (const r of valid) {
    const c = isObject(lines) ? lines[r.log] : null;
    if (isObject(c) && isObject(c.break)) continue; // that log's chain is broken: said by the lines' own check
    const head = isObject(c) && isObject(c.head) ? c.head : null;
    const problem = !head || r.seq > (head.seq as number) ? "removed" : r.seq === head.seq && r.digest !== head.hash ? "rewritten" : null;
    if (problem && !stated.some((b) => b.log === r.log && b.seq === r.seq)) problems.push(`the record does not say so, but its own numbers show its log was ${breakWords({ ...r, problem })}`);
  }
  return {
    state: problems.length ? "broken" : valid.length ? "matches" : "none",
    fingerprint: key ? keyFingerprint(key) : null,
    heads: valid.length,
    last_witnessed_at: valid.length ? valid.reduce((t, r) => Math.max(t, r.witnessed_at), 0) : null,
    receipts: valid,
    not_covered: Number.isSafeInteger(witness.not_covered) && (witness.not_covered as number) >= 0 ? (witness.not_covered as number) : 0,
    problems,
  };
}

/** A record's witness in one sentence, for the command line. With `read`, what its reader checked: the heads, the
 *  witness, the time and the lines not covered are then taken from the receipts that checked, never from what the
 *  record says of itself. Without it, the sentence is the maker's own, about the record it has just made. */
export function witnessSentence(witness: unknown, read?: WitnessReading): string {
  if (!isObject(witness)) return "witnessed: not stated (this record was made before heads were witnessed)";
  const n = (v: unknown) => (Number.isSafeInteger(v) ? (v as number) : 0);
  const heads = read ? read.heads : n(witness.heads), after = read ? read.not_covered : n(witness.not_covered), skipped = n(witness.not_counted);
  const tail = skipped ? ` (${skipped} kept receipt line${skipped === 1 ? "" : "s"} not counted: not this witness's, or not for this key)` : "";
  if (!heads) return `witnessed: 0 heads; no line is covered by a witness (${after} line${after === 1 ? "" : "s"})${tail}`;
  const breaks = Array.isArray(witness.breaks) ? witness.breaks.filter(isObject) : [];
  const fingerprint = read ? read.fingerprint : isObject(witness.key) && typeof witness.key.fingerprint === "string" ? witness.key.fingerprint : "not named";
  return (
    `witnessed: ${heads} head${heads === 1 ? "" : "s"} by witness ${fingerprint}, the last at ${utc(read ? read.last_witnessed_at : witness.last_witnessed_at)}; ` +
    (breaks.length ? breaks.map((b) => `WITNESS BREAK, ${breakWords(b as never)}`).join("; ") : read?.problems.length ? "the log or its receipts do NOT all check: see the problems below" : "the log matches every witnessed head") +
    `; ${after} line${after === 1 ? "" : "s"} after the last witnessed head ${after === 1 ? "is" : "are"} not covered${tail}`
  );
}
