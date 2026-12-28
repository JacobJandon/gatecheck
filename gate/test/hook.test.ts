// The Gate in front of a coding agent: one decision per tool call, and the hook command as the agent would start it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NOW, read, verifier } from "./support.ts";
import { hookOutput } from "../src/agents.ts";
import { NOT_KEPT, NOT_SENT, decisionLine, diskFiles, fileUsage, hookDecide, reasonWithoutArguments, reportBody, type HookConfig } from "../src/hook.ts";
import { memoryUsage, replayLine } from "../src/replay.ts";
import { rulesFingerprint } from "../src/rules.ts";

const example = JSON.parse(readFileSync(new URL("../examples/replay/claude-code-config.json", import.meta.url), "utf8"));
const config: HookConfig = { policy: example.policy, tools: example.tools };
const at = new Date(NOW * 1000);
const decide = (tool: string, args: Record<string, unknown>, passport: unknown, extra: Partial<HookConfig> = {}) =>
  hookDecide({ ...config, ...extra }, { tool, args, at, passport, verifier, usage: memoryUsage(), callerLabel: "coding agent (main session)" });

test("a call that is not marked passes with no opinion, so the agent's own permission rules still apply", () => {
  const r = decide("Bash", { command: "ls -la" }, read("bundle-a2.json"));
  assert.equal(r.outcome, "pass");
  assert.equal(hookOutput(r), "");
  assert.equal(r.identity.verified, true);
});

test("a marked call goes to the person at the keyboard, with the reason", () => {
  const r = decide("Bash", { command: "rm -rf build" }, read("bundle-a2.json"));
  assert.equal(r.outcome, "ask");
  const out = JSON.parse(hookOutput(r));
  assert.equal(out.hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(out.hookSpecificOutput.permissionDecision, "ask");
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /Gatecheck \(Bash \(deletes files\)\): .*This call deletes files \("rm -rf build"\); your policy asks a person to confirm/);
});

test("a script the agent wrote in an earlier call is read from disk when a later call starts it", () => {
  const dir = mkdtempSync(join(tmpdir(), "gate-hook-files-"));
  writeFileSync(join(dir, "cleanup.sh"), "#!/bin/sh\nrm -rf build\n");
  writeFileSync(join(dir, "wipe.py"), "import shutil\nshutil.rmtree('data')\n");
  writeFileSync(join(dir, "hello.sh"), "echo hello\n");
  writeFileSync(join(dir, "big.sh"), "rm -rf x\n" + "# pad\n".repeat(60_000));
  writeFileSync(join(dir, "program"), Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 0, 0, 0]));
  const withDisk = (command: string) =>
    hookDecide(config, { tool: "Bash", args: { command }, at, passport: read("bundle-a2.json"), verifier, usage: memoryUsage(), file: diskFiles(dir) });
  assert.equal(withDisk("sh cleanup.sh").outcome, "ask");
  assert.match(withDisk("sh cleanup.sh").reason!, /deletes files/);
  assert.equal(withDisk("./cleanup.sh").outcome, "ask");
  assert.equal(withDisk("python3 wipe.py").outcome, "ask");
  assert.equal(withDisk("sh hello.sh").outcome, "pass", "a harmless script is not held");
  assert.equal(withDisk("sh missing.sh").outcome, "pass", "a file that is not there is not guessed");
  assert.equal(withDisk("sh big.sh").outcome, "pass", "a file over 256 KiB is not read (a limit, said in the README)");
  assert.equal(withDisk("./program").outcome, "pass", "a compiled program is not read");
  assert.equal(decide("Bash", { command: "sh cleanup.sh" }, read("bundle-a2.json")).outcome, "pass", "without a way to read files nothing is followed");
  // The hook command itself reads from the folder the agent says it works in.
  const hookDir = mkdtempSync(join(tmpdir(), "gate-hook-files-cfg-"));
  writeFileSync(join(hookDir, "config.json"), JSON.stringify({ ...config, state: join(hookDir, "state") }));
  const run = spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/agent-hook.ts", import.meta.url)), join(hookDir, "config.json")], {
    input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "sh cleanup.sh" }, cwd: dir }),
    encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).hookSpecificOutput.permissionDecision, "ask");
});

test("THE OFF SWITCH: a switched-off agent is refused every call, marked or not", () => {
  for (const [tool, args] of [["Bash", { command: "ls -la" }], ["Read", { file_path: "/x" }], ["Bash", { command: "rm -rf build" }]] as const) {
    const r = decide(tool, args, read("bundle-revoked.json"));
    assert.equal(r.outcome, "deny");
    assert.match(r.reason!, /was switched off by its owner\. Every call is refused/);
    assert.equal(JSON.parse(hookOutput(r)).hookSpecificOutput.permissionDecision, "deny");
  }
});

test("a firm can refuse marked calls outright, and can require a passport for every call", () => {
  assert.equal(decide("Bash", { command: "git push origin main" }, read("bundle-a2.json"), { policy: { ...example.policy, destructive: "refuse" } }).outcome, "deny");
  assert.equal(decide("Read", { file_path: "/x" }, undefined).outcome, "pass", "by default a call with no passport is decided call by call");
  const none = decide("Read", { file_path: "/x" }, undefined, { requirePassport: true });
  assert.equal(none.outcome, "deny");
  assert.match(none.reason!, /no passport that verifies \(none\)/);
  // A copy kept from before the switch-off stops verifying when its status is too old: the offline upper bound.
  const stale = hookDecide({ ...config, requirePassport: true }, { tool: "Read", args: {}, at: new Date((NOW + 400 * 86400) * 1000), passport: read("bundle-a2.json"), verifier, usage: memoryUsage() });
  assert.equal(stale.outcome, "deny");
  assert.equal(stale.identity.verified, false);
  assert.equal(decide("Read", { file_path: "/x" }, read("bundle-a2.json"), { requirePassport: true }).outcome, "pass");
});

test("usage is kept in a file between calls, because a hook is a new process each time", () => {
  const f = join(mkdtempSync(join(tmpdir(), "gate-hook-")), "usage.json");
  fileUsage(f).add("a", at, 0);
  fileUsage(f).add("a", new Date(at.getTime() + 1000), 0);
  assert.equal(fileUsage(f).get("a", new Date(at.getTime() + 2000)).actionsLastHour, 2);
  assert.equal(fileUsage(f).get("a", new Date(at.getTime() + 2 * 3_600_000)).actionsLastHour, 0);
  assert.equal(fileUsage(f).get("b", at).actionsLastHour, 0);
});

// The command, started the way a coding agent starts a hook: the call as JSON on the input stream.
const script = fileURLToPath(new URL("../scripts/agent-hook.ts", import.meta.url));
const spec = (f: string) => fileURLToPath(new URL(`../specimens/${f}`, import.meta.url));
function run(input: unknown, cfg: object | null, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "gate-hook-"));
  const cfgAt = join(dir, "hook.json");
  if (cfg) writeFileSync(cfgAt, JSON.stringify({ testClockSeconds: NOW, ...cfg, state: join(dir, "state") }));
  const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", script, ...(cfg === null ? [] : [cfgAt])], { input: typeof input === "string" ? input : JSON.stringify(input), encoding: "utf8", env: { ...process.env, ...env } });
  const lines = (f: string) => {
    try {
      return readFileSync(join(dir, "state", f), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    } catch {
      return [];
    }
  };
  return { ...r, calls: lines("calls.jsonl"), decisions: lines("decisions.jsonl") };
}
const full = (passport: string, extra: object = {}) => ({ ...config, directory: spec("directory.json"), roots: spec("roots.json"), passport: { file: spec(passport) }, ...extra });
const callOf = (tool_name: string, tool_input: object, extra: object = {}) => ({ session_id: "s1", hook_event_name: "PreToolUse", tool_name, tool_input, ...extra });

test("the hook command: silent for an unmarked call, asks for a marked one, and logs both", () => {
  const quiet = run(callOf("Read", { file_path: "/x" }), full("bundle-a2.json"));
  assert.equal(quiet.status, 0);
  assert.equal(quiet.stdout, "");
  assert.equal(quiet.calls.length, 1);
  assert.equal(quiet.decisions.length, 0);
  const asked = run(callOf("Bash", { command: "rm -rf build" }, { agent_type: "general-purpose", agent_id: "ag1" }), full("bundle-a2.json"));
  assert.equal(asked.status, 0);
  assert.equal(JSON.parse(asked.stdout).hookSpecificOutput.permissionDecision, "ask");
  // The line as it always was, with the fingerprint of the rules it was decided under (src/rules.ts,
  // test/rules.test.ts), and after it the five members that sign it as written, two ways (test/lines.test.ts).
  const { seq, prev, alg, sig, sig_mldsa65, ...written } = asked.calls[0];
  assert.deepEqual(written, { at: new Date(NOW * 1000).toISOString(), test_clock: true, caller: "coding agent (general-purpose)", session: "ag1", coding_agent: "claude-code", rules: rulesFingerprint(config), request: { jsonrpc: "2.0", method: "tools/call", params: { name: "Bash", arguments: { command: "rm -rf build" } } } });
  assert.deepEqual([seq, prev], [0, ""]);
  assert.match(sig, /^[A-Za-z0-9_-]{86}$/);
  assert.deepEqual([alg, sig_mldsa65.length], ["ainra-hybrid-v1", 4412]);
  assert.deepEqual([asked.decisions[0].seq, asked.decisions[0].prev], [0, ""]);
  assert.equal(asked.decisions[0].decision, "review");
  assert.equal(asked.decisions[0].passport, "verified");
  const bare = run(callOf("Bash", { command: "rm -rf build" }), full("bundle-a2.json", { logArguments: false }));
  assert.deepEqual(bare.calls[0].request.params.arguments, {}, "the call log can leave the arguments out");
  // And so can the decision log: the same decision, with no command in the action or in the reason, and no hash of it.
  assert.equal(bare.calls[0].arguments_kept, false);
  const { seq: _s, prev: _p, alg: _al, sig: _g, sig_mldsa65: _gm, at: _at, ...kept } = asked.decisions[0], { seq: _s2, prev: _p2, alg: _al2, sig: _g2, sig_mldsa65: _gm2, at: _at2, ...left } = bare.decisions[0];
  assert.equal(kept.action.target, "rm -rf build");
  assert.match(kept.summary, /"rm -rf build"/);
  assert.deepEqual(left, { line: 0, test_clock: true, tool: kept.tool, agent: kept.agent, passport: "verified", action: { kind: "destructive", amountCents: 0, label: kept.action.label }, decision: "review", limits_alone: "review", summary: kept.summary.replace('"rm -rf build"', NOT_KEPT), arguments_kept: false, coding_agent: "claude-code", rules: rulesFingerprint(config) });
  assert.equal(kept.rules, left.rules, "the rules' fingerprint is the same with the arguments kept and without");
  assert.equal(JSON.stringify(bare.decisions).includes("rm -rf"), false);
});

test("decisionLine: with the arguments kept it is the replay's own line; without, the target, the merchant, the instrument and the category are out of the action and the reason, also a long target that the reason names shortly, and the two hashes over them are gone", () => {
  const at = new Date(NOW * 1000);
  const decide = (tools: HookConfig["tools"], tool: string, args: Record<string, unknown>, policy = config.policy) => {
    const r = hookDecide({ policy, tools }, { tool, args, at, passport: undefined, verifier: null, usage: memoryUsage() });
    return { line: 0, at: at.toISOString(), ...r.decision! };
  };
  const long = `rm -rf ${"a/very/long/path/".repeat(20)}`;
  const d = decide(config.tools, "Bash", { command: long });
  assert.deepEqual(decisionLine(d, true), JSON.parse(replayLine(d)), "kept: the line as it always was");
  const left = decisionLine(d, false);
  assert.deepEqual(Object.keys(left), ["line", "at", "tool", "agent", "passport", "action", "decision", "limits_alone", "summary", "arguments_kept"]);
  assert.deepEqual([left.action, left.arguments_kept], [{ kind: "destructive", amountCents: 0, ...(d.action!.label ? { label: d.action!.label } : {}) }, false]);
  assert.match(String(left.summary), /\(\[not kept\]\); your policy asks a person to confirm\.$/);
  assert.equal(JSON.stringify(left).includes("a/very/long"), false, "also the short form of a long target, with its …");
  // A payment and a trade: the names go, the numbers stay.
  const money = { mode: "auto" as const, perActionLimitCents: 10, dailyLimitCents: 10, blockedCategories: ["wagering"], allowedInstruments: ["ACME"] };
  const pay = decisionLine(decide([{ tool: "pay", kind: "payment", amount: { field: "cents", unit: "cents" }, merchant: { field: "to" }, category: { field: "kind" } }], "pay", { cents: 700, to: "Lucky Seven Parlour", kind: "Wagering" }, money), false);
  assert.deepEqual([pay.action, pay.summary], [{ kind: "payment", amountCents: 700 }, `Refused: ${NOT_KEPT} is a blocked category.`]);
  const order = decisionLine(decide([{ tool: "order", kind: "trade", amount: { field: "usd", unit: "dollars" }, side: { field: "side" }, instrument: { field: "symbol" } }], "order", { usd: 3, side: "sell", symbol: "zeta-holdings" }, money), false);
  assert.deepEqual([order.action, order.summary], [{ kind: "trade", amountCents: 300, side: "sell" }, `Refused: ${NOT_KEPT}: not on the allowed list (ACME).`]);
  // A call whose amount cannot be read has no action at all, kept or not.
  const blind = decide([{ tool: "pay", kind: "payment", amount: { field: "cents", unit: "cents" }, merchant: { field: "to" } }], "pay", { to: "Lucky Seven Parlour" }, money);
  assert.deepEqual([decisionLine(blind, false).action, decisionLine(blind, false).unreadable], [null, 'No amount in "cents".']);
});

test("the hook command: a switched-off agent is refused a harmless call, and the refusal is written down", () => {
  const r = run(callOf("Read", { file_path: "/x" }), full("bundle-revoked.json"));
  assert.equal(r.status, 0);
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  assert.equal(out.permissionDecision, "deny");
  assert.match(out.permissionDecisionReason, /switched off by its owner/);
  assert.equal(r.decisions[0].decision, "refuse");
  assert.equal(r.decisions[0].passport, "failed: revoked");
});

test("the hook command fails closed: no config, a broken config, or a call it cannot read is refused with exit 2", () => {
  for (const r of [run(callOf("Read", {}), null), run(callOf("Read", {}), { tools: [] }), run("not json", full("bundle-a2.json")), run({ tool_input: {} }, full("bundle-a2.json")), run(callOf("Read", {}), { ...config, directory: "/nonexistent/d.json", roots: "/nonexistent/r.json" })]) {
    assert.equal(r.status, 2);
    assert.match(r.stderr, /^Gatecheck refused this call: /);
    assert.equal(r.stdout, "");
  }
  // A registrar that cannot be reached does not open the gate: the copy on disk is used.
  const dir = mkdtempSync(join(tmpdir(), "gate-hook-"));
  const copy = join(dir, "passport.json");
  writeFileSync(copy, readFileSync(spec("bundle-a2.json")));
  const offline = run(callOf("Read", {}), full("bundle-a2.json", { passport: { file: copy, refresh: { url: "http://127.0.0.1:9/none", timeoutMs: 300 } }, requirePassport: true }));
  assert.equal(offline.status, 0);
  assert.equal(offline.stdout, "");
});

test("the clock cannot be turned back from the environment; a test clock in the config marks every line", () => {
  // The specimen passports are years stale at the machine's own time. A variable in the environment changes nothing.
  const real = run(callOf("Read", { file_path: "/x" }), full("bundle-a2.json", { requirePassport: true, testClockSeconds: undefined }), { GATE_HOOK_NOW: String(NOW) });
  const out = JSON.parse(real.stdout).hookSpecificOutput;
  assert.equal(out.permissionDecision, "deny");
  assert.match(out.permissionDecisionReason, /^Gatecheck: this agent has no passport that verifies/);
  assert.equal(real.calls[0].test_clock, undefined);
  const dry = run(callOf("Bash", { command: "rm -rf build" }), full("bundle-a2.json"));
  assert.match(JSON.parse(dry.stdout).hookSpecificOutput.permissionDecisionReason, /^\[TEST CLOCK: not a real decision\] Gatecheck/);
  assert.equal(dry.calls[0].test_clock, true);
  assert.equal(dry.decisions[0].test_clock, true);
});

test("the report to the owner's console: no command unless asked, also not inside the reason; cut to 300 characters; and the reason for a refusal", () => {
  const args = { command: `rm -rf ${"x".repeat(400)}` };
  const asked = decide("Bash", args, read("bundle-a2.json"));
  const plain = reportBody(asked, { tool: "Bash", args, at, session: "s1" }, false);
  assert.deepEqual(Object.keys(plain).sort(), ["at", "kind", "outcome", "reason", "session", "tool"], "the command stays on the machine by default");
  assert.equal(plain.kind, "Bash (deletes files)");
  assert.equal(plain.outcome, "ask");
  // The reason shown at the keyboard quotes the command. The one that leaves the machine does not.
  assert.match(asked.reason!, /This call deletes files \("rm -rf x+…"\); your policy asks a person to confirm\.$/);
  assert.equal(plain.reason, `Gatecheck (Bash (deletes files)): To a person: This call deletes files (${NOT_SENT}); your policy asks a person to confirm.`);
  assert.equal(JSON.stringify(plain).includes("rm -rf"), false, "no part of the command, in any member");
  const path = "/etc/ssh/sshd_config", edited = decide("Edit", { file_path: path }, read("bundle-a2.json"));
  assert.ok(edited.reason!.includes(path));
  assert.equal(JSON.stringify(reportBody(edited, { tool: "Edit", args: { file_path: path }, at }, false)).includes("/etc"), false, "nor a file's path");
  assert.deepEqual([reasonWithoutArguments("unchanged", decide("Read", { file_path: "/x" }, read("bundle-a2.json"))), NOT_SENT], ["unchanged", "[not sent]"]);
  const withText = reportBody(asked, { tool: "Bash", args, at }, true);
  assert.equal(withText.command!.length, 300);
  assert.equal(withText.reason, asked.reason!.slice(0, 300), "with commands: true the reason is as it was shown");
  const quiet = reportBody(decide("Read", { file_path: "/x" }, read("bundle-a2.json")), { tool: "Read", args: { file_path: "/x" }, at }, true);
  assert.deepEqual(quiet, { at: at.toISOString(), tool: "Read", kind: "Read", outcome: "pass", command: "/x" });
  const off = reportBody(decide("Bash", { command: "ls" }, read("bundle-revoked.json")), { tool: "Bash", args: { command: "ls" }, at }, false);
  assert.equal(off.outcome, "deny");
  assert.match(off.reason!, /switched off by its owner/);
});

test("the hook command reports after it has decided, and a console that is down changes nothing", async () => {
  const got: { auth: string | undefined; body: Record<string, unknown> }[] = [];
  const server = createServer((req, res) => {
    let s = "";
    req.on("data", (c) => (s += c)).on("end", () => {
      got.push({ auth: req.headers.authorization, body: JSON.parse(s) });
      res.writeHead(201, { "content-type": "application/json" }).end('{"ok":true}');
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  const dir = mkdtempSync(join(tmpdir(), "gate-report-"));
  const runHook = (cfg: Record<string, unknown>, call: Record<string, unknown>) =>
    new Promise<{ status: number | null; stdout: string }>((resolve) => {
      const at = join(dir, `c${Math.random().toString(36).slice(2)}.json`);
      writeFileSync(at, JSON.stringify({ policy: example.policy, tools: example.tools, ...cfg }));
      const p = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", fileURLToPath(new URL("../scripts/agent-hook.ts", import.meta.url)), at], { stdio: ["pipe", "pipe", "ignore"] });
      let stdout = "";
      p.stdout.on("data", (c) => (stdout += c));
      p.on("close", (status) => resolve({ status, stdout }));
      p.stdin.end(JSON.stringify(call));
    });
  try {
    const url = `http://127.0.0.1:${port}/v1/guard/events`;
    const asked = await runHook({ report: { url, token: "grd_test" } }, { tool_name: "Bash", tool_input: { command: "rm -rf build" }, session_id: "s9" });
    assert.equal(JSON.parse(asked.stdout).hookSpecificOutput.permissionDecision, "ask");
    assert.equal(got.length, 1);
    assert.equal(got[0].auth, "Bearer grd_test");
    assert.equal(got[0].body.outcome, "ask");
    assert.equal(got[0].body.kind, "Bash (deletes files)");
    assert.equal(got[0].body.session, "s9");
    assert.equal("command" in got[0].body, false, "no command without commands: true");
    await runHook({ report: { url, token: "grd_test", commands: true } }, { tool_name: "Bash", tool_input: { command: "ls -la" } });
    assert.deepEqual([got[1].body.outcome, got[1].body.command], ["pass", "ls -la"]);
  } finally {
    await new Promise((r) => server.close(r));
  }
  const down = await runHook({ report: { url: `http://127.0.0.1:${port}/v1/guard/events`, token: "grd_test", timeoutMs: 300 } }, { tool_name: "Bash", tool_input: { command: "rm -rf build" } });
  assert.equal(down.status, 0);
  assert.equal(JSON.parse(down.stdout).hookSpecificOutput.permissionDecision, "ask", "the decision does not depend on the report");
});

// Found on 27 December 2026, the day AINRA repaired the same kind of fault in its own gates (INC-2026-024): `"destructive": "deny"`
// asked a person, and let an agent with a passport go on, where its writer meant a refusal; a limit written as a text held nothing back.
test("a policy with a value of the wrong kind decides nothing: the hook refuses the call and says which rule it is", () => {
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ destructive: "deny" }, /"destructive" must be one of allow, review, refuse/],
    [{ perActionLimitCents: "$1" }, /"perActionLimitCents" must be a number of cents/],
    [{ dailyLimitCents: null }, /"dailyLimitCents" must be a number of cents/],
    [{ maxActionsPerHour: "ten" }, /"maxActionsPerHour" must be a number/],
    [{ killSwitch: "yes" }, /"killSwitch" must be true or false/],
    [{ minTier: "l2" }, /"minTier" must be one of L0/],
    [{ tierCeilingsCents: { L2: "100" } }, /"tierCeilingsCents" must be a number of cents for each tier/],
    [{ capability: { payment: "" } }, /"capability" must be a name for each kind/],
    [{ allowedInstruments: "ACME" }, /"allowedInstruments" must be a list of names/],
    [{ perActionLimit: 100 }, /names "perActionLimit", which is not a rule here/],
  ];
  for (const [wrong, says] of cases) assert.throws(() => decide("Bash", { command: "ls" }, read("bundle-a2.json"), { policy: { ...config.policy, ...wrong } as never }), says, JSON.stringify(wrong));
  // A limit that is not there: no matter for a deletion, a refusal for a call that moves money.
  const pay = { tool: "pay", kind: "payment", amount: { field: "cents", unit: "cents" } }, bare = { policy: { mode: "auto" }, tools: [...config.tools, pay] } as never;
  assert.equal(decide("Bash", { command: "rm -rf build" }, read("bundle-a2.json"), bare).outcome, "ask");
  assert.throws(() => decide("pay", { cents: 5 }, read("bundle-a2.json"), bare), /has no "perActionLimitCents", and this call moves money/);
  assert.equal(decide("Bash", { command: "rm -rf build" }, read("bundle-a2.json"), { policy: { ...config.policy, destructive: "allow", mode: "Auto" } as never }).outcome, "ask", "any mode but auto asks a person");
  assert.throws(() => decide("Bash", { command: "ls" }, undefined, { requirePassport: "" as never }), /"requirePassport" must be true or false/);
  assert.equal(decide("Bash", { command: "ls" }, read("bundle-a2.json"), { policy: { ...config.policy, _why: "a note" } as never }).outcome, "pass", "a name that starts with _ is a note");
  // The command itself, as the agent starts it.
  const dir = mkdtempSync(join(tmpdir(), "gate-hook-fault-"));
  writeFileSync(join(dir, "config.json"), JSON.stringify({ policy: { ...config.policy, destructive: "deny" }, tools: config.tools }));
  const run = spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/agent-hook.ts", import.meta.url)), join(dir, "config.json")], { input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "rm -rf data" }, cwd: dir }), encoding: "utf8" });
  assert.equal(run.status, 2, "Claude Code reads exit 2 as a refusal");
  assert.match(run.stderr, /refused this call.*"destructive" must be one of allow, review, refuse/);
});
