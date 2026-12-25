// The lock of the signed log, when the one that holds it is slow. A hook on a busy laptop, or one that was asleep with it,
// can hold the lock for longer than two seconds and still be alive. Until 24 December 2026 the next hook then took the
// lock away, both wrote after the same line, and the chain read "missing or moved": what a client would take for a line
// somebody removed. Found when a test run on an overloaded laptop said so.
//
// The slow hook here is a process of its own that runs the hook's own function. It is slow between reading the last line
// and writing the next one, which is where it hurts.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { appendSignedLines } from "../src/hook.ts";
import { hybridPublic } from "../src/hybrid.ts";
import { loadOrCreateReportKey, verifyLines } from "../src/lines.ts";

const HOOK = new URL("../src/hook.ts", import.meta.url).href;
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
function log() {
  const state = mkdtempSync(join(tmpdir(), "gate-lines-lock-")), path = join(state, "calls.jsonl"), o = { keyAt: join(state, "client-report-key.json"), lockAt: join(state, "lines.lock") };
  const add = (n: number, more: object = {}) => appendSignedLines([{ path, log: "calls", line: JSON.stringify({ n }) }], { ...o, ...more });
  const chain = () => { const v = verifyLines(readFileSync(path, "utf8"), "calls", hybridPublic(loadOrCreateReportKey(o.keyAt).secret)); return [v.verified, v.unsigned, v.break]; };
  /** Another process that writes one line and takes `ms` over it, with the lock in its hand. */
  const slow = (n: number, ms: number) => {
    const code = `import { appendSignedLines } from ${JSON.stringify(HOOK)};
      const why = appendSignedLines([{ path: ${JSON.stringify(path)}, log: "calls", get line() { process.stdout.write("holds "); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${ms}); return JSON.stringify({ n: ${n} }); } }], ${JSON.stringify(o)});
      process.stdout.write(String(why));`;
    const c = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "inherit"] });
    let said = "";
    c.stdout.on("data", (d) => (said += d));
    return { holds: async () => { for (let i = 0; i < 400 && !said.includes("holds"); i++) await wait(25); assert.ok(said.includes("holds")); }, done: new Promise<string>((ok) => c.on("close", () => ok(said))) };
  };
  return { state, path, ...o, add, chain, slow };
}

test("a hook that holds the lock for three and a half seconds is waited for: both lines are signed, one after the other, and the chain holds", async () => {
  const f = log();
  assert.equal(f.add(0), null);
  const other = f.slow(1, 3500);
  await other.holds();
  assert.equal(f.add(2), null, "the second is not written unsigned either");
  assert.equal(await other.done, "holds null");
  assert.deepEqual(f.chain(), [3, 0, null]);
  assert.deepEqual(readFileSync(f.path, "utf8").trim().split("\n").map((l) => JSON.parse(l).n), [0, 1, 2]);
  assert.equal(existsSync(f.lockAt), false, "and the lock is given back");
});

test("one that holds it for longer than the next can wait: that line is written unsigned and counted as such, and the slow one's place in the chain is not taken", async () => {
  const f = log();
  assert.equal(f.add(0), null);
  const other = f.slow(1, 2600);
  await other.holds();
  assert.equal(f.add(2, { waitMs: 200 }), "the log's lock stayed busy");
  assert.ok(existsSync(f.lockAt), "the lock still stands: it is not ours to take away");
  assert.equal(await other.done, "holds null");
  assert.deepEqual(f.chain(), [2, 1, null]);
});

test("a lock whose hook is gone is taken over at once, also one left by a version that wrote nothing into it", async () => {
  const gone = spawnSync(process.execPath, ["-e", ""]).pid!;
  for (const [what, text, old] of [["the process has ended", `${gone} x\n`, 0], ["it holds no name, and is old", "", 60]] as const) {
    const f = log();
    assert.equal(f.add(0), null);
    writeFileSync(f.lockAt, text);
    if (old) utimesSync(f.lockAt, Date.now() / 1000 - old, Date.now() / 1000 - old);
    const t = performance.now();
    assert.equal(f.add(1), null, what);
    assert.ok(performance.now() - t < 1500, `${what}: ${Math.round(performance.now() - t)} ms`);
    assert.deepEqual(f.chain(), [2, 0, null], what);
    assert.equal(existsSync(f.lockAt), false);
  }
});

test("a dozen hooks at once, with one slow one among them: every line is signed and the chain holds", async () => {
  const f = log();
  mkdirSync(f.state, { recursive: true });
  const all = [f.slow(100, 2400), ...Array.from({ length: 11 }, (_, i) => f.slow(i, 5))];
  for (const p of all) assert.equal(await p.done, "holds null");
  assert.deepEqual(f.chain(), [12, 0, null]);
});

test("nobody else writes: a line is asked for once and signed once, whatever stood before it", () => {
  const f = log();
  let asked = 0;
  // `line` is read when the line is signed, and a line that is signed again reads the end of the file again: with nobody
  // else there, two reads of it for each line and no more.
  for (let i = 0; i < 3; i++) assert.equal(appendSignedLines([{ path: f.path, log: "calls", get line() { asked++; return JSON.stringify({ i }); } }], f), null);
  assert.equal(asked, 3);
  const source = readFileSync(new URL("../src/hook.ts", import.meta.url), "utf8");
  assert.match(source, /now\.line\.equals\(last\.line\)/, "bytes are compared as bytes: two reads of one line are never the same object");
  assert.deepEqual(f.chain(), [3, 0, null]);
});
