// A hash of the log's head in a public log (src/public-log.ts, scripts/file-head-public.ts): that it is switched
// off, what is sent when a person switches it on, what is kept, what a record's reader makes of a receipt, and what
// fails.
// Every log these tests file in is the FAKE one in fake-public-log.ts: it listens on 127.0.0.1 with its own test
// key. Nothing here sends anything to Sigstore's Rekor or to any other real log, and no test shows that a real log
// takes these requests. Two fixtures are real, and only read: an entry of Sigstore's STAGING log from Sigstore's own
// conformance tests, and the example the log's client documentation prints (fixtures/public-log/, each with its
// source).
// SINCE 15 DECEMBER 2026 the tests of this file that make a record are in the file of the same name ending
// -record.test.ts, word for word. They need the half that makes a record, which is not in the open set. What the
// words above say of a made record is held there, and here only what needs no record made.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ed25519, ed25519ph } from "@noble/curves/ed25519";
import { clientReportSigningBytes, type ClientReportFile } from "../src/record-check.ts";
import { appendSignedLines } from "../src/hook.ts";
import { lineHash, lineSigner, loadOrCreateReportKey, type LineLog } from "../src/lines.ts";
import { PINNED_PUBLIC_LOGS, checkpointSigner, filePublicLogNow, logKeyId, publicLogRequest, publicLogStatement, readCheckpoint, readEntry, readReceipt } from "../src/public-log.ts";
import { keyFingerprint } from "../src/witness.ts";
import { FAKE_LOG_NAME, fakeVerifyEd25519ph, startFakePublicLog, type FakePublicLog } from "./fake-public-log.ts";
import { hybridSigJson } from "../src/hybrid.ts";

const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const at = (i: number) => new Date(Date.UTC(2026, 11, 12, 9, 0, i)).toISOString();
const callBody = (i: number, command = `echo SECRET-COMMAND-${i}`) => JSON.stringify({ at: at(i), caller: "coding agent (main session)", request: { jsonrpc: "2.0", method: "tools/call", params: { name: "Bash", arguments: { command } } } });
const decisionBody = (i: number) => JSON.stringify({ line: 0, at: at(i), tool: "Bash (deletes files)", agent: "caller:coding agent (main session)", passport: "none", decision: "review", summary: "To a person." });

/** A state folder written the way the hook writes it: a line for each call, and a decision line for every second one. */
function folder(n = 6) {
  const dir = mkdtempSync(join(tmpdir(), "gate-public-log-"));
  const calls = join(dir, "calls.jsonl"), decisions = join(dir, "decisions.jsonl");
  const where = { keyAt: join(dir, "client-report-key.json"), lockAt: join(dir, "lines.lock") };
  const write = (i: number) => assert.equal(appendSignedLines([{ path: calls, log: "calls", line: callBody(i) }, ...(i % 2 ? [{ path: decisions, log: "decisions" as LineLog, line: decisionBody(i) }] : [])], where), null);
  for (let i = 0; i < n; i++) write(i);
  const secret = loadOrCreateReportKey(where.keyAt).secret;
  const lines = (f = calls) => readFileSync(f, "utf8").split("\n").filter(Boolean);
  const put = (rows: string[], f = calls) => writeFileSync(f, rows.join("\n") + "\n");
  const kept = () => (existsSync(join(dir, "public-log.jsonl")) ? readFileSync(join(dir, "public-log.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  const heads = () => [{ log: "calls" as LineLog, seq: lines().length - 1, digest: lineHash(lines().at(-1)!) }, { log: "decisions" as LineLog, seq: lines(decisions).length - 1, digest: lineHash(lines(decisions).at(-1)!) }];
  /** Every call line from `from` on written again with other words and signed again, as the key's holder can. */
  const rewriteFrom = (from: number, words = "nothing to see") => {
    const sign = lineSigner(secret), rows = lines();
    for (let i = from; i < rows.length; i++) rows[i] = sign("calls", callBody(i, words), i, i ? lineHash(rows[i - 1]) : "");
    put(rows);
  };
  return { dir, calls, decisions, ...where, write, secret, publicKey: ed25519.getPublicKey(secret), lines, put, kept, heads, rewriteFrom };
}
const overWire = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** A record changed by the developer and signed again with the developer's own key: it reads "signed and unchanged". */
const signedAgain = (file: ClientReportFile, secret: Uint8Array, edit: (r: any) => void): ClientReportFile => {
  const report = overWire(file.report);
  edit(report);
  return { report, signature: hybridSigJson(secret, clientReportSigningBytes(report)) };
};
const on = (log: FakePublicLog) => ({ GATECHECK_PUBLIC_LOG: "on", GATECHECK_PUBLIC_LOG_URL: log.url });

const script = (name: string) => fileURLToPath(new URL(`../scripts/${name}`, import.meta.url));
/** A command of ours in a process of its own, with exactly the environment given (and PATH): the fake log answers
 *  from this process, so the command must not block it. */
const node = (name: string, args: string[], env: Record<string, string> = {}, input = "") =>
  new Promise<{ code: number | null; out: string; err: string }>((done) => {
    const p = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", script(name), ...args], { stdio: ["pipe", "pipe", "pipe"], env: { PATH: process.env.PATH ?? "", ...env } });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => done({ code, out, err }));
    p.stdin.end(input);
  });

test("the hook never files in a public log: run with the switch on and the fake public log's address in its environment, it makes no request", async (t) => {
  const log = await startFakePublicLog();
  t.after(log.close);
  const dir = mkdtempSync(join(tmpdir(), "gate-public-log-hook-")), state = join(dir, "state"), configAt = join(dir, "hook.json");
  const example = JSON.parse(readFileSync(new URL("../examples/replay/claude-code-config.json", import.meta.url), "utf8"));
  writeFileSync(configAt, JSON.stringify({ policy: example.policy, tools: example.tools, state }));
  for (const command of ["echo one", "rm -rf build", "echo three"]) {
    const r = await node("agent-hook.ts", [configAt], on(log), JSON.stringify({ session_id: "s1", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } }));
    assert.deepEqual([r.code, r.err], [0, ""], command);
  }
  assert.equal(readFileSync(join(state, "calls.jsonl"), "utf8").split("\n").filter(Boolean).length, 3, "the hook ran and wrote its lines");
  assert.equal(log.requests(), 0, "the fake public log was never asked");
  assert.equal(readdirSync(state).some((f) => f.startsWith("public-log")), false);

  // And in the source: no file the hook command loads, at once or later, is public-log.ts or loads it.
  const seen = new Set<string>(), todo = [script("agent-hook.ts")];
  while (todo.length) {
    const file = todo.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const m of readFileSync(file, "utf8").matchAll(/(?:from\s+|import\s*\(\s*|import\s+)["'](\.{1,2}\/[^"']+)["']/g)) todo.push(resolve(dirname(file), m[1]));
  }
  const loaded = [...seen].map((f) => f.split("/").slice(-2).join("/")).sort();
  assert.ok(loaded.includes("src/hook.ts") && loaded.includes("src/witness.ts"), "the walk follows the hook's imports, the later ones too");
  assert.equal(loaded.some((f) => /public-log/.test(f)), false, loaded.join(" "));
  // No address of any log is written in the code that files: the only one comes from the environment.
  for (const f of ["../src/public-log.ts", "../scripts/file-head-public.ts"]) {
    const text = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.equal(/https?:\/\/[A-Za-z0-9]/.test(text), false, `${f} holds no address`);
    assert.equal(/sigstore\.dev|sigstage\.dev/.test(text), false, `${f} names no log's host`);
  }
});

test("switched on with the fake public log's address: what will be filed is said before anything is sent, each request holds a hash, a key and a signature and no line, and the receipts are kept beside the witness's", async (t) => {
  const log = await startFakePublicLog({ padding: 5 });
  t.after(log.close);
  const s = folder(6);
  const fingerprint = keyFingerprint(s.publicKey), plan = s.heads().map((h) => publicLogRequest(s.secret, h));

  // The library: the announcement comes before the first request.
  const other = folder(4);
  let askedBefore = -1, announced = "";
  const first = await filePublicLogNow(other.dir, on(log), { announce: (p, fp, url) => ((askedBefore = log.requests()), (announced = `${p.length} ${fp} ${url}`)) });
  assert.equal(askedBefore, 0, "nothing had been sent when the filing was announced");
  assert.equal(announced, `2 ${keyFingerprint(other.publicKey)} ${log.url}/api/v2/log/entries`);
  assert.deepEqual([first.on, first.errors, first.receipts.length, log.requests()], [true, [], 2, 2]);

  // The command.
  const r = await node("file-head-public.ts", [s.dir], on(log));
  assert.deepEqual([r.code, r.err], [0, ""], r.out);
  const out = r.out.split("\n");
  assert.equal(out[0], `About to file in the public log at ${log.url}/api/v2/log/entries:`);
  assert.equal(out[1], `   one hash, sha512:${plan[0].hash} (of a statement naming the call log's head: signed line number 5 and that line's digest)`);
  assert.equal(out[2], `   one hash, sha512:${plan[1].hash} (of a statement naming the decision log's head: signed line number 2 and that line's digest)`);
  assert.equal(out[3], `   with the public key whose fingerprint is ${fingerprint}, and a signature by it. No line, command, path or prompt is sent.`);
  assert.equal(out[4], "   An entry in a public log can never be removed. Anyone can see that this key filed a hash, and count this key's entries.");
  assert.equal(out[5], `filed: the call log's head, signed line number 5, is entry 7 of the log named ${FAKE_LOG_NAME}, in a log of 8 entries`);
  assert.equal(out[6], "   this tool does not know that log's key: its checkpoint's signature was not checked, and a reader will not count the receipt as filed in a public log");
  assert.match(r.out, /It does not show: when a head was filed\. This version of the public log gives no time/);
  assert.equal(/filed in a public log run by others|Sigstore/.test(r.out), false, "the fake is never called a public log run by others");

  // What reached the fake: one request for each head, each a hash, a key and a signature. No line, no number, no name.
  assert.equal(log.requests(), 4);
  for (const [i, body] of log.bodies.slice(2).entries()) {
    const sent = JSON.parse(body);
    assert.deepEqual(sent, plan[i].request, "exactly the request that was announced");
    assert.deepEqual(Object.keys(sent.hashedRekordRequestV002).sort(), ["digest", "signature"]);
    assert.equal(sent.hashedRekordRequestV002.signature.verifier.key_details, "PKIX_ED25519_PH");
    assert.equal(Buffer.from(sent.hashedRekordRequestV002.digest, "base64").toString("hex"), plan[i].hash);
    assert.equal(/SECRET-COMMAND|tools\/call|arguments|calls|decisions|"seq"|caller/.test(body), false, "no line, and nothing of one");
    // The hash is the SHA-512 of the statement: the tag, then the same four members the witness client signs.
    const statement = publicLogStatement({ ...s.heads()[i], key: b64u(s.publicKey) });
    assert.equal(Buffer.from(statement).toString("utf8"), `PUBLIC_LOG_HEAD_V1\n{"digest":"${s.heads()[i].digest}","key":"${b64u(s.publicKey)}","log":"${s.heads()[i].log}","seq":${s.heads()[i].seq}}`);
    assert.equal(createHash("sha512").update(statement).digest("hex"), plan[i].hash);
    // The signature is Ed25519ph by the key that signs the lines: not a plain Ed25519 signature.
    const sig = Buffer.from(sent.hashedRekordRequestV002.signature.content, "base64");
    assert.deepEqual([ed25519ph.verify(sig, statement, s.publicKey), ed25519.verify(sig, statement, s.publicKey)], [true, false]);
    assert.equal(Buffer.from(sent.hashedRekordRequestV002.signature.verifier.public_key.raw_bytes, "base64").subarray(12).equals(Buffer.from(s.publicKey)), true);
  }

  // What was kept: one line for each head, in a file only its owner can read, beside where witness.jsonl goes.
  const kept = s.kept();
  assert.deepEqual(kept.map((k) => k.head), s.heads());
  assert.deepEqual(kept.map((k) => [k.key, k.entry.logIndex, k.entry.inclusionProof.treeSize, k.entry.kindVersion]), [[b64u(s.publicKey), "7", "8", { kind: "hashedrekord", version: "0.0.2" }], [b64u(s.publicKey), "8", "9", { kind: "hashedrekord", version: "0.0.2" }]]);
  assert.equal(statSync(join(s.dir, "public-log.jsonl")).mode & 0o777, 0o600);
  assert.equal(existsSync(join(s.dir, "public-log.lock")), false);
  for (const k of kept) assert.deepEqual([readReceipt({ ...k.head, entry: k.entry }, s.publicKey).problem, k.entry.inclusionProof.hashes.length > 0], [null, true], "the kept receipt checks, and its proof is not empty");

  // Run again: a head that has a receipt is not sent a second time. An entry cannot be taken back.
  const again = await node("file-head-public.ts", [s.dir], on(log));
  assert.deepEqual([again.code, again.err, again.out], [0, "", "already filed, not sent again: the call log's head at signed line number 5\nalready filed, not sent again: the decision log's head at signed line number 2\n"]);
  assert.equal(log.requests(), 4);
  // A new line moves one head: one request.
  s.write(6);
  const moved = await node("file-head-public.ts", [s.dir], on(log));
  assert.equal(moved.code, 0, moved.err);
  assert.match(moved.out, /one hash, sha512:[0-9a-f]{128} \(of a statement naming the call log's head: signed line number 6/);
  assert.match(moved.out, /already filed, not sent again: the decision log's head at signed line number 2/);
  assert.deepEqual([log.requests(), s.kept().length], [5, 3]);
});

test("the fake public log failing or silent: the command says so, keeps no receipt and exits 1; a log whose chain is broken is not filed", async (t) => {
  const log = await startFakePublicLog();
  t.after(log.close);
  const s = folder(4);
  log.mode = "error";
  const failed = await node("file-head-public.ts", [s.dir], on(log));
  assert.equal(failed.code, 1);
  assert.equal(failed.err, "not filed: no receipt for the call log's head (signed line number 3): the public log answered 500: internal error (the fake log was told to fail)\nnot filed: no receipt for the decision log's head (signed line number 1): the public log answered 500: internal error (the fake log was told to fail)\n");
  assert.match(failed.out, /^About to file in the public log at /, "what was sent had been said first");
  log.mode = "silent";
  const silent = await node("file-head-public.ts", [s.dir, "--timeout", "300"], on(log));
  assert.equal(silent.code, 1);
  assert.equal(silent.err, "not filed: no receipt for the call log's head (signed line number 3): the public log did not answer in 300 ms. The entry may have been made all the same, and it cannot be taken back\n");
  assert.deepEqual(s.kept(), []);
  assert.equal(readFileSync(join(s.dir, "public-log-errors.jsonl"), "utf8").split("\n").filter(Boolean).length, 3, "each failure is written down");
  log.mode = "up";

  // An address that is no address, and a folder that is not the hook's: the command cannot be run as given.
  assert.deepEqual(await node("file-head-public.ts", [s.dir], { GATECHECK_PUBLIC_LOG: "on", GATECHECK_PUBLIC_LOG_URL: "not-an-address" }), { code: 2, out: "", err: "GATECHECK_PUBLIC_LOG_URL is not an http(s) address.\n" });
  assert.equal((await node("file-head-public.ts", [mkdtempSync(join(tmpdir(), "gate-empty-"))], on(log))).code, 2);

  // A broken chain: the call log's head is not filed, and nothing of it is sent. The decision log's is.
  const asked = log.requests(), rows = s.lines();
  s.put([rows[0], rows[1].replace("SECRET-COMMAND-1", "SECRET-COMMAND-X"), ...rows.slice(2)]);
  const broken = await node("file-head-public.ts", [s.dir], on(log));
  assert.equal(broken.code, 1);
  assert.equal(broken.err, "not filed: the calls log's chain is broken at line 2: its head was not filed\n");
  assert.deepEqual([log.requests() - asked, s.kept().map((k) => k.head.log)], [1, ["decisions"]]);
});

test("the fake public log checks a request as the documentation says the real log does: Ed25519ph only, from the digest alone", async (t) => {
  // RFC 8032, section 7.3: the test vector for Ed25519ph.
  const secret = Buffer.from("833fe62409237b9d62ec77587520911e9a759cec1d19755b7da901b96dca3d42", "hex"), message = Buffer.from("616263", "hex");
  const vector = Buffer.from("98a70222f0b8121aa9d30f813d683f809e462b469c7ff87639499bb94e6dae4131f85042463c2a355a2003d062adf5aaa10b8c61e636062aaad11c2a26083406", "hex");
  const publicKey = ed25519.getPublicKey(secret), digest = createHash("sha512").update(message).digest();
  assert.equal(Buffer.from(publicKey).toString("hex"), "ec172b93ad5e563bf4932c70e1245034c35467ef2efd4d64ebf819683467e2bf");
  assert.equal(Buffer.from(ed25519ph.sign(message, secret)).equals(vector), true, "the client's library signs the RFC's vector");
  assert.equal(fakeVerifyEd25519ph(vector, digest, publicKey), true, "the fake's own check takes it");
  assert.equal(fakeVerifyEd25519ph(vector, createHash("sha512").update("abd").digest(), publicKey), false);
  assert.equal(fakeVerifyEd25519ph(ed25519.sign(message, secret), digest, publicKey), false, "a plain Ed25519 signature is not an Ed25519ph one");

  const log = await startFakePublicLog();
  t.after(log.close);
  const post = async (request: unknown) => {
    const res = await fetch(`${log.url}/api/v2/log/entries`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request) });
    return [res.status, (await res.json()).message ?? ""];
  };
  const good = publicLogRequest(secret, { log: "calls", seq: 0, digest: lineHash("a line") }).request, inner = good.hashedRekordRequestV002;
  // The same key as plain Ed25519, the way the line signatures are made: refused, as the documentation says.
  assert.deepEqual(await post({ hashedRekordRequestV002: { ...inner, signature: { ...inner.signature, verifier: { ...inner.signature.verifier, key_details: "PKIX_ED25519" } } } }), [400, "unsupported key details: PKIX_ED25519"]);
  const plain = Buffer.from(ed25519.sign(Buffer.from(inner.digest, "base64"), secret)).toString("base64");
  assert.deepEqual(await post({ hashedRekordRequestV002: { ...inner, signature: { ...inner.signature, content: plain } } }), [400, "the signature is not an Ed25519ph signature of that digest by that key"]);
  assert.equal((await post(good))[0], 201);
});


const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/public-log/${name}`, import.meta.url), "utf8"));

test("a real entry of Sigstore's staging log (a fixture, only read): its proof and its checkpoint's signature check offline against the staging log's key, given as a test key; it is never read as the pinned log", () => {
  const f = fixture("sigstore-staging-entry.json");
  assert.match(f.source, /^https:\/\/raw\.githubusercontent\.com\/sigstore\/sigstore-conformance\/main\/test\/assets\/bundle-verify\/rekor2-happy-path\/bundle\.sigstore\.json/);
  const stagingKey = Buffer.from(f.log_key, "base64").subarray(12);
  // The proof (eight hashes, entry 735 of 736) leads to the root in the checkpoint, and the checkpoint is signed by
  // the staging log's key. That key is given as a TEST key, so the reading is "test", not "pinned".
  const read = readEntry(f.entry, { test: [stagingKey] })!;
  assert.deepEqual([read.origin, read.log_index, read.tree_size, read.included, read.signer], ["log2025-alpha1.rekor.sigstage.dev", 735, 736, true, { how: "test" }]);
  assert.equal(f.entry.inclusionProof.hashes.length, 8);
  assert.equal(logKeyId(read.origin, stagingKey).toString("base64"), f.entry.logId.keyId, "the log's id is the id of its name and key");
  // With no key, or with only the pinned production key: a log this check does not know.
  assert.deepEqual([readEntry(f.entry)!.signer, readEntry(f.entry)!.included], [{ how: "unknown" }, true]);
  // One hash of the proof changed, or the entry's place: the proof no longer leads to the root.
  const edited = structuredClone(f.entry);
  edited.inclusionProof.hashes[3] = edited.inclusionProof.hashes[2];
  assert.equal(readEntry(edited, { test: [stagingKey] })!.included, false);
  const moved = structuredClone(f.entry);
  moved.inclusionProof.logIndex = "734";
  assert.equal(readEntry(moved, { test: [stagingKey] })!.included, false);
  // The checkpoint's text changed: the signature is no longer the staging key's.
  const cp = readCheckpoint(f.entry.inclusionProof.checkpoint.envelope.replace("\n736\n", "\n737\n"))!;
  assert.deepEqual(checkpointSigner(cp, { test: [stagingKey] }), { how: "bad", name: "the test log" });
  // It is somebody else's entry (a hashedrekord under a certificate): as a receipt for a head of ours it is refused.
  const ours = ed25519.getPublicKey(ed25519.utils.randomPrivateKey());
  assert.equal(readReceipt({ log: "calls", seq: 0, digest: lineHash("a line"), entry: f.entry }, ours, { test: [stagingKey] }).problem, "not_this_head");
});

test("the example answer printed in the log's client documentation (a fixture, only read): its proof holds, and its log is one this check does not know", () => {
  const f = fixture("rekor-doc-example.json");
  assert.match(f.source, /^https:\/\/github\.com\/sigstore\/rekor-tiles\/blob\/main\/CLIENTS\.md/);
  const read = readEntry(f.entry)!;
  assert.deepEqual([read.origin, read.log_index, read.tree_size, read.included, read.signer], ["rekor-local", 0, 1, true, { how: "unknown" }]);
  // What was learned from it: the documentation's example spells the body's member another way than the staging
  // log's answer does, and carries the root's hex text where the staging answer carries its bytes.
  assert.deepEqual(Object.keys((read.body as any).spec), ["hashedRekordV0_0_2"]);
  assert.equal(Buffer.from(f.entry.inclusionProof.rootHash, "base64").length, 64);
});

test("the pinned key is the one Sigstore publishes for its log: its SHA-256, and the id that fixes the log's name", () => {
  assert.equal(PINNED_PUBLIC_LOGS.length, 1);
  const [pinned] = PINNED_PUBLIC_LOGS, der = Buffer.from(pinned.key, "base64");
  assert.equal(pinned.name, "Sigstore Rekor");
  assert.equal(createHash("sha256").update(der).digest("hex"), "b54813cb63d8859870a5e78500cc6adcfdf59723edae93ee8d25faf2475a0690");
  assert.deepEqual([der.length, der.subarray(0, 12).toString("hex")], [44, "302a300506032b6570032100"]);
  // The id is that of the name on that log's checkpoints with this key. (A name, not an address: nothing is sent.)
  assert.equal(logKeyId("log2025-1.rekor.sigstore.dev", der.subarray(12)).toString("base64"), pinned.id);
  assert.notEqual(logKeyId(FAKE_LOG_NAME, der.subarray(12)).toString("base64"), pinned.id);
});
