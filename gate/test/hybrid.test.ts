// Two signatures on what Gatecheck signs (src/hybrid.ts): AINRA's suite `ainra-hybrid-v1`, Ed25519 AND ML-DSA-65,
// both required. Held here: the names are AINRA's released ones (read from the installed @ainra/sdk
// package); the copy of ML-DSA-65 the GitHub check and the page run is the pinned library, and answers as the SDK's
// own `verifyHybrid` does; the cut-off for files signed one way is one constant; and the hook's lines pass only with
// both signatures, fail with one missing or either one broken, fail on a downgrade, and read lines signed one way
// (Ed25519) before the cut-off and refuse them after. The record for a client and the developer's statement are held
// the same way in hybrid-record.test.ts (it needs the making half). The clock is handed in every time; the machine's
// time is never changed.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createPrivateKey, randomBytes, sign as edSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as sdk from "@ainra/sdk";
import { ml_dsa65 as nobleMlDsa } from "@noble/post-quantum/ml-dsa";
import { CHECK_FILES } from "../src/change-check.ts";
import { HYBRID_SUITE, PLAIN_ED25519_ACCEPTED_UNTIL, PLAIN_ED25519_LAST_MS, SUITE_WORDS, checkEnvelope, hybridPublic, hybridSign, publicBytes, readKey, verifyHybrid, type HybridSig } from "../src/hybrid.ts";
import { lineHash, lineSigner, verifyLines } from "../src/lines.ts";
import { ml_dsa65 as copyMlDsa } from "../src/ml-dsa65.js";

// The installed SDK, wherever npm put it (gate/node_modules here, the root's in the open export).
const SDK_DIST = new URL(".", import.meta.resolve("@ainra/sdk"));
const SECRET = new Uint8Array(randomBytes(32));
const BEFORE = Date.parse("2026-12-17T12:00:00Z"), LAST = PLAIN_ED25519_LAST_MS, AFTER = PLAIN_ED25519_LAST_MS + 1;
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const flip = (s: string) => {
  const b = Buffer.from(s, "base64url");
  b[5] ^= 1;
  return b.toString("base64url");
};
const edSignPlain = (secret: Uint8Array, msg: Uint8Array) => edSign(null, msg, createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), secret]), format: "der", type: "pkcs8" })).toString("base64url");

test("the names are AINRA's released ones: SIG_ALG is ainra-hybrid-v1, the root exports it and the HybridSigner type, and the reason codes are in AINRA's frozen list", () => {
  assert.equal(sdk.SIG_ALG, HYBRID_SUITE);
  assert.equal(HYBRID_SUITE, "ainra-hybrid-v1");
  const pkg = JSON.parse(readFileSync(new URL("../package.json", SDK_DIST), "utf8"));
  assert.equal(pkg.version, "0.10.2");
  const types = readFileSync(new URL("index.d.ts", SDK_DIST), "utf8");
  assert.match(types, /\bSIG_ALG\b/);
  assert.match(types, /\bHybridSigner\b/);
  // What the root does NOT export, read from the package itself: the HybridSig type and verifyHybrid stay inside
  // dist/crypto (the package's "exports" names "." and "./conformance" only). Gatecheck mirrors verifyHybrid here.
  assert.doesNotMatch(types, /\bHybridSig\b(?!ner)/);
  assert.doesNotMatch(types, /\bverifyHybrid\b/);
  const engine = readFileSync(new URL("engine.d.ts", SDK_DIST), "utf8");
  for (const code of ["alg_downgrade", "sig_invalid"]) assert.match(engine, new RegExp(`"${code}"`), `${code} is one of AINRA's reasons`);
  // Gatecheck's signer has the shape of AINRA's HybridSigner (checked by the type checker too).
  const signer: sdk.HybridSigner = (m) => hybridSign(SECRET, m);
  assert.equal((signer(new Uint8Array([1])) as HybridSig).mldsa65.length, 3309);
});

test("the copy of ML-DSA-65 is what gate/scripts/vendor-ml-dsa.mjs writes from the pinned library, in gate/src and in the page; it imports nothing; the GitHub check carries it", () => {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/vendor-ml-dsa.mjs", import.meta.url)), "--check"], { encoding: "utf8" });
  assert.deepEqual([r.status, r.stderr], [0, ""]);
  assert.doesNotMatch(readFileSync(new URL("../src/ml-dsa65.js", import.meta.url), "utf8"), /^\s*import\b/m);
  for (const f of ["src/hybrid.ts", "src/ml-dsa65.js"]) assert.ok((CHECK_FILES as readonly string[]).includes(f), f);
});

test("the copy, the library and AINRA's own verifyHybrid agree on keys, signatures and every way of breaking them", async () => {
  // AINRA's verifyHybrid is not exported from the package root, so this test reads it from the released file itself.
  const sdkCrypto = await import(new URL("crypto.js", SDK_DIST).href);
  const seed = new Uint8Array(randomBytes(32));
  const a = copyMlDsa.keygen(seed), b = nobleMlDsa.keygen(seed);
  assert.deepEqual([b64(a.publicKey), b64(a.secretKey)], [b64(b.publicKey), b64(b.secretKey)]);
  const pk = hybridPublic(SECRET), msg = new Uint8Array(randomBytes(200)), sig = hybridSign(SECRET, msg);
  assert.equal(b64(copyMlDsa.sign(a.secretKey, msg)), b64(nobleMlDsa.sign(b.secretKey, msg)));
  const cases: [string, Uint8Array, HybridSig][] = [
    ["both good", msg, sig],
    ["another message", new Uint8Array([...msg, 1]), sig],
    ["Ed25519 broken", msg, { ...sig, ed25519: Uint8Array.from(sig.ed25519, (x, i) => (i === 3 ? x ^ 1 : x)) }],
    ["ML-DSA-65 broken", msg, { ...sig, mldsa65: Uint8Array.from(sig.mldsa65, (x, i) => (i === 100 ? x ^ 1 : x)) }],
    ["ML-DSA-65 missing", msg, { ...sig, mldsa65: new Uint8Array(0) }],
    ["Ed25519 missing", msg, { ...sig, ed25519: new Uint8Array(0) }],
    ["ML-DSA-65 one byte short", msg, { ...sig, mldsa65: sig.mldsa65.subarray(1) }],
  ];
  const answers = cases.map(([what, m, s]) => [what, verifyHybrid(pk, m, s)]);
  assert.deepEqual(answers, [["both good", null], ["another message", "sig_invalid"], ["Ed25519 broken", "sig_invalid"], ["ML-DSA-65 broken", "sig_invalid"], ["ML-DSA-65 missing", "alg_downgrade"], ["Ed25519 missing", "alg_downgrade"], ["ML-DSA-65 one byte short", "alg_downgrade"]]);
  assert.deepEqual(cases.map(([what, m, s]) => [what, sdkCrypto.verifyHybrid(pk, m, s)]), answers, "AINRA's verifyHybrid says the same");
  assert.equal(nobleMlDsa.verify(pk.mldsa65, msg, sig.mldsa65), true, "the library itself checks Gatecheck's ML-DSA-65 signature");
});

test("the cut-off is one constant, a day: a file signed one way is read through its last millisecond and refused the next", () => {
  assert.equal(PLAIN_ED25519_ACCEPTED_UNTIL, "2027-03-31");
  assert.equal(new Date(LAST).toISOString(), "2027-03-31T23:59:59.999Z");
  const key = readKey({ alg: "Ed25519", public: b64(publicBytes(SECRET)) })!;
  const msg = new Uint8Array([7, 7, 7]), sig = { alg: "EdDSA", sig: edSignPlain(SECRET, msg) };
  assert.deepEqual([checkEnvelope(key, sig, msg, BEFORE).ok, checkEnvelope(key, sig, msg, LAST).ok], [true, true]);
  const after = checkEnvelope(key, sig, msg, AFTER);
  assert.deepEqual([after.ok, !after.ok && after.reason, after.words], [false, "alg_downgrade", SUITE_WORDS.plainAfter]);
});

test("the hook's lines: signed two ways they check; ML-DSA-65 taken off is a downgrade; either signature broken breaks the chain; a line signed one way after one signed two ways is a downgrade; old lines read before the cut-off and break after", () => {
  const sign = lineSigner(SECRET), pk = hybridPublic(SECRET);
  const body = (i: number) => JSON.stringify({ at: `2026-12-17T10:0${i}:00.000Z`, n: i });
  const chain = (make: (i: number, prev: string) => string, n = 3) => {
    let prev = "";
    return Array.from({ length: n }, (_v, i) => {
      const l = make(i, prev);
      prev = lineHash(l);
      return l;
    });
  };
  const two = chain((i, prev) => sign("calls", body(i), i, prev));
  assert.match(two[0], /,"alg":"ainra-hybrid-v1","sig":"[A-Za-z0-9_-]{86}","sig_mldsa65":"[A-Za-z0-9_-]{4412}"\}$/);
  const read = (rows: string[], now = BEFORE, key: Parameters<typeof verifyLines>[2] = pk) => verifyLines(rows.join("\n") + "\n", "calls", key, now);
  assert.deepEqual([read(two).verified, read(two).break], [3, null]);
  assert.deepEqual([read(two, AFTER).verified, read(two, AFTER).break], [3, null], "lines signed two ways are not touched by the cut-off");
  assert.equal(read(two, BEFORE, pk.ed25519).break?.problem, "changed", "with the Ed25519 key alone, a line signed two ways does not check");
  const at1 = (change: (l: string) => string) => read([two[0], change(two[1]), two[2]]).break;
  assert.deepEqual(at1((l) => l.replace(/,"sig_mldsa65":"[^"]+"/, "")), { line: 2, seq: 1, problem: "alg_downgrade" });
  assert.deepEqual(at1((l) => l.replace(/"sig":"([^"]+)"/, (_m, s) => `"sig":"${flip(s)}"`)), { line: 2, seq: 1, problem: "changed" });
  assert.deepEqual(at1((l) => l.replace(/"sig_mldsa65":"([^"]+)"/, (_m, s) => `"sig_mldsa65":"${flip(s)}"`)), { line: 2, seq: 1, problem: "changed" });
  assert.deepEqual(at1((l) => l.replace(/"sig_mldsa65":"([^"]+)"/, (_m, s) => `"sig_mldsa65":"${s.slice(4)}"`)), { line: 2, seq: 1, problem: "alg_downgrade" }, "ML-DSA-65 signature cut short");
  assert.deepEqual(at1((l) => l.replace(/,"alg":"ainra-hybrid-v1"/, "").replace(/,"sig_mldsa65":"[^"]+"/, "")), { line: 2, seq: 1, problem: "alg_downgrade" }, "the suite's name and ML-DSA-65 taken off: a line that reads as signed one way, after one signed two ways");
  assert.deepEqual(read([two[0].replace(/,"alg":"ainra-hybrid-v1"/, "").replace(/,"sig_mldsa65":"[^"]+"/, ""), ...two.slice(1)]).break, { line: 1, seq: 0, problem: "changed" }, "the same on the first line: it reads as signed one way, and its Ed25519 signature was over the suite's name");

  // Lines signed one way, as the hook wrote them before 17 Dec 2026.
  const one = chain((i, prev) => {
    const open = `${body(i).slice(0, -1)},"seq":${i},"prev":"${prev}"`;
    return `${open},"sig":"${edSignPlain(SECRET, Buffer.from(`HOOK_LINE_V1\ncalls\n${open}}`, "utf8"))}"}`;
  });
  assert.deepEqual([read(one, BEFORE).verified, read(one, BEFORE).break], [3, null]);
  assert.deepEqual([read(one, LAST).verified, read(one, LAST).break], [3, null]);
  assert.deepEqual(read(one, AFTER).break, { line: 1, seq: 0, problem: "alg_downgrade" });
  // Old lines, then the hook signs two ways (it carries on the chain): fine. A one-way line after a two-way line: no.
  const mixed = [one[0], sign("calls", body(1), 1, lineHash(one[0]))];
  assert.deepEqual([read(mixed).verified, read(mixed).break], [2, null]);
  const open = `${body(2).slice(0, -1)},"seq":2,"prev":"${lineHash(mixed[1])}"`;
  const back = `${open},"sig":"${edSignPlain(SECRET, Buffer.from(`HOOK_LINE_V1\ncalls\n${open}}`, "utf8"))}"}`;
  assert.deepEqual(read([...mixed, back]).break, { line: 3, seq: 2, problem: "alg_downgrade" });
});
