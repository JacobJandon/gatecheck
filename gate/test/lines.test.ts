// Lines signed as they are written (src/lines.ts): the hook's two files as chains, the breaks a reader must find,
// what stays unseen (and is said in the notice), and what signing costs a call.
// SINCE 15 DECEMBER 2026 the tests of this file that make a record are in the file of the same name ending
// -record.test.ts, word for word. They need the half that makes a record, which is not in the open set. What the
// words above say of a made record is held there, and here only what needs no record made.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ed25519 } from "@noble/curves/ed25519";
import { NOW } from "./support.ts";
import { appendLine, appendSignedLines } from "../src/hook.ts";
import { lineHash, loadOrCreateReportKey, verifyLines, type LineLog } from "../src/lines.ts";
import { hybridPublic } from "../src/hybrid.ts";

const at = (i: number) => new Date(Date.UTC(2026, 11, 9, 10, 0, i)).toISOString();
const callBody = (i: number, args: object = { command: `echo ${i}` }) => JSON.stringify({ at: at(i), caller: "coding agent (main session)", request: { jsonrpc: "2.0", method: "tools/call", params: { name: "Bash", arguments: args } } });
const decisionBody = (i: number) => JSON.stringify({ line: 0, at: at(i), tool: "Bash (deletes files)", agent: "caller:coding agent (main session)", passport: "none", decision: "review", summary: "To a person." });

/** A state folder written the way the hook writes it: a line for each call, and a decision line for every second one. */
function state(n = 6) {
  const dir = mkdtempSync(join(tmpdir(), "gate-lines-"));
  const calls = join(dir, "calls.jsonl"), decisions = join(dir, "decisions.jsonl");
  const where = { keyAt: join(dir, "client-report-key.json"), lockAt: join(dir, "lines.lock") };
  const write = (i: number, args?: object) =>
    appendSignedLines([{ path: calls, log: "calls", line: callBody(i, args) }, ...(i % 2 ? [{ path: decisions, log: "decisions" as LineLog, line: decisionBody(i) }] : [])], where);
  for (let i = 0; i < n; i++) assert.equal(write(i), null);
  const secret = loadOrCreateReportKey(where.keyAt).secret;
  const lines = (f = calls) => readFileSync(f, "utf8").split("\n").filter(Boolean);
  const put = (rows: string[], f = calls) => writeFileSync(f, rows.join("\n") + "\n");
  const check = (f = calls, log: LineLog = "calls") => verifyLines(readFileSync(f, "utf8"), log, hybridPublic(secret));
  return { dir, calls, decisions, ...where, write, secret, lines, put, check };
}
const overWire = <T>(v: T): T => JSON.parse(JSON.stringify(v));

test("a line is never lost: without a usable key it is written unsigned; an old lock is taken over; a cut line is closed first", () => {
  const dir = mkdtempSync(join(tmpdir(), "gate-lines-odd-"));
  const calls = join(dir, "calls.jsonl"), where = { keyAt: join(dir, "client-report-key.json"), lockAt: join(dir, "lines.lock") };
  writeFileSync(where.keyAt, "{}");
  assert.match(appendSignedLines([{ path: calls, log: "calls", line: callBody(0) }], where) ?? "", /is not a report key/);
  assert.equal(readFileSync(calls, "utf8"), callBody(0) + "\n", "written as before, unsigned");
  assert.equal(readFileSync(where.keyAt, "utf8"), "{}", "a file that is not a key is never replaced");
  assert.equal(existsSync(where.lockAt), false);

  const s = state(2);
  // A lock left ten seconds ago by a hook that was killed.
  writeFileSync(s.lockAt, "");
  utimesSync(s.lockAt, new Date(Date.now() - 10_000), new Date(Date.now() - 10_000));
  const t0 = Date.now();
  assert.equal(s.write(2), null);
  assert.ok(Date.now() - t0 < 1500, "taken over at once, not waited out");
  assert.equal(existsSync(s.lockAt), false);
  // A write that was cut short left half a line with no line feed. The next line starts on its own line, after it.
  appendFileSync(s.calls, '{"at":"2026-12-09T10:00:03.000Z","caller":"cut sh');
  assert.equal(s.write(4), null);
  const rows = s.lines();
  assert.equal(rows.length, 5);
  assert.deepEqual([JSON.parse(rows[4]).seq, JSON.parse(rows[4]).prev], [3, lineHash(rows[3])]);
  assert.deepEqual(s.check(), { lines: 5, signed: 4, verified: 4, unsigned: 1, unsigned_after_signed: 1, break: null, head: { seq: 3, hash: lineHash(rows[4]) } });
  // A very long line (a whole file handed to a tool) is still the line before the next one.
  assert.equal(s.write(5, { content: "x".repeat(300_000) }), null);
  assert.equal(s.write(6), null);
  assert.deepEqual([s.check().break, s.check().verified], [null, 6]);
});

const hook = fileURLToPath(new URL("../scripts/agent-hook.ts", import.meta.url));
const example = JSON.parse(readFileSync(new URL("../examples/replay/claude-code-config.json", import.meta.url), "utf8"));

test("the hook command: calls started at the same instant are written one after the other, in one unbroken chain", async () => {
  const dir = mkdtempSync(join(tmpdir(), "gate-lines-hook-"));
  const stateAt = join(dir, "state"), configAt = join(dir, "hook.json");
  writeFileSync(configAt, JSON.stringify({ policy: example.policy, tools: example.tools, state: stateAt, testClockSeconds: NOW }));
  const run = (i: number) =>
    new Promise<{ code: number | null; err: string }>((done) => {
      const p = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", hook, configAt], { stdio: ["pipe", "ignore", "pipe"] });
      let err = "";
      p.stderr.on("data", (d) => (err += d));
      p.on("close", (code) => done({ code, err }));
      p.stdin.end(JSON.stringify({ session_id: "s1", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: i % 2 ? `rm -rf build-${i}` : `echo ${i}` } }));
    });
  const ran = await Promise.all([0, 1, 2, 3, 4, 5].map(run)); // a coding agent starts several tools at once
  assert.deepEqual(ran, Array(6).fill({ code: 0, err: "" }));
  const key = JSON.parse(readFileSync(join(stateAt, "client-report-key.json"), "utf8"));
  const publicKey = hybridPublic(Buffer.from(key.secret, "base64url"));
  const calls = verifyLines(readFileSync(join(stateAt, "calls.jsonl"), "utf8"), "calls", publicKey);
  const decisions = verifyLines(readFileSync(join(stateAt, "decisions.jsonl"), "utf8"), "decisions", publicKey);
  assert.deepEqual([calls.lines, calls.verified, calls.unsigned, calls.break, calls.head?.seq], [6, 6, 0, null, 5]);
  assert.deepEqual([decisions.lines, decisions.verified, decisions.unsigned, decisions.break, decisions.head?.seq], [3, 3, 0, null, 2]);
  assert.equal(existsSync(join(stateAt, "lines.lock")), false);
});

test("the hook stays fast: what signing adds to one call, measured in a new process each time", (t) => {
  // A hook is a new process for every call, so the cost that counts is the first signature of a process: reading the
  // key, reading the last line of each file, two lines each signed two ways (Ed25519 and ML-DSA-65: four signatures,
  // and the ML-DSA-65 key made from the key file once), two appends, under the lock. Measured against the two plain
  // appends the hook made before, each in its own process, on a log that already holds 2,000 calls. With one
  // signature a line the README gave about 3 ms; with two it measured 32.9 ms on one laptop on 17 Dec 2026 with two
  // test files at a time. A limit in milliseconds says as much about the machine as about the hook: on a laptop busy with
  // other work the same code gave 78 to 221 ms with Node 22 on 22 Dec 2026, and failed a limit of 200. So it is judged against
  // a yardstick taken at the same moments: the bare signatures of the same two lines, the key read from its file, in a
  // process of their own. A hook that signs more than it must, or reads a whole log, stands out from that on any machine.
  const s = state(0);
  for (let i = 0; i < 2000; i++) s.write(i);
  const plain = mkdtempSync(join(tmpdir(), "gate-lines-plain-"));
  writeFileSync(join(plain, "calls.jsonl"), readFileSync(s.calls));
  writeFileSync(join(plain, "decisions.jsonl"), readFileSync(s.decisions));
  const code = `
    import { performance } from "node:perf_hooks";
    import { appendLine, appendSignedLines } from ${JSON.stringify(new URL("../src/hook.ts", import.meta.url).href)};
    import { lineSigner, loadOrCreateReportKey } from ${JSON.stringify(new URL("../src/lines.ts", import.meta.url).href)};
    const [mode, dir, call, decision] = process.argv.slice(1);
    const t0 = performance.now();
    if (mode === "signed") appendSignedLines([{ path: dir + "/calls.jsonl", log: "calls", line: call }, { path: dir + "/decisions.jsonl", log: "decisions", line: decision }], { keyAt: dir + "/client-report-key.json", lockAt: dir + "/lines.lock" });
    else if (mode === "bare") { const sign = lineSigner(loadOrCreateReportKey(dir + "/client-report-key.json").secret); sign("calls", call, 7, "0".repeat(64)); sign("decisions", decision, 7, "0".repeat(64)); }
    else (appendLine(dir + "/calls.jsonl", call), appendLine(dir + "/decisions.jsonl", decision));
    console.log(performance.now() - t0);`;
  const once = (mode: string, dir: string, i: number) => {
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", "--input-type=module", "-e", code, mode, dir, callBody(i, { command: "rm -rf build", description: "x".repeat(400) }), decisionBody(i)], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return Number(r.stdout);
  };
  const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const signed: number[] = [], bare: number[] = [], unsigned: number[] = [];
  for (let i = 0; i < 15; i++) (signed.push(once("signed", s.dir, 3000 + i)), bare.push(once("bare", s.dir, 3000 + i)), unsigned.push(once("plain", plain, 3000 + i)));
  const added = median(signed) - median(unsigned);
  t.diagnostic(`two lines signed and appended: median ${median(signed).toFixed(2)} ms; two plain appends: median ${median(unsigned).toFixed(2)} ms; added per call: ${added.toFixed(2)} ms; the bare signatures: ${median(bare).toFixed(2)} ms, so the hook takes ${(median(signed) / median(bare)).toFixed(2)} times those (15 new processes each)`);
  assert.deepEqual([s.check().break, s.check().verified], [null, 2015], "and the lines written while measuring are in the chain");
  assert.ok(median(signed) < median(bare) * 1.4 + 5, `two signed lines took ${median(signed).toFixed(1)} ms, and their bare signatures ${median(bare).toFixed(1)} ms`);
});
