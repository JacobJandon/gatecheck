// Two signatures on everything Gatecheck signs: the suite `ainra-hybrid-v1` of AINRA's SDK (`SIG_ALG` in
// @ainra/sdk), Ed25519 AND ML-DSA-65 (FIPS 204) over the same bytes, both required.
//
// WHAT IS SIGNED THIS WAY. The record for a client (client-report.ts, checked by record-check.ts and web/verify.html),
// the developer's statement for the GitHub check (change-statement.ts, checked by change-check.ts), and each line the
// hook writes (lines.ts). What AINRA's own formats carry inside a record (the decision chain and its head, AINRA
// D-079 and D-081) stays as AINRA's SDK signs it, Ed25519 alone: those formats are AINRA's. The witness's receipts and the public log's entries are signed by others, in their own ways.
//
// THE CHECK, in AINRA's order (the SDK's `verifyHybrid`, which mirrors ainra-core): (1) both signatures there, each
// at its exact length, or `alg_downgrade`; (2) the keys at their exact lengths, or `sig_invalid`; (3) Ed25519;
// (4) ML-DSA-65. Any failure after (1) is `sig_invalid`. The two reason codes are AINRA's (its frozen `Reason`
// list); every other word in this file is Gatecheck's own.
// A file signed the older way, Ed25519 alone, is read until PLAIN_ED25519_ACCEPTED_UNTIL has passed by the
// reader's clock, and refused after (`alg_downgrade`, failing closed). A file whose key names the suite but whose
// signature does not, or the other way round, is refused at once (`alg_downgrade`).
//
// WHERE THE SECOND KEY COMES FROM. The developer's key file holds one 32-byte secret (lines.ts). Its Ed25519 key is
// that secret, as before. The ML-DSA-65 key is made from SHA-256 of a tag of its own and the same secret (FIPS 204
// key generation from a 32-byte seed). So a key file made before this change signs both ways with no step by the
// developer. What follows from that: whoever holds the file holds both keys (as before, for one); and a break of
// Ed25519 alone gives the Ed25519 private scalar, not the file's secret, so it does not give the ML-DSA-65 key.
//
// WHAT THIS DOES NOT DO. It does not make any file safe against every attack, now or later: it is two signatures,
// each as strong as its algorithm and as the secret kept on the developer's machine. ML-DSA-65 here is
// @noble/post-quantum 0.2.1, the library the AINRA SDK checks it with, copied into ml-dsa65.js by
// scripts/vendor-ml-dsa.mjs so that the GitHub check and the page can run it with no package installed. It is pure
// JavaScript and was not written for constant time; it is not a FIPS-validated module.
// Node's own modules and ml-dsa65.js only: the GitHub check is copied into a client's repository and run there with
// no package installed (change-check.ts, CHECK_FILES).
import { createHash, createPrivateKey, createPublicKey, sign as edSign, verify as edVerify } from "node:crypto";
import { ml_dsa65 } from "./ml-dsa65.js";

/** The suite's name, exactly as AINRA's SDK writes it (`SIG_ALG`; a test holds the two equal). */
export const HYBRID_SUITE = "ainra-hybrid-v1";
/** The older way: one signature, Ed25519. As a key's `alg` it is "Ed25519", as a signature's "EdDSA". */
export const PLAIN_KEY_ALG = "Ed25519";
export const PLAIN_SIG_ALG = "EdDSA";
/** THE CUT-OFF. A file signed one way (Ed25519 alone) is read through the end of this day, UTC, by the reader's
 *  clock, and refused from the next day on. The date was decided on 17 Dec 2026. */
export const PLAIN_ED25519_ACCEPTED_UNTIL = "2027-03-31";
/** The cut-off as a moment: the last millisecond a file signed one way is still read. */
export const PLAIN_ED25519_LAST_MS = Date.parse(`${PLAIN_ED25519_ACCEPTED_UNTIL}T23:59:59.999Z`);
/** The cut-off as the page and the commands write it. */
export const CUTOFF_WORDS = "31 Mar 2027";

/** AINRA's two reason codes for a signature (the SDK's `HybridResult`). */
export type SuiteReason = "alg_downgrade" | "sig_invalid";
export const ED25519_PK = 32, ED25519_SIG = 64, MLDSA65_PK = 1952, MLDSA65_SIG = 3309;

export interface HybridPublic {
  ed25519: Uint8Array;
  mldsa65: Uint8Array;
}
export interface HybridSig {
  ed25519: Uint8Array;
  mldsa65: Uint8Array;
}
/** A hybrid key as a file names it. */
export interface HybridKeyJson {
  alg: typeof HYBRID_SUITE;
  ed25519: string;
  mldsa65: string;
}
export interface HybridSigJson {
  alg: typeof HYBRID_SUITE;
  ed25519: string;
  mldsa65: string;
}
export interface PlainKeyJson {
  alg: typeof PLAIN_KEY_ALG;
  public: string;
}
export interface PlainSigJson {
  alg: typeof PLAIN_SIG_ALG;
  sig: string;
}

/** The words Gatecheck shows for each suite. Gatecheck's own words, not AINRA's. */
export const SUITE_WORDS = {
  hybrid: "Signed two ways: Ed25519 and ML-DSA-65. Both checked.",
  plain: `Signed one way (Ed25519), accepted for older files until ${CUTOFF_WORDS}.`,
  plainAfter: `Signed one way (Ed25519). Files signed one way were accepted until ${CUTOFF_WORDS}; this one is refused.`,
  downgrade: "It names the two-way suite (Ed25519 and ML-DSA-65) but does not carry both signatures, or its key and its signature name different suites. It is refused.",
} as const;

const PKCS8_ED25519 = Buffer.from("302e020100300506032b657004220420", "hex");
const SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex");
/** A raw Ed25519 secret (32 bytes) and a raw public key (32 bytes), as Node's own key objects. */
export const privateKey = (secret: Uint8Array) => createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, secret]), format: "der", type: "pkcs8" });
export const publicKeyOf = (publicKey: Uint8Array) => createPublicKey({ key: Buffer.concat([SPKI_ED25519, publicKey]), format: "der", type: "spki" });
/** The Ed25519 public half of a raw secret, as 32 bytes. */
export const publicBytes = (secret: Uint8Array): Uint8Array => new Uint8Array(createPublicKey(privateKey(secret)).export({ format: "der", type: "spki" }).subarray(-32));

/** The tag the ML-DSA-65 seed is made with, so that it is never the Ed25519 secret itself. */
const MLDSA_SEED_TAG = "GATECHECK_MLDSA65_SEED_V1\n";
interface Pair { secret: string; edPrivate: ReturnType<typeof privateKey>; pub: HybridPublic; mldsaSecret: Uint8Array }
let lastPair: Pair | null = null; // one key per process is the rule; making the ML-DSA-65 key is the slow part
function pairOf(secret: Uint8Array): Pair {
  if (secret.length !== 32) throw new Error("a signing secret is 32 bytes");
  const id = Buffer.from(secret).toString("base64url");
  if (lastPair?.secret === id) return lastPair;
  const seed = createHash("sha256").update(MLDSA_SEED_TAG).update(secret).digest();
  const mldsa = ml_dsa65.keygen(new Uint8Array(seed));
  lastPair = { secret: id, edPrivate: privateKey(secret), pub: { ed25519: publicBytes(secret), mldsa65: mldsa.publicKey }, mldsaSecret: mldsa.secretKey };
  return lastPair;
}
/** Both public keys of a secret. */
export const hybridPublic = (secret: Uint8Array): HybridPublic => pairOf(secret).pub;
/** Both signatures over `msg`. Ed25519 by Node; ML-DSA-65 in its deterministic form (FIPS 204, empty context). */
export function hybridSign(secret: Uint8Array, msg: Uint8Array): HybridSig {
  const p = pairOf(secret);
  return { ed25519: new Uint8Array(edSign(null, msg, p.edPrivate)), mldsa65: ml_dsa65.sign(p.mldsaSecret, msg) };
}

/** The Ed25519 keys that nobody has to hold to sign with: the points of small order, in every spelling, with the sign
 *  bit off. With such a key one signature can check for many texts, and some versions of Node and some browsers
 *  accept it. A file under one is refused by every reader here. */
const SMALL_ORDER = new Set(["00".repeat(32), "01" + "00".repeat(31), "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05", "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a", ...["ec", "ed", "ee"].map((b) => b + "ff".repeat(30) + "7f")]);
export const smallOrder = (pk: Uint8Array): boolean => pk.length === 32 && SMALL_ORDER.has(Buffer.concat([pk.subarray(0, 31), Buffer.of(pk[31] & 127)]).toString("hex"));

/** Both signatures or neither, in AINRA's order. null when both check. */
export function verifyHybrid(pk: HybridPublic, msg: Uint8Array, sig: HybridSig): SuiteReason | null {
  if (sig.ed25519.length !== ED25519_SIG || sig.mldsa65.length !== MLDSA65_SIG) return "alg_downgrade";
  if (pk.ed25519.length !== ED25519_PK || pk.mldsa65.length !== MLDSA65_PK || smallOrder(pk.ed25519)) return "sig_invalid";
  try {
    if (!edVerify(null, msg, publicKeyOf(pk.ed25519), sig.ed25519)) return "sig_invalid";
  } catch {
    return "sig_invalid";
  }
  try {
    if (!ml_dsa65.verify(pk.mldsa65, msg, sig.mldsa65)) return "sig_invalid";
  } catch {
    return "sig_invalid";
  }
  return null;
}
/** One Ed25519 signature. False on any error. */
export function verifyPlain(pk: Uint8Array, msg: Uint8Array, sig: Uint8Array): boolean {
  if (pk.length !== ED25519_PK || sig.length !== ED25519_SIG || smallOrder(pk)) return false;
  try {
    return edVerify(null, msg, publicKeyOf(pk), sig);
  } catch {
    return false;
  }
}
/** Is a file signed one way still read at `nowMs`? */
export const plainAccepted = (nowMs: number): boolean => nowMs <= PLAIN_ED25519_LAST_MS;

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64url");
/** Strict base64url: only the one spelling of each value, and, when `bytes` is given, exactly that many bytes. */
export function strictB64u(s: unknown, bytes?: number): Uint8Array | null {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s)) return null;
  const b = Buffer.from(s, "base64url");
  if (b.toString("base64url") !== s) return null;
  return bytes === undefined || b.length === bytes ? new Uint8Array(b) : null;
}

/** The fingerprint of a two-way key: the SHA-256, in base64url (43 characters), of the canonical JSON of both public
 *  keys and the suite's name. It covers both keys: a client who holds it accepts nothing signed with another
 *  ML-DSA-65 key, even with the same Ed25519 key. A one-way key keeps its RFC 7638 thumbprint (change-check.ts). */
export const hybridFingerprint = (pk: HybridPublic): string => createHash("sha256").update(`{"ed25519":"${b64(pk.ed25519)}","mldsa65":"${b64(pk.mldsa65)}","suite":"${HYBRID_SUITE}"}`, "utf8").digest("base64url");
/** The RFC 7638 thumbprint of an Ed25519 key: the fingerprint of a key that signs one way. */
export const ed25519Fingerprint = (publicKey: Uint8Array): string => createHash("sha256").update(`{"crv":"Ed25519","kty":"OKP","x":"${b64(publicKey)}"}`, "utf8").digest("base64url");

/** Both signatures over `msg`, as a file carries them. */
export function hybridSigJson(secret: Uint8Array, msg: Uint8Array): HybridSigJson {
  const sig = hybridSign(secret, msg);
  return { alg: HYBRID_SUITE, ed25519: b64(sig.ed25519), mldsa65: b64(sig.mldsa65) };
}
/** The key a file signed both ways carries, for a public key already known. */
export const hybridKeyJson = (pub: HybridPublic): HybridKeyJson => ({ alg: HYBRID_SUITE, ed25519: b64(pub.ed25519), mldsa65: b64(pub.mldsa65) });

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const only = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every((k) => keys.includes(k));

/** A key as a file names it, read: the suite, the Ed25519 key, the ML-DSA-65 key (two-way only) and the fingerprint
 *  a client is given. null when it is neither form, or a key is not at its exact length. */
export type ReadKey = { suite: "hybrid"; ed25519: Uint8Array; mldsa65: Uint8Array; fingerprint: string } | { suite: "plain"; ed25519: Uint8Array; mldsa65: null; fingerprint: string };
export function readKey(v: unknown): ReadKey | null {
  if (!isObject(v)) return null;
  if (v.alg === HYBRID_SUITE && only(v, ["alg", "ed25519", "mldsa65"])) {
    const ed = strictB64u(v.ed25519, ED25519_PK), ml = strictB64u(v.mldsa65, MLDSA65_PK);
    return ed && ml ? { suite: "hybrid", ed25519: ed, mldsa65: ml, fingerprint: hybridFingerprint({ ed25519: ed, mldsa65: ml }) } : null;
  }
  if (v.alg === PLAIN_KEY_ALG && only(v, ["alg", "public"])) {
    const ed = strictB64u(v.public, ED25519_PK);
    return ed ? { suite: "plain", ed25519: ed, mldsa65: null, fingerprint: ed25519Fingerprint(ed) } : null;
  }
  return null;
}

/** What a reader found of a file's signature. `ok`: it checks, under a suite that is read at `nowMs`. Otherwise
 *  `reason` is AINRA's code, and `words` say it in Gatecheck's own plain words. */
export type EnvelopeCheck =
  | { ok: true; suite: "hybrid" | "plain"; key: ReadKey; words: string }
  | { ok: false; suite: "hybrid" | "plain"; key: ReadKey; reason: SuiteReason; words: string };
/** Checks a file's signature over `msg`. The key is read first (`readKey`); a file whose key does not read is not a
 *  file of this kind, and the caller says so before it asks this. */
export function checkEnvelope(key: ReadKey, signature: unknown, msg: Uint8Array, nowMs: number): EnvelopeCheck {
  const s = isObject(signature) ? signature : {};
  if (key.suite === "hybrid") {
    // The key names the suite: anything but both signatures, at their lengths, is a downgrade.
    if (s.alg !== HYBRID_SUITE) return { ok: false, suite: "hybrid", key, reason: "alg_downgrade", words: SUITE_WORDS.downgrade };
    const ed = strictB64u(s.ed25519), ml = strictB64u(s.mldsa65);
    const r = verifyHybrid({ ed25519: key.ed25519, mldsa65: key.mldsa65 }, msg, { ed25519: ed ?? new Uint8Array(0), mldsa65: ml ?? new Uint8Array(0) });
    if (r === "alg_downgrade") return { ok: false, suite: "hybrid", key, reason: r, words: SUITE_WORDS.downgrade };
    if (r === "sig_invalid") return { ok: false, suite: "hybrid", key, reason: r, words: "It does not match its signatures: at least one of the two does not check." };
    return { ok: true, suite: "hybrid", key, words: SUITE_WORDS.hybrid };
  }
  // A key that signs one way with a signature that names the suite: the two do not agree. Refused.
  if (s.alg !== PLAIN_SIG_ALG) return { ok: false, suite: "plain", key, reason: "alg_downgrade", words: SUITE_WORDS.downgrade };
  if (!plainAccepted(nowMs)) return { ok: false, suite: "plain", key, reason: "alg_downgrade", words: SUITE_WORDS.plainAfter };
  const sig = strictB64u(s.sig, ED25519_SIG);
  if (sig === null || !verifyPlain(key.ed25519, msg, sig)) return { ok: false, suite: "plain", key, reason: "sig_invalid", words: "It does not match its signature." };
  return { ok: true, suite: "plain", key, words: SUITE_WORDS.plain };
}
