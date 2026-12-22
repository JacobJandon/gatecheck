// A witness for the log's head (src/witness.ts): the heads the hook files, the receipts it keeps, what a report
// finds when the log was rewritten or cut after a head was witnessed, what stays unseen (and is said in the notice),
// and what filing costs a call, with the witness up and with it down.
// The witness here is a small one written for these tests with other libraries than the client uses, so the two
// cannot agree on a mistake. The API's own witness is tested in api/test, and against this client in web/test.
// SINCE 15 DECEMBER 2026 the tests of this file that make a record are in the file of the same name ending
// -record.test.ts, word for word. They need the half that makes a record, which is not in the open set. What the
// words above say of a made record is held there, and here only what needs no record made.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ed25519 } from "@noble/curves/ed25519";
import { canonicalize, jwkThumbprintEd25519 } from "@ainra/sdk";
import { NOW } from "./support.ts";
import { clientReportSigningBytes, type ClientReportFile } from "../src/record-check.ts";
import { appendSignedLines } from "../src/hook.ts";
import { lineHash, lineSigner, loadOrCreateReportKey, verifyLines, type LineLog } from "../src/lines.ts";
import { WITNESS_HEAD_TAG, WITNESS_REQUEST_TAG, witnessDue, type WitnessReceipt } from "../src/witness.ts";
import { hybridPublic, hybridSigJson } from "../src/hybrid.ts";

const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const at = (i: number) => new Date(Date.UTC(2026, 11, 11, 9, 0, i)).toISOString();
const callBody = (i: number, command = `echo ${i}`) => JSON.stringify({ at: at(i), caller: "coding agent (main session)", request: { jsonrpc: "2.0", method: "tools/call", params: { name: "Bash", arguments: { command } } } });
const decisionBody = (i: number) => JSON.stringify({ line: 0, at: at(i), tool: "Bash (deletes files)", agent: "caller:coding agent (main session)", passport: "none", decision: "review", summary: "To a person." });

/** A witness as anyone could run one: it checks that a head is signed by the key it names, refuses a head that
 *  would rewrite one it signed, and signs a receipt with its own key and clock. `mode` makes it misbehave. */
async function testWitness() {
  const secret = ed25519.utils.randomPrivateKey(), publicKey = b64u(ed25519.getPublicKey(secret));
  const fingerprint = jwkThumbprintEd25519(ed25519.getPublicKey(secret));
  const signed = new Map<string, WitnessReceipt>(), last = new Map<string, WitnessReceipt>();
  const bodies: string[] = [];
  const state = { mode: "up" as "up" | "silent" | "error", requests: 0 };
  const enc = new TextEncoder();
  const server = createServer((req, res) => {
    let text = "";
    req.on("data", (c) => (text += c)).on("end", () => {
      state.requests++;
      bodies.push(text);
      if (state.mode === "silent") return; // takes the request and never answers
      if (state.mode === "error") return void res.writeHead(500, { "content-type": "application/json" }).end('{"error":"internal error"}');
      const heads = JSON.parse(text).heads as { log: LineLog; seq: number; digest: string; key: string; sig: string }[];
      let refused = false;
      const results = heads.map((h) => {
        if (!ed25519.verify(Buffer.from(h.sig, "base64url"), enc.encode(WITNESS_REQUEST_TAG + canonicalize({ digest: h.digest, key: h.key, log: h.log, seq: h.seq })), Buffer.from(h.key, "base64url"))) throw new Error("not signed by its key");
        const fp = jwkThumbprintEd25519(Buffer.from(h.key, "base64url")), chain = `${fp} ${h.log}`;
        const same = signed.get(`${chain} ${h.seq}`), top = last.get(chain);
        if (same && same.digest === h.digest) return { receipt: same };
        if (top && h.seq <= top.seq) return ((refused = true), { error: "refused", refusal: { log: h.log, seq: h.seq, reason: h.seq < top.seq ? "lower_seq" : "same_seq_other_digest" } });
        const body = { log: h.log, seq: h.seq, digest: h.digest, key_fingerprint: fp, witnessed_at: Math.floor(Date.now() / 1000), witness: fingerprint };
        const receipt = { ...body, sig: b64u(ed25519.sign(enc.encode(WITNESS_HEAD_TAG + canonicalize(body)), secret)) };
        (signed.set(`${chain} ${h.seq}`, receipt), last.set(chain, receipt));
        return { receipt };
      });
      res.writeHead(refused ? 409 : 200, { "content-type": "application/json" }).end(JSON.stringify({ witness: { alg: "Ed25519", public: publicKey, fingerprint }, results }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1/witness/heads`;
  return { url, publicKey, fingerprint, bodies, state, list: () => [...signed.values()], close: () => new Promise<void>((r) => (server.closeAllConnections(), server.close(() => r()))) };
}

/** A state folder written the way the hook writes it: a line for each call, and a decision line for every second one. */
function folder(n = 6) {
  const dir = mkdtempSync(join(tmpdir(), "gate-witness-"));
  const calls = join(dir, "calls.jsonl"), decisions = join(dir, "decisions.jsonl");
  const where = { keyAt: join(dir, "client-report-key.json"), lockAt: join(dir, "lines.lock") };
  const write = (i: number) => assert.equal(appendSignedLines([{ path: calls, log: "calls", line: callBody(i) }, ...(i % 2 ? [{ path: decisions, log: "decisions" as LineLog, line: decisionBody(i) }] : [])], where), null);
  for (let i = 0; i < n; i++) write(i);
  const secret = loadOrCreateReportKey(where.keyAt).secret;
  const lines = (f = calls) => readFileSync(f, "utf8").split("\n").filter(Boolean);
  const put = (rows: string[], f = calls) => writeFileSync(f, rows.join("\n") + "\n");
  const kept = () => (existsSync(join(dir, "witness.jsonl")) ? readFileSync(join(dir, "witness.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  const errors = () => (existsSync(join(dir, "witness-errors.jsonl")) ? readFileSync(join(dir, "witness-errors.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  /** Every call line from `from` on written again with other words and signed again, as the key's holder can. */
  const rewriteFrom = (from: number, words = "nothing to see") => {
    const sign = lineSigner(secret), rows = lines();
    for (let i = from; i < rows.length; i++) rows[i] = sign("calls", callBody(i, words), i, i ? lineHash(rows[i - 1]) : "");
    put(rows);
  };
  return { dir, calls, decisions, ...where, write, secret, lines, put, kept, errors, rewriteFrom };
}
const overWire = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** A record changed by the developer and signed again with the developer's own key: it reads "signed and unchanged". */
const signedAgain = (file: ClientReportFile, secret: Uint8Array, edit: (r: any) => void): ClientReportFile => {
  const report = overWire(file.report);
  edit(report);
  return { report, signature: hybridSigJson(secret, clientReportSigningBytes(report)) };
};

test("when the heads are due: at first, then every so many lines, or after so many seconds; never while a failure is waited out", () => {
  const head = (seq: number, log: LineLog = "calls") => ({ log, seq, digest: lineHash(`${log} ${seq}`) });
  const cfg = { url: "http://witness.test/v1/witness/heads" };
  const sent = (seq: number, ago: number) => ({ at: 1_000_000 - ago, heads: { calls: { seq, digest: lineHash(`calls ${seq}`) } } });
  assert.equal(witnessDue({}, [], cfg, 1_000_000), false, "nothing signed, nothing to file");
  assert.equal(witnessDue({}, [head(0)], cfg, 1_000_000), true, "the first head is filed at once");
  assert.equal(witnessDue(sent(10, 1000), [head(10)], cfg, 1_000_000), false, "nothing was written since");
  assert.equal(witnessDue(sent(10, 400_000), [head(10)], cfg, 1_000_000), false, "however long ago");
  assert.equal(witnessDue(sent(10, 1000), [head(59)], cfg, 1_000_000), false, "49 lines");
  assert.equal(witnessDue(sent(10, 1000), [head(60)], cfg, 1_000_000), true, "50 lines");
  assert.equal(witnessDue(sent(10, 1000), [head(40), head(19, "decisions")], cfg, 1_000_000), true, "the two logs together");
  assert.equal(witnessDue(sent(10, 299_000), [head(11)], cfg, 1_000_000), false);
  assert.equal(witnessDue(sent(10, 300_000), [head(11)], cfg, 1_000_000), true, "300 seconds, and one line was written");
  assert.equal(witnessDue(sent(10, 1000), [head(13)], { ...cfg, everyLines: 3 }, 1_000_000), true);
  assert.equal(witnessDue(sent(10, 5000), [head(11)], { ...cfg, everySeconds: 5 }, 1_000_000), true);
  assert.equal(witnessDue({ ...sent(10, 1000), failed_at: 1_000_000 - 59_000 }, [head(90)], cfg, 1_000_000), false, "a failure is waited out for 60 seconds");
  assert.equal(witnessDue({ ...sent(10, 1000), failed_at: 1_000_000 - 60_000 }, [head(90)], cfg, 1_000_000), true);
  assert.equal(witnessDue({ failed_at: 1_000_000 - 100 }, [head(0)], { ...cfg, retrySeconds: 0 }, 1_000_000), true);
});

const script = (name: string) => fileURLToPath(new URL(`../scripts/${name}`, import.meta.url));
const example = JSON.parse(readFileSync(new URL("../examples/replay/claude-code-config.json", import.meta.url), "utf8"));
/** A command of ours in a process of its own, without blocking this one: the test witness answers from here. */
const node = (name: string, args: string[], input?: string) =>
  new Promise<{ code: number | null; out: string; err: string; ms: number }>((done) => {
    const t0 = performance.now();
    const p = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", script(name), ...args], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => done({ code, out, err, ms: performance.now() - t0 }));
    p.stdin.end(input ?? "");
  });
/** A hook with its own state folder and config; `call` starts it the way a coding agent does. */
function hookWith(witness: object | null) {
  const dir = mkdtempSync(join(tmpdir(), "gate-witness-hook-"));
  const state = join(dir, "state"), configAt = join(dir, "hook.json");
  writeFileSync(configAt, JSON.stringify({ policy: example.policy, tools: example.tools, state, testClockSeconds: NOW, ...(witness ? { witness } : {}) }));
  const call = (command: string) => node("agent-hook.ts", [configAt], JSON.stringify({ session_id: "s1", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } }));
  const read = (f: string) => (existsSync(join(state, f)) ? readFileSync(join(state, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  const chain = (log: LineLog) => verifyLines(readFileSync(join(state, `${log}.jsonl`), "utf8"), log, hybridPublic(loadOrCreateReportKey(join(state, "client-report-key.json")).secret));
  return { dir, state, call, read, chain };
}

test("the hook never blocks when the witness is down: the decision is the same, the failure is written down, and the time added is measured", async (t) => {
  const w = await testWitness();
  t.after(w.close);
  // A port where nothing listens: the request is refused at once.
  const closed = await new Promise<number>((done) => {
    const s = createTcpServer().listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => done(port));
    });
  });
  const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const RUNS = 9;
  // Four hooks that differ only in their witness. Each call is a new process. The four are called in turn, run after
  // run, so that whatever else the machine is doing (a laptop's processor slows down when it has been idle) falls on
  // all four alike.
  const hooks = {
    none: hookWith(null),
    up: hookWith({ url: w.url, everyLines: 1 }),
    idle: hookWith({ url: w.url, everyLines: 100_000, everySeconds: 100_000 }),
    down: hookWith({ url: `http://127.0.0.1:${closed}/v1/witness/heads`, everyLines: 1, retrySeconds: 0 }),
  };
  const names = Object.keys(hooks) as (keyof typeof hooks)[];
  const times = { none: [] as number[], up: [] as number[], idle: [] as number[], down: [] as number[] };
  for (const name of names) await hooks[name].call("echo warm-up"); // the first call makes the key and the files, and (with a witness) files the first head
  for (let i = 0; i < RUNS; i++) {
    for (const name of names) {
      const r = await hooks[name].call(`rm -rf build-${i}`);
      assert.equal(r.code, 0, `${name}: the hook's exit`);
      assert.equal(JSON.parse(r.out).hookSpecificOutput.permissionDecision, "ask", `${name}: the decision`);
      times[name].push(r.ms);
    }
  }
  for (const name of names) assert.deepEqual([hooks[name].chain("calls").verified, hooks[name].chain("calls").break, hooks[name].chain("decisions").verified], [RUNS + 1, null, RUNS], `${name}: every line was written and signed`);
  const ms = { none: median(times.none), up: median(times.up), idle: median(times.idle), down: median(times.down) };

  assert.equal(w.bodies.length, RUNS + 2, "up: one request for each call; idle: one request in all");
  assert.equal(hooks.up.read("witness.jsonl").length, 2 * RUNS + 1);
  assert.equal(hooks.idle.read("witness.jsonl").length, 1, "only the first head was filed");
  assert.equal(hooks.down.read("witness.jsonl").length, 0);
  assert.equal(hooks.down.read("witness-errors.jsonl").length, RUNS + 1, "each failure is a line of witness-errors.jsonl");
  assert.match(hooks.down.read("witness-errors.jsonl")[0].error, /^the witness could not be reached \(ECONNREFUSED\)$/);
  assert.deepEqual(hooks.down.read("witness-errors.jsonl").at(-1).heads.map((x: { log: string; seq: number }) => [x.log, x.seq]), [["calls", RUNS], ["decisions", RUNS - 1]]);
  const said = await hooks.down.call("rm -rf once-more");
  assert.equal(said.code, 0);
  assert.match(said.err, /^Gatecheck: the witness could not be reached \(ECONNREFUSED\)\. The call was not held; see witness-errors\.jsonl in the state folder\.\n$/);

  // A witness that takes the request and never answers: the hook gives up after the timeout (1.5 s unless the config
  // says otherwise) and the call goes on. Then it leaves the witness alone for `retrySeconds`, so the next calls
  // wait for nothing.
  w.state.mode = "silent";
  const slow = hookWith({ url: w.url, everyLines: 1 });
  const plain = await hooks.none.call("rm -rf before");
  const hung = await slow.call("rm -rf build");
  assert.equal(hung.code, 0);
  assert.equal(JSON.parse(hung.out).hookSpecificOutput.permissionDecision, "ask");
  assert.match(hung.err, /the witness did not answer in 1500 ms/);
  // It waited the whole timeout: the call by itself took longer than that, however busy the machine was. (Held against the one
  // plain call beside it, this failed once when that call was the slow one.) And it waited not much longer.
  assert.ok(hung.ms > 1480 && hung.ms - plain.ms < Math.max(2600, 1500 + 2 * plain.ms), `took ${hung.ms.toFixed(0)} ms, gave up ${(hung.ms - plain.ms).toFixed(0)} ms later than a call with no witness`);
  const asked = w.state.requests;
  const after: number[] = [], beside: number[] = [];
  for (let i = 0; i < 5; i++) {
    const r = await slow.call(`rm -rf later-${i}`);
    assert.deepEqual([r.code, r.err], [0, ""]);
    after.push(r.ms);
    beside.push((await hooks.none.call(`rm -rf later-${i}`)).ms);
  }
  assert.equal(w.state.requests, asked, "no request while the failure is waited out");
  assert.deepEqual(slow.read("witness-errors.jsonl").map((e) => e.error), ["the witness did not answer in 1500 ms"]);
  // A witness that answers with an error is a failure like the others.
  w.state.mode = "error";
  const failing = hookWith({ url: w.url });
  const failed = await failing.call("rm -rf build");
  assert.equal(failed.code, 0);
  assert.match(failed.err, /the witness answered 500: internal error/);
  w.state.mode = "up";

  const adds = (a: number, b: number) => `${a - b >= 0 ? "+" : ""}${(a - b).toFixed(1)} ms`;
  t.diagnostic(
    `one marked call through the hook, a new process each time, the four set-ups called in turn, median of ${RUNS}: ` +
      `no witness ${ms.none.toFixed(1)} ms; ` +
      `witness up, a request on every call ${ms.up.toFixed(1)} ms (${adds(ms.up, ms.none)}); ` +
      `witness configured, no request due ${ms.idle.toFixed(1)} ms (${adds(ms.idle, ms.none)}); ` +
      `witness down (connection refused), tried on every call ${ms.down.toFixed(1)} ms (${adds(ms.down, ms.none)}); ` +
      `witness never answering, one call ${hung.ms.toFixed(1)} ms against ${plain.ms.toFixed(1)} ms just before (${adds(hung.ms, plain.ms)}: the 1500 ms timeout); ` +
      `the five calls after it, not retried, median ${median(after).toFixed(1)} ms against ${median(beside).toFixed(1)} ms with no witness in between (${adds(median(after), median(beside))})`,
  );
  // The limits are for a quiet machine. Beside the rest of the suite a call with no witness is itself several times
  // slower, and then what is added is held against that call: at most one and a half of it, or one with no request due.
  const filing = Math.max(400, 1.5 * ms.none), waiting = Math.max(150, ms.none);
  assert.ok(ms.up - ms.none < filing, `a witness that is up added ${(ms.up - ms.none).toFixed(0)} ms to a call`);
  assert.ok(ms.down - ms.none < filing, `a witness that is down added ${(ms.down - ms.none).toFixed(0)} ms to a call`);
  assert.ok(ms.idle - ms.none < waiting, `a call with no request due took ${(ms.idle - ms.none).toFixed(0)} ms longer`);
  assert.ok(median(after) - median(beside) < waiting, `a call while a failure is waited out took ${(median(after) - median(beside)).toFixed(0)} ms longer`);
});
