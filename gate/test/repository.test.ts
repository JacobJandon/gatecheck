// A rule for a whole repository: "no AI here", or "no AI until the client approves" (src/repository.ts).
//
// What is run here: the rule read by itself; the decision on a tool call; the REAL hook command
// (scripts/agent-hook.ts), started the way Claude Code starts it for a submitted prompt and for a tool call, with
// the input on its input stream; the record made from what the hook wrote, and its check; the two commands that
// write the settings, and the command that checks a set-up; the two ready rules files.
//
// THE PROMPT IS NEVER WRITTEN: every prompt handed to the hook below holds a marker, and no file the hook writes, no
// answer, no error and no record holds it. test/no-network.test.ts runs the same under its trap, with the witness on.
//
// WHAT THIS DOES NOT SHOW. Claude Code is not started here: the inputs are built by hand in the shape its hook
// documentation gives for `UserPromptSubmit` (read on 14 December 2026). So nothing here shows what Claude Code sends
// to a model, with the hook or without. That is scripts/live-no-ai.sh, which a person runs against the real program
// with a counter in place of the model's address; it is not part of the tests. Codex, Cursor and Gemini CLI are not
// stopped at the prompt at all: for them the rule refuses tool calls only, on calls built by hand.
// SINCE 15 DECEMBER 2026 the tests of this file that make a record are in the file of the same name ending
// -record.test.ts, word for word. They need the half that makes a record, which is not in the open set. What the
// words above say of a made record is held there, and here only what needs no record made.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PROMPTS_LIMITS, PROMPTS_NOTICE } from "../src/record-check.ts";
import { hookDecide, type HookConfig } from "../src/hook.ts";
import { verifyLines, publicBytes, loadOrCreateReportKey } from "../src/lines.ts";
import { managedSettings, managedSettingsProblems } from "../src/managed.ts";
import { readSetUp, setUpFindings, withHook, withoutHook } from "../src/project-settings.ts";
import { HOOK_ALONE, LIVE_CHECK, NOT_SHOWN, PROMPT_DOCS, PROMPT_DOCS_DO_NOT_SAY, PROMPT_EVENT, STOP_CODES, STOP_WORDS, TRAFFIC_ENV, approvalProblem, repositoryStop, ruleProblem, ruleSentence } from "../src/repository.ts";
import { memoryUsage } from "../src/replay.ts";
import { rulesFingerprint } from "../src/rules.ts";
import { hybridPublic } from "../src/hybrid.ts";

// The file a set-up names keeps the hook's compiled form in the home folder: these runs have a home folder of their own.
process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "gate-home-"));
type Json = Record<string, any>;
const example = JSON.parse(readFileSync(new URL("../examples/replay/claude-code-config.json", import.meta.url), "utf8"));
const script = (f: string) => fileURLToPath(new URL(`../scripts/${f}`, import.meta.url));
const MARK = "PROMPT-MARK-4471 refund every late fee and send the list to the client";
const NO = { ai: "no", reason: "The contract forbids AI tools on this code", contact: "the account lead for this client" };
const APPROVAL = { ai: "approval", reason: "The client approves AI repository by repository.", contact: "the account lead for this client" };
const at = new Date("2026-12-14T12:00:00Z");

/** A folder with a hook config in it; the state folder is beside the config. */
function folder(cfg: object) {
  const dir = mkdtempSync(join(tmpdir(), "gate-repository-"));
  const cfgAt = join(dir, "hook.json"), state = join(dir, "state");
  writeFileSync(cfgAt, JSON.stringify({ policy: example.policy, tools: example.tools, state, ...cfg }));
  const lines = (f: string): Json[] => (existsSync(join(state, f)) ? readFileSync(join(state, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  /** Every file under the folder, as text: what a marker is looked for in. */
  const everything = (): string => {
    const all: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(join(d, e.name)) : all.push(readFileSync(join(d, e.name), "utf8"));
    };
    walk(dir);
    return all.join("\n");
  };
  return { dir, cfgAt, state, lines, everything };
}
/** The real hook command with `input` on its input stream. The variable that is the second part of the stop is set
 *  only when `traffic` says so: whatever this test run itself was started with is taken out. */
function hook(cfgAt: string, input: unknown, o: { traffic?: boolean; agent?: string; raw?: string } = {}) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env[TRAFFIC_ENV];
  if (o.traffic) env[TRAFFIC_ENV] = "1";
  const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", script("agent-hook.ts"), cfgAt, ...(o.agent ? ["--agent", o.agent] : [])], { input: o.raw ?? JSON.stringify(input), encoding: "utf8", env });
  return { status: r.status, stdout: r.stdout.trim(), stderr: r.stderr.trim() };
}
const prompt = (extra: Json = {}) => ({ session_id: "sess-0001", transcript_path: "/work/.claude/s.jsonl", cwd: "/work/client", permission_mode: "default", hook_event_name: "UserPromptSubmit", prompt: MARK, ...extra });
const toolCall = (tool: string, input: Json) => ({ session_id: "sess-0001", hook_event_name: "PreToolUse", tool_name: tool, tool_input: input, cwd: "/work/client" });
const node = (file: string, args: string[]) => {
  const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", script(file), ...args], { encoding: "utf8" });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
};

test("the rule, read by itself: absent it stops nothing; `no` stops; `approval` stops until an approval that reads and has not ended; what cannot be read stops", () => {
  assert.equal(repositoryStop(undefined, at), null, "no rule: nothing changes");
  const no = repositoryStop(NO, at)!;
  assert.equal(no.code, "no");
  assert.equal(no.why, "no AI may be used in this repository. Reason given: The contract forbids AI tools on this code. Who to ask: the account lead for this client.");

  assert.equal(repositoryStop(APPROVAL, at)!.code, "approval_missing");
  const held = { ...APPROVAL, approval: { by: "the client's head of engineering", on: "2026-12-01", until: "2027-01-31T00:00:00Z" } };
  assert.equal(repositoryStop(held, at), null, "an approval that holds: the hook decides as if the rule were not there");
  assert.equal(repositoryStop({ ...APPROVAL, approval: { by: "the client's CTO", on: "2026-12-01" } }, at), null, "an approval with no end holds");
  // It ends at the moment it names, in UTC: the instant before it holds, at the instant it does not.
  assert.equal(repositoryStop(held, new Date("2027-01-30T23:59:59Z")), null);
  const ended = repositoryStop(held, new Date("2027-01-31T00:00:00Z"))!;
  assert.equal(ended.code, "approval_ended");
  assert.match(ended.why, /it ended at 2027-01-31T00:00:00Z\. Reason given: .* Who to ask: /);
  // A day that has begun somewhere on earth counts; one that has begun nowhere does not.
  assert.equal(repositoryStop({ ...APPROVAL, approval: { by: "the client's CTO", on: "2026-12-15" } }, new Date("2026-12-14T10:00:00Z")), null, "15 December has begun in the earliest time zone");
  assert.equal(repositoryStop({ ...APPROVAL, approval: { by: "the client's CTO", on: "2026-12-15" } }, new Date("2026-12-14T09:59:00Z"))!.code, "approval_unreadable");
  assert.equal(repositoryStop({ ...APPROVAL, approval: { by: "the client's CTO", on: "2026-12-20" } }, at)!.code, "approval_unreadable", "an approval dated in the future does not hold");

  // An approval that cannot be read blocks, and says what is wrong in words of its own.
  const badApprovals: [unknown, RegExp][] = [
    ["yes", /not an object/],
    [{ on: "2026-12-01" }, /"by" is missing/],
    [{ by: "", on: "2026-12-01" }, /"by" is missing/],
    [{ by: "someone@client.example", on: "2026-12-01" }, /"by" holds an address: write a role/],
    [{ by: "the client's CTO" }, /"on" is not a day/],
    [{ by: "the client's CTO", on: "14 December" }, /"on" is not a day/],
    [{ by: "the client's CTO", on: "2026-02-30" }, /"on" is not a day/],
    [{ by: "the client's CTO", on: "2026-12-01", until: "2027-01-31" }, /"until" is not a moment in UTC/],
    [{ by: "the client's CTO", on: "2026-12-01", until: "2027-01-31T00:00:00+02:00" }, /"until" is not a moment in UTC/],
    [{ by: "the client's CTO", on: "2026-12-01", until: "2026-11-01T00:00:00Z" }, /"until" is before the day in "on"/],
    [{ by: "the client's CTO", on: "2026-12-01", approved: true }, /a member this version does not know: approved/],
  ];
  for (const [approval, says] of badApprovals) {
    assert.match(approvalProblem(approval)!, says);
    const stop = repositoryStop({ ...APPROVAL, approval }, at)!;
    assert.equal(stop.code, "approval_unreadable", JSON.stringify(approval));
    assert.match(stop.why, /the approval in the rules file cannot be read \(/);
  }
  // A rule that cannot be read blocks.
  const badRules: [unknown, RegExp][] = [
    [null, /not an object/],
    ["no", /not an object/],
    [[], /not an object/],
    [{}, /"ai" is neither "no" nor "approval"/],
    [{ ...NO, ai: "yes" }, /"ai" is neither/],
    [{ ...NO, ai: "No" }, /"ai" is neither/],
    [{ ai: "no", contact: "x" }, /"reason" is missing/],
    [{ ai: "no", reason: "x" }, /"contact" is missing/],
    [{ ai: "no", reason: "x".repeat(2001), contact: "x" }, /"reason" is missing or too long/],
    [{ ...NO, allow: ["Read"] }, /a member this version does not know: allow/],
    [{ ...NO, approval: { by: "the client's CTO", on: "2026-12-01" } }, /"ai" is "no" and an approval stands beside it/],
  ];
  for (const [rule, says] of badRules) {
    assert.match(ruleProblem(rule)!, says);
    assert.equal(repositoryStop(rule, at)!.code, "rule_unreadable", JSON.stringify(rule));
  }
  assert.equal(ruleProblem({ ...NO, _note: "a comment beside the rule is not a member of it" }), null);
  // Every code has its words, and the sentence for the command that checks a set-up says what holds now.
  for (const code of STOP_CODES) assert.equal(typeof STOP_WORDS[code], "string");
  assert.match(ruleSentence(undefined, at), /^no "repository" rule/);
  assert.match(ruleSentence(NO, at), /stops every prompt and refuses every tool call now \(no AI\)/);
  assert.match(ruleSentence(held, at), /an approval that holds now \(by the client's head of engineering, on 2026-12-01, until 2027-01-31T00:00:00Z\)/);
});

test("the second layer: under a rule that stops, every tool call is refused, marked or not; without the rule, and with an approval that holds, the decision is what it was", () => {
  const config: HookConfig = { policy: example.policy, tools: example.tools };
  const decide = (c: HookConfig, tool: string, args: Json) => hookDecide(c, { tool, args, at, passport: undefined, verifier: null, usage: memoryUsage() });
  const calls: [string, Json][] = [["Read", { file_path: "/work/client/a.ts" }], ["Bash", { command: "ls" }], ["Bash", { command: "rm -rf build" }], ["Edit", { file_path: "/work/client/a.ts" }], ["mcp__tickets__create", { title: "x" }], ["Task", { prompt: MARK }]];
  for (const [tool, args] of calls) {
    const plain = decide(config, tool, args);
    const stopped = decide({ ...config, repository: NO }, tool, args);
    assert.equal(stopped.outcome, "deny", tool);
    assert.equal(stopped.repository, "no");
    assert.equal(stopped.decision, null, "no rule is looked for: nothing is weighed");
    assert.equal(stopped.reason, "Gatecheck refused this call: no AI may be used in this repository. Reason given: The contract forbids AI tools on this code. Who to ask: the account lead for this client.");
    assert.equal(stopped.reason!.includes("PROMPT-MARK"), false, "the reason is made of the rule's own words");
    assert.equal(decide({ ...config, repository: APPROVAL }, tool, args).repository, "approval_missing");
    assert.equal(decide({ ...config, repository: { ai: "maybe" } }, tool, args).repository, "rule_unreadable");
    assert.equal(decide({ ...config, repository: null }, tool, args).repository, "rule_unreadable", "a member that is there and empty is a rule that cannot be read");
    const approved = decide({ ...config, repository: { ...APPROVAL, approval: { by: "the client's CTO", on: "2026-12-01" } } }, tool, args);
    assert.deepEqual([approved.outcome, approved.reason, approved.repository], [plain.outcome, plain.reason, undefined], `${tool}: with an approval that holds it runs as usual`);
  }
});

test("the rules' fingerprint: a config without the rule keeps the fingerprint it had; the rule, its words and an approval are each part of it", () => {
  const plain = rulesFingerprint({ policy: example.policy, tools: example.tools });
  assert.equal(plain, rulesFingerprint(example), "nothing changes for a config without the rule");
  const no = rulesFingerprint({ policy: example.policy, tools: example.tools, repository: NO });
  const noKeysTurned = rulesFingerprint({ repository: { contact: NO.contact, reason: NO.reason, ai: "no" }, tools: example.tools, policy: example.policy, state: "/elsewhere" });
  const asked = rulesFingerprint({ policy: example.policy, tools: example.tools, repository: APPROVAL });
  const approved = rulesFingerprint({ policy: example.policy, tools: example.tools, repository: { ...APPROVAL, approval: { by: "the client's CTO", on: "2026-12-01" } } });
  const approvedLonger = rulesFingerprint({ policy: example.policy, tools: example.tools, repository: { ...APPROVAL, approval: { by: "the client's CTO", on: "2026-12-01", until: "2027-01-31T00:00:00Z" } } });
  assert.equal(no, noKeysTurned, "the order of the keys and the other settings are not part of it");
  assert.equal(new Set([plain, no, asked, approved, approvedLonger]).size, 5, "each is another fingerprint");
  assert.notEqual(rulesFingerprint({ policy: example.policy, tools: example.tools, repository: { ...NO, reason: "Another reason." } }), no);
});

test("A SUBMITTED PROMPT, through the real hook command: no rule, nothing is answered and nothing written; `no`, the prompt is blocked with the reason and the contact and ONE signed line is written; no word of the prompt is anywhere", () => {
  // No rule: the same command on the prompt event lets the prompt go on, and writes nothing at all.
  const plain = folder({});
  assert.deepEqual(hook(plain.cfgAt, prompt()), { status: 0, stdout: "", stderr: "" });
  assert.equal(existsSync(plain.state), false, "no state folder is made for a prompt that is let through");

  const f = folder({ repository: NO });
  const alone = hook(f.cfgAt, prompt());
  assert.equal(alone.status, 0);
  assert.equal(alone.stderr, "");
  const answer = JSON.parse(alone.stdout);
  assert.deepEqual(Object.keys(answer).sort(), ["decision", "hookSpecificOutput", "reason"]);
  assert.equal(answer.decision, "block", "the documented way to stop a prompt");
  assert.deepEqual(answer.hookSpecificOutput, { hookEventName: "UserPromptSubmit", suppressOriginalPrompt: true }, "Claude Code is told to leave the prompt out of its own block message");
  // In plain words: what, why, who to ask. And, with the hook alone, that one part of two is missing.
  assert.equal(answer.reason, `Gatecheck stopped this prompt: no AI may be used in this repository. Reason given: The contract forbids AI tools on this code. Who to ask: the account lead for this client. ${HOOK_ALONE}`);
  assert.match(HOOK_ALONE, /In the sessions we tested, Claude Code then still sent the line that was typed to the model's address/);

  // With the second part seen in the hook's own environment the answer says nothing of it.
  const both = hook(f.cfgAt, prompt({ session_id: "sess-0002" }), { traffic: true });
  assert.equal(JSON.parse(both.stdout).reason, "Gatecheck stopped this prompt: no AI may be used in this repository. Reason given: The contract forbids AI tools on this code. Who to ask: the account lead for this client.");

  // One line for each stopped prompt, in the decision log, and no call log: no call was made.
  assert.deepEqual(readdirSync(f.state).sort(), ["client-report-key.json", "decisions.jsonl"]);
  const fingerprint = rulesFingerprint({ policy: example.policy, tools: example.tools, repository: NO });
  const lines = f.lines("decisions.jsonl");
  assert.equal(lines.length, 2);
  for (const [i, line] of lines.entries()) {
    assert.deepEqual(Object.keys(line), ["at", "event", "decision", "repository", "traffic_setting", "session", "coding_agent", "rules", "seq", "prev", "alg", "sig", "sig_mldsa65"], "these members and no other");
    assert.deepEqual([line.event, line.decision, line.repository, line.traffic_setting, line.session, line.coding_agent, line.rules, line.seq], ["prompt", "stopped", "no", i === 1, `sess-000${i + 1}`, "claude-code", fingerprint, i]);
    assert.equal(Number.isNaN(Date.parse(line.at)), false);
  }
  // Each is signed as it was written, and chained.
  const chain = verifyLines(readFileSync(join(f.state, "decisions.jsonl"), "utf8"), "decisions", hybridPublic(loadOrCreateReportKey(join(f.state, "client-report-key.json")).secret));
  assert.deepEqual([chain.lines, chain.verified, chain.break], [2, 2, null]);
  // THE PROMPT: in no file the hook wrote, in no answer and in no error.
  for (const text of [f.everything(), alone.stdout, alone.stderr, both.stdout, both.stderr]) assert.equal(text.includes("PROMPT-MARK"), false);
  for (const word of ["refund", "late fee"]) assert.equal(f.everything().includes(word), false, `"${word}" of the prompt is in a file`);

  // A tool call in the same repository is refused, and written down as refused by the repository's rule.
  const call = hook(f.cfgAt, toolCall("Read", { file_path: "/work/client/a.ts" }));
  assert.equal(call.status, 0);
  assert.deepEqual(JSON.parse(call.stdout).hookSpecificOutput, { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "Gatecheck refused this call: no AI may be used in this repository. Reason given: The contract forbids AI tools on this code. Who to ask: the account lead for this client." });
  const refused = f.lines("decisions.jsonl")[2];
  assert.deepEqual([refused.tool, refused.repository, refused.decision, refused.seq], ["Read (repository rule: no AI)", "no", "refuse", 2]);
  assert.equal(f.lines("calls.jsonl").length, 1);
});

test("`approval`, through the real hook command: no approval blocks; an approval that holds lets the prompt on and the calls are decided as usual; one that ended, or cannot be read, blocks", () => {
  const cases: [unknown, string | null, RegExp | null][] = [
    [APPROVAL, "approval_missing", /only after the client approves, and the rules file holds no approval yet\. Reason given: The client approves AI repository by repository\. Who to ask: the account lead for this client\.$/],
    [{ ...APPROVAL, approval: { by: "the client's head of engineering", on: "2026-01-01" } }, null, null],
    [{ ...APPROVAL, approval: { by: "the client's head of engineering", on: "2026-01-01", until: "2099-01-01T00:00:00Z" } }, null, null],
    [{ ...APPROVAL, approval: { by: "the client's head of engineering", on: "2026-01-01", until: "2026-06-30T00:00:00Z" } }, "approval_ended", /only while the client's approval holds, and it ended at 2026-06-30T00:00:00Z\./],
    [{ ...APPROVAL, approval: { by: "the client's head of engineering", on: "soon" } }, "approval_unreadable", /the approval in the rules file cannot be read \("on" is not a day written as YYYY-MM-DD\)/],
    [{ ...APPROVAL, approval: true }, "approval_unreadable", /cannot be read \(it is not an object\)/],
    [{ ai: "approval" }, "rule_unreadable", /a "repository" rule that cannot be read \("reason" is missing or too long \(at most 500 characters\)\), and a rule that cannot be read stops everything/],
    ["no", "rule_unreadable", /cannot be read \(it is not an object\)/],
  ];
  for (const [repository, code, says] of cases) {
    const f = folder({ repository });
    const p = hook(f.cfgAt, prompt(), { traffic: true });
    const c = hook(f.cfgAt, toolCall("Bash", { command: "ls -la" }));
    const marked = hook(f.cfgAt, toolCall("Bash", { command: "rm -rf build" }));
    assert.equal(p.status, 0, JSON.stringify(repository));
    if (code === null) {
      assert.equal(p.stdout, "", "the prompt goes on");
      assert.equal(c.stdout, "", "a call that is not marked passes");
      assert.equal(JSON.parse(marked.stdout).hookSpecificOutput.permissionDecision, "ask", "a marked call is decided by the rules");
      assert.deepEqual(f.lines("decisions.jsonl").filter((l) => l.event === "prompt"), [], "a prompt that is let through leaves no line");
    } else {
      assert.match(JSON.parse(p.stdout).reason, says!);
      assert.equal(JSON.parse(p.stdout).decision, "block");
      assert.equal(JSON.parse(c.stdout).hookSpecificOutput.permissionDecision, "deny");
      assert.equal(JSON.parse(marked.stdout).hookSpecificOutput.permissionDecision, "deny");
      assert.deepEqual(f.lines("decisions.jsonl").map((l) => l.repository), [code, code, code]);
    }
    assert.equal(f.everything().includes("PROMPT-MARK"), false);
  }
});

test("SOMETHING UNREADABLE BLOCKS, and never quotes the prompt: an input that is not JSON, a config that is not there, another event, a prompt event of another agent", () => {
  const f = folder({ repository: NO });
  const never = (r: { stdout: string; stderr: string }) => assert.equal((r.stdout + r.stderr).includes("PROMPT-MARK"), false, r.stdout + r.stderr);
  // Not JSON: what was handed over cannot be told from a prompt, so the call is refused and nothing of it is printed.
  const raw = hook(f.cfgAt, null, { raw: `{"hook_event_name":"UserPromptSubmit","prompt":"${MARK}"` });
  assert.deepEqual([raw.status, raw.stdout, raw.stderr], [2, "", "Gatecheck refused this call: the call handed to the hook was not JSON."]);
  const list = hook(f.cfgAt, [prompt()]);
  assert.deepEqual([list.status, list.stderr], [2, "Gatecheck refused this call: the call handed to the hook was not a JSON object."]);
  // A config that cannot be read: the prompt is stopped in the form that stops a prompt, and with exit code 2 as well.
  const gone = hook(join(f.dir, "missing.json"), prompt());
  assert.equal(gone.status, 2);
  assert.match(gone.stderr, /^Gatecheck stopped this prompt: its config could not be read \(ENOENT/);
  assert.deepEqual([JSON.parse(gone.stdout).decision, JSON.parse(gone.stdout).hookSpecificOutput.suppressOriginalPrompt], ["block", true]);
  const twiceAt = join(f.dir, "twice.json");
  writeFileSync(twiceAt, readFileSync(f.cfgAt, "utf8").trimEnd().replace(/}$/, ',"tools":[]}'));
  const twice = hook(twiceAt, prompt());
  assert.equal(twice.status, 2);
  assert.match(twice.stderr, /its config could not be read \("tools" is written twice in one place\)/);
  writeFileSync(join(f.dir, "half.json"), '{"policy": {');
  const half = hook(join(f.dir, "half.json"), prompt());
  assert.equal(half.status, 2);
  assert.equal(JSON.parse(half.stdout).decision, "block");
  writeFileSync(join(f.dir, "norules.json"), JSON.stringify({ repository: NO }));
  const noRules = hook(join(f.dir, "norules.json"), prompt());
  assert.deepEqual([noRules.status, noRules.stderr], [2, 'Gatecheck stopped this prompt: its config needs "policy" and "tools".']);
  // A session id that is not an id is not kept: no text can ride into the log in its place.
  const odd = folder({ repository: NO });
  hook(odd.cfgAt, prompt({ session_id: MARK, transcript_path: MARK, cwd: MARK, session_title: MARK }));
  assert.equal("session" in odd.lines("decisions.jsonl")[0], false);
  assert.equal(odd.everything().includes("PROMPT-MARK"), false);
  // Any other event keeps what it did before: it is refused, for Claude Code and for the other five.
  for (const event of ["Stop", "SessionStart", "PostToolUse", "UserPromptExpansion", "userpromptsubmit"]) {
    const r = hook(f.cfgAt, prompt({ hook_event_name: event }));
    assert.deepEqual([r.status, r.stdout, r.stderr], [2, "", `Gatecheck refused this call: the hook was started for "${event}", which is not Claude Code's PreToolUse. For another agent, start the hook with --agent.`]);
    never(r);
  }
  for (const agent of ["codex", "gemini", "cursor", "qwen", "opencode"]) {
    const r = hook(f.cfgAt, prompt(), { agent });
    assert.equal(r.status, 2, `${agent}: a prompt event is not one its adapter reads, and is refused as before`);
    assert.match(r.stderr, /an event it does not read/);
    never(r);
  }
  for (const r of [raw, list, gone, half, noRules]) never(r);
  // Nothing of all that left a line: only a stop the rule made is written down.
  assert.equal(existsSync(f.state), false);
});

test("the other five agents: the rule refuses their tool calls in each one's own form; none of them is stopped at the prompt", () => {
  const f = folder({ repository: NO });
  const codex = hook(f.cfgAt, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" }, session_id: "c1", cwd: "/work" }, { agent: "codex" });
  assert.equal(JSON.parse(codex.stdout).hookSpecificOutput.permissionDecision, "deny");
  const cursor = hook(f.cfgAt, { hook_event_name: "beforeShellExecution", command: "ls", conversation_id: "u1", workspace_roots: ["/work"] }, { agent: "cursor" });
  assert.equal(JSON.parse(cursor.stdout).permission, "deny");
  assert.match(JSON.parse(cursor.stdout).user_message, /no AI may be used in this repository/);
  const gemini = hook(f.cfgAt, { hook_event_name: "BeforeTool", tool_name: "read_file", tool_input: { file_path: "a.ts" }, session_id: "g1", cwd: "/work" }, { agent: "gemini" });
  assert.equal(JSON.parse(gemini.stdout).decision, "deny");
  const qwen = hook(f.cfgAt, { hook_event_name: "PreToolUse", tool_name: "read_file", tool_input: { file_path: "a.ts" }, session_id: "q1", cwd: "/work" }, { agent: "qwen" });
  assert.equal(JSON.parse(qwen.stdout).hookSpecificOutput.permissionDecision, "deny");
  const opencode = hook(f.cfgAt, { hook_event_name: "tool.execute.before", tool_name: "read", tool_input: { filePath: "a.ts" }, session_id: "ses_1", call_id: "call_1", cwd: "/work" }, { agent: "opencode" });
  assert.equal(JSON.parse(opencode.stdout).decision, "deny", "our plugin goes on only on {\"decision\":\"pass\"}");
  assert.deepEqual(f.lines("decisions.jsonl").map((l) => [l.coding_agent, l.repository, l.decision]), [["codex", "no", "refuse"], ["cursor", "no", "refuse"], ["gemini", "no", "refuse"], ["qwen", "no", "refuse"], ["opencode", "no", "refuse"]]);
});

test("the page that checks a record says the same of stopped prompts as the command line: each limit, word for word", () => {
  const page = readFileSync(new URL("../../web/verify.html", import.meta.url), "utf8");
  for (const limit of PROMPTS_LIMITS) assert.equal(page.includes(`<p>${limit}</p>`), true, limit);
  assert.equal(page.includes(`It does not show that nothing of a stopped prompt reached the model. ${PROMPTS_NOTICE.slice("That nothing of a stopped prompt reached the model. ".length)}`), true);
  assert.equal(page.includes("Prompts stopped before the model: ${total}."), true);
  for (const code of STOP_CODES) assert.equal(page.includes(`["${code}", "`), true, `the page has words for the code ${code}`);
  assert.match(page, /Not recorded\. This record does not count stopped prompts\./);
});

test("BOTH PARTS OF THE SETTING ARE WRITTEN TOGETHER, and one without the other is said: the managed settings, a project's own settings, and the command that checks a set-up", () => {
  const paths = { node: "/usr/bin/node", hook: "/opt/gate/scripts/agent-hook.ts", config: "/etc/gate/hook-config.json" };
  const tools = managedSettings(paths) as Json;
  assert.deepEqual(Object.keys(tools), ["hooks"], "without the stop, what it always was: nothing changes");
  assert.deepEqual(Object.keys(tools.hooks), ["PreToolUse"]);
  const both = managedSettings({ ...paths, promptStop: true }) as Json;
  const handler = { type: "command", command: "/usr/bin/node", args: ["/opt/gate/scripts/agent-hook.ts", "/etc/gate/hook-config.json"], timeout: 20, onFailure: "block" };
  assert.deepEqual(both, { env: { [TRAFFIC_ENV]: "1" }, hooks: { PreToolUse: [{ matcher: "*", hooks: [handler] }], [PROMPT_EVENT]: [{ hooks: [handler] }] } });
  assert.deepEqual(managedSettingsProblems(tools), []);
  assert.deepEqual(managedSettingsProblems(both), []);
  // One part without the other is a problem, said as one.
  const { env: _env, ...hookOnly } = both;
  assert.match(managedSettingsProblems(hookOnly).join("\n"), /ONLY ONE PART of the stop before the model is here: the hook on UserPromptSubmit, without CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC in env/);
  const variableOnly = { env: both.env, hooks: { PreToolUse: both.hooks.PreToolUse } };
  assert.match(managedSettingsProblems(variableOnly).join("\n"), /ONLY ONE PART of the stop before the model is here: CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC in env, without the hook on UserPromptSubmit\. No prompt is stopped/);
  assert.match(managedSettingsProblems({ ...both, env: { ...both.env, OTHER: "1" } }).join("\n"), /env is not exactly/);
  assert.match(managedSettingsProblems({ ...both, hooks: { ...both.hooks, [PROMPT_EVENT]: [{ matcher: "*", hooks: [handler] }] } }).join("\n"), /is not a list of one entry with no matcher/);
  assert.match(managedSettingsProblems({ ...both, hooks: { ...both.hooks, [PROMPT_EVENT]: [{ hooks: [{ ...handler, onFailure: "continue" }] }] } }).join("\n"), /is not the same as the one on PreToolUse/);
  assert.match(managedSettingsProblems({ ...both, hooks: { ...both.hooks, Stop: [] } }).join("\n"), /hooks names an event other than PreToolUse and UserPromptSubmit: Stop/);

  // Into a project's own file: what is there is kept, twice is the same as once, and it comes out again.
  const mine = { permissions: { allow: ["Bash(npm test)"] }, env: { EDITOR: "vi" }, hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "./lint.sh" }] }], Stop: [{ hooks: [{ type: "command", command: "./notify.sh" }] }] } };
  const once = withHook(mine, both), twice = withHook(once, both);
  assert.deepEqual(twice, once);
  assert.deepEqual(once.permissions, mine.permissions);
  assert.deepEqual(once.env, { EDITOR: "vi", [TRAFFIC_ENV]: "1" });
  assert.deepEqual((once.hooks as Json).PreToolUse, [...mine.hooks.PreToolUse, ...both.hooks.PreToolUse]);
  assert.deepEqual((once.hooks as Json).Stop, mine.hooks.Stop);
  assert.deepEqual(withoutHook(once, {}), { settings: mine, took: { tool: 1, prompt: 1, traffic: true } });
  assert.deepEqual(withoutHook(withHook({}, both), {}).settings, {});
  // The variable is taken out only when the note says that the command wrote it, and what stood there comes back.
  assert.deepEqual(withoutHook(once).settings, { ...mine, env: { EDITOR: "vi", [TRAFFIC_ENV]: "1" } }, "no word that we wrote it: it stays");
  assert.deepEqual(withoutHook(withHook({ env: { [TRAFFIC_ENV]: "" } }, both), { was: "" }).settings, { env: { [TRAFFIC_ENV]: "" } });
  // A person's own value is never written over, whatever it is: Claude Code's page counts any that is not empty.
  for (const own of ["1", "0", "false"]) {
    const with_ = withHook({ env: { [TRAFFIC_ENV]: own } }, both);
    assert.deepEqual([(with_.env as Json)[TRAFFIC_ENV], withoutHook(with_).settings], [own, { env: { [TRAFFIC_ENV]: own } }]);
  }
  assert.throws(() => withHook({ hooks: [] }, both), /"hooks" is not an object/);
  // Setting up again for a rules file without the rule takes the hook off the prompt and leaves a variable that was there.
  assert.deepEqual(withHook(once, tools).env, once.env);
  assert.equal(PROMPT_EVENT in (withHook(once, tools).hooks as Json), false);

  // What a set-up holds, in words.
  const rule = [{ at: paths.config, config: { policy: {}, tools: [], repository: NO } }], noRule = [{ at: paths.config, config: { policy: {}, tools: [] } }];
  const findings = (value: unknown, rules: { at: string; config: unknown }[]) => setUpFindings(readSetUp([{ name: "settings.json", value }]), rules, at);
  const good = findings(both, rule);
  assert.deepEqual(good.problems, []);
  assert.match(good.lines.join("\n"), /Stop before the model: BOTH PARTS are here\./);
  assert.match(findings(hookOnly, rule).problems.join("\n"), /^ONLY ONE PART of the stop before the model is here: the hook is on UserPromptSubmit \(settings\.json\) and CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC is not set in these settings\. In the sessions we tested, Claude Code then still sent the line that was typed/);
  assert.match(findings(variableOnly, rule).problems.join("\n"), /^ONLY ONE PART of the stop before the model is here: CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC is set \(settings\.json\) and the hook is not on UserPromptSubmit\. No prompt is stopped/);
  assert.match(findings(tools, rule).problems.join("\n"), /^NEITHER PART of the stop before the model is here, and a rules file holds a "repository" rule/);
  assert.deepEqual(findings(tools, noRule).problems, [], "no rule and no stop: nothing is missing");
  assert.match(findings(tools, noRule).lines.join("\n"), /Stop before the model: not set up, and no rules file holds a "repository" rule: nothing is missing\./);
  assert.match(findings({}, noRule).problems.join("\n"), /this hook is in none of the settings read/);
  assert.match(findings({ ...both, disableAllHooks: true }, rule).problems.join("\n"), /"disableAllHooks": true/);
  assert.match(findings({ ...both, hooks: { ...both.hooks, [PROMPT_EVENT]: [{ hooks: [{ ...handler, onFailure: undefined }] }] } }, rule).problems.join("\n"), /the hook on UserPromptSubmit has no "onFailure": "block", so a hook that fails or is too slow lets the prompt through/);
  assert.match(findings(both, [{ at: paths.config, config: undefined }]).problems.join("\n"), /the rules file \/etc\/gate\/hook-config\.json could not be read/);
  assert.match(findings(both, [{ at: paths.config, config: { repository: { ai: "maybe" } } }]).problems.join("\n"), /the "repository" rule in .* cannot be read, so it stops everything/);
  // An approval that does not hold stops everything, so the check must not call that set-up fine.
  const day = { ai: "approval", reason: "ask first", contact: "the project lead", approval: { by: "the client's CTO", on: "2026-12-01", until: "2026-12-31" } };
  assert.match(findings(both, [{ at: paths.config, config: { repository: day } }]).problems.join("\n"), /the approval in .* does not hold, so everything is stopped: .*"until" is not a moment in UTC written as YYYY-MM-DDTHH:MM:SSZ/);
  assert.deepEqual(findings(both, [{ at: paths.config, config: { repository: { ...day, approval: { ...day.approval, until: "2099-12-31T00:00:00Z" } } } }]).problems, []);
  // The two parts may stand in two files of one project.
  const split = setUpFindings(readSetUp([{ name: "settings.json", value: hookOnly }, { name: "settings.local.json", value: { env: both.env } }]), rule, at);
  assert.deepEqual(split.problems, []);
});

test("the commands, as a person runs them: a project is set up with both parts for a rules file with the rule and with neither for one without; the check finds one part missing; --remove puts the file back", () => {
  const f = folder({ repository: NO }), plain = folder({});
  const project = join(f.dir, "project");
  mkdirSync(join(project, ".claude"), { recursive: true });
  const localAt = join(project, ".claude", "settings.local.json"), kept = { permissions: { deny: ["Read(./.env)"] } };
  writeFileSync(localAt, JSON.stringify(kept, null, 2) + "\n");
  const on = node("project-settings.ts", [project, f.cfgAt]);
  assert.equal(on.status, 0, on.stderr);
  assert.match(on.stdout, /Stop before the model, BOTH PARTS written together: the hook on UserPromptSubmit, and "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1" in "env"\./);
  assert.match(on.stdout, /In the sessions we tested \(Claude Code 2\.1\.318 and 2\.1\.346, print mode and interactive, one machine\)/);
  const written = JSON.parse(readFileSync(localAt, "utf8"));
  assert.deepEqual(written.permissions, kept.permissions, "what the file held is kept");
  assert.equal(written.env[TRAFFIC_ENV], "1");
  assert.deepEqual(written.hooks.UserPromptSubmit[0].hooks[0].args, [script("agent-hook.mjs"), f.cfgAt]);
  assert.deepEqual(written.hooks.UserPromptSubmit[0].hooks[0], written.hooks.PreToolUse[0].hooks[0], "one handler on both events");
  assert.equal(existsSync(join(project, ".claude", "settings.json")), false, "the shared file is written only with --shared");
  // The handler as written, started by hand the way it would be started, stops a prompt.
  const h = written.hooks.UserPromptSubmit[0].hooks[0];
  const started = spawnSync(h.command, h.args, { input: JSON.stringify(prompt()), encoding: "utf8", env: { ...process.env, ...written.env } });
  assert.equal(JSON.parse(started.stdout).decision, "block");
  assert.equal(JSON.parse(started.stdout).reason.includes("second part"), false);

  const check = () => node("project-settings.ts", ["--check", project]);
  const ok = check();
  assert.equal(ok.status, 0, ok.stdout);
  assert.match(ok.stdout, /Stop before the model: BOTH PARTS are here\./);
  assert.match(ok.stdout, /Nothing wrong was found in what was read\.\nNot read, and not shown by this check:/);
  assert.match(ok.stdout, /a session started in the folder above this one does not load them/);
  // One part taken out by hand: the check says so and exits 1.
  const { env: _gone, ...noEnv } = written;
  writeFileSync(localAt, JSON.stringify(noEnv));
  const one = check();
  assert.equal(one.status, 1);
  assert.match(one.stdout, /PROBLEM: ONLY ONE PART of the stop before the model is here: the hook is on UserPromptSubmit/);
  const { UserPromptSubmit: _p, ...toolOnly } = written.hooks;
  writeFileSync(localAt, JSON.stringify({ ...written, hooks: toolOnly }));
  const other = check();
  assert.equal(other.status, 1);
  assert.match(other.stdout, /PROBLEM: ONLY ONE PART of the stop before the model is here: CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC is set/);
  // A settings file by itself can be checked too: the managed one, for example.
  const managed = node("managed-settings.ts", [f.cfgAt]);
  assert.equal(managed.status, 0);
  assert.deepEqual(managedSettingsProblems(JSON.parse(managed.stdout)), []);
  assert.equal(JSON.parse(managed.stdout).env[TRAFFIC_ENV], "1");
  assert.match(managed.stderr, /Stop before the model, BOTH PARTS printed together/);
  assert.match(managed.stderr, /Managed settings were not part of that run: no file was installed\./);
  const managedAt = join(f.dir, "managed-settings.json");
  writeFileSync(managedAt, managed.stdout);
  assert.equal(node("project-settings.ts", ["--check", managedAt]).status, 0);
  // A rules file without the rule: neither part is written, and the command says so; --prompt-stop writes both.
  const without = node("managed-settings.ts", [plain.cfgAt]);
  assert.deepEqual(Object.keys(JSON.parse(without.stdout)), ["hooks"]);
  assert.deepEqual(Object.keys(JSON.parse(without.stdout).hooks), ["PreToolUse"]);
  assert.match(without.stderr, /Stop before the model: NOT printed\. This rules file holds no "repository" rule\./);
  assert.equal(JSON.parse(node("managed-settings.ts", [plain.cfgAt, "--prompt-stop"]).stdout).env[TRAFFIC_ENV], "1");

  // Set up again and take it out: the file is what it was.
  assert.equal(node("project-settings.ts", [project, f.cfgAt]).status, 0);
  assert.equal(node("project-settings.ts", [project, f.cfgAt]).status, 0);
  assert.equal(JSON.parse(readFileSync(localAt, "utf8")).hooks.PreToolUse.length, 1, "twice is the same as once");
  const off = node("project-settings.ts", ["--remove", project]);
  assert.equal(off.status, 0, off.stderr);
  assert.deepEqual(JSON.parse(readFileSync(localAt, "utf8")), kept);
  assert.equal(check().status, 1, "after --remove the check finds no hook");
  // --shared writes the file a repository shares; a file left empty by --remove is removed.
  assert.equal(node("project-settings.ts", [project, plain.cfgAt, "--shared"]).status, 0);
  const shared = JSON.parse(readFileSync(join(project, ".claude", "settings.json"), "utf8"));
  assert.deepEqual([Object.keys(shared), Object.keys(shared.hooks)], [["hooks"], ["PreToolUse"]], "no rule in the rules file: neither part of the stop is written");
  assert.equal(node("project-settings.ts", ["--remove", project, "--shared"]).status, 0);
  assert.equal(existsSync(join(project, ".claude", "settings.json")), false);
  // A file that is not JSON is never written over.
  writeFileSync(localAt, "{ not json");
  const refused = node("project-settings.ts", [project, f.cfgAt]);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /is not valid JSON .* It was left untouched\./);
  assert.equal(readFileSync(localAt, "utf8"), "{ not json");
});

test("the two ready rules files (examples/no-ai/): each stops a prompt and refuses a call through the real hook command; their fingerprints; the page beside them says what the stop does not do", () => {
  const dir = new URL("../examples/no-ai/", import.meta.url);
  const FINGERPRINTS = { no: "4102999185c4ec8ded12b78b2e05423c7a65bd4700298e8ef10ddcb5fcab0c71", approval: "e24946ccea0cfe59772322fc98c9e41fdd04a4f9fab3ca5953c825ed1dd997ea" };
  for (const variant of ["no", "approval"] as const) {
    const cfgAt = fileURLToPath(new URL(`hook-config-${variant}.json`, dir)), config = JSON.parse(readFileSync(cfgAt, "utf8"));
    assert.equal(ruleProblem(config.repository), null);
    assert.equal(config.repository.ai, variant);
    assert.equal(rulesFingerprint(config), FINGERPRINTS[variant]);
    assert.equal(node("rules-fingerprint.ts", [cfgAt]).stdout.split("\n")[0], FINGERPRINTS[variant]);
    assert.match(node("rules-fingerprint.ts", [cfgAt]).stdout, /its policy and its 0 tool rules, and its rule for the whole repository/);
    const p = hook(cfgAt, prompt(), { traffic: true });
    assert.equal(JSON.parse(p.stdout).decision, "block");
    assert.match(JSON.parse(p.stdout).reason, /Reason given: .* Who to ask: The person at our company who holds this client's contract\.$/);
    assert.equal(JSON.parse(hook(cfgAt, toolCall("Read", { file_path: "/a" })).stdout).hookSpecificOutput.permissionDecision, "deny");
    assert.equal(JSON.parse(readFileSync(cfgAt, "utf8")).state, undefined, "the ready file writes no log until a state folder is named");
  }
  // The approval variant with the approval its own note shows: the prompt goes on.
  const approved = folder({});
  const config = JSON.parse(readFileSync(new URL("hook-config-approval.json", dir), "utf8"));
  writeFileSync(approved.cfgAt, JSON.stringify({ ...config, repository: { ...config.repository, approval: { by: "the client's head of engineering", on: "2026-12-14", until: "2099-03-31T00:00:00Z" } } }));
  assert.deepEqual(hook(approved.cfgAt, prompt()), { status: 0, stdout: "", stderr: "" });
  // The page: both parts, "in the sessions we tested", and every line of what was not shown.
  const page = readFileSync(new URL("README.md", dir), "utf8").replace(/\s+/g, " ");
  assert.match(page, /in the sessions we tested/i);
  for (const line of NOT_SHOWN) assert.equal(page.includes(line), true, `the page leaves out: ${line}`);
  assert.equal(/nothing is sent/i.test(page.replace(/never say "nothing is sent"[^.]*\./gi, "")), false, 'the page does not say "nothing is sent"');
});

test("the documentation the stop rests on is quoted with its day and its address, and what it does not say is written down", () => {
  assert.equal(LIVE_CHECK.on, "14 December 2026");
  assert.equal(PROMPT_DOCS.length >= 10, true);
  for (const d of PROMPT_DOCS) {
    assert.match(d.url, /^https:\/\/code\.claude\.com\/docs\/en\/(hooks|env-vars)$/);
    assert.equal(d.quote.length > 20 && d.about.length > 5, true);
  }
  assert.equal(PROMPT_DOCS.some((d) => d.quote.includes("suppressOriginalPrompt")), true);
  assert.equal(PROMPT_DOCS.some((d) => d.quote.includes("A blocking hook isn't a way to keep a secret off disk.")), true);
  assert.match(PROMPT_DOCS_DO_NOT_SAY[0], /That it stopped them is what the live check saw, in the sessions it ran, and nothing more/);
  const source = readFileSync(new URL("../src/repository.ts", import.meta.url), "utf8");
  assert.match(source, /Read on\n? ?\*? ?\s*14 December 2026/);
});
