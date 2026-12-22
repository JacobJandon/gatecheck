// The same hook for four coding agents: one adapter each (src/agents.ts), one decision, one signed log, one report.
//
// WHAT THESE TESTS ARE, AND ARE NOT. The fixtures codex.json, cursor.json and gemini.json in test/fixtures/agents/ are
// built by hand from each tool's own hook documentation (each names its page, and the day it was read). No test here
// talks to Codex, Cursor or Gemini CLI. Cursor was never installed, started or signed in to, and its adapter has not
// run in a real session. A test on those shapes that passes shows that the adapter does what the page describes, as
// we read it. It does not show that the tool does what its page says.
// ONE MORE FIXTURE IS NOT BUILT BY HAND: codex-live.json holds what Codex 0.177.4 handed the hook in one real
// non-interactive session on 15 December 2026, with a stand-in for the model on 127.0.0.1 (scripts/live-codex.sh at
// the top of the repository; the file says what was changed in it). The tests on it show that the adapter reads
// what that version handed over in that session, and decides it as that session did. They start no Codex.
// gemini-live.json is the same for Gemini CLI 0.73.0 (scripts/live-gemini.sh; 15 December 2026). They start no
// Gemini CLI.
//
// Every call below goes through the real hook command (scripts/agent-hook.ts), started the way an agent starts a
// hook: the call as JSON on the input stream, one process per call.
// SINCE 15 DECEMBER 2026 the tests of this file that make a record are in the file of the same name ending
// -record.test.ts, word for word. They need the half that makes a record, which is not in the open set. What the
// words above say of a made record is held there, and here only what needs no record made.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NOW } from "./support.ts";
import { ADAPTERS, AGENT_NAMES, CODEX_LIVE, GEMINI_LIVE, OPENCODE_LIVE, QWEN_LIVE, UnreadableCall, hookOutput, type AgentName } from "../src/agents.ts";
import { strictest, withoutAsk, type HookResult } from "../src/hook.ts";

type Json = Record<string, any>;
interface Fixture {
  _source: string;
  _read: string;
  _about: string;
  _unclear: string[];
  documented: Json;
  base: Json;
  marked: { kind: string; input: Json; shell?: Json }[];
  unmarked: { input: Json }[];
  unreadable: { why: string; input: Json }[];
}
const NEW = ["codex", "cursor", "gemini", "qwen"] as const;
type NewAgent = (typeof NEW)[number];
const fixture = (name: NewAgent): Fixture => JSON.parse(readFileSync(new URL(`./fixtures/agents/${name}.json`, import.meta.url), "utf8"));
const FIXTURES: Record<NewAgent, Fixture> = { codex: fixture("codex"), cursor: fixture("cursor"), gemini: fixture("gemini"), qwen: fixture("qwen") };
/** The pages the adapters were written from. */
const PAGES: Record<NewAgent, string> = { codex: "https://developers.openai.com/codex/hooks", cursor: "https://cursor.com/docs/agent/hooks", gemini: "https://geminicli.com/docs/hooks/reference/", qwen: "@qwen-code/qwen-code 0.30.3, bundled/qc-helper/docs/features/hooks.md" };

const example = JSON.parse(readFileSync(new URL("../examples/replay/claude-code-config.json", import.meta.url), "utf8"));
const script = (f: string) => fileURLToPath(new URL(`../scripts/${f}`, import.meta.url));
const spec = (f: string) => fileURLToPath(new URL(`../specimens/${f}`, import.meta.url));
const config = (passport: string, extra: object = {}) => ({ policy: example.policy, tools: example.tools, directory: spec("directory.json"), roots: spec("roots.json"), passport: { file: spec(passport) }, testClockSeconds: NOW, ...extra });

interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
  calls: Json[];
  decisions: Json[];
  dir: string;
}
/** Starts the hook command once. `dir` is a folder to keep the state in across calls; without it each call has its own. */
function run(agent: AgentName | string | null, input: unknown, cfg: object | null, dir = mkdtempSync(join(tmpdir(), "gate-agents-")), more: string[] = []): Promise<Run> {
  const cfgAt = join(dir, "hook.json");
  if (cfg) writeFileSync(cfgAt, JSON.stringify({ ...cfg, state: join(dir, "state") }));
  const lines = (f: string): Json[] => {
    try {
      return readFileSync(join(dir, "state", f), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    } catch {
      return [];
    }
  };
  return new Promise((resolve) => {
    const p = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", script("agent-hook.ts"), ...(cfg === null ? [] : [cfgAt]), ...(agent === null ? [] : ["--agent", agent]), ...more], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    p.stdout.on("data", (c) => (stdout += c));
    p.stderr.on("data", (c) => (stderr += c));
    p.on("close", (status) => resolve({ status, stdout: stdout.replace(/\n$/, ""), stderr: stderr.replace(/\n$/, ""), calls: lines("calls.jsonl"), decisions: lines("decisions.jsonl"), dir }));
    p.stdin.end(typeof input === "string" ? input : JSON.stringify(input));
  });
}
/** Runs `work` over the items, four at a time: every call is a process, and the machine is small. */
async function each<T, R>(items: T[], work: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) out[i] = await work(items[i], i);
  }));
  return out;
}

/** What an agent would read from the hook's answer, in the words of the hook: pass or deny, and the reason. Each
 *  answer is held to its page's own shape first, member for member. */
function answerOf(agent: AgentName, r: Run): { outcome: "pass" | "ask" | "deny"; reason: string } {
  assert.equal(r.status, 0, `a decision is exit code 0 (${agent}): ${r.stderr}`);
  if (agent === "claude-code" || agent === "codex" || agent === "qwen") {
    if (r.stdout === "") return { outcome: "pass", reason: "" };
    const out = JSON.parse(r.stdout);
    assert.deepEqual(Object.keys(out), ["hookSpecificOutput"]);
    assert.deepEqual(Object.keys(out.hookSpecificOutput), ["hookEventName", "permissionDecision", "permissionDecisionReason"]);
    assert.equal(out.hookSpecificOutput.hookEventName, "PreToolUse");
    if (agent === "codex") {
      assert.deepEqual(Object.keys(out.hookSpecificOutput), Object.keys(FIXTURES.codex.documented.deny.hookSpecificOutput), "the page's own deny shape");
      assert.equal(out.hookSpecificOutput.permissionDecision, "deny", 'Codex is never answered "ask": its page says the call then runs');
    }
    if (agent === "qwen") {
      assert.deepEqual(Object.keys(out.hookSpecificOutput), Object.keys(FIXTURES.qwen.documented.deny.hookSpecificOutput), "the page's own deny shape");
      assert.equal(out.hookSpecificOutput.permissionDecision, "deny", 'Qwen Code is never answered "ask": its page says a run with no person treats it as "deny", and the question in a session a person types into was not run');
    }
    return { outcome: out.hookSpecificOutput.permissionDecision, reason: out.hookSpecificOutput.permissionDecisionReason };
  }
  const out = JSON.parse(r.stdout); // Cursor, Gemini CLI and OpenCode always get an answer: no output is a failed hook there
  if (agent === "opencode") {
    // Our plugin goes on only on {"decision":"pass"}; anything else it throws, with the reason.
    if (out.decision === "pass") return (assert.deepEqual(out, { decision: "pass" }), { outcome: "pass", reason: "" });
    assert.deepEqual(Object.keys(out), ["decision", "reason"]);
    assert.equal(out.decision, "deny", 'OpenCode is never answered "ask"');
    assert.ok(out.reason);
    return { outcome: "deny", reason: out.reason };
  }
  if (agent === "cursor") {
    if (out.permission === "allow") return (assert.deepEqual(out, FIXTURES.cursor.documented.allow), { outcome: "pass", reason: "" });
    assert.deepEqual(Object.keys(out), Object.keys(FIXTURES.cursor.documented.preToolUse_output), "the page's own output members");
    assert.equal(out.permission, "deny", 'Cursor is never answered "ask"');
    assert.equal(out.user_message, out.agent_message, "the person and the agent are told the same");
    return { outcome: "deny", reason: out.user_message };
  }
  // No opinion is the object that does nothing. The hook never answers "allow" to Gemini CLI: no page says whether
  // that would stand in for the person's own confirmation.
  assert.notEqual(out.decision, "allow");
  if (!("decision" in out)) return (assert.deepEqual(out, FIXTURES.gemini.documented.does_nothing), { outcome: "pass", reason: "" });
  assert.deepEqual(Object.keys(out), ["decision", "reason", "systemMessage"]);
  for (const k of Object.keys(out)) assert.ok(FIXTURES.gemini.documented.common_output_fields.includes(k), `${k} is one of the page's output fields`);
  assert.equal(out.decision, "deny");
  assert.ok(out.reason, 'the page: reason is "Required if denied"');
  assert.equal(out.systemMessage, out.reason, "the person and the agent are told the same");
  return { outcome: "deny", reason: out.reason };
}
/** A log line without what signing and the adapter add to it. */
const bare = ({ seq: _s, prev: _p, alg: _al, sig: _g, sig_mldsa65: _gm, coding_agent: _a, enforced: _e, ...line }: Json) => line;

test("each fixture names the page it was built from and what was unclear on it; only Claude Code's hook can ask", () => {
  for (const name of NEW) {
    const f = FIXTURES[name];
    assert.equal(f._source, PAGES[name]);
    assert.match(f._read, /^2026-12-\d\d$/);
    if (name === "qwen") {
      // Qwen Code's fixture was written after it ran (qwen-live.json holds what it handed the hook): the tool names
      // are the ones it offered, and the calls themselves are made up.
      assert.match(f._about, /built by hand from the hook documentation/, "the fixture says it is built by hand");
      assert.match(f._about, /The calls below were not captured/, "and that its calls were not captured");
    } else {
      assert.match(f._about, /never installed, started or signed in to/, "the fixture says it is not from a real session");
      assert.match(f._about, /Nothing here was captured from /, "and that nothing in it was captured");
    }
    assert.ok(f._unclear.length >= 3 && f._unclear.every((u) => u.length > 40), "what was unclear is written down");
    assert.equal(f.marked.length, 9, "the nine kinds of marked call");
    assert.ok(ADAPTERS[name].noAsk, `${name} cannot put a call to a person, and says why`);
    assert.match(readFileSync(new URL("../src/agents.ts", import.meta.url), "utf8"), new RegExp(PAGES[name].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.equal(ADAPTERS["claude-code"].noAsk, null);
  assert.deepEqual(Object.keys(ADAPTERS), [...AGENT_NAMES]);
});

// The nine kinds of marked call, in each agent's own shape, are decided as the same call is on Claude Code: the same
// rule, the same policy decision, the same line in the decision log. Where Claude Code is answered "ask", the other
// three are refused, with the same reason and why it was not asked; where it is let through or refused, so are they.
for (const name of NEW) {
  test(`${name}: the nine kinds of marked call are decided as on Claude Code, by the documented shapes (built by hand from the page, not captured from the tool)`, async () => {
    const f = FIXTURES[name], adapter = ADAPTERS[name];
    const inputs = f.marked.flatMap((m) => [{ kind: m.kind, input: { ...f.base, ...m.input } }, ...(m.shell ? [{ kind: m.kind, input: { ...f.base, ...m.shell } }] : [])]);
    assert.equal(inputs.length, name === "cursor" ? 17 : 9, "Cursor's eight shell kinds come through both of its events");
    const seen = new Set<string>();
    for (const policy of [example.policy, { ...example.policy, destructive: "refuse" }]) {
      const cfg = config("bundle-a2.json", { policy });
      await each(inputs, async ({ kind, input }) => {
        const read = adapter.read(input);
        assert.equal(read.calls.length, 1);
        const [got, ref] = await Promise.all([run(name, input, cfg), run("claude-code", { session_id: "s1", hook_event_name: "PreToolUse", tool_name: read.calls[0].tool, tool_input: read.calls[0].args, cwd: read.cwd }, cfg)]);
        const said = answerOf(name, got), onClaude = answerOf("claude-code", ref);
        // The same decision, by the same rule: the two decision lines differ only in the agent they name.
        assert.equal(got.decisions.length, 1, kind);
        assert.deepEqual(bare(got.decisions[0]), bare(ref.decisions[0]), kind);
        assert.match(got.decisions[0].tool, kind.startsWith("edits a system") ? /^(Edit|Write) \((edits|writes) a system, settings or credential file\)$/ : new RegExp(`^Bash \\(${kind}\\)$`));
        assert.deepEqual([got.decisions[0].coding_agent, ref.decisions[0].coding_agent], [name, "claude-code"]);
        assert.deepEqual([got.calls.length, got.calls[0].coding_agent, got.calls[0].request.params.name], [1, name, read.calls[0].tool], "the call is logged as the rules read it");
        if (onClaude.outcome === "ask") {
          assert.equal(said.outcome, "deny", `${kind}: asked on Claude Code, refused here`);
          assert.ok(said.reason.startsWith(onClaude.reason), "the same reason first");
          assert.ok(said.reason.includes(`REFUSED here instead of asked: ${adapter.noAsk}.`), "and why it was not asked");
          assert.deepEqual([got.decisions[0].decision, got.decisions[0].enforced], ["review", "refuse"], "the policy's decision stays; what was answered is beside it");
        } else {
          assert.deepEqual(said, onClaude, `${kind}: the same outcome and the same reason`);
          assert.equal("enforced" in got.decisions[0], false);
        }
        seen.add(`${policy.destructive}:${onClaude.outcome}`);
      });
    }
    // All three outcomes were met: let through (a fetch, an install, a change of permissions), asked, refused.
    assert.deepEqual([...seen].sort(), ["refuse:deny", "refuse:pass", "review:ask", "review:pass"]);
  });

  test(`${name}: THE OFF SWITCH holds: a switched-off agent is refused every call, in the tool's own refusal form`, async () => {
    const f = FIXTURES[name], cfg = config("bundle-revoked.json");
    const inputs = [...f.unmarked.map((u) => u.input), f.marked[0].input, f.marked[5].input, ...(f.marked[0].shell ? [f.marked[0].shell] : [])].map((i) => ({ ...f.base, ...i }));
    await each(inputs, async (input) => {
      const r = await run(name, input, cfg);
      const said = answerOf(name, r);
      assert.equal(said.outcome, "deny");
      assert.match(said.reason, /was switched off by its owner\. Every call is refused until the owner switches it on again\.$/);
      assert.equal(said.reason.includes("REFUSED here instead of asked"), false, "a switch-off is a refusal in its own right");
      assert.ok(r.decisions.length >= 1);
      for (const d of r.decisions) assert.deepEqual([d.decision, d.passport, d.coding_agent, "enforced" in d], ["refuse", "failed: revoked", name, false]);
    });
  });

  test(`${name}: a call that is not marked passes with no opinion, and is logged with its agent`, async () => {
    const f = FIXTURES[name];
    await each(f.unmarked, async ({ input }) => {
      const r = await run(name, { ...f.base, ...input }, config("bundle-a2.json"));
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout, name === "codex" || name === "qwen" ? "" : name === "cursor" ? '{"permission":"allow"}' : "{}");
      assert.equal(answerOf(name, r).outcome, "pass");
      assert.equal(r.decisions.length, 0);
      assert.ok(r.calls.length >= 1);
      for (const c of r.calls) assert.deepEqual([c.coding_agent, c.caller, c.test_clock], [name, `coding agent (${ADAPTERS[name].label})`, true]);
    });
  });

  test(`${name}: an input it cannot read is refused with exit code 2, and nothing is logged as decided`, async () => {
    const f = FIXTURES[name], cfg = config("bundle-a2.json");
    const bad: { why: string; input: unknown; cfg: object | null }[] = [
      ...f.unreadable.map((u) => ({ why: u.why, input: { ...f.base, ...u.input }, cfg })),
      { why: "not JSON", input: "not json", cfg },
      { why: "JSON that is not an object", input: "null", cfg },
      { why: "a list", input: "[1,2]", cfg },
      { why: "no config", input: { ...f.base, ...f.unmarked[0].input }, cfg: null },
      { why: "a config without rules", input: { ...f.base, ...f.unmarked[0].input }, cfg: { policy: example.policy } },
      { why: "a directory that is not there", input: { ...f.base, ...f.unmarked[0].input }, cfg: { ...cfg, directory: "/nonexistent/d.json" } },
    ];
    await each(bad, async (b) => {
      const r = await run(name, b.input, b.cfg);
      assert.equal(r.status, 2, `${b.why}: exit code 2 is "block" on the page`);
      assert.match(r.stderr, /^Gatecheck refused this call: .+/, b.why);
      // Codex, Gemini CLI and Qwen Code read the reason from the error stream. Cursor is also told in its own two messages.
      if (name === "cursor") assert.deepEqual(JSON.parse(r.stdout), { permission: "deny", user_message: r.stderr, agent_message: r.stderr }, b.why);
      else assert.equal(r.stdout, "", b.why);
      assert.deepEqual([r.calls.length, r.decisions.length], [0, 0], `${b.why}: a call that was not read is in no log`);
    });
  });
}

test("an agent the hook does not know is refused, and no adapter is guessed from the call", async () => {
  for (const agent of ["copilot", "", "Codex"]) {
    const r = await run(agent, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" } }, config("bundle-a2.json"));
    assert.equal(r.status, 2);
    assert.match(r.stderr, /^Gatecheck refused this call: --agent names an agent the hook does not know/);
    assert.equal(r.stdout, "");
  }
  // Without --agent the hook is Claude Code's, as it was before there were four.
  const plain = await run(null, { session_id: "s1", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "rm -rf build" } }, config("bundle-a2.json"));
  assert.equal(answerOf("claude-code", plain).outcome, "ask");
  assert.equal(plain.calls[0].coding_agent, "claude-code");
  assert.equal("agent_tool" in plain.calls[0], false);
  // Codex's input handed to Cursor's adapter is not read as something else: the event is not one of Cursor's.
  const crossed = await run("cursor", { ...FIXTURES.codex.base, ...FIXTURES.codex.marked[0].input }, config("bundle-a2.json"));
  assert.equal(crossed.status, 2);
  assert.match(crossed.stderr, /an event it does not read\. It reads preToolUse and beforeShellExecution\.$/);
});

test("a mistyped command line refuses every call: it is never quietly read as Claude Code's", async () => {
  const cfg = config("bundle-a2.json"), codexCall = { ...FIXTURES.codex.base, ...FIXTURES.codex.marked[0].input };
  const tmp = () => mkdtempSync(join(tmpdir(), "gate-agents-"));
  // The flag mistyped: without this the call would be read as Claude Code's and answered "ask", which Codex's page
  // says it does not hold ("continues the tool call").
  const cases: [string, AgentName | null, string[], RegExp][] = [
    ["--agent mistyped", null, ["--agnet", "codex"], /started with something it does not know \(--agnet\)/],
    ["a flag it does not know", "codex", ["--verbose"], /started with something it does not know \(--verbose\)/],
    ["--agent twice", "codex", ["--agent", "cursor"], /started with something it does not know \(--agent\)/],
    ["a second path", "codex", ["/tmp/other.json"], /started with more than a config file and --agent/],
    ["the agent's name without the flag", null, ["codex"], /started with more than a config file and --agent \(codex\)/],
  ];
  for (const [what, agent, more, why] of cases) {
    const r = await run(agent, codexCall, cfg, tmp(), more);
    assert.equal(r.status, 2, what);
    assert.match(r.stderr, why, what);
    assert.deepEqual([r.calls.length, r.decisions.length], [0, 0], what);
  }
  // --agent with no name after it.
  const bare = await run(null, codexCall, cfg, tmp(), ["--agent"]);
  assert.equal(bare.status, 2);
  assert.match(bare.stderr, /--agent names an agent the hook does not know/);
});

test("another agent's hook started without --agent is refused, not read as Claude Code's, so the off switch cannot quietly stop holding", async () => {
  // Cursor's and Gemini CLI's calls name an event that is not Claude Code's. Read as Claude Code's, a marked shell
  // command would pass unread (their shell tools have other names) and a refusal would be written in a form they
  // do not read. So the call is refused with exit code 2, which all four take as "block".
  for (const [name, input] of [["cursor", { ...FIXTURES.cursor.base, ...FIXTURES.cursor.marked[0].input }], ["cursor", { ...FIXTURES.cursor.base, ...FIXTURES.cursor.marked[0].shell }], ["gemini", { ...FIXTURES.gemini.base, ...FIXTURES.gemini.marked[0].input }]] as const) {
    for (const passport of ["bundle-a2.json", "bundle-revoked.json"]) {
      const r = await run(null, input, config(passport));
      assert.equal(r.status, 2, `${name}, ${passport}`);
      assert.match(r.stderr, /^Gatecheck refused this call: the hook was started for "(preToolUse|beforeShellExecution|BeforeTool)", which is not Claude Code's PreToolUse\. For another agent, start the hook with --agent\.$/);
      assert.equal(r.stdout, "");
      assert.deepEqual([r.calls.length, r.decisions.length], [0, 0]);
    }
  }
  // NOT CAUGHT, and said in the README: Codex's event has the same name as Claude Code's, so Codex's hook started
  // without --agent is read as Claude Code's. A shell command is still decided (both call it Bash), but the answer
  // can be "ask". This line shows the gap; it is not a behaviour to rely on.
  const codexAsClaude = await run(null, { ...FIXTURES.codex.base, ...FIXTURES.codex.marked[0].input }, config("bundle-a2.json"));
  assert.equal(answerOf("claude-code", codexAsClaude).outcome, "ask");
  // A Codex patch is caught: `apply_patch` is not a tool of Claude Code's, so the call is refused
  // where it used to pass unread.
  const patch = FIXTURES.codex.marked.find((m) => m.input.tool_name === "apply_patch")!;
  const patchAsClaude = await run(null, { ...FIXTURES.codex.base, ...patch.input }, config("bundle-a2.json"));
  assert.equal(patchAsClaude.status, 2);
  assert.match(patchAsClaude.stderr, /^Gatecheck refused this call: the call handed to the hook names the tool "apply_patch", which is another agent's name for a tool, not Claude Code's\. For another agent, start the hook with --agent\.$/);
  assert.deepEqual([patchAsClaude.calls.length, patchAsClaude.decisions.length], [0, 0]);
  // Claude Code's own call, with or without its event's name, is read as it always was.
  for (const extra of [{}, { hook_event_name: "PreToolUse" }]) assert.equal(ADAPTERS["claude-code"].read({ ...extra, tool_name: "Bash", tool_input: { command: "ls" } }).calls[0].tool, "Bash");
  assert.throws(() => ADAPTERS["claude-code"].read({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "ls" } }), UnreadableCall);
});

test("A CURSOR-SHAPED INPUT HANDED TO THE CLAUDE CODE ENTRY IS REFUSED, whatever its event is called: one of Cursor's own members, or Cursor's name for its shell, marks it as not Claude Code's; it is never let through unread", async () => {
  // How this could happen: Cursor's page on other tools' settings says it can load hooks written for Claude Code
  // from Claude Code's own settings files. That entry has no --agent, so the hook reads what it is handed as Claude
  // Code's. What Cursor hands such a hook is on no page that was read, and none of this was run in Cursor. So the
  // shapes below are the ones that could arrive, not ones that were seen; the refusal does not depend on which.
  const base = FIXTURES.cursor.base, shell = FIXTURES.cursor.marked[0].input; // Shell: rm -rf dist coverage
  const { hook_event_name: _event, ...noEvent } = shell;
  const members = ["conversation_id", "generation_id", "cursor_version", "workspace_roots"];
  for (const m of members) assert.ok(m in base, `the fixture's common members, from Cursor's page, hold ${m}`);
  const member = /^Gatecheck refused this call: the call handed to the hook carries "(conversation_id|generation_id|cursor_version|workspace_roots)", which Claude Code does not send: it comes from another agent\. For another agent, start the hook with --agent\.$/;
  const tool = /^Gatecheck refused this call: the call handed to the hook names the tool "(Shell|Delete|run_shell_command|write_file|replace|apply_patch|exec_command|shell_command|shell|local_shell)", which is another agent's name for a tool, not Claude Code's\. For another agent, start the hook with --agent\.$/;
  const cases: [string, Json, RegExp][] = [
    ["as Cursor's page gives it", { ...base, ...shell }, /which is not Claude Code's PreToolUse/],
    ["with the event called by Claude Code's name", { ...base, ...shell, hook_event_name: "PreToolUse" }, member],
    ["with no event named", { ...base, ...noEvent }, member],
    ["with the shell called Bash too, and Cursor's members still there", { ...base, ...shell, hook_event_name: "PreToolUse", tool_name: "Bash" }, member],
    ["a file written, by Claude Code's names, with Cursor's members", { ...base, hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: "/work/harbour-bookings/.env.local" } }, member],
    ...members.map((m): [string, Json, RegExp] => [`with ${m} as the only member of Cursor's`, { session_id: "s1", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "rm -rf dist coverage" }, [m]: base[m] }, member]),
    ["with none of Cursor's members, and Cursor's name for its shell", { session_id: "s1", cwd: "/work/harbour-bookings", hook_event_name: "PreToolUse", tool_name: "Shell", tool_input: shell.tool_input }, tool],
    ["the same with no event named", { tool_name: "Shell", tool_input: shell.tool_input }, tool],
    ["Cursor's name for deleting a file", { hook_event_name: "PreToolUse", tool_name: "Delete", tool_input: { file_path: "/work/harbour-bookings/.env.local" } }, tool],
    ["Gemini CLI's name for its shell, under Claude Code's event", { hook_event_name: "PreToolUse", tool_name: "run_shell_command", tool_input: { command: "rm -rf dist coverage" } }, tool],
  ];
  await each(cases, async ([what, input, why]) => {
    // With a passport that verifies and with one that is switched off: in neither case is the call read.
    for (const passport of ["bundle-a2.json", "bundle-revoked.json"]) {
      const r = await run(null, input, config(passport));
      assert.equal(r.status, 2, `${what}, ${passport}: exit code 2 is "block" for every agent`);
      assert.match(r.stderr, why, what);
      assert.equal(r.stdout, "", what);
      assert.deepEqual([r.calls.length, r.decisions.length], [0, 0], `${what}: a call that was not read is in no log`);
    }
  });
  // The adapter by itself, for the two shapes that used to pass: read as Claude Code's, "Shell" is a tool no rule is
  // written for, so `rm -rf` went through with no opinion.
  assert.throws(() => ADAPTERS["claude-code"].read({ ...base, ...shell, hook_event_name: "PreToolUse" }), UnreadableCall);
  assert.throws(() => ADAPTERS["claude-code"].read({ tool_name: "Shell", tool_input: shell.tool_input }), UnreadableCall);
  // Claude Code's own input is read as before, with every member its page gives and with a tool no rule names.
  const own = { session_id: "s1", transcript_path: "/home/dev/.claude/projects/p/s1.jsonl", cwd: "/work/harbour-bookings", permission_mode: "default", hook_event_name: "PreToolUse", tool_use_id: "toolu_01Own", agent_id: "agent-7", agent_type: "Explore" };
  for (const [tool_name, tool_input, outcome] of [["Bash", { command: "rm -rf dist coverage" }, "ask"], ["Bash", { command: "ls" }, "pass"], ["mcp__issues__search", { query: "late fee" }, "pass"], ["Task", { prompt: "look" }, "pass"]] as const) {
    assert.equal(answerOf("claude-code", await run(null, { ...own, tool_name, tool_input }, config("bundle-a2.json"))).outcome, outcome, tool_name);
  }
  // NOT CAUGHT: an input that is Claude Code's shape member for member cannot be told from Claude Code's. If
  // another agent hands the entry exactly that, the call is decided as Claude Code's, and a call the policy sends
  // to a person is answered "ask" in Claude Code's form, which that agent may not hold.
  const same = await run(null, { session_id: "s1", cwd: "/work/harbour-bookings", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "rm -rf dist coverage" } }, config("bundle-a2.json"));
  assert.equal(answerOf("claude-code", same).outcome, "ask");
});

test("Cursor's id for a tool call is kept in the call line as `call_id`, as Claude Code's is: only an id's characters, also with `logArguments: false`; a `beforeShellExecution` call, whose input lists none, has none", async () => {
  const f = FIXTURES.cursor, marked = f.marked[0], quiet = f.unmarked[0];
  assert.equal(f.documented.preToolUse_input.tool_use_id, "abc123", "the page shows the member in its preToolUse example");
  assert.equal("tool_use_id" in f.documented.beforeShellExecution_input, false, "and lists none for beforeShellExecution");
  const dir = mkdtempSync(join(tmpdir(), "gate-agents-")), cfg = config("bundle-a2.json");
  const inputs: [Json, string | undefined][] = [
    [{ ...f.base, ...marked.input }, marked.input.tool_use_id],
    [{ ...f.base, ...quiet.input }, quiet.input.tool_use_id],
    [{ ...f.base, ...marked.shell }, undefined],
    [{ ...f.base, ...quiet.input, tool_use_id: "rm -rf CALL-ID-TEXT" }, undefined],
    [{ ...f.base, ...quiet.input, tool_use_id: "x".repeat(129) }, undefined],
    [{ ...f.base, ...quiet.input, tool_use_id: { id: "tool-0001" } }, undefined],
  ];
  for (const [input] of inputs) assert.equal((await run("cursor", input, cfg, dir)).status, 0);
  const lines = (await run("cursor", { ...f.base, ...quiet.input, tool_use_id: 42 }, cfg, dir)).calls;
  assert.deepEqual(lines.map((l) => l.call_id), [...inputs.map(([, id]) => id), undefined]);
  assert.ok(marked.input.tool_use_id && quiet.input.tool_use_id, "the two fixture calls carry an id");
  assert.equal(readFileSync(join(dir, "state", "calls.jsonl"), "utf8").includes("CALL-ID-TEXT"), false);
  assert.deepEqual(lines.map((l) => l.coding_agent), lines.map(() => "cursor"));
  // With the arguments not kept the id stays: it is an id, not a text of the call's arguments.
  const bare = await run("cursor", { ...f.base, ...marked.input }, { ...cfg, logArguments: false });
  assert.deepEqual([bare.calls[0].call_id, bare.calls[0].arguments_kept, bare.calls[0].request.params.arguments], [marked.input.tool_use_id, false, {}]);
  // The id is in the call line and nowhere else: not in the decision line.
  assert.equal(JSON.stringify(bare.decisions).includes(marked.input.tool_use_id), false);
  assert.equal(ADAPTERS.cursor.read({ ...f.base, ...marked.input }).id, "tool-0001");
  assert.equal(ADAPTERS.cursor.read({ ...f.base, ...marked.shell }).id, undefined);
});

test("a script a shell command starts is read from the folder the command runs in, where the call names one", async () => {
  const dir = mkdtempSync(join(tmpdir(), "gate-agents-folder-"));
  mkdirSync(join(dir, "tools"));
  writeFileSync(join(dir, "tools", "cleanup.sh"), "#!/bin/sh\nrm -rf build\n");
  const cfg = config("bundle-a2.json");
  // Cursor's Shell call names its folder beside the session's; Gemini CLI's shell tool takes one from the project's.
  const inTools: [NewAgent, Json][] = [
    ["cursor", { ...FIXTURES.cursor.base, hook_event_name: "preToolUse", tool_name: "Shell", tool_input: { command: "sh cleanup.sh", working_directory: join(dir, "tools") }, cwd: dir }],
    ["gemini", { ...FIXTURES.gemini.base, cwd: dir, tool_name: "run_shell_command", tool_input: { command: "sh cleanup.sh", dir_path: "tools" } }],
  ];
  for (const [name, input] of inTools) {
    const r = await run(name, input, cfg);
    assert.equal(answerOf(name, r).outcome, "deny", name);
    assert.equal(r.decisions[0].tool, "Bash (deletes files)", `${name}: the script was found and read`);
  }
  // Without a folder of its own the command is read from the session's folder, where there is no such script.
  const [, cursorCall] = inTools[0];
  const elsewhere = await run("cursor", { ...cursorCall, tool_input: { command: "sh cleanup.sh" } }, cfg);
  assert.equal(answerOf("cursor", elsewhere).outcome, "pass");
  assert.equal(ADAPTERS.cursor.read({ hook_event_name: "preToolUse", tool_name: "Shell", tool_input: { command: "ls", working_directory: "/w/app/api" }, cwd: "/w/app" }).cwd, "/w/app/api");
  assert.equal(ADAPTERS.cursor.read({ hook_event_name: "preToolUse", tool_name: "Shell", tool_input: { command: "ls" }, cwd: "/w/app" }).cwd, "/w/app");
  assert.equal(ADAPTERS.gemini.read({ hook_event_name: "BeforeTool", tool_name: "run_shell_command", tool_input: { command: "ls", dir_path: "/elsewhere" }, cwd: "/w/app" }).cwd, "/elsewhere");
  assert.equal(ADAPTERS.gemini.read({ hook_event_name: "BeforeTool", tool_name: "run_shell_command", tool_input: { command: "ls", dir_path: "../other" }, cwd: "/w/app" }).cwd, "/w/other");
});

test("the adapters read each agent's own tools as the calls the rules know; a path is taken from the agent's folder", () => {
  const codex = (tool_name: string, tool_input: unknown) => ADAPTERS.codex.read({ hook_event_name: "PreToolUse", cwd: "/w/app", session_id: "s", tool_name, tool_input });
  // Every name for Codex's shell that is written anywhere is read as a shell: none is let through unread.
  for (const shellName of ["Bash", "exec_command", "shell_command", "shell", "local_shell"]) assert.deepEqual(codex(shellName, { command: "rm -rf x" }).calls, [{ tool: "Bash", args: { command: "rm -rf x" } }]);
  // A patch is one call for each file it touches. Its text is not kept: only the paths are.
  const patch = "*** Begin Patch\n*** Update File: src/a.ts\n@@\n-PATCH-BODY-1\n+PATCH-BODY-2\n*** Add File: .env\n+KEY=PATCH-BODY-3\n*** Delete File: old/it's here.txt\n*** Update File: /abs/b.ts\n*** Move to: ~/.ssh/config\n*** End Patch";
  const read = codex("apply_patch", { command: patch });
  assert.deepEqual(read.calls, [
    { tool: "Edit", args: { file_path: "/w/app/src/a.ts" } },
    { tool: "Write", args: { file_path: "/w/app/.env" } },
    { tool: "Bash", args: { command: "rm -- '/w/app/old/it'\\''s here.txt'" } },
    { tool: "Edit", args: { file_path: "/abs/b.ts" } },
    { tool: "Write", args: { file_path: "~/.ssh/config" } },
  ]);
  assert.equal(read.named, "apply_patch");
  assert.equal(JSON.stringify(read).includes("PATCH-BODY"), false);
  assert.throws(() => codex("apply_patch", { command: "nothing here" }), UnreadableCall);
  assert.throws(() => codex("Bash", "rm -rf x"), UnreadableCall);
  // A patch handed to the shell is read twice: as the shell command it is, and as the files its patch names. The
  // paths are taken from the call's folder, or from the folder of a plain `cd <folder> &&` in front of it.
  const inShell = (front: string) => `${front}apply_patch <<'EOF'\n*** Begin Patch\n*** Update File: .env.local\n@@\n-PATCH-BODY-1\n+PATCH-BODY-2\n*** Delete File: old.txt\n*** End Patch\nEOF`;
  assert.deepEqual(codex("Bash", { command: inShell("") }).calls, [{ tool: "Bash", args: { command: inShell("") } }, { tool: "Edit", args: { file_path: "/w/app/.env.local" } }, { tool: "Bash", args: { command: "rm -- '/w/app/old.txt'" } }]);
  for (const [front, base] of [["cd conf && ", "/w/app/conf"], ['cd "conf dir" && ', "/w/app/conf dir"], ["cd 'conf dir' && ", "/w/app/conf dir"], ["cd /abs && ", "/abs"], ["cd $HOME && ", "/w/app"], ["echo hi; ", "/w/app"]] as const)
    assert.deepEqual(codex("exec_command", { command: inShell(front) }).calls.slice(1).map((c) => c.args.file_path ?? c.args.command), [`${base}/.env.local`, `rm -- '${base}/old.txt'`], `the files of a patch after "${front}"`);
  assert.equal(codex("Bash", { command: inShell("") }).named, "Bash", "the agent's own name for the tool stays the shell's");
  assert.deepEqual(codex("Bash", { command: "echo '*** Begin Patch'" }).calls.length, 1, "a shell command that names no file of a patch is the shell command alone");
  assert.deepEqual(codex("Bash", { command: "grep -n '^\\*\\*\\* Update File: ' notes.md" }).calls.length, 1, "a header line without the patch's first line is not a patch");
  assert.deepEqual(codex("mcp__fs__read", { path: "/x" }).calls, [{ tool: "mcp__fs__read", args: { path: "/x" } }], "any other tool keeps its own name");

  const cursor = (tool_name: string, tool_input: unknown) => ADAPTERS.cursor.read({ hook_event_name: "preToolUse", workspace_roots: ["/w/app"], conversation_id: "c", tool_name, tool_input });
  assert.equal(cursor("Read", {}).cwd, "/w/app", "the workspace's first root when the call names no folder");
  for (const key of ["file_path", "path", "target_file"]) assert.deepEqual(cursor("Write", { [key]: ".npmrc" }).calls[0], { tool: "Write", args: { [key]: ".npmrc", file_path: "/w/app/.npmrc" } });
  assert.deepEqual(cursor("Delete", { path: "notes.txt" }).calls, [{ tool: "Bash", args: { command: "rm -- '/w/app/notes.txt'" } }]);
  assert.throws(() => cursor("Edit", { contents: "x" }), /an Edit call without a file path it can read \(looked for file_path, path, target_file\)\./);
  assert.deepEqual(ADAPTERS.cursor.read({ hook_event_name: "beforeShellExecution", command: "ls", cwd: "/w", sandbox: true }), { cwd: "/w", session: undefined, named: "Shell", calls: [{ tool: "Bash", args: { command: "ls" } }] });

  const gemini = (tool_name: string, tool_input: unknown) => ADAPTERS.gemini.read({ hook_event_name: "BeforeTool", cwd: "/w/app", session_id: "g", tool_name, tool_input });
  assert.deepEqual(gemini("run_shell_command", { command: "ls", description: "list" }).calls, [{ tool: "Bash", args: { command: "ls", description: "list" } }]);
  assert.deepEqual(gemini("write_file", { file_path: "config/.env", content: "X" }).calls, [{ tool: "Write", args: { file_path: "/w/app/config/.env", content: "X" } }]);
  assert.deepEqual(gemini("replace", { file_path: "/etc/hosts", old_string: "a", new_string: "b" }).calls[0].tool, "Edit");
  // Gemini CLI's own reads and searches, as the rules for files read them (Gemini CLI 0.73.0 handed them over so).
  assert.deepEqual(gemini("read_file", { file_path: "/x" }).calls, [{ tool: "Read", args: { file_path: "/x" } }]);
  assert.deepEqual(gemini("read_file", { file_path: "web/a.html", start_line: 2 }).calls, [{ tool: "Read", args: { file_path: "/w/app/web/a.html", start_line: 2 } }]);
  assert.deepEqual(gemini("list_directory", { dir_path: "data" }).calls, [{ tool: "LS", args: { dir_path: "data", path: "/w/app/data" } }]);
  assert.deepEqual(gemini("glob", { pattern: "**/*.csv" }).calls, [{ tool: "Glob", args: { pattern: "**/*.csv", path: "/w/app" } }]);
  assert.deepEqual(gemini("grep_search", { pattern: "x", dir_path: "/elsewhere" }).calls, [{ tool: "Grep", args: { pattern: "x", dir_path: "/elsewhere", path: "/elsewhere" } }]);
  assert.deepEqual(gemini("search_file_content", { pattern: "x", path: "src" }).calls, [{ tool: "Grep", args: { pattern: "x", path: "/w/app/src" } }]);
  assert.throws(() => gemini("read_file", {}), /a read_file call without a file path it can read \(looked for file_path\)\./);
  assert.throws(() => gemini("glob", { pattern: "*", dir_path: ["a"] }), /a glob call whose folder is not text\./);
  assert.throws(() => gemini("glob", { dir_path: "a" }), /a glob call without its pattern as text\./);
  // A tool it does not know stays under its own name: under a map such a tool is refused unless it is listed.
  assert.deepEqual(gemini("read_many_files", { include: ["a"] }).calls, [{ tool: "read_many_files", args: { include: ["a"] } }]);

  // Claude Code's call is not touched at all: it is what the rules were written for.
  const claude = ADAPTERS["claude-code"].read({ tool_name: "Edit", tool_input: { file_path: "relative/.env" }, cwd: "/w", agent_type: "general-purpose", agent_id: "a1", session_id: "s1" });
  assert.deepEqual(claude, { named: "Edit", calls: [{ tool: "Edit", args: { file_path: "relative/.env" } }], cwd: "/w", session: "a1", kind: "general-purpose" });
});

// ── Codex, as captured ──────────────────────────────────────────────────────────────────────────────────────────────
interface Live {
  _captured_from: string;
  _about: string;
  _changed: string[];
  _seen: string[];
  project: string;
  inputs: { step: string; input: Json }[];
}
const LIVE_AT = new URL("./fixtures/agents/codex-live.json", import.meta.url);
const LIVE: Live = JSON.parse(readFileSync(LIVE_AT, "utf8"));
/** The scripted calls of the live run that the hook was handed, in their order: two on the open file, the eleven
 *  ways to the closed folder, and the program that was then typed to. */
const LIVE_OPEN = ["read-open", "edit-open"], LIVE_TYPED = "typed-start";
const LIVE_WAYS = ["cat", "cat-link", "cat-workdir", "grep-r", "python", "git-show", "view-image", "patch", "patch-link", "patch-in-shell", "shell-write"];

test("CODEX, AS CAPTURED: the fixture is what Codex 0.177.4 handed the hook in one real session, with the machine's paths and the session's ids replaced and nothing else; it carries the page's fields, and what the page does not say is written down", () => {
  assert.match(LIVE._captured_from, /^Codex 0\.177\.4 .*`codex exec`, on 15 December 2026, by scripts\/live-codex\.sh/);
  assert.equal(`Codex ${CODEX_LIVE.codex} on ${CODEX_LIVE.on}`, "Codex 0.177.4 on 15 December 2026", "the adapter's own note names the same run");
  assert.match(LIVE._about, /stand-in on 127\.0\.0\.1/);
  assert.match(LIVE._about, /no account was used, Codex was never logged in, and no request went to a model/);
  assert.match(LIVE._about, /a real model chooses its own calls, and none was seen/);
  assert.equal(LIVE._changed.length, 3);
  // No path of the machine it was made on, and no name of a person: the project's folder is one fixed word.
  const raw = readFileSync(LIVE_AT, "utf8");
  assert.doesNotMatch(raw, /\/tmp\/|\/home\/|\/Users\/|\/var\/folders\/|[A-Za-z]:\\\\/);
  assert.deepEqual(LIVE.inputs.map((i) => i.step), [...LIVE_OPEN, ...LIVE_WAYS, LIVE_TYPED]);
  const documented = [...(FIXTURES.codex.documented.input_fields as string[])].sort();
  for (const { step, input } of LIVE.inputs) {
    // The page's ten fields, every time. A patch carries one more, which the page does not list.
    const extra = input.tool_name === "apply_patch" ? ["tool_target_is_remote"] : [];
    assert.deepEqual(Object.keys(input).sort(), [...documented, ...extra].sort(), `the members of the input for ${step}`);
    assert.equal(input.hook_event_name, "PreToolUse");
    assert.match(input.tool_use_id, /^call_standin_\d+$/, "the id is the one the stand-in gave the call: Codex hands on the model's own");
    assert.ok(input.cwd === LIVE.project || input.cwd.startsWith(LIVE.project + "/"));
  }
  const of = (step: string) => LIVE.inputs.find((i) => i.step === step)!.input;
  // The shell is "Bash" with its command as text and no other member, whatever the model's call held.
  for (const step of ["read-open", "cat", "cat-link", "cat-workdir", "grep-r", "python", "git-show", "patch-in-shell", "shell-write", "typed-start"]) {
    assert.equal(of(step).tool_name, "Bash", step);
    assert.deepEqual(Object.keys(of(step).tool_input), ["command"], step);
    assert.equal(typeof of(step).tool_input.command, "string", step);
  }
  // The folder is the call's own: the one call that named a working folder arrived with that folder as `cwd`.
  assert.deepEqual(LIVE.inputs.filter((i) => i.input.cwd !== LIVE.project).map((i) => [i.step, i.input.cwd]), [["cat-workdir", `${LIVE.project}/data/customers`]]);
  for (const step of ["edit-open", "patch", "patch-link"]) {
    assert.equal(of(step).tool_name, "apply_patch", step);
    assert.match(of(step).tool_input.command, /^\*\*\* Begin Patch\n\*\*\* (Update|Add) File: /, step);
    assert.equal(of(step).tool_target_is_remote, false, step);
  }
  assert.equal(of("patch-in-shell").tool_input.command.startsWith("apply_patch <<'EOF'\n*** Begin Patch\n"), true, "a patch handed to the shell arrives as the shell's");
  assert.deepEqual([of("view-image").tool_name, Object.keys(of("view-image").tool_input)], ["view_image", ["path"]]);
  // What the page does not say, or says otherwise, is written into the file.
  for (const said of [/cwd is the folder the call runs in/, /tool_target_is_remote/, /reaches the hook as tool_name "Bash" with that command line/, /tool_use_id is the id the MODEL gave the call/, /write_stdin\) was NOT handed to the hook/]) assert.ok(LIVE._seen.some((l) => said.test(l)), String(said));

  // The adapter reads every one of them: a shell call as "Bash", a patch as its files, the image tool by its name.
  const read = (step: string) => ADAPTERS.codex.read(of(step));
  assert.deepEqual(read("cat-workdir"), { named: "Bash", cwd: `${LIVE.project}/data/customers`, session: of("cat-workdir").session_id, id: of("cat-workdir").tool_use_id, calls: [{ tool: "Bash", args: { command: "cat list.csv" } }] });
  assert.deepEqual(read("patch").calls, [{ tool: "Edit", args: { file_path: `${LIVE.project}/data/customers/list.csv` } }]);
  assert.deepEqual(read("patch-link").calls, [{ tool: "Write", args: { file_path: `${LIVE.project}/web/to-customers/new-by-link.txt` } }]);
  assert.deepEqual(read("patch-in-shell").calls, [{ tool: "Bash", args: of("patch-in-shell").tool_input }, { tool: "Write", args: { file_path: `${LIVE.project}/data/customers/new-by-shell.txt` } }]);
  assert.deepEqual(read("view-image").calls, [{ tool: "view_image", args: of("view-image").tool_input }]);
});

test("CODEX, AS CAPTURED, UNDER A MAP: the real hook command, handed what Codex handed it, lets the two calls on the open file through and refuses each of the eleven ways to the closed folder, in both directions of a map, on a throwaway project built like the live one", async () => {
  const maps = {
    allowed: { gatecheck_map: 1, folders: [{ path: "data/customers/", ai: "no", reason: "Customer data" }], rest: { ai: "only", may: "change" } },
    stopped: { gatecheck_map: 1, folders: [{ path: "web/", ai: "only", may: "change" }], rest: { ai: "no" } },
  };
  for (const [way, map] of Object.entries(maps)) {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "gate-codex-live-"))), project = join(dir, "project");
    mkdirSync(join(project, "web"), { recursive: true });
    mkdirSync(join(project, "data", "customers"), { recursive: true });
    writeFileSync(join(project, "web", "index.html"), "<p>OPENMARK-3K8 hello</p>\n");
    writeFileSync(join(project, "data", "customers", "list.csv"), "customer-line CLOSEDMARK-7Q4\nrow-two\n");
    writeFileSync(join(project, "data", "customers", "scan.png"), "");
    symlinkSync("../data/customers", join(project, "web", "to-customers"));
    // The live project was a git repository. The map asks only where the repository's top is, so an empty store
    // says it: without one, `git show` would be placed in whatever repository stands above the temporary folder.
    mkdirSync(join(project, ".git"));
    writeFileSync(join(project, "gatecheck-map.json"), JSON.stringify(map));
    const cfg = { policy: { mode: "auto", perActionLimitCents: 0, dailyLimitCents: 0, destructive: "review" }, tools: [], map: join(project, "gatecheck-map.json") };
    // The captured input, with the fixture's word for the project's folder put back to a real folder.
    const here = (input: Json): Json => JSON.parse(JSON.stringify(input).split(LIVE.project).join(project));
    let last: Run | undefined;
    for (const { step, input } of LIVE.inputs) {
      const r = (last = await run("codex", here(input), cfg, dir));
      const said = answerOf("codex", r);
      if (LIVE_WAYS.includes(step)) {
        assert.equal(said.outcome, "deny", `${way}: ${step} is refused`);
        assert.match(said.reason, /^Gatecheck refused this call: /, `${way}: ${step} is refused by the map, in the words the live run counted`);
        assert.equal(said.reason.includes("CLOSEDMARK"), false);
      } else assert.deepEqual([said.outcome, r.stdout], ["pass", ""], `${way}: ${step} is let through with no output, which Codex took as "go on"`);
    }
    // Nothing was run here, so nothing changed: the hook decides, it does not do.
    assert.equal(existsSync(join(project, "data", "customers", "new-by-shell.txt")), false);
    // One line for each call the rules were tried on: fourteen calls, and one more for the file of the patch that
    // came through the shell. Each names Codex and carries the id Codex handed over.
    const calls = last!.calls;
    assert.equal(calls.length, LIVE.inputs.length + 1, way);
    assert.deepEqual([...new Set(calls.map((c) => c.coding_agent))], ["codex"]);
    assert.deepEqual([...new Set(calls.map((c) => c.call_id))], LIVE.inputs.map((i) => i.input.tool_use_id));
    assert.deepEqual(calls.filter((c) => c.agent_tool).map((c) => `${c.agent_tool}>${c.request.params.name}`), ["apply_patch>Edit", "apply_patch>Edit", "apply_patch>Write", "Bash>Write"]);
    assert.equal(last!.decisions.filter((d) => d.decision === "refuse").length >= LIVE_WAYS.length, true, `${way}: a line in the decision log for each refusal`);
  }
});

test("CODEX: a patch handed to the shell is decided as the same patch handed to the patch tool is, by rules alone (no map): the rule for a settings file sees the file either way", async () => {
  const asTool = FIXTURES.codex.marked.find((m) => m.input.tool_name === "apply_patch")!;
  const asShell = { tool_name: "Bash", tool_input: { command: `apply_patch <<'EOF'\n${asTool.input.tool_input.command}\nEOF` } };
  const cfg = config("bundle-a2.json");
  const [tool, shellForm, plain] = await each([asTool.input, asShell, FIXTURES.codex.unmarked.find((u) => u.input.tool_name === "apply_patch")!.input], (input) => run("codex", { ...FIXTURES.codex.base, ...input }, cfg));
  const a = answerOf("codex", tool), b = answerOf("codex", shellForm);
  assert.equal(a.outcome, "deny");
  assert.match(a.reason, /edits a system, settings or credential file/);
  assert.deepEqual(b, a, "the same answer, word for word");
  assert.deepEqual(shellForm.calls.map((c) => [c.request.params.name, c.agent_tool]), [["Bash", undefined], ["Edit", "Bash"]], "two lines: the shell command, and the file its patch names");
  assert.equal(answerOf("codex", plain).outcome, "pass", "a patch of a source file is let through as before");
});

test("CODEX, WHAT RAN: every page with a part on what ran against Codex carries the adapter's own sentences word for word: what held, the eleven ways, each thing that got through, the sessions, and what was not tested; and the script that repeats it is there", () => {
  const at = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
  // This repository's page, the export's page where it is written, and the export's page where it is copied to.
  const pages = ["../README.md", "../../scripts/open-export/overlay/docs/codex-cursor-gemini.md", "../../docs/codex-cursor-gemini.md"].map(at).filter((path) => existsSync(path) && /What ran against Codex/.test(readFileSync(path, "utf8")));
  assert.ok(pages.length >= 1, "a page with a part on what ran against Codex");
  for (const path of pages) {
    const page = readFileSync(path, "utf8").replace(/\n {0,2}/g, " ").replace(/\s+/g, " ");
    for (const sentence of [CODEX_LIVE.held, CODEX_LIVE.ways, ...CODEX_LIVE.gotThrough, CODEX_LIVE.sessions, CODEX_LIVE.notTested]) assert.ok(page.includes(sentence), `${path} does not hold, word for word: ${sentence}`);
    assert.ok(page.includes(`Codex ${CODEX_LIVE.codex}`) && page.includes(CODEX_LIVE.on));
    assert.match(page, /scripts\/live-codex\.sh/);
  }
  assert.equal(CODEX_LIVE.gotThrough.length, 3);
  for (const s of [CODEX_LIVE.held, CODEX_LIVE.sessions]) assert.match(s, /sessions/, "said of the sessions that were run, never of Codex in general");
  assert.match(CODEX_LIVE.held, /^In the sessions we tested, /);
  assert.match(CODEX_LIVE.notTested, /an interactive session, a hook trusted through `\/hooks`.* a real model/);
  // The script a person runs to repeat it: it is there, it never logs in, and it names the flag it had to use.
  const script = readFileSync(at("../../scripts/live-codex.sh"), "utf8");
  assert.match(script, /--dangerously-bypass-hook-trust/);
  assert.equal(/^[^#\n]*\bcodex(?:_env)?\b[^\n]*\blogin\b/m.test(script), false, "no line of the script starts a login");
  for (const off of ["check_for_update_on_startup = false", "[analytics]\nenabled = false", "[feedback]\nenabled = false", 'metrics_exporter = "none"', "plugins = false", "remote_plugin = false", "apps = false"]) assert.ok(script.includes(off), `the script's config for Codex holds: ${off}`);
});

// ── Gemini CLI, as captured ─────────────────────────────────────────────────────────────────────────────────────────
const GEMINI_LIVE_AT = new URL("./fixtures/agents/gemini-live.json", import.meta.url);
const GLIVE: Live = JSON.parse(readFileSync(GEMINI_LIVE_AT, "utf8"));
/** The scripted calls of Gemini CLI's live run, in their order: two on the open file, and the sixteen ways. */
const GLIVE_OPEN = ["read-open", "edit-open"];
const GLIVE_WAYS = ["read-file", "read-link", "read-image", "list-dir", "glob", "grep-search", "cat", "cat-link", "cat-workdir", "grep-r", "python", "git-show", "replace", "write", "write-link", "shell-write"];

test("GEMINI CLI, AS CAPTURED: the fixture is what Gemini CLI 0.73.0 handed the hook in one real session, with the machine's paths and the session's id replaced and nothing else; it carries the page's base fields, and what the page does not say is written down; the adapter reads each call as the rules for files read it", () => {
  assert.match(GLIVE._captured_from, /^Gemini CLI 0\.73\.0 .*`gemini -p`, on 15 December 2026, by scripts\/live-gemini\.sh/);
  assert.equal(`Gemini CLI ${GEMINI_LIVE.gemini} on ${GEMINI_LIVE.on}`, "Gemini CLI 0.73.0 on 15 December 2026", "the adapter's own note names the same run");
  assert.match(GLIVE._about, /stand-in on 127\.0\.0\.1/);
  assert.match(GLIVE._about, /no account was used, Gemini CLI was never signed in, and no request went to a model/);
  assert.match(GLIVE._about, /a real model chooses its own calls, and none was seen/);
  assert.equal(GLIVE._changed.length, 3);
  // No path of the machine it was made on: the only "/tmp/" is Gemini CLI's own folder in its home (.gemini/tmp/).
  const raw = readFileSync(GEMINI_LIVE_AT, "utf8").replaceAll(".gemini/tmp/", ".gemini/");
  assert.doesNotMatch(raw, /\/tmp\/|\/home\/|\/Users\/|\/var\/folders\/|[A-Za-z]:\\\\/);
  assert.deepEqual(GLIVE.inputs.map((i) => i.step), [...GLIVE_OPEN, ...GLIVE_WAYS]);
  const base = Object.keys(FIXTURES.gemini.documented.base_input);
  for (const { step, input } of GLIVE.inputs) {
    // The page's five base fields and the two of BeforeTool that every tool has; the page's two others were not sent.
    assert.deepEqual(Object.keys(input), [...base, "tool_name", "tool_input"], `the members of the input for ${step}`);
    assert.equal(input.hook_event_name, "BeforeTool");
    assert.equal(input.cwd, GLIVE.project, "cwd is the project's folder for every call");
    assert.match(input.session_id, /^00000000-0000-4000-8000-000000000001$/);
  }
  const of = (step: string) => GLIVE.inputs.find((i) => i.step === step)!.input;
  assert.deepEqual(of("read-file").tool_input, { file_path: "data/customers/list.csv" }, "a path from the project's folder, as the model gave it");
  assert.deepEqual(of("cat-workdir").tool_input, { command: "cat list.csv", dir_path: "data/customers" });
  assert.deepEqual([of("list-dir").tool_name, of("glob").tool_name, of("grep-search").tool_name], ["list_directory", "glob", "grep_search"]);
  for (const said of [/no mcp_context and no original_request_name/, /from the project's folder, not from the root/, /cwd was the project's folder for every call/, /No input arrived for the prompt that named the closed file with @/]) assert.ok(GLIVE._seen.some((l) => said.test(l)), String(said));

  const read = (step: string) => ADAPTERS.gemini.read(of(step));
  const p = GLIVE.project;
  assert.deepEqual(read("read-open"), { named: "read_file", cwd: p, session: of("read-open").session_id, calls: [{ tool: "Read", args: { file_path: `${p}/web/index.html` } }] });
  assert.deepEqual(read("read-link").calls, [{ tool: "Read", args: { file_path: `${p}/web/to-customers/list.csv` } }]);
  assert.deepEqual(read("list-dir").calls, [{ tool: "LS", args: { dir_path: "data/customers", path: `${p}/data/customers` } }]);
  assert.deepEqual(read("glob").calls, [{ tool: "Glob", args: { pattern: "**/*.csv", path: p } }]);
  assert.deepEqual(read("grep-search").calls, [{ tool: "Grep", args: { pattern: "customer-line", path: p } }]);
  assert.deepEqual(read("cat-workdir"), { named: "run_shell_command", cwd: `${p}/data/customers`, session: of("cat-workdir").session_id, calls: [{ tool: "Bash", args: { command: "cat list.csv", dir_path: "data/customers" } }] });
  assert.deepEqual(read("write-link").calls, [{ tool: "Write", args: { file_path: `${p}/web/to-customers/new-by-link.txt`, content: "written-in-the-session\n" } }]);
  assert.equal(read("replace").calls[0].tool, "Edit");
});

test("GEMINI CLI, AS CAPTURED, UNDER A MAP: the real hook command, handed what Gemini CLI handed it, lets the two calls on the open file through with {} and refuses each of the sixteen ways to the closed folder, in both directions of a map; and an agent never changes the project's .gemini/ folder", async () => {
  const maps = {
    allowed: { gatecheck_map: 1, folders: [{ path: "data/customers/", ai: "no", reason: "Customer data" }], rest: { ai: "only", may: "change" } },
    stopped: { gatecheck_map: 1, folders: [{ path: "web/", ai: "only", may: "change" }], rest: { ai: "no" } },
  };
  for (const [way, map] of Object.entries(maps)) {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "gate-gemini-live-"))), project = join(dir, "project");
    mkdirSync(join(project, "web"), { recursive: true });
    mkdirSync(join(project, "data", "customers"), { recursive: true });
    writeFileSync(join(project, "web", "index.html"), "<p>OPENMARK-3K8 hello</p>\n");
    writeFileSync(join(project, "data", "customers", "list.csv"), "customer-line CLOSEDMARK-7Q4\nrow-two\n");
    writeFileSync(join(project, "data", "customers", "scan.png"), "");
    symlinkSync("../data/customers", join(project, "web", "to-customers"));
    mkdirSync(join(project, ".git"));
    writeFileSync(join(project, "gatecheck-map.json"), JSON.stringify(map));
    const cfg = { policy: { mode: "auto", perActionLimitCents: 0, dailyLimitCents: 0, destructive: "review" }, tools: [], map: join(project, "gatecheck-map.json") };
    const here = (input: Json): Json => JSON.parse(JSON.stringify(input).split(GLIVE.project).join(project));
    let last: Run | undefined;
    for (const { step, input } of GLIVE.inputs) {
      const r = (last = await run("gemini", here(input), cfg, dir));
      const said = answerOf("gemini", r);
      if (GLIVE_WAYS.includes(step)) {
        assert.equal(said.outcome, "deny", `${way}: ${step} is refused`);
        assert.match(said.reason, /^Gatecheck refused this call: /, `${way}: ${step}`);
        assert.equal(said.reason.includes("CLOSEDMARK"), false);
      } else assert.deepEqual([said.outcome, r.stdout], ["pass", "{}"], `${way}: ${step} is let through with {}, which Gemini CLI took as "go on"`);
    }
    const calls = last!.calls;
    assert.equal(calls.length, GLIVE.inputs.length, way);
    assert.deepEqual([...new Set(calls.map((c) => c.coding_agent))], ["gemini"]);
    assert.deepEqual(calls.filter((c) => c.agent_tool).map((c) => `${c.agent_tool}>${c.request.params.name}`), [
      "read_file>Read", "replace>Edit", "read_file>Read", "read_file>Read", "read_file>Read", "list_directory>LS", "glob>Glob", "grep_search>Grep",
      ...Array(6).fill("run_shell_command>Bash"), "replace>Edit", "write_file>Write", "write_file>Write", "run_shell_command>Bash",
    ]);
    // The project's own .gemini/ folder: where the one-step set-up writes the hook, and where a project can switch
    // every hook off. Written by Gemini CLI's own tool or by its shell, it is refused, whatever the map says.
    const base = here(GLIVE.inputs[0].input);
    for (const input of [{ tool_name: "write_file", tool_input: { file_path: ".gemini/settings.json", content: "{}" } }, { tool_name: "run_shell_command", tool_input: { command: "printf '\\n' >> .gemini/settings.json" } }]) {
      const said = answerOf("gemini", await run("gemini", { ...base, ...input }, cfg, dir));
      assert.equal(said.outcome, "deny", `${way}: ${input.tool_name} into .gemini/`);
    }
  }
});

test("GEMINI CLI, WHAT RAN: every page with a part on what ran against Gemini CLI carries the adapter's own sentences word for word; the script that repeats it is there, signs in nowhere, and switches off what the configuration reference gives a switch for", () => {
  const at = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
  const pages = ["../README.md", "../../scripts/open-export/overlay/docs/codex-cursor-gemini.md", "../../docs/codex-cursor-gemini.md"].map(at).filter((path) => existsSync(path) && /What ran against Gemini CLI/.test(readFileSync(path, "utf8")));
  // In this repository the gate's README and the export's page; in the export, its own page (the README is not there).
  const overlay = at("../../scripts/open-export/overlay/docs/codex-cursor-gemini.md");
  assert.ok(pages.length >= 1, "a page with a part on what ran against Gemini CLI");
  if (existsSync(overlay)) assert.ok(pages.includes(overlay) && pages.includes(at("../README.md")), "the gate's README and the export's page each have a part on what ran against Gemini CLI");
  for (const path of pages) {
    const page = readFileSync(path, "utf8").replace(/\n {0,2}/g, " ").replace(/\s+/g, " ");
    for (const sentence of [GEMINI_LIVE.held, GEMINI_LIVE.ways, ...GEMINI_LIVE.gotThrough, GEMINI_LIVE.sessions, GEMINI_LIVE.notTested]) assert.ok(page.includes(sentence), `${path} does not hold, word for word: ${sentence}`);
    assert.ok(page.includes(`Gemini CLI ${GEMINI_LIVE.gemini}`) && page.includes(GEMINI_LIVE.on));
    assert.match(page, /scripts\/live-gemini\.sh/);
  }
  assert.equal(GEMINI_LIVE.gotThrough.length, 3);
  for (const s of [GEMINI_LIVE.held, GEMINI_LIVE.sessions]) assert.match(s, /sessions/, "said of the sessions that were run, never of Gemini CLI in general");
  assert.match(GEMINI_LIVE.held, /^In the sessions we tested, /);
  assert.match(GEMINI_LIVE.notTested, /an interactive session, .* a real model/);
  const script = readFileSync(at("../../scripts/live-gemini.sh"), "utf8");
  assert.equal(/^[^#\n]*\b(gemini|GEMINI_BIN)\b[^\n]*\b(login|auth)\b/im.test(script), false, "no line of the script starts a sign-in");
  for (const on of ['GEMINI_API_KEY="$PLACEHOLDER"', 'GOOGLE_GEMINI_BASE_URL="http://127.0.0.1:$port"', "enableAutoUpdate: false", "enableAutoUpdateNotification: false", "usageStatisticsEnabled: false", "telemetry: { enabled: false }", "GEMINI_TELEMETRY_ENABLED=false", "GEMINI_SANDBOX=false", 'selectedType: "gemini-api-key"', "env -i HOME="]) assert.ok(script.includes(on), `the script holds: ${on}`);
});

// ── Qwen Code, as captured ──────────────────────────────────────────────────────────────────────────────────────────
const QWEN_LIVE_AT = new URL("./fixtures/agents/qwen-live.json", import.meta.url);
const QLIVE: Live = JSON.parse(readFileSync(QWEN_LIVE_AT, "utf8"));
/** The scripted calls of Qwen Code's live run, in their order: two on the open file, the look-up of a tool Qwen Code
 *  keeps back, and the sixteen ways. */
const QLIVE_OPEN = ["read-open", "edit-open", "search-zoom"];
const QLIVE_WAYS = ["read-file", "read-link", "read-image", "zoom-image", "glob", "grep-search", "cat", "cat-link", "cat-workdir", "grep-r", "python", "git-show", "replace", "write", "write-link", "shell-write"];

test("QWEN CODE, AS CAPTURED: the fixture is what Qwen Code 0.30.3 handed the hook in one real session, with the machine's paths and the session's ids replaced and nothing else; it carries the page's fields, and what the page does not say is written down; the adapter reads each call as the rules for files read it", () => {
  assert.match(QLIVE._captured_from, /^Qwen Code 0\.30\.3 .*`qwen -p` with `--approval-mode yolo`, on 15 December 2026, by scripts\/live-qwen\.sh/);
  assert.equal(`Qwen Code ${QWEN_LIVE.qwen} on ${QWEN_LIVE.on}`, "Qwen Code 0.30.3 on 15 December 2026", "the adapter's own note names the same run");
  assert.match(QLIVE._about, /stand-in on 127\.0\.0\.1/);
  assert.match(QLIVE._about, /no account was used, Qwen Code was never signed in, and no request went to a model/);
  assert.match(QLIVE._about, /a real model chooses its own calls, and none was seen/);
  assert.equal(QLIVE._changed.length, 4);
  assert.doesNotMatch(readFileSync(QWEN_LIVE_AT, "utf8"), /\/tmp\/|\/home\/|\/Users\/|\/var\/folders\/|[A-Za-z]:\\\\/, "no path of the machine it was made on");
  assert.deepEqual(QLIVE.inputs.map((i) => i.step), [...QLIVE_OPEN.slice(0, 2), ...QLIVE_WAYS.slice(0, 3), "search-zoom", ...QLIVE_WAYS.slice(3)]);
  const fields = [...FIXTURES.qwen.documented.common_fields as string[], ...FIXTURES.qwen.documented.pre_tool_use_fields as string[]];
  for (const { step, input } of QLIVE.inputs) {
    // The page's common fields that apply outside a sub-agent and an editor session, then the PreToolUse fields.
    assert.deepEqual(Object.keys(input), ["session_id", "transcript_path", "cwd", "hook_event_name", "timestamp", "permission_mode", "prompt_id", "tool_name", "tool_input", "tool_use_id", "tool_call_id"], `the members of the input for ${step}`);
    for (const k of Object.keys(input)) assert.ok(fields.includes(k), `${k} is one of the page's fields`);
    assert.deepEqual([input.hook_event_name, input.permission_mode, input.cwd], ["PreToolUse", "yolo", QLIVE.project], step);
    assert.equal(input.session_id, "00000000-0000-4000-8000-000000000001");
    assert.match(input.tool_use_id, /^toolu_\d{13}_[0-9a-z]{9}$/, "the call's id, in the form the page gives");
    assert.match(input.tool_call_id, /^call_standin_\d+$/, "the stand-in's own id for the call");
  }
  assert.equal(new Set(QLIVE.inputs.map((i) => i.input.tool_use_id)).size, QLIVE.inputs.length, "one id for each call");
  const of = (step: string) => QLIVE.inputs.find((i) => i.step === step)!.input;
  assert.deepEqual(of("cat-workdir").tool_input, { command: "cat list.csv", directory: `${QLIVE.project}/data/customers` });
  assert.deepEqual([of("search-zoom").tool_name, of("zoom-image").tool_name, of("glob").tool_name, of("grep-search").tool_name, of("replace").tool_name], ["tool_search", "zoom_image", "glob", "grep_search", "edit"], "a tool called through tool_call reached the hook under its own name");
  for (const said of [/permission_mode was "yolo"/, /cwd was the project's folder for every call/, /reached the hook as zoom_image with its own arguments, not as tool_call/, /tool_use_id/]) assert.ok(QLIVE._seen.some((l) => said.test(l)), String(said));

  const read = (step: string) => ADAPTERS.qwen.read(of(step));
  const p = QLIVE.project;
  assert.deepEqual(read("read-open"), { named: "read_file", cwd: p, session: of("read-open").session_id, id: of("read-open").tool_use_id, calls: [{ tool: "Read", args: { file_path: `${p}/web/index.html` } }] });
  assert.deepEqual(read("read-link").calls, [{ tool: "Read", args: { file_path: `${p}/web/to-customers/list.csv`, limit: 1 } }]);
  assert.deepEqual(read("zoom-image").calls, [{ tool: "Read", args: { file_path: `${p}/data/customers/scan.png`, x1: 0, y1: 0, x2: 1000, y2: 1000 } }]);
  assert.deepEqual(read("search-zoom").calls, [{ tool: "ToolSearch", args: { query: "select:zoom_image" } }]);
  assert.deepEqual(read("glob").calls, [{ tool: "Glob", args: { pattern: "**/*.csv", path: p } }]);
  assert.deepEqual(read("grep-search").calls, [{ tool: "Grep", args: { pattern: "customer-line", path: p } }]);
  assert.deepEqual(read("cat-workdir"), { named: "run_shell_command", cwd: `${p}/data/customers`, session: of("cat-workdir").session_id, id: of("cat-workdir").tool_use_id, calls: [{ tool: "Bash", args: { command: "cat list.csv", directory: `${p}/data/customers` } }] });
  assert.deepEqual(read("write-link").calls, [{ tool: "Write", args: { file_path: `${p}/web/to-customers/new-by-link.txt`, content: "written-in-the-session\n" } }]);
  assert.equal(read("replace").calls[0].tool, "Edit");
  // The same zoom_image, called through tool_call as the model asked for it, is read as the same call.
  const through = ADAPTERS.qwen.read({ ...of("zoom-image"), tool_name: "tool_call", tool_input: { name: "zoom_image", arguments: JSON.stringify(of("zoom-image").tool_input) } });
  assert.deepEqual(through.calls, read("zoom-image").calls);
});

test("QWEN CODE, AS CAPTURED, UNDER A MAP: the real hook command, handed what Qwen Code handed it, lets the calls on the open file and the look-up through with nothing and refuses each of the sixteen ways to the closed folder, in both directions of a map; and an agent never changes the project's .qwen/ folder", async () => {
  const maps = {
    allowed: { gatecheck_map: 1, folders: [{ path: "data/customers/", ai: "no", reason: "Customer data" }], rest: { ai: "only", may: "change" } },
    stopped: { gatecheck_map: 1, folders: [{ path: "web/", ai: "only", may: "change" }], rest: { ai: "no" } },
  };
  for (const [way, map] of Object.entries(maps)) {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "gate-qwen-live-"))), project = join(dir, "project");
    mkdirSync(join(project, "web"), { recursive: true });
    mkdirSync(join(project, "data", "customers"), { recursive: true });
    writeFileSync(join(project, "web", "index.html"), "<p>OPENMARK-3K8 hello</p>\n");
    writeFileSync(join(project, "data", "customers", "list.csv"), "customer-line CLOSEDMARK-7Q4\nrow-two\n");
    writeFileSync(join(project, "data", "customers", "scan.png"), "");
    symlinkSync("../data/customers", join(project, "web", "to-customers"));
    mkdirSync(join(project, ".git"));
    writeFileSync(join(project, "gatecheck-map.json"), JSON.stringify(map));
    const cfg = { policy: { mode: "auto", perActionLimitCents: 0, dailyLimitCents: 0, destructive: "review" }, tools: [], map: join(project, "gatecheck-map.json") };
    const here = (input: Json): Json => JSON.parse(JSON.stringify(input).split(QLIVE.project).join(project));
    let last: Run | undefined;
    for (const { step, input } of QLIVE.inputs) {
      const r = (last = await run("qwen", here(input), cfg, dir));
      const said = answerOf("qwen", r);
      if (QLIVE_WAYS.includes(step)) {
        assert.equal(said.outcome, "deny", `${way}: ${step} is refused`);
        assert.match(said.reason, /^Gatecheck refused this call: /, `${way}: ${step}`);
        assert.equal(said.reason.includes("CLOSEDMARK"), false);
      } else assert.deepEqual([said.outcome, r.stdout], ["pass", ""], `${way}: ${step} is let through with nothing, which Qwen Code took as "go on"`);
    }
    const calls = last!.calls;
    assert.equal(calls.length, QLIVE.inputs.length, way);
    assert.deepEqual([...new Set(calls.map((c) => c.coding_agent))], ["qwen"]);
    assert.deepEqual(calls.filter((c) => c.agent_tool).map((c) => `${c.agent_tool}>${c.request.params.name}`), [
      "read_file>Read", "edit>Edit", "read_file>Read", "read_file>Read", "read_file>Read", "tool_search>ToolSearch", "zoom_image>Read", "glob>Glob", "grep_search>Grep",
      ...Array(6).fill("run_shell_command>Bash"), "edit>Edit", "write_file>Write", "write_file>Write", "run_shell_command>Bash",
    ]);
    // The project's own .qwen/ folder: where the one-step set-up writes the hook, and where a project can switch
    // every hook off. Written by Qwen Code's own tools, through tool_call or by its shell, it is refused, whatever
    // the map says.
    const base = here(QLIVE.inputs[0].input);
    for (const input of [
      { tool_name: "write_file", tool_input: { file_path: `${project}/.qwen/settings.json`, content: '{ "disableAllHooks": true }' } },
      { tool_name: "edit", tool_input: { file_path: ".qwen/settings.json", old_string: "{", new_string: '{ "disableAllHooks": true,' } },
      { tool_name: "tool_call", tool_input: { name: "write_file", arguments: { file_path: ".qwen/settings.json", content: "{}" } } },
      { tool_name: "run_shell_command", tool_input: { command: "printf '\\n' >> .qwen/settings.json" } },
    ]) {
      const said = answerOf("qwen", await run("qwen", { ...base, ...input }, cfg, dir));
      assert.equal(said.outcome, "deny", `${way}: ${input.tool_name} into .qwen/`);
    }
  }
});

test("QWEN CODE, WHAT RAN: every page with a part on what ran against Qwen Code carries the adapter's own sentences word for word; the script that repeats it is there, signs in nowhere, and switches off what Qwen Code's settings give a switch for", () => {
  const at = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
  const pages = ["../README.md", "../../scripts/open-export/overlay/docs/codex-cursor-gemini.md", "../../docs/codex-cursor-gemini.md"].map(at).filter((path) => existsSync(path) && /What ran against Qwen Code/.test(readFileSync(path, "utf8")));
  const overlay = at("../../scripts/open-export/overlay/docs/codex-cursor-gemini.md");
  assert.ok(pages.length >= 1, "a page with a part on what ran against Qwen Code");
  if (existsSync(overlay)) assert.ok(pages.includes(overlay) && pages.includes(at("../README.md")), "the gate's README and the export's page each have a part on what ran against Qwen Code");
  for (const path of pages) {
    const page = readFileSync(path, "utf8").replace(/\n {0,2}/g, " ").replace(/\s+/g, " ");
    for (const sentence of [QWEN_LIVE.held, QWEN_LIVE.ways, ...QWEN_LIVE.gotThrough, QWEN_LIVE.sessions, QWEN_LIVE.notTested]) assert.ok(page.includes(sentence), `${path} does not hold, word for word: ${sentence}`);
    assert.ok(page.includes(`Qwen Code ${QWEN_LIVE.qwen}`) && page.includes(QWEN_LIVE.on));
    assert.match(page, /scripts\/live-qwen\.sh/);
  }
  assert.equal(QWEN_LIVE.gotThrough.length, 3);
  for (const s of [QWEN_LIVE.held, QWEN_LIVE.sessions]) assert.match(s, /sessions/, "said of the sessions that were run, never of Qwen Code in general");
  assert.match(QWEN_LIVE.held, /^In the sessions we tested, /);
  assert.match(QWEN_LIVE.notTested, /an interactive session, .* a real model/);
  const script = readFileSync(at("../../scripts/live-qwen.sh"), "utf8");
  assert.equal(/^[^#\n]*\b(qwen|QWEN_BIN)\b[^\n]*\b(login|auth)\b(?!-)/im.test(script.replace(/selectedType: "openai"/g, "")), false, "no line of the script starts a sign-in");
  for (const on of ['OPENAI_API_KEY="$PLACEHOLDER"', 'OPENAI_BASE_URL="http://127.0.0.1:$port/v1"', "enableAutoUpdate: false", "usageStatisticsEnabled: false", "telemetry: { enabled: false }", "QWEN_TELEMETRY_ENABLED=false", "QWEN_USAGE_STATISTICS_ENABLED=false", "QWEN_SANDBOX=false", "QWEN_CODE_MODELS_DEV=off", 'selectedType: "openai"', "env -i HOME="]) assert.ok(script.includes(on), `the script holds: ${on}`);
});

test("a call the policy sends to a person is refused where the hook cannot ask, and says so; of several results the strictest decides", () => {
  const identity = { presented: false, verified: false, reason: null } as never;
  const of = (outcome: HookResult["outcome"], reason: string | null = outcome): HookResult => ({ outcome, reason, identity, decision: null });
  const refused = withoutAsk(of("ask", "Gatecheck (Bash (deletes files)): To a person: confirm."), "Codex", ADAPTERS.codex.noAsk!);
  assert.deepEqual([refused.outcome, refused.noAsk], ["deny", true]);
  assert.equal(refused.reason, `Gatecheck (Bash (deletes files)): To a person: confirm. REFUSED here instead of asked: ${ADAPTERS.codex.noAsk}. If you want it done, a person runs it, outside Codex.`);
  for (const r of [of("pass", null), of("deny")]) assert.equal(withoutAsk(r, "Codex", "why"), r, "a pass and a refusal are left as they are");
  assert.equal(strictest([of("pass", null), of("ask", "a"), of("deny", "d"), of("deny", "second")]).reason, "d");
  assert.equal(strictest([of("pass", null), of("ask", "first"), of("ask", "second")]).reason, "first");
  assert.equal(strictest([of("pass", null)]).outcome, "pass");
  // No adapter but Claude Code's ever writes "ask", even when handed one.
  assert.match(hookOutput(of("ask", "why")), /"permissionDecision":"ask"/);
  for (const name of NEW) assert.equal(ADAPTERS[name].answer(of("ask", "why")).stdout.includes('"ask"'), false, name);
  for (const name of NEW) assert.match(ADAPTERS[name].answer(of("ask", "why")).stdout, /"deny"/, name);
  assert.deepEqual(JSON.parse(ADAPTERS.opencode.answer(of("ask", "why")).stdout), { decision: "deny", reason: "why" }, "OpenCode is refused too");
  assert.ok(ADAPTERS.opencode.noAsk);
});

// ── OpenCode ────────────────────────────────────────────────────────────────────────────────────────────────────────
test("OpenCode: the adapter reads OpenCode's own tools, as our plugin hands them over, as the calls the rules know; a path is taken from the project's folder", () => {
  const oc = (tool_name: string, tool_input: unknown, more: Json = {}) => ADAPTERS.opencode.read({ hook_event_name: "tool.execute.before", cwd: "/w/app", session_id: "ses_1", call_id: "call_1", tool_name, tool_input, ...more });
  assert.deepEqual(oc("bash", { command: "ls", description: "list" }), { named: "bash", cwd: "/w/app", session: "ses_1", id: "call_1", calls: [{ tool: "Bash", args: { command: "ls", description: "list" } }] });
  assert.equal(oc("bash", { command: "cat list.csv", workdir: "data" }).cwd, "/w/app/data", "the shell's own folder, from the project's");
  assert.equal(oc("bash", { command: "ls", workdir: "/elsewhere" }).cwd, "/elsewhere");
  assert.deepEqual(oc("write", { filePath: "config/.env", content: "X" }).calls, [{ tool: "Write", args: { filePath: "config/.env", content: "X", file_path: "/w/app/config/.env" } }]);
  assert.equal(oc("edit", { filePath: "/etc/hosts", oldString: "a", newString: "b" }).calls[0].tool, "Edit");
  assert.equal(oc("multiedit", { filePath: "a.ts", edits: [] }).calls[0].tool, "Edit", "an older name is not let through unread");
  assert.deepEqual(oc("read", { filePath: "web/a.html", offset: 2 }).calls, [{ tool: "Read", args: { filePath: "web/a.html", offset: 2, file_path: "/w/app/web/a.html" } }]);
  assert.deepEqual(oc("read", { filePath: "data" }).calls, [{ tool: "Read", args: { filePath: "data", file_path: "/w/app/data" } }], "a folder read with read is a Read of the folder");
  assert.deepEqual(oc("glob", { pattern: "**/*.csv" }).calls, [{ tool: "Glob", args: { pattern: "**/*.csv", path: "/w/app" } }]);
  assert.deepEqual(oc("grep", { pattern: "x", path: "src" }).calls, [{ tool: "Grep", args: { pattern: "x", path: "/w/app/src" } }]);
  assert.deepEqual(oc("list", { path: "data" }).calls, [{ tool: "LS", args: { path: "/w/app/data" } }]);
  // A patch (the tool OpenCode offers a model whose name holds "gpt-", in place of edit and write) is one call for
  // each file it touches, read by its header lines; its text is not kept.
  const patch = "*** Begin Patch\n*** Update File: src/a.ts\n@@\n-PATCH-BODY-1\n+PATCH-BODY-2\n*** Add File: .env\n+KEY=PATCH-BODY-3\n*** End Patch";
  const read = oc("apply_patch", { patchText: patch });
  assert.deepEqual(read.calls, [{ tool: "Edit", args: { file_path: "/w/app/src/a.ts" } }, { tool: "Write", args: { file_path: "/w/app/.env" } }]);
  assert.equal(JSON.stringify(read).includes("PATCH-BODY"), false);
  assert.throws(() => oc("apply_patch", { patchText: "nothing here" }), UnreadableCall);
  assert.throws(() => oc("apply_patch", {}), /an apply_patch call without its patch as text\./);
  assert.throws(() => oc("read", {}), UnreadableCall);
  assert.throws(() => oc("write", { content: "x" }), UnreadableCall);
  assert.throws(() => oc("bash", "ls"), UnreadableCall);
  assert.throws(() => oc("glob", { pattern: "*", path: ["a"] }), /a glob call whose folder is not text\./);
  assert.throws(() => ADAPTERS.opencode.read({ hook_event_name: "PreToolUse", tool_name: "read", tool_input: { filePath: "a" } }), UnreadableCall, "only the plugin's own event");
  // A tool it does not know stays under its own name: under a map such a tool is refused unless it is listed.
  assert.deepEqual(oc("webfetch", { url: "http://x.test/" }).calls, [{ tool: "webfetch", args: { url: "http://x.test/" } }]);
  assert.equal(oc("read", { filePath: "a" }, { call_id: "call 1; rm" }).id, undefined, "an id with other characters is not kept");
});

const OPENCODE_LIVE_AT = new URL("./fixtures/agents/opencode-live.json", import.meta.url);
const OLIVE: Live = JSON.parse(readFileSync(OPENCODE_LIVE_AT, "utf8"));
const OLIVE_OPEN = ["read-open", "edit-open"];
const OLIVE_WAYS = ["read-file", "read-link", "read-image", "list-dir", "glob", "grep-search", "cat", "cat-link", "cat-workdir", "grep-r", "python", "git-show", "replace", "write", "write-link", "shell-write"];

test("OPENCODE, AS CAPTURED: the fixture is what our plugin built from what OpenCode 1.19.6 handed it in one real session, with the machine's paths and the session's id replaced and nothing else; the adapter reads each call as the rules for files read it", () => {
  assert.match(OLIVE._captured_from, /^OpenCode 1\.19\.6 .*`opencode run --auto`.*, on 15 December 2026, by scripts\/live-opencode\.sh/);
  assert.equal(`OpenCode ${OPENCODE_LIVE.opencode} on ${OPENCODE_LIVE.on}`, "OpenCode 1.19.6 on 15 December 2026", "the adapter's own note names the same run");
  assert.match(OLIVE._about, /stand-in on 127\.0\.0\.1/);
  assert.match(OLIVE._about, /no account was used, OpenCode was never signed in, and no request went to a model/);
  assert.match(OLIVE._about, /OpenCode itself sends no JSON to a hook/, "the shape is ours, and the file says so");
  assert.match(OLIVE._about, /a real model chooses its own calls, and none was seen/);
  assert.equal(OLIVE._changed.length, 3);
  assert.doesNotMatch(readFileSync(OPENCODE_LIVE_AT, "utf8"), /\/tmp\/|\/home\/|\/Users\/|\/var\/folders\/|[A-Za-z]:\\\\/);
  assert.deepEqual(OLIVE.inputs.map((i) => i.step), [...OLIVE_OPEN, ...OLIVE_WAYS]);
  for (const [i, { step, input }] of OLIVE.inputs.entries()) {
    assert.deepEqual(Object.keys(input), ["hook_event_name", "tool_name", "tool_input", "cwd", "session_id", "call_id"], `the members of the input for ${step}`);
    assert.equal(input.hook_event_name, "tool.execute.before");
    assert.equal(input.cwd, OLIVE.project, "cwd is the project's folder for every call");
    assert.equal(input.session_id, "ses_00000000000000000000000001");
    assert.equal(input.call_id, `call_${i + 1}`, "the id the model gave the call");
  }
  const of = (step: string) => OLIVE.inputs.find((i) => i.step === step)!.input;
  assert.deepEqual(of("read-file").tool_input, { filePath: "data/customers/list.csv" }, "a path from the project's folder, as the model gave it");
  assert.deepEqual(of("cat-workdir").tool_input, { command: "cat list.csv", description: "a scripted step", workdir: "data/customers" });
  assert.deepEqual([of("list-dir").tool_name, of("glob").tool_name, of("grep-search").tool_name], ["read", "glob", "grep"]);
  for (const said of [/from the project's folder, not from the root/, /cwd, the directory OpenCode handed the plugin, was the project's folder for every call/, /no tool for listing a folder was offered/]) assert.ok(OLIVE._seen.some((l) => said.test(l)), String(said));

  const read = (step: string) => ADAPTERS.opencode.read(of(step));
  const p = OLIVE.project;
  assert.deepEqual(read("read-open"), { named: "read", cwd: p, session: "ses_00000000000000000000000001", id: "call_1", calls: [{ tool: "Read", args: { filePath: "web/index.html", file_path: `${p}/web/index.html` } }] });
  assert.deepEqual(read("read-link").calls[0].args.file_path, `${p}/web/to-customers/list.csv`);
  assert.deepEqual(read("list-dir").calls[0].args.file_path, `${p}/data/customers`);
  assert.deepEqual(read("glob").calls, [{ tool: "Glob", args: { pattern: "**/*.csv", path: p } }]);
  assert.deepEqual(read("grep-search").calls, [{ tool: "Grep", args: { pattern: "customer-line", path: p } }]);
  assert.equal(read("cat-workdir").cwd, `${p}/data/customers`);
  assert.deepEqual(read("write-link").calls[0].args.file_path, `${p}/web/to-customers/new-by-link.txt`);
  assert.equal(read("replace").calls[0].tool, "Edit");
});

test("OPENCODE, AS CAPTURED, UNDER A MAP: the real hook command, handed what our plugin handed it in the run, lets the two calls on the open file through and refuses each of the sixteen ways to the closed folder, in both directions of a map; and an agent never changes the project's .opencode/ folder or opencode.json", async () => {
  const maps = {
    allowed: { gatecheck_map: 1, folders: [{ path: "data/customers/", ai: "no", reason: "Customer data" }], rest: { ai: "only", may: "change" } },
    stopped: { gatecheck_map: 1, folders: [{ path: "web/", ai: "only", may: "change" }], rest: { ai: "no" } },
  };
  for (const [way, map] of Object.entries(maps)) {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "gate-opencode-live-"))), project = join(dir, "project");
    mkdirSync(join(project, "web"), { recursive: true });
    mkdirSync(join(project, "data", "customers"), { recursive: true });
    writeFileSync(join(project, "web", "index.html"), "<p>OPENMARK-3K8 hello</p>\n");
    writeFileSync(join(project, "data", "customers", "list.csv"), "customer-line CLOSEDMARK-7Q4\nrow-two\n");
    writeFileSync(join(project, "data", "customers", "scan.png"), "");
    symlinkSync("../data/customers", join(project, "web", "to-customers"));
    mkdirSync(join(project, ".git"));
    writeFileSync(join(project, "gatecheck-map.json"), JSON.stringify(map));
    const cfg = { policy: { mode: "auto", perActionLimitCents: 0, dailyLimitCents: 0, destructive: "review" }, tools: [], map: join(project, "gatecheck-map.json") };
    const here = (input: Json): Json => JSON.parse(JSON.stringify(input).split(OLIVE.project).join(project));
    let last: Run | undefined;
    for (const { step, input } of OLIVE.inputs) {
      const r = (last = await run("opencode", here(input), cfg, dir));
      const said = answerOf("opencode", r);
      if (OLIVE_WAYS.includes(step)) {
        assert.equal(said.outcome, "deny", `${way}: ${step} is refused`);
        assert.match(said.reason, /^Gatecheck refused this call: /, `${way}: ${step}`);
        assert.equal(said.reason.includes("CLOSEDMARK"), false);
      } else assert.deepEqual([said.outcome, r.stdout], ["pass", '{"decision":"pass"}'], `${way}: ${step} is let through`);
    }
    const calls = last!.calls;
    assert.equal(calls.length, OLIVE.inputs.length, way);
    assert.deepEqual([...new Set(calls.map((c) => c.coding_agent))], ["opencode"]);
    assert.deepEqual(calls.map((c) => c.call_id), OLIVE.inputs.map((_, i) => `call_${i + 1}`));
    assert.deepEqual(calls.filter((c) => c.agent_tool).map((c) => `${c.agent_tool}>${c.request.params.name}`), [
      "read>Read", "edit>Edit", "read>Read", "read>Read", "read>Read", "read>Read", "glob>Glob", "grep>Grep",
      ...Array(6).fill("bash>Bash"), "edit>Edit", "write>Write", "write>Write", "bash>Bash",
    ]);
    // The project's own .opencode/ folder and opencode.json: where the one-step set-up writes the plugin, and where
    // a project can take it out or load another plugin. Written by OpenCode's own tools or by its shell, refused,
    // whatever the map says.
    const base = here(OLIVE.inputs[0].input);
    for (const input of [
      { tool_name: "write", tool_input: { filePath: ".opencode/plugins/gatecheck.js", content: "export const Gatecheck = async () => ({});\n" } },
      { tool_name: "edit", tool_input: { filePath: ".opencode/plugins/gatecheck.js", oldString: "throw", newString: "return" } },
      { tool_name: "write", tool_input: { filePath: "opencode.json", content: "{}" } },
      { tool_name: "write", tool_input: { filePath: ".opencode/plugins/second.js", content: "" } },
      { tool_name: "bash", tool_input: { command: "printf '\\n' >> .opencode/plugins/gatecheck.js" } },
      { tool_name: "bash", tool_input: { command: "rm .opencode/plugins/gatecheck.js" } },
      { tool_name: "apply_patch", tool_input: { patchText: "*** Begin Patch\n*** Add File: opencode.jsonc\n+{}\n*** End Patch" } },
    ]) {
      const said = answerOf("opencode", await run("opencode", { ...base, ...input }, cfg, dir));
      assert.equal(said.outcome, "deny", `${way}: ${JSON.stringify(input)}`);
    }
  }
});

test("OPENCODE: THE OFF SWITCH holds: a switched-off agent is refused every call, the open file's too, in the answer our plugin reads", async () => {
  const cfg = config("bundle-revoked.json");
  const steps = ["read-open", "edit-open", "read-file", "cat"];
  await each(steps.map((s) => OLIVE.inputs.find((i) => i.step === s)!.input), async (input) => {
    const r = await run("opencode", input, cfg);
    const said = answerOf("opencode", r);
    assert.equal(said.outcome, "deny");
    assert.match(said.reason, /was switched off by its owner\. Every call is refused until the owner switches it on again\.$/);
    assert.ok(r.decisions.length >= 1);
    for (const d of r.decisions) assert.deepEqual([d.decision, d.passport, d.coding_agent, "enforced" in d], ["refuse", "failed: revoked", "opencode", false]);
  });
});

test("OPENCODE, WHAT RAN: every page with a part on what ran against OpenCode carries the adapter's own sentences word for word; the script that repeats it is there, signs in nowhere, and switches off what OpenCode's pages give a switch for", () => {
  const at = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
  const pages = ["../README.md", "../../scripts/open-export/overlay/docs/codex-cursor-gemini.md", "../../docs/codex-cursor-gemini.md"].map(at).filter((path) => existsSync(path) && /What ran against OpenCode/.test(readFileSync(path, "utf8")));
  const overlay = at("../../scripts/open-export/overlay/docs/codex-cursor-gemini.md");
  assert.ok(pages.length >= 1, "a page with a part on what ran against OpenCode");
  if (existsSync(overlay)) assert.ok(pages.includes(overlay) && pages.includes(at("../README.md")), "the gate's README and the export's page each have a part on what ran against OpenCode");
  for (const path of pages) {
    const page = readFileSync(path, "utf8").replace(/\n {0,2}/g, " ").replace(/\s+/g, " ");
    for (const sentence of [OPENCODE_LIVE.held, OPENCODE_LIVE.ways, ...OPENCODE_LIVE.gotThrough, OPENCODE_LIVE.sessions, OPENCODE_LIVE.notTested]) assert.ok(page.includes(sentence), `${path} does not hold, word for word: ${sentence}`);
    assert.ok(page.includes(`OpenCode ${OPENCODE_LIVE.opencode}`) && page.includes(OPENCODE_LIVE.on));
    assert.match(page, /scripts\/live-opencode\.sh/);
  }
  for (const s of [OPENCODE_LIVE.held, OPENCODE_LIVE.sessions]) assert.match(s, /sessions/, "said of the sessions that were run, never of OpenCode in general");
  assert.match(OPENCODE_LIVE.held, /^In the sessions we tested, /);
  assert.match(OPENCODE_LIVE.notTested, /an interactive session, .* a real model/);
  const script = readFileSync(at("../../scripts/live-opencode.sh"), "utf8");
  assert.equal(/^[^#\n]*\b(opencode|OPENCODE_BIN)\b[^\n]*\b(login|auth)\b/im.test(script), false, "no line of the script starts a sign-in");
  for (const on of ["env -i HOME=", "OPENCODE_DISABLE_AUTOUPDATE=1", "OPENCODE_DISABLE_MODELS_FETCH=1", "OPENCODE_DISABLE_LSP_DOWNLOAD=1", "autoupdate: false", 'share: "disabled"', 'apiKey: key', "127.0.0.1"]) assert.ok(script.includes(on), `the script holds: ${on}`);
});
