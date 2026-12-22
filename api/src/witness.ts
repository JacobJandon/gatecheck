// The witness: a party outside a developer's machine that signs the head of a log kept on that machine.
//
// The Gate's hook signs each line of its two logs as it writes it (gate/src/lines.ts), with a key that is a file on
// the developer's own machine. Whoever holds that key can rewrite the whole log and sign it again, and nothing on that
// machine alone can show it. So the hook hands the HEAD of each log (the last signed line's number and its digest) to
// a witness, and the witness signs a receipt with its own key and its own clock. Later, a line rewritten at or before
// a witnessed head, or a log cut below one, no longer matches the receipt.
//
//   POST /v1/witness/heads                   file one head, or { heads: [ ... ] } (both logs in one request)
//   GET  /v1/witness/key                     the witness's public key and its fingerprint
//   GET  /v1/witness/heads?key_fingerprint=  the receipts and the refusals for one key (numbers, digests and times)
//
// A head is { log: "calls" | "decisions", seq, digest, key, sig }: `key` is the log's own public key (Ed25519,
// base64url) and `sig` is that key's signature over WITNESS_REQUEST_TAG and the canonical JSON of
// { digest, key, log, seq }. So nobody can file a head for a key they do not hold.
// A receipt is { log, seq, digest, key_fingerprint, witnessed_at, witness, sig }: `witness` is the witness key's id
// (its RFC 7638 thumbprint), and `sig` is the witness key's signature over WITNESS_HEAD_TAG and the canonical JSON of
// the receipt without `sig`.
//
// What the witness sees and keeps: a line number, a 32-byte digest, a key and a time. It never sees a line, a
// command, a path or a prompt, and a request that carries any other member is refused, so nothing else can be handed
// to it by mistake. What it refuses, and keeps as a record: a head whose number is lower than the last one it signed
// for that key and log, or the same number with another digest. Either would be a rewrite of what it already signed.
//
// What a receipt does not show: anything about lines written after it; that the log was true before the witness saw
// it; and nothing at all unless the reader trusts this witness not to sign a false time. Receipts are append-only in
// the database (triggers refuse an update or a delete), which stops a mistake, not whoever holds the database file.
// The key is handed in as a 32-byte seed. The API takes it from the secret store (GATECHECK_WITNESS_KEY), or in dev
// and test makes it once and keeps it in the database, like its other keys. It is never printed and is in no answer.
//
// This file imports nothing of the API but its error class and its rate limiter. Its storage is a small interface
// (WitnessStore) that the API's database meets, and its key is handed to it as a seed. So it can be run by itself
// (witness-alone.ts) and read without the rest.
import { createHash } from "node:crypto";
import { canonicalize } from "@ainra/sdk";
import { ed25519 } from "@noble/curves/ed25519";
import type { Context, Hono, Next } from "hono";
import { HttpError, bad, type Json } from "./http-error.ts";
import { rateLimit } from "./ratelimit.ts";

const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
/** Strict base64url: canonical, unpadded, and re-encodes to itself. */
function fromB64u(s: unknown): Uint8Array | null {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s)) return null;
  const b = Buffer.from(s, "base64url");
  return b.toString("base64url") === s ? new Uint8Array(b) : null;
}
/** RFC 7638 thumbprint of an OKP key (RFC 8037 A.3): SHA-256 over {"crv","kty","x"} in that order, base64url. */
const okpThumbprint = (x: string) => createHash("sha256").update(JSON.stringify({ crv: "Ed25519", kty: "OKP", x })).digest("base64url");

/** What the witness needs of a database: SQLite statements, and one transaction around a head's check and its
 *  insert. The API's own database (db.ts) meets it; witness-alone.ts has one in memory. */
export interface WitnessStore {
  get<T>(q: string, ...args: (string | number | null)[]): T | undefined;
  all<T>(q: string, ...args: (string | number | null)[]): T[];
  run(q: string, ...args: (string | number | null)[]): unknown;
  tx<T>(fn: () => T): T;
}

/** The witness's two tables. The API's schema (db.ts) is made with this same text. */
export const WITNESS_SCHEMA = `-- The witness (witness.ts): heads of logs kept on other machines, as their own keys filed them. A line number, a
-- digest, a key's fingerprint and a time: never a line. Append-only: the triggers refuse an update or a delete.
CREATE TABLE IF NOT EXISTS witness_heads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_fingerprint TEXT NOT NULL,
  log TEXT NOT NULL CHECK (log IN ('calls','decisions')),
  seq INTEGER NOT NULL,
  digest TEXT NOT NULL,
  witnessed_at INTEGER NOT NULL,
  witness TEXT NOT NULL,
  sig TEXT NOT NULL,
  UNIQUE (key_fingerprint, log, seq)
);
-- A head the witness refused because it would rewrite one it had signed: kept, never signed.
CREATE TABLE IF NOT EXISTS witness_refusals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_fingerprint TEXT NOT NULL,
  log TEXT NOT NULL CHECK (log IN ('calls','decisions')),
  seq INTEGER NOT NULL,
  digest TEXT NOT NULL,
  refused_at INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('lower_seq','same_seq_other_digest')),
  last_seq INTEGER NOT NULL,
  last_digest TEXT NOT NULL,
  last_witnessed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS witness_refusals_by_key ON witness_refusals (key_fingerprint, id);
CREATE TRIGGER IF NOT EXISTS witness_heads_no_update BEFORE UPDATE ON witness_heads BEGIN SELECT RAISE(ABORT, 'witness_heads is append-only'); END;
CREATE TRIGGER IF NOT EXISTS witness_heads_no_delete BEFORE DELETE ON witness_heads BEGIN SELECT RAISE(ABORT, 'witness_heads is append-only'); END;
CREATE TRIGGER IF NOT EXISTS witness_refusals_no_update BEFORE UPDATE ON witness_refusals BEGIN SELECT RAISE(ABORT, 'witness_refusals is append-only'); END;
CREATE TRIGGER IF NOT EXISTS witness_refusals_no_delete BEFORE DELETE ON witness_refusals BEGIN SELECT RAISE(ABORT, 'witness_refusals is append-only'); END;
`;

/** The domain tags: a signature over a head request, or over a receipt, can never be taken for one over anything else. */
export const WITNESS_REQUEST_TAG = "WITNESS_HEAD_REQUEST_V1\n";
export const WITNESS_HEAD_TAG = "WITNESS_HEAD_V1\n";
export const WITNESS_LOGS = ["calls", "decisions"] as const;
export type WitnessLog = (typeof WITNESS_LOGS)[number];
/** Heads in one request: both logs, with room to spare. */
const MAX_HEADS = 4;
const MAX_LISTED = 1000;

export interface WitnessHead {
  log: WitnessLog;
  seq: number;
  digest: string;
  key: string;
  sig: string;
}
export interface WitnessReceipt {
  log: WitnessLog;
  seq: number;
  digest: string;
  key_fingerprint: string;
  witnessed_at: number;
  witness: string;
  sig: string;
}
export interface WitnessRefusal {
  log: WitnessLog;
  seq: number;
  digest: string;
  key_fingerprint: string;
  refused_at: number;
  reason: "lower_seq" | "same_seq_other_digest";
  /** The head this witness had signed last for that key and log when it refused. */
  last: { seq: number; digest: string; witnessed_at: number };
}

/** What a log's key signs to file a head. */
export function witnessRequestBytes(h: { log: string; seq: number; digest: string; key: string }): Uint8Array {
  return new TextEncoder().encode(WITNESS_REQUEST_TAG + canonicalize({ digest: h.digest, key: h.key, log: h.log, seq: h.seq }));
}
/** What the witness signs: the tag, then the receipt without its `sig`, as canonical JSON. */
export function witnessReceiptBytes(r: Omit<WitnessReceipt, "sig">): Uint8Array {
  return new TextEncoder().encode(
    WITNESS_HEAD_TAG + canonicalize({ digest: r.digest, key_fingerprint: r.key_fingerprint, log: r.log, seq: r.seq, witness: r.witness, witnessed_at: r.witnessed_at }),
  );
}

export interface WitnessSigner {
  /** The witness key's id: its fingerprint. */
  kid: string;
  /** The public key, base64url. */
  publicKey: string;
  sign(r: Omit<WitnessReceipt, "sig">): string;
}

/** A key of its own, never the approval or the evidence key: a receipt must verify for as long as the log it names. */
export function witnessSigner(seed: Uint8Array): WitnessSigner {
  if (seed.length !== 32) throw new Error("the witness key must be a 32-byte Ed25519 seed");
  const publicKey = b64u(ed25519.getPublicKey(seed));
  return { kid: okpThumbprint(publicKey), publicKey, sign: (r) => b64u(ed25519.sign(witnessReceiptBytes(r), seed)) };
}

export interface WitnessRoutesOptions {
  db: WitnessStore;
  now: () => number;
  signer: WitnessSigner;
  /** dev, public-test or live: said in the key's answer, so nobody takes a test witness for more. */
  mode: string;
  /** Limits per client address on the public lookups (the app's own limiter). */
  lookups: (c: Context, next: Next) => Promise<unknown>;
  /** Heads one key may file per hour. A hook that files both heads every 50 lines needs far fewer. */
  perKeyPerHour?: number;
  /** Heads all keys together may file per hour: keys are free to make, so this bounds how fast the table grows. */
  totalPerHour?: number;
  perClientPerMinute?: number;
  trustProxy?: boolean;
}

interface HeadRow { log: WitnessLog; seq: number; digest: string; key_fingerprint: string; witnessed_at: number; witness: string; sig: string }
const receiptOf = (r: HeadRow): WitnessReceipt => ({ log: r.log, seq: r.seq, digest: r.digest, key_fingerprint: r.key_fingerprint, witnessed_at: r.witnessed_at, witness: r.witness, sig: r.sig });

const HEAD_MEMBERS = new Set(["log", "seq", "digest", "key", "sig"]);
/** Reads one head as it was filed. Throws 400 for anything that is not exactly a head, and 403 when the signature is
 *  not the named key's. */
function parseHead(v: unknown, where: string): WitnessHead {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw bad(`${where} must be a head: { log, seq, digest, key, sig }`);
  const h = v as Record<string, unknown>;
  // Only a number, a digest, a key and a signature are taken. A line, a command or a path has no member to ride in.
  for (const k of Object.keys(h)) if (!HEAD_MEMBERS.has(k)) throw bad(`${where} carries "${k.slice(0, 40)}": the witness takes a log's name, a line number, a digest, a key and a signature, and nothing else`);
  if (!WITNESS_LOGS.includes(h.log as WitnessLog)) throw bad(`${where}.log is one of ${WITNESS_LOGS.join(", ")}`);
  if (!Number.isSafeInteger(h.seq) || (h.seq as number) < 0 || (h.seq as number) >= 1e15) throw bad(`${where}.seq must be the last signed line's number`);
  const digest = fromB64u(h.digest), key = fromB64u(h.key), sig = fromB64u(h.sig);
  if (!digest || digest.length !== 32) throw bad(`${where}.digest must be a SHA-256 digest, base64url`);
  if (!key || key.length !== 32) throw bad(`${where}.key must be the log's Ed25519 public key, base64url`);
  if (!sig || sig.length !== 64) throw bad(`${where}.sig must be that key's signature over the head, base64url`);
  const head = { log: h.log as WitnessLog, seq: h.seq as number, digest: h.digest as string, key: h.key as string, sig: h.sig as string };
  let signed = false;
  try {
    signed = ed25519.verify(sig, witnessRequestBytes(head), key);
  } catch {
    signed = false;
  }
  if (!signed) throw new HttpError(403, `${where} is not signed by the key it names: a head is filed by the holder of the log's key and by nobody else`);
  return head;
}

export function witnessRoutes(app: Hono, o: WitnessRoutesOptions) {
  const { db, signer } = o;
  const quota = o.perKeyPerHour ?? 600;
  const total = o.totalPerHour ?? 20_000;
  // Counts for the current hour only: a new hour starts a new map, so it never holds more than `total` keys.
  let hourOf = -1, all = 0, used = new Map<string, number>();
  const perClient = rateLimit({ perMinute: o.perClientPerMinute ?? 60, trustProxy: o.trustProxy ?? false, now: o.now });

  /** One head against what was already signed for its key and log. The same head again gets the receipt it already
   *  has, with its first time: nothing new is claimed, so nothing new is signed. */
  function witness(h: WitnessHead): { receipt: WitnessReceipt } | { refusal: WitnessRefusal } {
    const fp = okpThumbprint(h.key);
    return db.tx(() => {
      const same = db.get<HeadRow>("SELECT * FROM witness_heads WHERE key_fingerprint = ? AND log = ? AND seq = ?", fp, h.log, h.seq);
      if (same && same.digest === h.digest) return { receipt: receiptOf(same) };
      const last = db.get<HeadRow>("SELECT * FROM witness_heads WHERE key_fingerprint = ? AND log = ? ORDER BY seq DESC LIMIT 1", fp, h.log);
      const at = o.now();
      if (last && h.seq <= last.seq) {
        const reason = h.seq < last.seq ? "lower_seq" : "same_seq_other_digest";
        db.run(
          "INSERT INTO witness_refusals (key_fingerprint, log, seq, digest, refused_at, reason, last_seq, last_digest, last_witnessed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          fp, h.log, h.seq, h.digest, at, reason, last.seq, last.digest, last.witnessed_at,
        );
        return { refusal: { log: h.log, seq: h.seq, digest: h.digest, key_fingerprint: fp, refused_at: at, reason, last: { seq: last.seq, digest: last.digest, witnessed_at: last.witnessed_at } } };
      }
      const body = { log: h.log, seq: h.seq, digest: h.digest, key_fingerprint: fp, witnessed_at: at, witness: signer.kid };
      const receipt: WitnessReceipt = { ...body, sig: signer.sign(body) };
      db.run(
        "INSERT INTO witness_heads (key_fingerprint, log, seq, digest, witnessed_at, witness, sig) VALUES (?, ?, ?, ?, ?, ?, ?)",
        fp, receipt.log, receipt.seq, receipt.digest, receipt.witnessed_at, receipt.witness, receipt.sig,
      );
      return { receipt };
    });
  }
  const refusalWords = (r: WitnessRefusal) =>
    r.reason === "lower_seq"
      ? `refused: this witness already signed line number ${r.last.seq} of this key's ${r.log} log, and a head never goes back to ${r.seq}`
      : `refused: this witness already signed line number ${r.seq} of this key's ${r.log} log with another digest`;

  app.post("/v1/witness/heads", perClient, async (c) => {
    const text = await c.req.text();
    if (text.length > 8192) throw new HttpError(413, "a head is a line number and a digest: this body is too large to be one");
    let b: unknown;
    try {
      b = JSON.parse(text || "{}");
    } catch {
      throw bad("body must be JSON");
    }
    const many = typeof b === "object" && b !== null && !Array.isArray(b) && "heads" in b;
    let heads: WitnessHead[];
    if (many) {
      const list = (b as Json).heads;
      if (Object.keys(b as Json).length !== 1 || !Array.isArray(list) || list.length < 1 || list.length > MAX_HEADS) throw bad(`heads must be 1 to ${MAX_HEADS} heads, and the only member of the body`);
      heads = list.map((v, i) => parseHead(v, `heads[${i}]`));
    } else heads = [parseHead(b, "the body")];

    const hour = Math.floor(o.now() / 3600);
    if (hour !== hourOf) {
      hourOf = hour;
      all = 0;
      used = new Map();
    }
    const wait = (hour + 1) * 3600 - o.now();
    const asked = new Map<string, number>();
    for (const h of heads) asked.set(h.key, (asked.get(h.key) ?? 0) + 1);
    for (const [key, n] of asked) {
      if ((used.get(key) ?? 0) + n > quota) return c.json({ error: `this key filed ${quota} heads this hour; try again in ${wait} s` }, 429, { "retry-after": String(wait) });
    }
    if (all + heads.length > total) return c.json({ error: `the witness is full for this hour; try again in ${wait} s` }, 429, { "retry-after": String(wait) });
    for (const [key, n] of asked) used.set(key, (used.get(key) ?? 0) + n);
    all += heads.length;

    const results = heads.map(witness);
    const refused = results.some((r) => "refusal" in r);
    if (!many) {
      const r = results[0];
      return "receipt" in r ? c.json(r.receipt as unknown as Json) : c.json({ error: refusalWords(r.refusal), refusal: r.refusal }, 409);
    }
    return c.json(
      {
        witness: { alg: "Ed25519", public: signer.publicKey, fingerprint: signer.kid },
        results: results.map((r) => ("receipt" in r ? { receipt: r.receipt } : { error: refusalWords(r.refusal), refusal: r.refusal })),
      },
      refused ? 409 : 200,
    );
  });

  app.get("/v1/witness/key", (c) =>
    c.json(
      {
        alg: "Ed25519",
        public: signer.publicKey,
        fingerprint: signer.kid,
        signs: { tag: WITNESS_HEAD_TAG.trim(), over: "the tag, a line feed, then the receipt without its sig as canonical JSON (RFC 8785)" },
        mode: o.mode,
        notice: [
          "This witness sees and keeps a log's name, a line number, a digest, a key and a time. It never sees a line, a command, a path or a prompt.",
          "A receipt covers the log up to the line it names. Lines written after it are not covered.",
          "A receipt is worth what you trust this witness: not to sign a false time, and not to be run by the party whose log it signs.",
          ...(o.mode === "live" ? [] : ["This witness runs in test mode. Do not rely on its receipts."]),
        ],
      },
      200,
      { "cache-control": "public, max-age=300" },
    ),
  );

  app.get("/v1/witness/heads", o.lookups, (c) => {
    const fp = c.req.query("key_fingerprint") ?? "";
    const raw = fromB64u(fp);
    if (!raw || raw.length !== 32) throw bad("key_fingerprint must be the fingerprint of a log's key (43 characters, base64url)");
    const count = (table: string) => db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE key_fingerprint = ?`, fp)!.n;
    // The latest ones when there are more than fit, in the order they were signed.
    const receipts = db.all<HeadRow>("SELECT * FROM (SELECT * FROM witness_heads WHERE key_fingerprint = ? ORDER BY id DESC LIMIT ?) ORDER BY id", fp, MAX_LISTED).map(receiptOf);
    const refusals = db
      .all<{ log: WitnessLog; seq: number; digest: string; refused_at: number; reason: WitnessRefusal["reason"]; last_seq: number; last_digest: string; last_witnessed_at: number }>(
        "SELECT * FROM (SELECT * FROM witness_refusals WHERE key_fingerprint = ? ORDER BY id DESC LIMIT ?) ORDER BY id", fp, MAX_LISTED,
      )
      .map((r): WitnessRefusal => ({ log: r.log, seq: r.seq, digest: r.digest, key_fingerprint: fp, refused_at: r.refused_at, reason: r.reason, last: { seq: r.last_seq, digest: r.last_digest, witnessed_at: r.last_witnessed_at } }));
    return c.json({
      key_fingerprint: fp,
      witness: { alg: "Ed25519", public: signer.publicKey, fingerprint: signer.kid },
      receipts_total: count("witness_heads"),
      receipts,
      refusals_total: count("witness_refusals"),
      refusals,
    });
  });
}
