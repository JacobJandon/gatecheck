// A public witness filing: a hash of the hook's log head, filed in a public log that others run (Sigstore's Rekor,
// version 2).
//
// SWITCHED OFF. Nothing in this file sends anything unless the person running it has set both
//   GATECHECK_PUBLIC_LOG=on   and   GATECHECK_PUBLIC_LOG_URL=<the log's address>
// in the environment. There is no default address anywhere in this code, and no path of the hook imports this file
// to file: filing is one command, run by a person (scripts/file-head-public.ts). What is filed in a public log is
// public for good, and it cannot be taken back.
//
// What goes to the log, for one head: the SHA-512 of a short statement (this tag, then the canonical JSON of
// { digest, key, log, seq }: the same four members the witness client signs in witness.ts), the developer's public
// key, and a signature. Never a line, a command, a path or a prompt; not even the line's number or the log's name,
// which are inside the hash. Anyone can see that this key filed a hash, and count the key's entries.
//
// What was found in the log's own documentation (read 12 December 2026; nothing was ever sent to any log):
//   - Rekor version 1 is in maintenance mode. New clients are told to use version 2 (the rekor-tiles server): one
//     write call, POST <address>/api/v2/log/entries, and one entry type, `hashedrekord` version 0.0.2.
//   - A hashedrekord takes a digest, a signature and a public key. Plain Ed25519 is NOT among the key types it takes
//     by default. Ed25519ph is (`PKIX_ED25519_PH`): the same Ed25519 key, signing the SHA-512 of the message
//     (RFC 8032 section 5.1). So the line-signing key signs the statement with Ed25519ph, and no second key is made.
//   - The answer is a log entry: its number, a proof that it is in the log (RFC 9162 hashing), and the log's signed
//     checkpoint (a signed note: the log's name, its size, its root, then the log's Ed25519 signature).
//   - Version 2 gives NO time: no signed entry timestamp and no integrated time. A time would need a separate signed
//     timestamp (RFC 3161) from another service. This code does not ask for one.
//   - The log's address changes about twice a year (one log per period), and its documentation says not to write the
//     address into code. Each period's log has its own key.
// All of this is from documentation. No request of this file has ever reached a real Rekor, so whether a real one
// takes it is not known.
//
// The one key pinned here is the public key of Sigstore's Rekor version 2 log for the period that began on
// 23 September 2025, as published in Sigstore's trusted root (the root-signing repository's
// targets/trusted_root.json, read with a plain GET on 12 December 2026). The SHA-256 of the key (its 44 bytes of
// SPKI DER) is b54813cb63d8859870a5e78500cc6adcfdf59723edae93ee8d25faf2475a0690. A receipt from a later period's
// log reads as "a log this check does not know" until that key is pinned too.
//
// What a receipt shows: that the hash was in that log when the log had the number of entries its checkpoint names.
// What it does not show is PUBLIC_LOG_LIMITS below: it is written into every report that carries a receipt, said by
// the command that checks one, shown on the page and in the README.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ed25519, ed25519ph } from "@noble/curves/ed25519";
import { loadOrCreateReportKey, publicBytes, type LineChain, type LineLog } from "./lines.ts";
import { askJson, fileNow, keyFingerprint, signedLinesOf, type HeadFiler, type WitnessHead } from "./witness.ts";

/** The domain tag: a signature over a head filed in a public log can never be taken for one over anything else. */
export const PUBLIC_LOG_TAG = "PUBLIC_LOG_HEAD_V1\n";
/** The log's write call, after the address the person gave. */
export const PUBLIC_LOG_ENTRIES_PATH = "/api/v2/log/entries";
/** This file's own files in the hook's state folder. The receipts are kept beside the witness's (witness.jsonl). */
export const PUBLIC_LOG_FILES = { state: "public-log-state.json", lock: "public-log.lock", kept: "public-log.jsonl", errors: "public-log-errors.jsonl" };
/** Said, and nothing else done, whenever the switch is not fully on. */
export const PUBLIC_LOG_OFF = "The public filing is off. Turning it on (GATECHECK_PUBLIC_LOG=on and GATECHECK_PUBLIC_LOG_URL=<the log's address>) puts a hash of the log head in a public, permanent log.";

const LOGS: LineLog[] = ["calls", "decisions"];
const LOG_NAME: Record<string, string> = { calls: "call log", decisions: "decision log" };
const SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex");

/** A log this code knows: the log's public key as its operator publishes it (SPKI DER, base64), and the log's id
 *  (the SHA-256 of the log's name, a line feed, the byte 1 and the 32-byte key: the id a signed note's key has). The
 *  id fixes the name too, so a checkpoint under another name is not this log's. */
export interface PinnedLog {
  name: string;
  key: string;
  id: string;
}
/** The logs whose receipts count as "filed in a public log run by others". One today. */
export const PINNED_PUBLIC_LOGS: readonly PinnedLog[] = [{ name: "Sigstore Rekor", key: "MCowBQYDK2VwAyEAt8rlp1knGwjfbcXAYPYAkn0XiLz1x8O4t0YkEhie244=", id: "zxGZFVvd0FEmjR8WrFwMdcAJ9vtaY/QXf44Y1wUeP6A=" }];
/** The keys a check is run against. `pinned` is PINNED_PUBLIC_LOGS unless a test puts its own in. `test` are keys
 *  (32 bytes each) a person named as TEST keys: a receipt under one reads as a test log, never as a public one. */
export interface LogKeys {
  pinned?: readonly PinnedLog[];
  test?: Uint8Array[];
}

/** A log's answer: the members of a Rekor version 2 entry (a TransparencyLogEntry, as JSON) that are read here. */
export interface LogEntry {
  logIndex: string;
  logId: { keyId: string };
  kindVersion: { kind: string; version: string };
  inclusionProof: { logIndex: string; rootHash: string; treeSize: string; hashes: string[]; checkpoint: { envelope: string } };
  canonicalizedBody: string;
}
/** One receipt: the head that was filed, and the log's answer. */
export interface PublicLogReceipt extends WitnessHead {
  entry: LogEntry;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
/** Standard base64 with its padding, and only the one spelling of each value. */
const fromB64 = (s: unknown, bytes?: number): Buffer | null => {
  if (typeof s !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;
  const b = Buffer.from(s, "base64");
  return b.toString("base64") === s && (bytes === undefined || b.length === bytes) ? b : null;
};
/** A whole number written as text, as the log writes its numbers. */
const whole = (s: unknown): number | null => (typeof s === "string" && /^(0|[1-9][0-9]{0,14})$/.test(s) ? Number(s) : null);
const sha256 = (...parts: Uint8Array[]) => {
  const h = createHash("sha256");
  for (const p of parts) h.update(p);
  return h.digest();
};
const canonical = (o: Record<string, string | number>) => `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${JSON.stringify(o[k])}`).join(",")}}`;
const isHead = (v: unknown): v is WitnessHead => isObject(v) && LOGS.includes(v.log as LineLog) && Number.isSafeInteger(v.seq) && (v.seq as number) >= 0 && typeof v.digest === "string" && /^[A-Za-z0-9_-]{43}$/.test(v.digest);

// ── what is filed ─────────────────────────────────────────────────────────────────────────────────────────────

/** The statement whose hash is filed: the tag, then the head with the key that signed its lines. */
export function publicLogStatement(h: WitnessHead & { key: string }): Uint8Array {
  return Buffer.from(PUBLIC_LOG_TAG + canonical({ digest: h.digest, key: h.key, log: h.log, seq: h.seq }), "utf8");
}
/** One filing: the head, the one hash that goes to the log (SHA-512 of the statement, in hex), and the request. */
export interface PublicFiling {
  head: WitnessHead;
  hash: string;
  request: { hashedRekordRequestV002: { digest: string; signature: { content: string; verifier: { key_details: "PKIX_ED25519_PH"; public_key: { raw_bytes: string } } } } };
}
/** The request for one head: a `hashedrekord` version 0.0.2, signed with Ed25519ph by the key that signs the lines.
 *  The members are spelled as the log's client documentation spells them in its own example request. */
export function publicLogRequest(secret: Uint8Array, head: WitnessHead): PublicFiling {
  const publicKey = publicBytes(secret), statement = publicLogStatement({ ...head, key: b64u(publicKey) });
  const digest = createHash("sha512").update(statement).digest();
  return {
    head: { log: head.log, seq: head.seq, digest: head.digest },
    hash: digest.toString("hex"),
    request: { hashedRekordRequestV002: { digest: b64(digest), signature: { content: b64(ed25519ph.sign(statement, secret)), verifier: { key_details: "PKIX_ED25519_PH", public_key: { raw_bytes: b64(Buffer.concat([SPKI_ED25519, publicKey])) } } } } },
  };
}

// ── reading a receipt ─────────────────────────────────────────────────────────────────────────────────────────

/** The members of a log's answer that are read here, and nothing else of it. Null when one is missing or misshapen. */
export function normalEntry(v: unknown): LogEntry | null {
  if (!isObject(v) || !isObject(v.logId) || !isObject(v.kindVersion) || !isObject(v.inclusionProof)) return null;
  const p = v.inclusionProof, cp = isObject(p.checkpoint) ? p.checkpoint.envelope : null;
  // `rootHash` is kept and not relied on: the root that counts is the one in the signed checkpoint. (The log's own
  // documentation prints an example whose rootHash is the root's hex text, not its bytes.)
  if (whole(v.logIndex) === null || whole(p.logIndex) === null || whole(p.treeSize) === null || typeof p.rootHash !== "string" || p.rootHash.length > 128 || !fromB64(p.rootHash) || !fromB64(v.logId.keyId)) return null;
  if (!Array.isArray(p.hashes) || p.hashes.length > 64 || p.hashes.some((h) => !fromB64(h, 32))) return null;
  if (typeof cp !== "string" || cp.length > 8192 || typeof v.canonicalizedBody !== "string" || v.canonicalizedBody.length > 65536 || !fromB64(v.canonicalizedBody)) return null;
  if (typeof v.kindVersion.kind !== "string" || typeof v.kindVersion.version !== "string" || v.kindVersion.kind.length > 64 || v.kindVersion.version.length > 64) return null;
  return {
    logIndex: v.logIndex as string,
    logId: { keyId: v.logId.keyId as string },
    kindVersion: { kind: v.kindVersion.kind, version: v.kindVersion.version },
    inclusionProof: { logIndex: p.logIndex as string, rootHash: p.rootHash as string, treeSize: p.treeSize as string, hashes: [...(p.hashes as string[])], checkpoint: { envelope: cp } },
    canonicalizedBody: v.canonicalizedBody,
  };
}

/** A log's checkpoint, read as a signed note: the name, the size and the root it states, the text that is signed,
 *  and each signature line (the signer's name, the first four bytes of its key id, the signature). */
export interface Checkpoint {
  origin: string;
  size: number;
  root: Buffer;
  text: string;
  sigs: { name: string; id: Buffer; sig: Buffer }[];
}
export function readCheckpoint(envelope: string): Checkpoint | null {
  const cut = envelope.indexOf("\n\n");
  if (cut < 0) return null;
  const text = envelope.slice(0, cut + 1), body = text.split("\n");
  const size = whole(body[1]), root = fromB64(body[2], 32);
  if (body.length < 4 || !body[0] || size === null || !root) return null;
  const sigs: Checkpoint["sigs"] = [];
  for (const line of envelope.slice(cut + 2).split("\n")) {
    if (!line) continue;
    const m = /^— (\S+) ([A-Za-z0-9+/]+={0,2})$/.exec(line);
    const raw = m ? fromB64(m[2]) : null;
    if (!m || !raw || raw.length < 5) return null;
    sigs.push({ name: m[1], id: raw.subarray(0, 4), sig: raw.subarray(4) });
  }
  return sigs.length ? { origin: body[0], size, root, text, sigs } : null;
}
/** A note key's id: SHA-256 of the name, a line feed, the byte 1 (Ed25519) and the key. Its first four bytes are on
 *  the signature line; the whole of it is the log's id. */
export const logKeyId = (origin: string, key: Uint8Array): Buffer => sha256(Buffer.from(origin, "utf8"), Buffer.from([0x0a, 0x01]), key);

/** Who signed a checkpoint, as far as this check knows keys.
 *  pinned: a log whose key is pinned here signed it. test: a key named as a TEST key signed it. unknown: no key
 *  known here is named on it, so its signature was not checked. bad: it names a known log's key, and the signature
 *  is not that key's. */
export type LogSigner = { how: "pinned"; name: string } | { how: "test" } | { how: "unknown" } | { how: "bad"; name: string };
export function checkpointSigner(cp: Checkpoint, keys: LogKeys = {}): LogSigner {
  const signedBy = (key: Uint8Array, id: Buffer) => {
    const line = cp.sigs.find((s) => s.name === cp.origin && s.id.equals(id.subarray(0, 4)));
    try {
      return !!line && line.sig.length === 64 && ed25519.verify(line.sig, Buffer.from(cp.text, "utf8"), key);
    } catch {
      return false;
    }
  };
  for (const p of keys.pinned ?? PINNED_PUBLIC_LOGS) {
    const der = fromB64(p.key, 44), want = fromB64(p.id, 32);
    if (!der || !want || !der.subarray(0, 12).equals(SPKI_ED25519)) continue;
    const key = der.subarray(12), id = logKeyId(cp.origin, key);
    if (id.equals(want)) return signedBy(key, id) ? { how: "pinned", name: p.name } : { how: "bad", name: p.name };
  }
  for (const key of keys.test ?? []) {
    if (key.length !== 32) continue;
    const id = logKeyId(cp.origin, key);
    if (cp.sigs.some((s) => s.name === cp.origin && s.id.equals(id.subarray(0, 4)))) return signedBy(key, id) ? { how: "test" } : { how: "bad", name: "the test log" };
  }
  return { how: "unknown" };
}

/** The root that `proof` gives for a leaf at `index` in a tree of `size` leaves (RFC 9162, section 2.1.3.2), or null
 *  when the proof has the wrong length for that place. */
function rootFromProof(leaf: Buffer, index: number, size: number, proof: Buffer[]): Buffer | null {
  if (index >= size) return null;
  let fn = index, sn = size - 1, r = leaf;
  for (const p of proof) {
    if (sn === 0) return null;
    if (fn % 2 === 1 || fn === sn) {
      r = sha256(Buffer.from([1]), p, r);
      while (fn % 2 === 0 && fn !== 0) (fn = Math.floor(fn / 2)), (sn = Math.floor(sn / 2));
    } else r = sha256(Buffer.from([1]), r, p);
    (fn = Math.floor(fn / 2)), (sn = Math.floor(sn / 2));
  }
  return sn === 0 ? r : null;
}

/** A log entry, read without regard to whose it is: where it sits, whether its proof places it under the root its
 *  own checkpoint states (at the size that checkpoint states), and who signed that checkpoint. Null when the entry
 *  or its checkpoint cannot be read. */
export interface EntryReading {
  origin: string;
  log_index: number;
  tree_size: number;
  included: boolean;
  signer: LogSigner;
  /** The entry's body as JSON, or null when it is not JSON. */
  body: unknown;
}
export function readEntry(v: unknown, keys: LogKeys = {}): EntryReading | null {
  const entry = normalEntry(v), cp = entry ? readCheckpoint(entry.inclusionProof.checkpoint.envelope) : null;
  if (!entry || !cp) return null;
  const p = entry.inclusionProof, index = whole(p.logIndex)!, size = whole(p.treeSize)!, bytes = fromB64(entry.canonicalizedBody)!;
  const root = rootFromProof(sha256(Buffer.from([0]), bytes), index, size, p.hashes.map((h) => fromB64(h, 32)!));
  let body: unknown = null;
  try {
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    body = null;
  }
  return { origin: cp.origin, log_index: index, tree_size: size, included: !!root && size === cp.size && root.equals(cp.root), signer: checkpointSigner(cp, keys), body };
}

/** Whether an entry's body is the filing of `head` by `key`: a hashedrekord 0.0.2 whose digest is the SHA-512 of the
 *  head's statement, under this key as Ed25519ph, with a signature of the statement that is this key's. */
function bound(body: unknown, head: WitnessHead, key: Uint8Array): boolean {
  // The body's one member is named hashedRekordV002 in an answer of the real staging log, and hashedRekordV0_0_2 in
  // the example the documentation prints. Either is read.
  const spec = isObject(body) && body.apiVersion === "0.0.2" && body.kind === "hashedrekord" && isObject(body.spec) ? (body.spec.hashedRekordV002 ?? body.spec.hashedRekordV0_0_2) : null;
  const data = isObject(spec) ? spec.data : null, signature = isObject(spec) ? spec.signature : null;
  const verifier = isObject(signature) ? signature.verifier : null, publicKey = isObject(verifier) ? verifier.publicKey : null;
  if (!isObject(data) || !isObject(signature) || !isObject(verifier) || !isObject(publicKey)) return false;
  const statement = publicLogStatement({ ...head, key: b64u(key) });
  const digest = fromB64(data.digest, 64), sig = fromB64(signature.content, 64), der = fromB64(publicKey.rawBytes, 44);
  if (data.algorithm !== "SHA2_512" || verifier.keyDetails !== "PKIX_ED25519_PH" || !digest || !sig || !der) return false;
  if (!digest.equals(createHash("sha512").update(statement).digest()) || !der.equals(Buffer.concat([SPKI_ED25519, key]))) return false;
  try {
    return ed25519ph.verify(sig, statement, key);
  } catch {
    return false;
  }
}

/** One receipt, read against the key whose log it is said to be for.
 *  unreadable: not a head with a log entry. not_this_head: the entry is not this key's filing of that head.
 *  proof_fails: its proof does not place it under its own checkpoint. checkpoint_not_signed: the checkpoint names a
 *  log known here and the signature is not that log's. Null: none of these; `signer` then says who signed. */
export interface ReceiptReading {
  receipt: PublicLogReceipt | null;
  problem: null | "unreadable" | "not_this_head" | "proof_fails" | "checkpoint_not_signed";
  origin: string;
  log_index: number;
  tree_size: number;
  signer: LogSigner;
}
export function readReceipt(v: unknown, key: Uint8Array, keys: LogKeys = {}): ReceiptReading {
  const none: ReceiptReading = { receipt: null, problem: "unreadable", origin: "", log_index: 0, tree_size: 0, signer: { how: "unknown" } };
  if (!isHead(v)) return none;
  const entry = normalEntry((v as unknown as { entry?: unknown }).entry), read = entry ? readEntry(entry, keys) : null;
  if (!entry || !read) return none;
  const head = { log: v.log, seq: v.seq, digest: v.digest };
  const at = { receipt: { ...head, entry }, origin: read.origin, log_index: read.log_index, tree_size: read.tree_size, signer: read.signer };
  // The proof first, then the checkpoint's signature, then whose entry it is: so an entry that was edited is told
  // from a whole entry of a real log that is not this key's.
  if (!read.included) return { ...at, problem: "proof_fails" };
  if (read.signer.how === "bad") return { ...at, problem: "checkpoint_not_signed" };
  return { ...at, problem: bound(read.body, head, key) ? null : "not_this_head" };
}

// ── filing: one command, switched off ─────────────────────────────────────────────────────────────────────────

/** The switch. On only when GATECHECK_PUBLIC_LOG is exactly "on" and GATECHECK_PUBLIC_LOG_URL is set. The address
 *  comes from the environment and from nowhere else. */
export function publicLogSwitch(env: Record<string, string | undefined>): { on: true; url: string } | { on: false } {
  const url = (env.GATECHECK_PUBLIC_LOG_URL ?? "").trim();
  return env.GATECHECK_PUBLIC_LOG === "on" && url !== "" ? { on: true, url } : { on: false };
}

/** The receipts in the kept file (its text) that are this key's and whose proof holds. */
function keptReceipts(keptText: string, key: Uint8Array): { receipts: ReceiptReading[]; notCounted: number } {
  const receipts: ReceiptReading[] = [];
  let notCounted = 0;
  for (const raw of keptText.split("\n")) {
    if (!raw.trim()) continue;
    let v: unknown;
    try {
      v = JSON.parse(raw);
    } catch {
      v = null;
    }
    const r = isObject(v) && isObject(v.head) ? readReceipt({ ...v.head, entry: v.entry }, key) : null;
    if (!r || r.problem !== null) notCounted++;
    else receipts.push(r);
  }
  return { receipts, notCounted };
}

export interface PublicLogRun {
  /** False when the switch was off: nothing was read, sent or written. */
  on: boolean;
  /** The heads that were sent. */
  filed: WitnessHead[];
  /** Heads that already have a kept receipt: not sent again. */
  already: WitnessHead[];
  /** The receipts that came back, checked, and were written to public-log.jsonl. */
  receipts: PublicLogReceipt[];
  errors: string[];
  chains: Record<LineLog, LineChain | null>;
}
const whyNot: Record<string, string> = {
  unreadable: "it is not a log entry this tool can read",
  not_this_head: "it is not the entry for the hash that was sent",
  proof_fails: "its proof does not place the entry under its own checkpoint",
  checkpoint_not_signed: "its checkpoint names a log known here and is not signed by that log's key",
};
const said = (status: number, body: unknown) => `the public log answered ${status}${isObject(body) && typeof body.message === "string" ? `: ${body.message.slice(0, 200)}` : isObject(body) && typeof body.error === "string" ? `: ${body.error.slice(0, 200)}` : ""}`;

/** Files the head of each log whose chain holds, when the switch is on. With the switch off it does nothing at all
 *  and says so in `on`. `announce` is called once, before the first request, with exactly what will be sent.
 *  A head that already has a kept receipt is not sent again: an entry in a public log cannot be taken back. */
export async function filePublicLogNow(
  state: string,
  env: Record<string, string | undefined>,
  o: { keyAt?: string; timeoutMs?: number; announce?: (plan: PublicFiling[], keyFingerprint: string, url: string) => void } = {},
): Promise<PublicLogRun> {
  const chains = { calls: null, decisions: null } as Record<LineLog, LineChain | null>;
  const sw = publicLogSwitch(env);
  if (!sw.on) return { on: false, filed: [], already: [], receipts: [], errors: [], chains };
  if (!/^https?:\/\/[^\s/]/.test(sw.url)) throw new Error("GATECHECK_PUBLIC_LOG_URL is not an http(s) address.");
  const keyAt = o.keyAt ?? join(state, "client-report-key.json");
  const publicKey = publicBytes(loadOrCreateReportKey(keyAt).secret);
  const keptAt = join(state, PUBLIC_LOG_FILES.kept);
  const have = keptReceipts(existsSync(keptAt) ? readFileSync(keptAt, "utf8") : "", publicKey).receipts.map((r) => r.receipt!);
  const already: WitnessHead[] = [];
  const filer: HeadFiler<WitnessHead, PublicLogReceipt, { key: string }> = {
    who: "public log",
    config: "GATECHECK_PUBLIC_LOG_URL",
    logs: LOGS,
    files: PUBLIC_LOG_FILES,
    quick: () => null, // the hook never files here: there is nothing to do "when due"
    checked: (log, _text, head) => {
      const h = { log, seq: head.seq, digest: head.hash };
      if (!have.some((r) => r.log === log && r.seq === h.seq && r.digest === h.digest)) return h;
      already.push(h);
      return null;
    },
    file: async (url, secret, heads, timeoutMs) => {
      const plan = heads.map((h) => publicLogRequest(secret, h));
      o.announce?.(plan, keyFingerprint(publicKey), url);
      const kept: PublicLogReceipt[] = [], errors: string[] = [];
      let failed = false;
      for (const p of plan) {
        const name = `the ${LOG_NAME[p.head.log]}'s head (signed line number ${p.head.seq})`;
        const res = await askJson("public log", url, { method: "POST", body: p.request, timeoutMs });
        if ("error" in res) {
          // No answer is not a refusal: the log may have taken the entry all the same.
          errors.push(`no receipt for ${name}: ${res.error}. The entry may have been made all the same, and it cannot be taken back`);
          failed = true;
          break;
        }
        const entry = res.status === 200 || res.status === 201 ? normalEntry(res.body) : null;
        if (!entry) {
          errors.push(`no receipt for ${name}: ${said(res.status, res.body)}`);
          continue;
        }
        const read = readReceipt({ ...p.head, entry }, publicKey);
        if (read.problem !== null) errors.push(`the public log's answer for ${name} was not kept: ${whyNot[read.problem]}`);
        else kept.push(read.receipt!);
      }
      return { kept, from: { key: b64u(publicKey) }, errors, failed };
    },
    line: (receipt, from) => JSON.stringify({ head: { log: receipt.log, seq: receipt.seq, digest: receipt.digest }, key: from.key, entry: receipt.entry }),
    has: (keptText, receipt) => keptText.includes(JSON.stringify(receipt.entry)),
  };
  const run = await fileNow(filer, state, sw.url.replace(/\/+$/, "") + PUBLIC_LOG_ENTRIES_PATH, { keyAt, timeoutMs: o.timeoutMs ?? 30_000 });
  return { on: true, filed: run.filed, already, receipts: run.kept, errors: run.errors, chains: run.chains };
}

// ── the report ────────────────────────────────────────────────────────────────────────────────────────────────

export interface PublicLogBreak {
  log: LineLog;
  /** The signed line number the receipt names. */
  seq: number;
  /** The public log's name, as its checkpoint states it, and the entry's number there. */
  origin: string;
  log_index: number;
  /** rewritten: the line at that number is not the one whose head was filed. removed: the log no longer reaches
   *  that number. */
  problem: "rewritten" | "removed";
}
export interface PublicLogged {
  /** Receipts for this log that are this key's and whose proof holds. */
  heads: number;
  /** The highest line number filed. */
  last_seq: number | null;
  /** Lines in the file after the last filed head that still matches: not covered by any receipt. Every line of the
   *  file, when no filed head matches. */
  lines_after: number;
}
/** What a report says of the public log. Checked when the report was made, against the log as it was then. A report
 *  carries it only when the hook's state folder holds public-log.jsonl. */
export interface ReportPublicLog {
  /** Filed heads, both logs. */
  heads: number;
  /** Lines after the last filed head, both logs: not covered. */
  not_covered: number;
  logs: { calls: PublicLogged | null; decisions: PublicLogged };
  /** Each receipt the log no longer matches. Stated, never left out. */
  breaks: PublicLogBreak[];
  /** Lines of public-log.jsonl that were not counted: not readable, not this key's head, or a proof that fails. */
  not_counted: number;
  receipts: PublicLogReceipt[];
}

/** Added to what a report shows when it carries at least one public-log receipt. */
export const PUBLIC_LOG_PROVES =
  "Each public-log receipt in this record is for a hash of a head of this key's log: the log's name, its last signed line's number and that line's digest. A receipt holds a proof that the hash is in a log, and that log's signed checkpoint. A reader checks both, and counts a receipt only when the checkpoint is signed by a log key the reader holds.";
/** What a public log's receipts do not show. Each is said beside the claim it limits: in the report, by the command
 *  that checks one, on the page and in the README. */
export const PUBLIC_LOG_LIMITS = {
  content: "That what the lines say is true, or that the key's holder is honest. The public log holds one hash for each filed head, with the developer's public key and a signature. It never sees a line, and a hash says nothing of what was hashed.",
  time: "When a head was filed. This version of the public log gives no time: a receipt shows that the hash was in the log when the log had the number of entries its checkpoint names, and nothing by a clock. A signed timestamp is another service, and this tool does not ask for one.",
  after: "That the lines after the last filed head were not changed or deleted. They are not covered: whoever holds the key can still rewrite or cut them. The record says how many there are.",
  before: "That the lines were true before their head was filed. The lines counted as signed were signed as they were written, with a key kept on the developer's machine, and anyone who holds that key can rewrite lines and sign them again. A filed head fixes the log as it stood when the head was filed, up to the line it names, and not earlier. A line counted as unsigned can be changed by anyone who can write the file.",
  dropped: "That every receipt the public log gave is in this record. Receipts are kept on the developer's machine, and a record made without the later ones shows fewer filed heads. The log is open, so anyone who reads all of it can find every entry made with this key; neither this record nor its check does that.",
  cosigned: "That anyone but the log's operator vouches for the log. A receipt carries the log's own signature on its checkpoint. This check looks for no other party's signature and compares no two checkpoints, so it does not show that the log gives everyone the same entries.",
  pinned: "That a receipt from a log this check does not know is worth anything. Such a receipt is not counted. The one key held here is that of one period's log of Sigstore's Rekor; a head filed in a later period's log reads as a log this check does not know until that key is added.",
  open: "That the filing is private. An entry in a public log is open to anyone and cannot be removed: anyone can see that this key filed a hash, and count the key's entries.",
};
export const PUBLIC_LOG_NOTICE: string[] = Object.values(PUBLIC_LOG_LIMITS);

/** Checks the receipts kept in public-log.jsonl (`kept`, its text) against the logs as they are now. `texts.calls`
 *  is undefined when there is no call log. Who signed each checkpoint is the reader's to check, not the maker's. */
export function checkPublicLog(kept: string, texts: { calls?: string; decisions: string }, reportPublic: Uint8Array): ReportPublicLog {
  const read = keptReceipts(kept, reportPublic), seen = new Map<string, ReceiptReading>();
  for (const r of read.receipts) seen.set(`${r.receipt!.log} ${r.receipt!.seq} ${r.receipt!.digest} ${r.origin} ${r.log_index}`, r); // the same receipt kept twice is one receipt
  const all = [...seen.values()].sort((a, b) => LOGS.indexOf(a.receipt!.log) - LOGS.indexOf(b.receipt!.log) || a.receipt!.seq - b.receipt!.seq || a.log_index - b.log_index);
  const breaks: PublicLogBreak[] = [];
  const oneLog = (log: LineLog): PublicLogged | null => {
    const mine = all.filter((r) => r.receipt!.log === log), text = texts[log];
    if (text === undefined && !mine.length) return null;
    const { signed, lines, top } = signedLinesOf(text ?? "");
    let covered = -1; // the place in the file of the last filed head that still matches
    for (const r of mine) {
      const at = signed.get(r.receipt!.seq)?.find((l) => l.digest === r.receipt!.digest);
      if (at) covered = Math.max(covered, at.index);
      else breaks.push({ log, seq: r.receipt!.seq, origin: r.origin, log_index: r.log_index, problem: r.receipt!.seq > top ? "removed" : "rewritten" });
    }
    return { heads: mine.length, last_seq: mine.length ? mine[mine.length - 1].receipt!.seq : null, lines_after: lines - 1 - covered };
  };
  const logs = { calls: oneLog("calls"), decisions: oneLog("decisions")! };
  return { heads: all.length, not_covered: (logs.calls?.lines_after ?? 0) + logs.decisions.lines_after, logs, breaks, not_counted: read.notCounted, receipts: all.map((r) => r.receipt!) };
}

const number = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? String(v) : "not given");
const named = (v: unknown) => (typeof v === "string" ? v.slice(0, 120) : "not named");
const breakWords = (b: { log: unknown; seq: unknown; origin: unknown; log_index: unknown; problem: unknown }) =>
  b.problem === "removed"
    ? `lines removed after their head was filed: the ${LOG_NAME[String(b.log)] ?? "log"} no longer reaches signed line number ${number(b.seq)}, whose head is entry ${number(b.log_index)} of the log named ${named(b.origin)}`
    : `rewritten after its head was filed: signed line number ${number(b.seq)} of the ${LOG_NAME[String(b.log)] ?? "log"} is not the line whose head is entry ${number(b.log_index)} of the log named ${named(b.origin)}`;

/** One receipt as its reader found it. */
export interface FiledHead {
  log: LineLog;
  seq: number;
  digest: string;
  origin: string;
  log_index: number;
  tree_size: number;
  /** pinned: the checkpoint is signed by a log key pinned here; `name` is that log's. test: by a key the reader named
   *  as a test key. unknown: by no key known here, so the signature was not checked and the receipt is not counted. */
  signer: "pinned" | "test" | "unknown";
  name: string | null;
}
export interface PublicLogReading {
  /** not-stated: the record carries nothing of a public log. none: no receipt. filed: every receipt checks against
   *  a pinned log key, and nothing contradicts one. test: none is unknown, and at least one checks only against a
   *  key named as a test key. unverified: at least one is from a log not known here (not a pass). broken: a break is
   *  stated or shown, or a receipt does not check. */
  state: "not-stated" | "none" | "filed" | "test" | "unverified" | "broken";
  heads: FiledHead[];
  /** Lines after the last filed head, as the record states them. `verifyClientReport` puts the number its heads give
   *  in the place of one they do not allow. */
  not_covered: number;
  problems: string[];
  /** Not a problem found, and not a pass: each receipt from a log this check does not know. */
  unverified: string[];
}

/** Reads what a record says of the public log, as its receiver: each receipt is checked here (that it is this key's
 *  filing of the head it names, that its proof places it under its checkpoint, and who signed the checkpoint), and
 *  the receipts are compared with the heads the record states for its logs. The breaks the record itself states are
 *  problems. It does not see the lines, and it does not ask the log. */
export function readPublicLog(publicLog: unknown, lines: unknown, recordKey: Uint8Array, keys: LogKeys = {}): PublicLogReading {
  if (!isObject(publicLog)) return { state: "not-stated", heads: [], not_covered: 0, problems: [], unverified: [] };
  const problems: string[] = [], unverified: string[] = [], heads: FiledHead[] = [];
  const given = Array.isArray(publicLog.receipts) ? publicLog.receipts : [];
  for (const v of given) {
    const r = readReceipt(v, recordKey, keys);
    const what = r.receipt ? `the public-log receipt for signed line number ${r.receipt.seq} of the ${LOG_NAME[r.receipt.log]} (entry ${r.log_index} of the log named ${r.origin})` : "a public-log receipt in the record";
    if (r.problem === "unreadable") problems.push(`${what} is not a head with a log entry this check can read: not counted`);
    else if (r.problem === "not_this_head") problems.push(`${what} is not for the head it names: the entry's hash is not the hash of that head under this record's key, or its signature is not this key's. Not counted`);
    else if (r.problem === "proof_fails") problems.push(`${what} does not place its entry in the log: its proof does not lead to the root of its own checkpoint. Not counted`);
    else if (r.problem === "checkpoint_not_signed") problems.push(`${what} names ${r.signer.how === "bad" ? r.signer.name : "a known log"}, and its checkpoint is not signed by that log's key. Not counted`);
    else if (r.signer.how !== "bad") {
      heads.push({ log: r.receipt!.log, seq: r.receipt!.seq, digest: r.receipt!.digest, origin: r.origin, log_index: r.log_index, tree_size: r.tree_size, signer: r.signer.how, name: r.signer.how === "pinned" ? r.signer.name : null });
      if (r.signer.how === "unknown") unverified.push(`${what}: this check does not know that log, so its checkpoint's signature was not checked. NOT counted as filed in a public log, and not a pass`);
    }
  }
  const stated = Array.isArray(publicLog.breaks) ? publicLog.breaks.filter(isObject) : [];
  for (const b of stated) problems.push(`the record says its log was ${breakWords(b as never)}`);
  // What the record's own numbers show, whatever it states: a filed head past the head of a log whose chain holds,
  // or at the head with another digest.
  for (const h of heads) {
    const c = isObject(lines) ? lines[h.log] : null;
    if (isObject(c) && isObject(c.break)) continue; // that log's chain is broken: said by the lines' own check
    const head = isObject(c) && isObject(c.head) ? c.head : null;
    const problem = !head || h.seq > (head.seq as number) ? "removed" : h.seq === head.seq && h.digest !== head.hash ? "rewritten" : null;
    if (problem && !stated.some((b) => b.log === h.log && b.seq === h.seq)) problems.push(`the record does not say so, but its own numbers show its log was ${breakWords({ ...h, problem })}`);
  }
  const state = problems.length ? "broken" : !heads.length ? "none" : unverified.length ? "unverified" : heads.some((h) => h.signer === "test") ? "test" : "filed";
  return { state, heads, not_covered: Number.isSafeInteger(publicLog.not_covered) && (publicLog.not_covered as number) >= 0 ? (publicLog.not_covered as number) : 0, problems, unverified };
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const names = (list: (string | null)[]) => [...new Set(list.filter((x): x is string => !!x))].join(", ");
/** A record's public log in one sentence, for the command line: what was checked here (`read`), beside what the
 *  record states of itself. Only receipts under a pinned log key are called filed in a public log. */
export function publicLogSentence(read: PublicLogReading, publicLog: unknown): string {
  if (read.state === "not-stated" || !isObject(publicLog)) return "public log: not stated (this record carries no public-log receipt)";
  const n = (v: unknown) => (Number.isSafeInteger(v) ? (v as number) : 0);
  const after = read.not_covered, skipped = n(publicLog.not_counted), given = Array.isArray(publicLog.receipts) ? publicLog.receipts.length : 0;
  const tail = skipped ? ` (${count(skipped, "kept receipt line")} not counted by the developer's tool: not readable, not this key's head, or a proof that fails)` : "";
  if (!given) return `public log: 0 heads filed; no line is covered by a public log (${count(after, "line")})${tail}`;
  const pinned = read.heads.filter((h) => h.signer === "pinned"), test = read.heads.filter((h) => h.signer === "test"), unknown = read.heads.filter((h) => h.signer === "unknown");
  const parts: string[] = [];
  if (pinned.length) {
    const last = pinned[pinned.length - 1];
    parts.push(`filed in a public log run by others (${names(pinned.map((h) => h.name))}): ${count(pinned.length, "head")}, the last is entry ${last.log_index} of a log of ${last.tree_size} ${last.tree_size === 1 ? "entry" : "entries"}`);
  }
  if (test.length) parts.push(`TEST LOG, not a public log: ${count(test.length, "head")} checked against the test key given to this check (the log named ${names(test.map((h) => h.origin))})`);
  if (unknown.length) parts.push(`${count(unknown.length, "receipt")} from a log this check does not know (the log named ${names(unknown.map((h) => h.origin))}): not checked, NOT counted as filed in a public log, and not a pass`);
  if (given > read.heads.length) parts.push(`${count(given - read.heads.length, "receipt")} that ${given - read.heads.length === 1 ? "does" : "do"} not check`);
  const breaks = Array.isArray(publicLog.breaks) ? publicLog.breaks.filter(isObject) : [];
  return (
    `public log: ${parts.join("; ")}; ` +
    (breaks.length ? breaks.map((b) => `PUBLIC LOG BREAK, ${breakWords(b as never)}`).join("; ") : "the record states no break between its log and a filed head") +
    `; ${count(after, "line")} after the last filed head ${after === 1 ? "is" : "are"} not covered${tail}`
  );
}
