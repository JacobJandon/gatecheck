// Lines signed as they are written. The hook (scripts/agent-hook.ts) writes one line for each call and one for each
// decision; each of those lines ends with members of its own:
//   "seq"          how many signed lines come before it in the file (the first is 0);
//   "prev"         the SHA-256 of the line before it in the file, as text, in base64url ("" when it is the file's first line);
//   "alg"          "ainra-hybrid-v1": the line is signed two ways (hybrid.ts);
//   "sig"          an Ed25519 signature, and
//   "sig_mldsa65"  an ML-DSA-65 signature, both over HOOK_LINE_TAG, the log's name, a line feed, and the line exactly
//                  as written without its "sig" and "sig_mldsa65" members ("alg" is signed with the rest).
// Lines written before 17 December 2026 end with "seq", "prev" and "sig" only: Ed25519 alone. They are read until
// PLAIN_ED25519_ACCEPTED_UNTIL (hybrid.ts) by the reader's clock, and refused after it. In a file, a line signed one
// way after a line signed two ways is refused at once (`alg_downgrade`): the hook never writes one.
// A line signed two ways is about 4.5 kB longer than one signed one way (an ML-DSA-65 signature is 3,309 bytes), and
// making both costs the hook about 25 ms more on each call on the machine it was measured on (17 Dec 2026).
// The signature is over the bytes written, not over a canonical form: a call's arguments can hold a fraction or a
// key that is not ASCII, which the canonical JSON refuses, and every line has to be signed. So a signed line whose
// spacing or key order was changed no longer matches, even when it still means the same.
//
// What this shows: without the key, nobody can change a signed line, take one out of the middle, put one in, or
// move one, without the chain breaking at that place. What it does not show, and the report and the page say so:
//   - Whoever holds the key (it is a file on the developer's machine) can rewrite every line from the first and sign
//     them again.
//   - Lines taken off the END leave a shorter chain that still checks. It can be seen only by someone who was given
//     the head (the last line's number and digest) earlier. Nothing is logged outside the machine, unless the hook
//     is told to file the heads with a witness (witness.ts), and then only up to the last head the witness signed.
// Node's own modules and hybrid.ts only: the hook is a new process for every call and this is on its path.
import { createHash, randomBytes } from "node:crypto";
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { HYBRID_SUITE, hybridPublic, hybridSign, plainAccepted, verifyHybrid, verifyPlain, type HybridPublic } from "./hybrid.ts";
export { privateKey, publicBytes, publicKeyOf } from "./hybrid.ts";

/** The domain tag: a signature over a log line can never be taken for a signature over anything else. */
export const HOOK_LINE_TAG = "HOOK_LINE_V1\n";
export const CLIENT_REPORT_KEY_V = "client-report-key-1";
/** Which of the hook's two files a line belongs to. It is signed with the line, so a line cannot change files. */
export type LineLog = "calls" | "decisions";

/** How a line signed two ways ends, exactly, and how a line signed one way (before 17 Dec 2026) ends. Anything else
 *  is not a line the hook signed. */
const HYBRID_END = /,"seq":(0|[1-9][0-9]{0,14}),"prev":"([A-Za-z0-9_-]{43}|)","alg":"ainra-hybrid-v1","sig":"([A-Za-z0-9_-]{86})","sig_mldsa65":"([A-Za-z0-9_-]{4412})"\}$/;
const SIGNED_END = /,"seq":(0|[1-9][0-9]{0,14}),"prev":"([A-Za-z0-9_-]{43}|)","sig":"([A-Za-z0-9_-]{86})"\}$/;
/** The end of a signed line is never longer than this many bytes after its body: what a reader of the file's tail
 *  reads to find the last line's number (hook.ts, witness.ts). */
export const SIGNED_END_MAX = 8192;

/** A line's digest: what the next line's "prev" holds. */
export const lineHash = (line: string | Uint8Array): string => createHash("sha256").update(line).digest("base64url");

/** What is signed: the tag, the log's name, a line feed, then the line as written without its signatures. */
export function lineSigningBytes(log: LineLog, unsigned: string): Uint8Array {
  return Buffer.from(`${HOOK_LINE_TAG}${log}\n${unsigned}`, "utf8");
}

/** Signs lines with one key, two ways (hybrid.ts). Made once for a process: making the keys is the slow part. */
export function lineSigner(secret: Uint8Array): (log: LineLog, body: string, seq: number, prev: string) => string {
  hybridPublic(secret);
  return (log, body, seq, prev) => {
    if (body.length < 3 || !body.startsWith("{") || !body.endsWith("}") || body.includes("\n")) throw new Error("a log line is one JSON object on one line");
    const open = `${body.slice(0, -1)},"seq":${seq},"prev":"${prev}","alg":"${HYBRID_SUITE}"`;
    const sig = hybridSign(secret, lineSigningBytes(log, open + "}"));
    return `${open},"sig":"${Buffer.from(sig.ed25519).toString("base64url")}","sig_mldsa65":"${Buffer.from(sig.mldsa65).toString("base64url")}"}`;
  };
}

/** The number a signed line carries, or null when the text does not end the way a signed line does. */
export function signedSeq(line: string): number | null {
  const m = HYBRID_END.exec(line) ?? SIGNED_END.exec(line);
  return m ? Number(m[1]) : null;
}

/** How many lines of a log are signed one way (Ed25519 alone), as lines were before 17 Dec 2026. After the cut-off
 *  (PLAIN_ED25519_ACCEPTED_UNTIL) a log that begins with one no longer checks. */
export const signedOneWay = (text: string): number => text.split("\n").filter((l) => !HYBRID_END.test(l) && SIGNED_END.test(l)).length;

/** The last line of a file that is not blank, as bytes, and whether the file ends without a line feed (a write that
 *  was cut short). Reads from the end, so a long log costs no more than its last line. */
export function lastLine(path: string): { line: Buffer; open: boolean } | null {
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch {
    return null;
  }
  try {
    const size = fstatSync(fd).size;
    for (let want = 65_536; ; want *= 8) {
      const n = Math.min(size, want), buf = Buffer.alloc(n);
      readSync(fd, buf, 0, n, size - n);
      let end = n;
      for (;;) {
        while (end > 0 && buf[end - 1] === 10) end--;
        if (end === 0) break;
        const start = buf.lastIndexOf(10, end - 1) + 1;
        if (start === 0 && n < size) break; // the line starts before what was read: read more
        const line = buf.subarray(start, end);
        if (line.toString("utf8").trim()) return { line, open: size > 0 && buf[n - 1] !== 10 };
        end = start;
      }
      if (n === size) return null;
    }
  } finally {
    closeSync(fd);
  }
}

/** What a reader found in one file of lines. */
export interface LineChain {
  /** Lines in the file (blank ones aside). */
  lines: number;
  /** Lines that carry "seq", "prev" and "sig" (and, signed two ways, "alg" and "sig_mldsa65"). */
  signed: number;
  /** Signed lines, counted from the first, that check out. Counting stops at the first break. */
  verified: number;
  /** Lines with no signature: written before the hook signed its lines, or by something else. */
  unsigned: number;
  /** Of the unsigned: lines that come after a signed one. The hook signs every line it writes once it has a key. */
  unsigned_after_signed: number;
  /** The first place the chain does not hold, or null. `line` is the line's number in the file (the first is 1);
   *  `seq` is the number a signed line at that place should carry, so `seq` signed lines before it checked out.
   *  changed: the line is not what was signed (or was signed by another key). missing_or_moved: the line before it
   *  is not the one it was written after. misnumbered: its number is not the next one. alg_downgrade (AINRA's
   *  reason code): it names the two-way suite and does not carry both signatures, or it is signed one way after a
   *  line signed two ways, or it is signed one way and the reader's clock is past PLAIN_ED25519_ACCEPTED_UNTIL. */
  break: { line: number; seq: number; problem: "changed" | "missing_or_moved" | "misnumbered" | "alg_downgrade" } | null;
  /** The last signed line's number and digest, when there is one and the chain holds. This is what a client keeps to
   *  see later that lines were taken off the end. */
  head: { seq: number; hash: string } | null;
}

/** Reads a file of lines as a chain and checks it against the key: both public keys (hybrid.ts), or the Ed25519 key
 *  alone (32 bytes) for a key that signed one way, which no line signed two ways checks against. `nowMs` is the
 *  reader's clock, for the cut-off of lines signed one way. A break is found, never repaired: nothing after the
 *  first break counts as verified. */
export function verifyLines(text: string, log: LineLog, key: HybridPublic | Uint8Array, nowMs: number = Date.now()): LineChain {
  const pk: { ed25519: Uint8Array; mldsa65: Uint8Array | null } = key instanceof Uint8Array ? { ed25519: key, mldsa65: null } : key;
  const r: LineChain = { lines: 0, signed: 0, verified: 0, unsigned: 0, unsigned_after_signed: 0, break: null, head: null };
  let before: string | null = null; // the line before this one in the file, signed or not
  let twoWays = false; // a line signed two ways came before this one
  let n = 0;
  for (const raw of text.split("\n")) {
    n++;
    if (!raw.trim()) continue;
    r.lines++;
    const h = HYBRID_END.exec(raw), m = h ? null : SIGNED_END.exec(raw);
    if (!h && !m) {
      // No signed ending. A line that still carries a "sig" was signed once and is not as written. A line with its
      // "sig" taken off reads as unsigned, and the line after it then does not follow. A line that names the
      // two-way suite and lacks one of its two signatures, or carries one of the wrong length, is a downgrade, as
      // AINRA's verifyHybrid reads one; any other edit of it (a space, a line end) is a change.
      let chained = false, names = false;
      try {
        const v = JSON.parse(raw);
        chained = typeof v === "object" && v !== null && !Array.isArray(v) && (typeof v.sig === "string" || typeof v.sig_mldsa65 === "string");
        names = chained && v.alg === HYBRID_SUITE && !(typeof v.sig === "string" && v.sig.length === 86 && typeof v.sig_mldsa65 === "string" && v.sig_mldsa65.length === 4412);
      } catch {
        chained = false;
      }
      if (chained) {
        r.signed++;
        r.break ??= { line: n, seq: r.verified, problem: names ? "alg_downgrade" : "changed" };
      } else {
        r.unsigned++;
        if (r.signed) r.unsigned_after_signed++;
      }
      before = raw;
      continue;
    }
    r.signed++;
    const [index, seq, prev] = h ? [h.index, h[1], h[2]] : [m!.index, m![1], m![2]];
    if (!r.break) {
      let problem: "changed" | "alg_downgrade" | null = null;
      if (h) {
        const unsigned = raw.slice(0, index) + `,"seq":${seq},"prev":"${prev}","alg":"${HYBRID_SUITE}"}`;
        problem = pk.mldsa65 === null || verifyHybrid({ ed25519: pk.ed25519, mldsa65: pk.mldsa65 }, lineSigningBytes(log, unsigned), { ed25519: Buffer.from(h[3], "base64url"), mldsa65: Buffer.from(h[4], "base64url") }) !== null ? "changed" : null;
      } else if (twoWays || !plainAccepted(nowMs)) problem = "alg_downgrade";
      else {
        const unsigned = raw.slice(0, index) + `,"seq":${seq},"prev":"${prev}"}`;
        problem = verifyPlain(pk.ed25519, lineSigningBytes(log, unsigned), Buffer.from(m![3], "base64url")) ? null : "changed";
      }
      if (problem) r.break = { line: n, seq: r.verified, problem };
      else if (prev !== (before === null ? "" : lineHash(before))) r.break = { line: n, seq: r.verified, problem: "missing_or_moved" };
      else if (Number(seq) !== r.verified) r.break = { line: n, seq: r.verified, problem: "misnumbered" };
      else {
        r.verified++;
        r.head = { seq: Number(seq), hash: lineHash(raw) };
      }
    }
    if (h) twoWays = true;
    before = raw;
  }
  if (r.break) r.head = null;
  return r;
}

const fromB64u = (s: string): Uint8Array | null => {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  const b = Buffer.from(s, "base64url");
  return b.toString("base64url") === s ? b : null; // only the one spelling of each value
};

/** The developer's key: read from `path`, or made there (for its owner only) when there is none. It signs each line
 *  the hook writes and each report. It is never printed and never leaves this machine; its public half is in every
 *  report. */
export function loadOrCreateReportKey(path: string): { secret: Uint8Array; created: boolean } {
  let created = false;
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    try {
      writeFileSync(path, JSON.stringify({ v: CLIENT_REPORT_KEY_V, alg: "Ed25519", secret: randomBytes(32).toString("base64url") }) + "\n", { mode: 0o600, flag: "wx" });
      created = true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; // another process made it in the same instant: read that one
    }
  }
  let secret: Uint8Array | null = null;
  try {
    const k = JSON.parse(readFileSync(path, "utf8"));
    if (k?.v === CLIENT_REPORT_KEY_V && k.alg === "Ed25519" && typeof k.secret === "string") secret = fromB64u(k.secret);
  } catch {
    secret = null;
  }
  if (!secret || secret.length !== 32) throw new Error(`${path} is not a report key. Move it away to have a new one made, or name another with --key.`);
  return { secret, created };
}
