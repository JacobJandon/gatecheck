// The log's head, logged at an AINRA registrar (AINRA D-081, "logged decision heads"), in AINRA's own format as it
// ships in @ainra/sdk, through the door that is open to anyone. Nothing of AINRA's is changed: no new `v`,
// no extra member.
//
//   a head statement   {"at":…,"gate":…,"head":…,"seq":…,"sig":…,"v":"ainra-decision-head-1"}   one canonical line
//   filed with         POST <registrar>/decision-head   { statement, gate_key }
//   answered with      a receipt: { registrar, statement, leaf_index, inclusion_proof, checkpoint, checkpoint_sig }
//   listed at          GET  <registrar>/decision-heads   every head of every key, under one checkpoint, fetched whole
//
// What AINRA's format needs that the hook's lines do not give, and how it is met on OUR side only:
//   - `signHeadStatement` takes the log's last line and reads it as an AINRA decision record (D-079). A hook line is
//     not one, so it throws. The statement is built here from the same parts with the SDK's own `headSigningBytes`
//     and `canonicalize`, and then put through the SDK's `verifyHeadStatement` before it is sent.
//   - `gate` is the RFC 7638 thumbprint of the key that signs the lines and the report.
//   - `seq` is the last signed line's number. `head` is that line's digest: SHA-256 of the line's bytes, base64url,
//     which is what AINRA's own head is of its own line, and what the next line's "prev" holds here.
//   - `at` is whole seconds. A hook line carries its time as text with milliseconds, so it is read and cut to seconds.
//   - A registrar keeps ONE row of heads for a gate key, and a head never goes backwards in it. The hook keeps TWO
//     logs under one key, each with its own numbers. So only one log's heads can go to a registrar: the decision log
//     (REGISTRAR_LOG). The call log's heads are not logged there; our own witness (witness.ts) takes both.
//   - `verifyDecisionChainToHead` walks AINRA decision records, so it cannot walk hook lines. The receipt and the
//     statement are checked by AINRA's code; that the log reaches the head is checked by ours (`headAgainstLog`),
//     with AINRA's two words for what it finds: truncated, forked.
//   - A receipt carries no time by the registrar's clock. Nothing here adds one.
//
// What is checked, and by whose code:
//   AINRA's   the statement (canonical, names this key, signed by it), and, when a signed directory of registrars is
//             given, the receipt against it: `Verifier.verifyHeadReceipt`, answering in AINRA's frozen vocabulary
//             (schema_violation, sig_invalid, unknown_registrar, checkpoint_invalid, not_logged).
//   ours      the inclusion proof under the root the receipt itself names (RFC 6962), so that a receipt from a
//             registrar no directory lists is at least read. It says nothing of who signed that root.
// `unknown_registrar` is what AINRA's check answers for a registrar the directory does not list, and it stops there,
// before the checkpoint's signature. Gatecheck's own registrar is not in AINRA's directory, so that is the answer for
// it today. It is shown as it is and never counted as a pass.
//
// What this does not show is REGISTRAR_NOTICE below: it is written into every report that carries a receipt, shown by
// the page that checks one, and in the README.
import { createHash, sign as edSign } from "node:crypto";
import { HEAD_V, canonicalize, headSigningBytes, jwkThumbprintEd25519, verifyHeadStatement, type HeadStatement, type Reason, type Verifier, type WireHeadReceipt } from "@ainra/sdk";
import { lineHash, privateKey, publicBytes, signedSeq, type LineChain, type LineLog } from "./lines.ts";
import { answered, askJson, fileIfDue, fileNow, lastSignedLine, signedLinesOf, type FilerRun, type HeadFiler, type WitnessConfig, type WitnessHead } from "./witness.ts";

/** The one log whose heads go to a registrar: a registrar keeps one row of heads for a key. */
export const REGISTRAR_LOG: LineLog = "decisions";
export const HEAD_RECEIPT_V = "ainra-decision-head-receipt-1";
export const HEADS_INDEX_V = "ainra-decision-heads-1";

/** In the hook's config: `registrarHeads: { url, everyLines: 50, everySeconds: 300, timeoutMs, retrySeconds }`. `url`
 *  is the registrar's address, or an API in front of one: heads go to `<url>/decision-head`. */
export type RegistrarHeadsConfig = WitnessConfig;
export interface RegistrarHead extends WitnessHead {
  /** The line's own time in whole seconds, or null when the line names none. */
  at: number | null;
}
/** One line of registrar-heads.jsonl: the registrar's receipt exactly as it answered, and where and when it was
 *  kept (this machine's clock; the receipt has no time of its own). */
export interface KeptHeadReceipt {
  log: LineLog;
  kept_at: number;
  registrar_url: string;
  receipt: WireHeadReceipt;
}
export type ReceiptVerdict = "valid" | Reason;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const digest32 = (s: unknown): Buffer | null => {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(s)) return null;
  const b = Buffer.from(s, "base64url");
  return b.length === 32 && b.toString("base64url") === s ? b : null;
};

/** A hook line's own time in whole seconds: its "at", which the hook writes as text. Null when there is none. */
export function lineAt(line: string): number | null {
  try {
    const v = JSON.parse(line);
    const ms = isObject(v) && typeof v.at === "string" ? Date.parse(v.at) : NaN;
    return Number.isNaN(ms) || ms < 0 ? null : Math.floor(ms / 1000);
  } catch {
    return null;
  }
}

/** AINRA's head statement for a hook log that ends at signed line number `seq`, written at `at`, with digest
 *  `digest`: built with the SDK's `headSigningBytes` and `canonicalize`, signed by the log's key, and checked with
 *  the SDK's `verifyHeadStatement` before it is returned. */
export function lineHeadStatement(secret: Uint8Array, head: { seq: number; at: number; digest: string }): string {
  const publicKey = publicBytes(secret);
  const h = { v: HEAD_V, gate: jwkThumbprintEd25519(publicKey), seq: head.seq, at: head.at, head: head.digest };
  const statement = canonicalize({ ...h, sig: edSign(null, headSigningBytes(h), privateKey(secret)).toString("base64url") });
  if (verifyHeadStatement(statement, publicKey).verdict !== "valid") throw new Error("the head statement does not pass AINRA's own check");
  return statement;
}

interface ReceiptParts { registrar: string; statement: string; leaf_index: number; proof: Buffer[]; origin: string; size: number; root: Buffer }
/** The members of a receipt (or of one row of the registrar's list, with the list's own checkpoint) that this file
 *  reads itself, or null when one is missing or misshapen. */
function receiptParts(v: unknown): ReceiptParts | null {
  if (!isObject(v) || typeof v.registrar !== "string" || !v.registrar || typeof v.statement !== "string" || v.statement.length > 1024) return null;
  const cp = v.checkpoint;
  if (!isCount(v.leaf_index) || !isObject(cp) || typeof cp.origin !== "string" || !isCount(cp.size) || !Array.isArray(v.inclusion_proof) || v.inclusion_proof.length > 64 || !isObject(v.checkpoint_sig)) return null;
  const root = digest32(cp.root), proof = v.inclusion_proof.map(digest32);
  if (!root || proof.some((p) => p === null)) return null;
  return { registrar: v.registrar, statement: v.statement, leaf_index: v.leaf_index, proof: proof as Buffer[], origin: cp.origin, size: cp.size, root };
}

const sha = (...parts: Uint8Array[]) => parts.reduce((h, p) => h.update(p), createHash("sha256")).digest();
/** OUR reading of the inclusion proof (RFC 6962, the tree AINRA's logs are): that `statement` is leaf `index` of a
 *  tree of `size` leaves whose root is `root`. It says nothing of who signed that root. */
export function includedUnder(statement: string, index: number, size: number, proof: Uint8Array[], root: Uint8Array): boolean {
  if (!isCount(index) || !isCount(size) || index >= size) return false;
  let fn = index, sn = size - 1, r = sha(Buffer.from([0]), Buffer.from(statement, "utf8"));
  for (const p of proof) {
    if (sn === 0) return false;
    if (fn % 2 === 1 || fn === sn) {
      r = sha(Buffer.from([1]), p, r);
      while (fn % 2 === 0 && fn !== 0) (fn = Math.floor(fn / 2)), (sn = Math.floor(sn / 2));
    } else r = sha(Buffer.from([1]), r, p);
    (fn = Math.floor(fn / 2)), (sn = Math.floor(sn / 2));
  }
  return sn === 0 && r.equals(root);
}

/** The receipt check, by AINRA's code, in AINRA's frozen vocabulary. With a `verifier` (made from a signed directory
 *  of registrars) it is `Verifier.verifyHeadReceipt`. With none, the statement is checked with `verifyHeadStatement`
 *  and a statement that passes reads `unknown_registrar`: the step AINRA's check comes to next, where a registrar no
 *  directory lists is refused. `statement` is the head when it is this key's, whatever the receipt's verdict. */
export function checkHeadReceipt(receipt: unknown, gateKey: Uint8Array, o: { verifier?: Verifier | null; now: number }): { verdict: ReceiptVerdict; statement: HeadStatement | null } {
  const st = isObject(receipt) && typeof receipt.statement === "string" ? verifyHeadStatement(receipt.statement, gateKey) : null;
  const statement = st?.verdict === "valid" ? st.statement : null;
  if (o.verifier) {
    const v = o.verifier.verifyHeadReceipt(receipt as WireHeadReceipt, gateKey, o.now);
    return { verdict: v.verdict === "valid" ? "valid" : v.reason, statement };
  }
  if (!st || !isObject(receipt) || typeof receipt.registrar !== "string") return { verdict: "schema_violation", statement: null };
  return { verdict: st.verdict === "valid" ? "unknown_registrar" : st.reason, statement };
}

/** What following a log to a head finds, in AINRA's words: the log holds that line (reached), stops short of it
 *  (truncated), or holds another line at that number (forked). `signed` is every signed line by its number. */
export function headAgainstLog(head: { seq: number; head: string }, signed: Map<number, { digest: string; index: number }[]>, top: number): { reached: number } | { problem: "truncated" | "forked" } {
  const at = signed.get(head.seq)?.find((l) => l.digest === head.head);
  return at ? { reached: at.index } : { problem: head.seq > top ? "truncated" : "forked" };
}

// ── filing ──────────────────────────────────────────────────────────────────────────────────────────────────────

const baseOf = (url: string) => url.replace(/\/+$/, "");
/** The address without a name or a password in it: what is written beside a kept receipt. */
const plainUrl = (url: string) => {
  try {
    const u = new URL(url);
    return baseOf(u.origin + u.pathname);
  } catch {
    return "";
  }
};

/** One request for each head (there is one: the decision log's). Never throws. A refusal (400: the registrar already
 *  logged a head at or past that number, or will not take the statement) is an answer, and the head is not filed
 *  again; anything else that is not a receipt is a failure, tried again after `retrySeconds`. */
async function fileAtRegistrar(url: string, secret: Uint8Array, heads: RegistrarHead[], timeoutMs: number): Promise<{ kept: KeptHeadReceipt[]; from: { registrar: string } | null; errors: string[]; failed: boolean }> {
  const kept: KeptHeadReceipt[] = [], errors: string[] = [];
  let from: { registrar: string } | null = null;
  for (const h of heads) {
    const name = `the ${h.log} log's head (line number ${h.seq})`;
    if (h.at === null) {
      errors.push(`${name} was not filed: its line names no time, and AINRA's head statement needs one`);
      continue;
    }
    let statement: string;
    try {
      statement = lineHeadStatement(secret, { seq: h.seq, at: h.at, digest: h.digest });
    } catch (e) {
      errors.push(`${name} was not filed: ${(e as Error).message}`);
      continue;
    }
    const res = await askJson("registrar", `${baseOf(url)}/decision-head`, { method: "POST", body: { statement, gate_key: Buffer.from(publicBytes(secret)).toString("base64url") }, timeoutMs });
    if ("error" in res) return { kept, from, errors: [...errors, res.error], failed: true };
    if (res.status === 400) {
      errors.push(`the registrar refused ${name}: ${isObject(res.body) && typeof res.body.error === "string" ? res.body.error.slice(0, 300) : "no reason given"}`);
      continue;
    }
    if (res.status !== 200) return { kept, from, errors: [...errors, answered("registrar", res.status, res.body)], failed: true };
    const parts = receiptParts(res.body);
    if (!parts || parts.statement !== statement || !includedUnder(statement, parts.leaf_index, parts.size, parts.proof, parts.root)) {
      errors.push(`the registrar's receipt for ${name} does not check: it was not kept`);
      continue;
    }
    kept.push({ log: h.log, kept_at: Math.floor(Date.now() / 1000), registrar_url: plainUrl(url), receipt: res.body as WireHeadReceipt });
    from = { registrar: parts.registrar };
  }
  return { kept, from, errors, failed: false };
}

/** An AINRA registrar as a place heads are filed: the decision log's head, receipts kept in registrar-heads.jsonl.
 *  The filing itself is witness.ts's one path (`fileIfDue`, `fileNow`). */
export const REGISTRAR_FILER: HeadFiler<RegistrarHead, KeptHeadReceipt, { registrar: string }> = {
  who: "registrar",
  config: "registrarHeads.url",
  logs: [REGISTRAR_LOG],
  oneFolder: true,
  files: { state: "registrar-heads-state.json", lock: "registrar-heads.lock", kept: "registrar-heads.jsonl", errors: "registrar-heads-errors.jsonl" },
  quick: (log, path) => {
    const last = lastSignedLine(path);
    return last ? { log, seq: last.seq, digest: last.digest, at: lineAt(last.line) } : null;
  },
  checked: (log, text, head) => {
    const rows = text.split("\n");
    for (let i = rows.length - 1; i >= 0; i--) if (signedSeq(rows[i]) === head.seq && lineHash(rows[i]) === head.hash) return { log, seq: head.seq, digest: head.hash, at: lineAt(rows[i]) };
    return null;
  },
  file: fileAtRegistrar,
  line: (kept) => JSON.stringify(kept),
  // The registrar answers a statement it already logged with a receipt for the same leaf: kept once.
  has: (keptText, kept) => keptRows(keptText).rows.some((r) => isObject(r.receipt) && r.receipt.registrar === kept.receipt.registrar && r.receipt.statement === kept.receipt.statement),
};

export type RegistrarRun = FilerRun<RegistrarHead, KeptHeadReceipt, { registrar: string }>;
/** For the hook, after it has written its lines: files the decision log's head at the registrar when it is due. One
 *  request, given up after `timeoutMs` (default 1500). It never throws and never changes a decision. */
export const registrarHeadsIfDue = (state: string, cfg: RegistrarHeadsConfig, keyAt: string): Promise<RegistrarRun> => fileIfDue(REGISTRAR_FILER, state, cfg, keyAt);
/** On demand (not from the hook): files the decision log's head when its chain holds, due or not. */
export const registrarHeadNow = (state: string, url: string, o: { keyAt?: string; timeoutMs?: number } = {}): Promise<RegistrarRun & { chains: Record<LineLog, LineChain | null> }> => fileNow(REGISTRAR_FILER, state, url, o);

/** The registrar's whole list of logged heads (`GET <url>/decision-heads`), as it answered. Whole, so the registrar
 *  does not learn which key the asker cares about. */
export async function fetchHeadsIndex(url: string, timeoutMs = 10_000): Promise<{ index: Record<string, unknown> } | { error: string }> {
  const res = await askJson("registrar", `${baseOf(url)}/decision-heads`, { method: "GET", timeoutMs });
  if ("error" in res) return res;
  if (res.status !== 200 || !isObject(res.body) || res.body.v !== HEADS_INDEX_V || !Array.isArray(res.body.heads) || typeof res.body.registrar !== "string") return { error: res.status === 200 ? "the registrar's answer is not a list of logged heads" : answered("registrar", res.status, res.body) };
  return { index: res.body };
}

// ── the report ────────────────────────────────────────────────────────────────────────────────────────────────

/** Added to what a report shows when it carries at least one registrar receipt. */
export const REGISTRAR_PROVES =
  "Each registrar receipt in this record holds a head statement signed by this record's key, in AINRA's decision-head format: that the decision log ended at that line number with that digest. Only a receipt marked valid was accepted by AINRA's own check against a signed directory of registrars: the registrar's signed checkpoint, and the proof that the statement is in its log.";
/** What a registrar's receipts do not show. Each is said beside the claim it limits: in the report, by the command
 *  that checks one, on the page and in the README. The first five are fixed; none may be dropped. */
export const REGISTRAR_LIMITS = {
  cosigned: "That anyone but the registrar vouches for its log. No outside witness cosigns any AINRA log today: a receipt carries the registrar's own checkpoint signature and nothing else, so nothing here shows that the registrar gives everyone the same log.",
  after: "That the lines after the last logged head were not changed or deleted. They are not covered: whoever holds the key can still rewrite or cut them. The record says how many there are.",
  independent: "That the registrar is independent of the developer or of the maker of this tool. Logging only at Gatecheck's own registrar leaves outside witnesses as the only independent part, and there are none yet. The developer may name any registrar that serves AINRA's decision-head routes.",
  directory: "That the registrar is one AINRA accredits. Gatecheck's own registrar is not in AINRA's directory, so AINRA's check of its receipts answers unknown_registrar: that is not a pass, and the check stops there, before the checkpoint's signature.",
  learns: "That the registrar learns nothing. For each head it learns a digest, a line number and a time, with the developer's public key, never a line; so it sees how busy the developer is.",
  calls: "That the call log is logged at a registrar. Only the decision log's heads are: a registrar keeps one row of heads for a key, and the hook's two logs share one key.",
  time: "When a head was logged. A receipt carries no time by the registrar's clock; the time in a head statement is the line's own, by the developer's clock.",
  dropped: "That every receipt the registrar gave is in this record. Receipts are kept on the developer's machine. The registrar's own list has every head it logged for this key: fetch it whole and give it to the check, which then says if the registrar logged a later head than this record shows.",
  format: "That the lines are AINRA decision records. They are the hook's own signed lines; only the head statement and the receipt are in AINRA's format. AINRA's code checks those two, and following the lines to the head is this tool's code.",
} as const;
export const REGISTRAR_NOTICE: string[] = Object.values(REGISTRAR_LIMITS);
/** Takes the place of LINES_NOTICE in a report with registrar receipts and no witness: LINES_NOTICE says that
 *  nothing is logged outside the developer's machine. */
export const REGISTRAR_LINES_NOTICE =
  "That the lines were true before their head was logged. The lines counted as signed were signed as they were written, with a key kept on the developer's machine, and anyone who holds that key can rewrite lines and sign them again. A logged head fixes the decision log as it stood when the head was logged, up to the line it names, and not earlier. A line counted as unsigned can be changed by anyone who can write the file.";

/** One logged head, as a receipt states it. */
export interface LoggedHead {
  registrar: string;
  /** The signed line number, the line's own time (seconds), and the line's digest. */
  seq: number;
  at: number;
  head: string;
  leaf_index: number;
  log_size: number;
}
export interface RegistrarBreak {
  registrar: string;
  seq: number;
  at: number;
  /** AINRA's two words. truncated: the log no longer reaches that line. forked: another line is at that number. */
  problem: "truncated" | "forked";
}
/** What a report says of the heads logged at a registrar. Checked when the report was made, against the decision
 *  log as it was then. */
export interface ReportRegistrarHeads {
  /** The one log whose heads are logged at a registrar. */
  log: LineLog;
  /** The signed directory of registrars the receipts were checked against (its epoch and time), or null: none given. */
  directory: { epoch: number; issued_at: number } | null;
  /** Receipts whose statement is this record's key's. */
  heads: number;
  /** The highest logged head. */
  last: LoggedHead | null;
  /** Lines of the decision log after the last logged head that still matches: not covered. Every line, when none does. */
  lines_after: number;
  /** Each logged head the log no longer matches. Stated, never left out. */
  breaks: RegistrarBreak[];
  /** Lines of registrar-heads.jsonl not counted: not readable, or their statement is not this key's. */
  not_counted: number;
  /** Each receipt as the registrar answered it, with what was found when the record was made: `verdict` by AINRA's
   *  check, `included` by ours (the inclusion proof under the root the receipt names). */
  receipts: { verdict: ReceiptVerdict; included: boolean; receipt: WireHeadReceipt }[];
}

function keptRows(keptText: string): { rows: Record<string, unknown>[]; unreadable: number } {
  const rows: Record<string, unknown>[] = [];
  let unreadable = 0;
  for (const raw of keptText.split("\n")) {
    if (!raw.trim()) continue;
    try {
      const v = JSON.parse(raw);
      if (isObject(v)) rows.push(v);
      else unreadable++;
    } catch {
      unreadable++;
    }
  }
  return { rows, unreadable };
}

interface ReadReceipt extends LoggedHead { verdict: ReceiptVerdict; included: boolean; statement: string; receipt: WireHeadReceipt }
/** One receipt, read: AINRA's verdict, our inclusion check, and the head it names. Null when its statement is not a
 *  head signed by `gateKey`, or the receipt is misshapen: it is then no receipt for this key. */
function readReceipt(receipt: unknown, gateKey: Uint8Array, o: { verifier?: Verifier | null; now: number }): ReadReceipt | null {
  const parts = receiptParts(receipt);
  const { verdict, statement } = checkHeadReceipt(receipt, gateKey, o);
  if (!parts || !statement) return null;
  return { registrar: parts.registrar, seq: statement.seq, at: statement.at, head: statement.head, leaf_index: parts.leaf_index, log_size: parts.size, verdict, included: includedUnder(parts.statement, parts.leaf_index, parts.size, parts.proof, parts.root), statement: parts.statement, receipt: receipt as WireHeadReceipt };
}
const bySeq = (a: LoggedHead, b: LoggedHead) => a.seq - b.seq || a.registrar.localeCompare(b.registrar) || a.leaf_index - b.leaf_index;
const asLogged = (r: LoggedHead): LoggedHead => ({ registrar: r.registrar, seq: r.seq, at: r.at, head: r.head, leaf_index: r.leaf_index, log_size: r.log_size });

/** Checks the receipts kept in registrar-heads.jsonl (`kept`, its text) against the decision log as it is now
 *  (`decisions`, its text). `verifier`, when given, is made from a signed directory of registrars. */
export function checkRegistrarHeads(kept: string, decisions: string, reportPublic: Uint8Array, o: { verifier?: Verifier | null; now: number }): ReportRegistrarHeads {
  const { rows, unreadable } = keptRows(kept);
  let notCounted = unreadable;
  const read = new Map<string, ReadReceipt>();
  for (const row of rows) {
    const r = row.log === REGISTRAR_LOG ? readReceipt(row.receipt, reportPublic, o) : null;
    if (!r) notCounted++;
    else if (!read.has(`${r.registrar} ${r.statement}`)) read.set(`${r.registrar} ${r.statement}`, r); // the same receipt kept twice is one
  }
  const all = [...read.values()].sort(bySeq);
  const { signed, lines, top } = signedLinesOf(decisions);
  const breaks: RegistrarBreak[] = [];
  let covered = -1; // the place in the file of the last logged head that still matches
  for (const r of all) {
    const found = headAgainstLog(r, signed, top);
    if ("reached" in found) covered = Math.max(covered, found.reached);
    else breaks.push({ registrar: r.registrar, seq: r.seq, at: r.at, problem: found.problem });
  }
  return {
    log: REGISTRAR_LOG,
    directory: o.verifier ? { epoch: o.verifier.epoch, issued_at: o.verifier.directoryIssuedAt } : null,
    heads: all.length,
    last: all.length ? asLogged(all[all.length - 1]) : null,
    lines_after: lines - 1 - covered,
    breaks,
    not_counted: notCounted,
    receipts: all.map((r) => ({ verdict: r.verdict, included: r.included, receipt: r.receipt })),
  };
}

const whole = (v: unknown) => (isCount(v) ? String(v) : "not given");
/** A registrar's name, for print: whatever stands there, cut to a length a name has. */
const named = (v: unknown) => (typeof v === "string" ? v.slice(0, 120) : "not named");
const utc = (seconds: unknown) => (isCount(seconds) && seconds <= 8.64e12 ? new Date(seconds * 1000).toISOString().replace(".000Z", "Z") : "time not given");
const breakWords = (b: { registrar: unknown; seq: unknown; at: unknown; problem: unknown }) =>
  b.problem === "truncated"
    ? `lines removed after their head was logged: the decision log no longer reaches signed line number ${whole(b.seq)}, whose head registrar ${named(b.registrar)} logged (truncated; the line's own time was ${utc(b.at)})`
    : `rewritten after its head was logged: signed line number ${whole(b.seq)} of the decision log is not the line whose head registrar ${named(b.registrar)} logged (forked; the line's own time was ${utc(b.at)})`;

/** What AINRA's verdict on a receipt means, in words a client reads. `directory` says whether the check was given a
 *  signed directory of registrars. Only "valid" is a pass. */
export function verdictWords(verdict: string, directory: boolean): string {
  if (verdict === "valid") return "AINRA's check accepts the receipt against the directory given (valid); whether that directory is AINRA's own rests on the root keys given with it";
  if (verdict === "unknown_registrar")
    return `${directory ? "this registrar is not in the AINRA directory given to this check" : "no AINRA directory was given to this check, so this registrar is not known to it"} (unknown_registrar): NOT a pass, and the checkpoint's signature was not checked`;
  if (verdict === "checkpoint_invalid") return "AINRA's check refuses the receipt: its checkpoint is not signed by that registrar's log key, or the certificate that signed it is outside its time (checkpoint_invalid)";
  if (verdict === "not_logged") return "AINRA's check refuses the receipt: its proof does not place the statement under the checkpoint (not_logged)";
  if (verdict === "sig_invalid") return "the statement is not signed by this record's key (sig_invalid)";
  return `AINRA's check refuses the receipt (${verdict})`;
}

/** One head as the registrar's list holds it for this key. */
export interface IndexHead extends LoggedHead { verdict: ReceiptVerdict; included: boolean }
export interface IndexReading {
  /** The registrar whose list this is, and the size of its log when the list was fetched. */
  registrar: string;
  log_size: number;
  /** The heads the list holds for this record's key. */
  heads: IndexHead[];
  /** Rows that name this key and are not a head it signed. Not counted. */
  not_counted: number;
  /** Receipts in the record from another registrar: this list says nothing of them. */
  elsewhere: number;
  /** What the list shows that the record does not: a head the record does not show, or a later one. */
  problems: string[];
  /** Said, and not a problem: a head in the record that the list may have been fetched too early to hold. */
  notes: string[];
}

export interface RegistrarReading {
  /** not-stated: the record was made before heads were logged at a registrar. none: it carries no receipt.
   *  logged: AINRA's check accepts every receipt against the directory given, and nothing contradicts one.
   *  unverified: nothing contradicts a receipt, but AINRA's check answers unknown_registrar for at least one: not a
   *  pass. broken: a break is stated or shown, a receipt does not check, or the registrar's list shows a head the
   *  record does not. */
  state: "not-stated" | "none" | "logged" | "unverified" | "broken";
  /** Whether this check was given a signed directory of registrars. */
  directory: boolean;
  /** Each receipt whose statement is this record's key's, as checked HERE: AINRA's verdict, our inclusion check. */
  heads: (LoggedHead & { verdict: ReceiptVerdict; included: boolean })[];
  last: (LoggedHead & { verdict: ReceiptVerdict; included: boolean }) | null;
  /** As the record states it. */
  lines_after: number;
  problems: string[];
  /** What is not a problem found and not a pass either: a registrar AINRA's check does not know. */
  unverified: string[];
  /** The comparison with the registrar's own list, when one was given. */
  index: IndexReading | null;
}

/** Reads the registrar's list (`index`, as `GET /decision-heads` answered) for the heads of `gateKey`, each checked
 *  as a receipt under the list's one checkpoint, and compares them with the receipts a record shows (`shown`) and
 *  with the head the record states for its decision log (`chain`). Null when it is not such a list. */
function readIndex(index: unknown, gateKey: Uint8Array, shown: ReadReceipt[], chain: unknown, o: { verifier?: Verifier | null; now: number }): IndexReading | null {
  if (!isObject(index) || index.v !== HEADS_INDEX_V || typeof index.registrar !== "string" || !Array.isArray(index.heads) || !isObject(index.checkpoint) || !isCount(index.checkpoint.size)) return null;
  const gate = jwkThumbprintEd25519(gateKey);
  const listed: ReadReceipt[] = [];
  let notCounted = 0;
  for (const row of index.heads) {
    if (!isObject(row) || typeof row.statement !== "string" || !row.statement.includes(gate)) continue; // another key's: not read
    const r = readReceipt({ registrar: index.registrar, statement: row.statement, leaf_index: row.leaf_index, inclusion_proof: row.inclusion_proof, checkpoint: index.checkpoint, checkpoint_sig: index.checkpoint_sig }, gateKey, o);
    if (!r) notCounted++;
    else listed.push(r);
  }
  listed.sort(bySeq);
  const statements = new Set(listed.map((r) => r.statement));
  const size = index.checkpoint.size, mine = shown.filter((r) => r.registrar === index.registrar);
  const top = mine.reduce((n, r) => Math.max(n, r.seq), -1);
  const known = new Set(mine.map((r) => r.statement));
  const said = isObject(chain) && !isObject(chain.break) && isObject(chain.head) && isCount(chain.head.seq) ? (chain.head as { seq: number; hash: unknown }) : null;
  const problems: string[] = [], notes: string[] = [];
  for (const h of listed) {
    if (!h.included) problems.push(`the registrar's list names a head for this key (signed line number ${h.seq}) that its own proof does not place in the log`);
    if (known.has(h.statement)) continue;
    // The key signed this head and the registrar logged it; the record does not show its receipt.
    const against = !said ? "" : h.seq > said.seq ? `; the decision log, as this record states it, ends at signed line number ${said.seq} and does not reach it (truncated)` : h.seq === said.seq && h.head !== said.hash ? "; the decision log, as this record states it, holds another line at that number (forked)" : "; this record does not hold the lines, so it cannot be told here whether the log still matches that head";
    problems.push(
      h.seq > top
        ? `the registrar logged a later head than this report shows: signed line number ${h.seq}, at leaf ${h.leaf_index}; ${top < 0 ? "the report shows no head from this registrar" : `the report's last is ${top}`}${against}`
        : `the registrar logged a head that this report does not show: signed line number ${h.seq}, at leaf ${h.leaf_index}${against}`,
    );
  }
  for (const r of mine) {
    if (statements.has(r.statement)) continue;
    if (r.leaf_index < size) problems.push(`the report shows a head at leaf ${r.leaf_index} (signed line number ${r.seq}) that the registrar's list, of a log of size ${size}, does not hold`);
    else notes.push(`the report shows a head at leaf ${r.leaf_index} (signed line number ${r.seq}); the registrar's list was fetched when its log had ${size} leaves, before that one`);
  }
  return { registrar: index.registrar, log_size: size, heads: listed.map((r) => ({ ...asLogged(r), verdict: r.verdict, included: r.included })), not_counted: notCounted, elsewhere: shown.length - mine.length, problems, notes };
}

/** Reads what a record says of its registrar receipts, as its receiver: each receipt is checked HERE (AINRA's check
 *  first, then our reading of its proof), the heads are compared with the head the record states for its decision
 *  log, and the breaks the record itself states are problems. With `index` (the registrar's own list, fetched whole)
 *  the receipts are compared with it, which is what shows a receipt left out of the record. It does not see the
 *  lines, and it asks nobody. */
export function readRegistrarHeads(stated: unknown, lines: unknown, reportPublic: Uint8Array, o: { verifier?: Verifier | null; now: number; index?: unknown }): RegistrarReading {
  const directory = !!o.verifier;
  if (!isObject(stated)) return { state: "not-stated", directory, heads: [], last: null, lines_after: 0, problems: [], unverified: [], index: null };
  const problems: string[] = [], unverified: string[] = [];
  const given = Array.isArray(stated.receipts) ? stated.receipts : [];
  const read = given.flatMap((g) => {
    const r = readReceipt(isObject(g) ? g.receipt : null, reportPublic, o);
    return r ? [r] : [];
  }).sort(bySeq);
  if (given.length !== read.length) problems.push(`${given.length - read.length} of the record's ${given.length} registrar receipts hold no head statement signed by this record's key (AINRA's check: schema_violation or sig_invalid)`);
  for (const r of read) {
    const name = `the receipt from registrar ${r.registrar} for signed line number ${r.seq} (leaf ${r.leaf_index}, in a log of size ${r.log_size})`;
    if (!r.included) problems.push(`${name} does not place the statement in the log it names: its inclusion proof fails (our reading of the proof)`);
    if (r.verdict === "unknown_registrar") unverified.push(`${name}: ${verdictWords(r.verdict, directory)}`);
    else if (r.verdict !== "valid") problems.push(`${name}: ${verdictWords(r.verdict, directory)}`);
  }
  const breaks = Array.isArray(stated.breaks) ? stated.breaks.filter(isObject) : [];
  for (const b of breaks) problems.push(`the record says its log was ${breakWords(b as never)}`);
  // What the record's own numbers show, whatever it states: a head past the end of a log whose chain holds, or at
  // the end with another digest.
  const chain = isObject(lines) ? lines[REGISTRAR_LOG] : null;
  if (!(isObject(chain) && isObject(chain.break))) {
    const head = isObject(chain) && isObject(chain.head) ? chain.head : null;
    for (const r of read) {
      const problem = !head || r.seq > (head.seq as number) ? "truncated" : r.seq === head.seq && r.head !== head.hash ? "forked" : null;
      if (problem && !breaks.some((b) => b.seq === r.seq && b.registrar === r.registrar)) problems.push(`the record does not say so, but its own numbers show its log was ${breakWords({ ...r, problem })}`);
    }
  }
  const index = o.index === undefined ? null : readIndex(o.index, reportPublic, read, chain, o);
  if (o.index !== undefined && !index) problems.push("the file given as the registrar's list of heads is not one");
  if (index) problems.push(...index.problems);
  const heads = read.map((r) => ({ ...asLogged(r), verdict: r.verdict, included: r.included }));
  return {
    state: problems.length ? "broken" : !read.length ? "none" : unverified.length ? "unverified" : "logged",
    directory,
    heads,
    last: heads.length ? heads[heads.length - 1] : null,
    lines_after: isCount(stated.lines_after) ? stated.lines_after : 0,
    problems,
    unverified,
    index,
  };
}

/** A record's registrar receipts in one sentence, for the command line. With `read`, what its reader checked: the
 *  heads, the last one and the lines not covered are then taken from the receipts that were read, never from what the
 *  record says of itself. Without it, the sentence is the maker's own, about the record it has just made. */
export function registrarSentence(stated: unknown, read?: RegistrarReading): string {
  if (!isObject(stated)) return "logged at a registrar: not stated (this record was made before heads were logged at a registrar)";
  const n = (v: unknown) => (isCount(v) ? v : 0);
  const heads = read ? read.heads.length : n(stated.heads), after = read ? read.lines_after : n(stated.lines_after), last = read ? read.last : stated.last, skipped = n(stated.not_counted);
  const tail = skipped ? ` (${skipped} kept receipt line${skipped === 1 ? "" : "s"} not counted: not readable, or not a head this key signed)` : "";
  if (!heads || !isObject(last)) return `logged at a registrar: 0 heads; no line of the decision log is covered by a registrar's log (${after} line${after === 1 ? "" : "s"})${tail}`;
  const breaks = Array.isArray(stated.breaks) ? stated.breaks.filter(isObject) : [];
  const verdicts = [...new Set((Array.isArray(stated.receipts) ? stated.receipts : []).map((r) => (isObject(r) && typeof r.verdict === "string" && /^[a-z_]{1,40}$/.test(r.verdict) ? r.verdict : "not stated")))];
  return (
    `logged at registrar ${named(last.registrar)}, leaf ${whole(last.leaf_index)}, in a log of size ${whole(last.log_size)}: ${heads} head${heads === 1 ? "" : "s"} of the decision log, the last at signed line number ${whole(last.seq)}; ` +
    `AINRA's check of the receipt${heads === 1 ? "" : "s"} when the record was made, ${isObject(stated.directory) ? "against a directory" : "with no directory given"}: ${verdicts.join(", ")}${verdicts.every((v) => v === "valid") ? "" : " (NOT a pass)"}; ` +
    (breaks.length ? breaks.map((b) => `REGISTRAR BREAK, ${breakWords(b as never)}`).join("; ") : read?.problems.length ? "the decision log or its receipts do NOT all check: see the problems below" : "the decision log matches every logged head") +
    `; ${after} line${after === 1 ? "" : "s"} of the decision log ${breaks.length ? "after the last logged head that still matches (every line, when none does)" : "after the last logged head"} ${after === 1 ? "is" : "are"} not covered, and no line of the call log is${tail}`
  );
}
