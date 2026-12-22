// The map of folders in front of the agent: the hook's decision with a map, and the REAL hook command
// (scripts/agent-hook.ts) started the way Claude Code starts it, with the call on its input stream.
//
// Both directions are run. "Stopped unless allowed": the rest says no and a few folders are open. "Allowed unless
// stopped": the rest may be changed and a few folders are closed. In each, a call in an open folder must be LET
// THROUGH, to read and to change, and a call in a closed one refused: a hook that refused everything would pass a
// test of refusals alone.
//
// WHAT THIS DOES NOT SHOW. Claude Code is not started here: the inputs are built by hand in the shape its hook
// documentation gives for `PreToolUse` and `UserPromptSubmit`. Whether Claude Code then does what the answer says is
// scripts/live-folders.sh, which a person runs against the real program.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { hookDecide, type HookConfig } from "../src/hook.ts";
import { ed25519 } from "@noble/curves/ed25519";
import { loadOrCreateReportKey, verifyLines } from "../src/lines.ts";
import { loadMap, mapContentOf } from "../src/map-calls.ts";
import { MAP_CODES, MAP_FILE, mapFingerprint } from "../src/map.ts";
import { memoryUsage } from "../src/replay.ts";
import { TRAFFIC_ENV } from "../src/repository.ts";
import { canonicalJson, canonicalRules, rulesFingerprint } from "../src/rules.ts";
import { hybridPublic } from "../src/hybrid.ts";

type Json = Record<string, any>;
const example = JSON.parse(readFileSync(new URL("../examples/replay/claude-code-config.json", import.meta.url), "utf8"));
const script = fileURLToPath(new URL("../scripts/agent-hook.ts", import.meta.url));
const MARK = "PATHMARK9Z2";
const approval = { by: "the client's head of engineering", on: "2026-12-01" };
/** Stopped unless allowed: nothing is open but what the list opens. */
const STOPPED = { gatecheck_map: 1, folders: [{ path: "web/", ai: "only", may: "change" }, { path: "docs/", ai: "only", may: "read" }, { path: "mail/", ai: "ask", contact: "The client's head of engineering", approval }], rest: { ai: "no", reason: "The contract opens three folders and no more" } };
/** Allowed unless stopped: everything may be changed but what the list closes. */
const ALLOWED = { gatecheck_map: 1, folders: [{ path: "data/customers/", ai: "no", reason: "Personal data" }, { path: "payments/", ai: "ask", contact: "The client's head of engineering" }, { path: "docs/", ai: "only", may: "read" }], rest: { ai: "only", may: "change" } };

/** A throwaway project with a map, a hook config beside it (outside the project) and a state folder. */
function project(map: unknown, cfg: Json = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gate-map-hook-")));
  const top = join(root, "project"), cfgAt = join(root, "hook.json"), state = join(root, "state");
  for (const [path, text] of [["web/index.html", "<p>hello</p>\n"], ["docs/readme.md", "read me\n"], ["mail/send.ts", "// mail\n"], ["data/customers/list.csv", "name\n"], [`data/customers/${MARK}.csv`, "name\n"], ["payments/pay.ts", "// pay\n"], ["src/apply.ts", "// app\n"]]) {
    mkdirSync(join(top, path, ".."), { recursive: true });
    writeFileSync(join(top, path), text);
  }
  mkdirSync(join(top, ".git")); // enough for the hook to find the repository's top; git itself is not started here
  const setMap = (m: unknown) => writeFileSync(join(top, MAP_FILE), typeof m === "string" ? m : JSON.stringify(m));
  if (map !== undefined) setMap(map);
  const setConfig = (c: Json) => writeFileSync(cfgAt, JSON.stringify({ policy: example.policy, tools: example.tools, state, map: join(top, MAP_FILE), ...c }));
  setConfig(cfg);
  const lines = (f: string): Json[] => (existsSync(join(state, f)) ? readFileSync(join(state, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  const everything = (): string => {
    const all: string[] = [];
    const walk = (d: string) => {
      for (const e of existsSync(d) ? readdirSync(d, { withFileTypes: true }) : []) e.isDirectory() ? walk(join(d, e.name)) : all.push(readFileSync(join(d, e.name), "utf8"));
    };
    walk(state);
    return all.join("\n");
  };
  /** The real hook command, with one tool call of Claude Code's shape on its input stream. */
  const hook = (tool: string, input: Json, o: { cwd?: string; event?: Json } = {}) => {
    const env: NodeJS.ProcessEnv = { ...process.env };
    delete env[TRAFFIC_ENV];
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", script, cfgAt], { input: JSON.stringify(o.event ?? { session_id: "sess-0001", hook_event_name: "PreToolUse", tool_name: tool, tool_input: input, cwd: o.cwd ?? top, tool_use_id: "toolu_01" }), encoding: "utf8", env });
    const out = r.stdout.trim() ? (JSON.parse(r.stdout) as Json) : null;
    return { status: r.status, stdout: r.stdout.trim(), stderr: r.stderr.trim(), decision: out?.hookSpecificOutput?.permissionDecision ?? (out?.decision as string | undefined) ?? null, reason: (out?.hookSpecificOutput?.permissionDecisionReason ?? out?.reason ?? "") as string };
  };
  return { root, top, cfgAt, state, setMap, setConfig, lines, everything, hook };
}

test("stopped unless allowed: what the list opens is let through, to read and to change, and everything else is refused", () => {
  const p = project(STOPPED);
  // Let through: no answer at all, so that Claude Code's own permission rules still apply.
  for (const [tool, input] of [["Read", { file_path: join(p.top, "web/index.html") }], ["Edit", { file_path: join(p.top, "web/index.html"), old_string: "hello", new_string: "hi" }], ["Write", { file_path: join(p.top, "web/new.html"), content: "x" }], ["Read", { file_path: join(p.top, "docs/readme.md") }], ["Edit", { file_path: join(p.top, "mail/send.ts"), old_string: "a", new_string: "b" }], ["Grep", { pattern: "hello", path: join(p.top, "web") }], ["Bash", { command: "cat web/index.html" }], ["Bash", { command: "grep -rn hello web docs" }], ["WebSearch", { query: "x" }]] as const) {
    const r = p.hook(tool, input);
    assert.equal(r.status, 0, `${tool}: ${r.stderr}`);
    assert.equal(r.stdout, "", `${tool} ${JSON.stringify(input)} was not let through: ${r.reason}`);
  }
  // Refused, each with the map's own words.
  const refused: [string, Json, string, RegExp][] = [
    ["Read", { file_path: join(p.top, "src/apply.ts") }, "folder_no", /the client's answer for this part of the project, which the map does not name, is "No AI on our code\." Reason given: The contract opens three folders and no more\./],
    ["Write", { file_path: join(p.top, "docs/readme.md"), content: "x" }, "folder_read_only", /the client's answer for "docs\/" is "Yes, but only this\.", and that is reading\./],
    ["Read", { file_path: join(p.top, "data/customers/list.csv") }, "folder_no", /No AI on our code/],
    ["Grep", { pattern: "x" }, "folder_no", /Search one folder at a time\. Open to read, with nothing closed inside: "web\/", "docs\/", "mail\/"\./],
    ["Bash", { command: "ls" }, "folder_no", /No AI on our code/],
    ["Bash", { command: "cat src/apply.ts" }, "folder_no", /No AI on our code/],
    ["Bash", { command: "npm test" }, "not_known", /every program in it is on the list of those that only read/],
    ["mcp__files__read", { path: "web/index.html" }, "not_known", /list the tool by its name/],
  ];
  for (const [tool, input, code, says] of refused) {
    const r = p.hook(tool, input);
    assert.equal(r.decision, "deny", `${tool} ${JSON.stringify(input)}`);
    assert.match(r.reason, /^Gatecheck refused this call: /);
    assert.match(r.reason, says);
    const last = p.lines("decisions.jsonl").at(-1)!;
    assert.equal(last.map, code);
    assert.equal(last.decision, "refuse");
    assert.match(last.tool, /^\S+ \(map: /);
    // The line says the code's words and the entry's number. The reason given to the agent, which names a folder, is not in it.
    assert.match(last.summary, /^Gatecheck refused this call by the map of folders: [A-Za-z' ]+ \((no part of the map is named|the map's rest|entry \d+ of the map's list)\)\.$/);
  }
  assert.equal(/web\/|docs\/|mail\/|three folders/.test(readFileSync(join(p.state, "decisions.jsonl"), "utf8")), false, "a folder's name, or the reason the map gives, in a line of the log");
  // The call log: one line for each call, each saying what the map said as numbers and a code.
  const calls = p.lines("calls.jsonl");
  assert.equal(calls.length, 17);
  const fingerprint = mapFingerprint(STOPPED);
  for (const c of calls) assert.equal(c.map.fingerprint, fingerprint);
  assert.deepEqual(calls[0].map, { fingerprint, read: [1], change: [] }, "a read in web/, entry 1");
  assert.deepEqual(calls[1].map, { fingerprint, read: [], change: [1] }, "a change in web/");
  assert.deepEqual(calls[3].map, { fingerprint, read: [2], change: [] });
  assert.deepEqual(calls[4].map, { fingerprint, read: [], change: [3] }, "a change in mail/, open by its approval");
  assert.deepEqual(calls[7].map, { fingerprint, read: [1, 2], change: [] }, "one search of two folders");
  assert.deepEqual(calls[8].map, { fingerprint, read: [], change: [] }, "a web search touches no folder");
  assert.deepEqual(calls[9].map, { fingerprint, read: [], change: [], refused: "folder_no", entry: 0 }, "refused by the rest");
  assert.deepEqual(calls[10].map, { fingerprint, read: [], change: [], refused: "folder_read_only", entry: 2 });
  assert.deepEqual(calls[15].map, { fingerprint, read: [], change: [], refused: "not_known" });
  // Every line is signed as it is written, like every other line of the hook.
  const key = hybridPublic(loadOrCreateReportKey(join(p.state, "client-report-key.json")).secret);
  assert.equal(verifyLines(readFileSync(join(p.state, "calls.jsonl"), "utf8"), "calls", key).verified, 17);
  assert.equal(verifyLines(readFileSync(join(p.state, "decisions.jsonl"), "utf8"), "decisions", key).verified, 8);
});

test("allowed unless stopped: everything may be read and changed but what the list closes", () => {
  const p = project(ALLOWED);
  for (const [tool, input] of [["Read", { file_path: join(p.top, "src/apply.ts") }], ["Edit", { file_path: join(p.top, "src/apply.ts"), old_string: "a", new_string: "b" }], ["Write", { file_path: join(p.top, "web/new.html"), content: "x" }], ["Write", { file_path: join(p.top, "brand-new/folder/x.ts"), content: "x" }], ["Read", { file_path: join(p.top, "docs/readme.md") }], ["Grep", { pattern: "app", path: join(p.top, "src") }], ["Bash", { command: "cat src/apply.ts web/index.html" }], ["Bash", { command: "ls -la src web docs" }], ["Bash", { command: "git log --oneline -3" }]] as const) {
    const r = p.hook(tool, input);
    assert.equal(r.stdout, "", `${tool} ${JSON.stringify(input)} was not let through: ${r.reason}`);
  }
  const refused: [string, Json, string][] = [
    ["Read", { file_path: join(p.top, "data/customers/list.csv") }, "folder_no"],
    ["Write", { file_path: join(p.top, "data/customers/new.csv"), content: "x" }, "folder_no"],
    ["Read", { file_path: join(p.top, "payments/pay.ts") }, "folder_ask"],
    ["Edit", { file_path: join(p.top, "docs/readme.md"), old_string: "a", new_string: "b" }, "folder_read_only"],
    ["Edit", { file_path: join(p.top, MAP_FILE), old_string: '"no"', new_string: '"only"' }, "map_kept"],
    ["Write", { file_path: join(p.top, ".claude/settings.local.json"), content: "{}" }, "map_kept"],
    ["Write", { file_path: p.cfgAt, content: "{}" }, "outside_project"],
    ["Write", { file_path: join(p.state, "calls.jsonl"), content: "" }, "outside_project"],
    ["Grep", { pattern: "x" }, "folder_no"],
    ["Bash", { command: "cat data/customers/list.csv" }, "folder_no"],
    ["Bash", { command: "grep -r name ." }, "folder_no"],
    ["Bash", { command: "rm -rf data" }, "not_known"],
  ];
  for (const [tool, input, code] of refused) {
    const r = p.hook(tool, input);
    assert.equal(r.decision, "deny", `${tool} ${JSON.stringify(input)}`);
    assert.equal(p.lines("decisions.jsonl").at(-1)!.map, code, `${tool} ${JSON.stringify(input)}`);
  }
  // The same approval that opens a folder for the hook: put into the map, it opens payments/ from the next call on.
  assert.equal(p.hook("Read", { file_path: join(p.top, "payments/pay.ts") }).decision, "deny");
  p.setMap({ ...ALLOWED, folders: ALLOWED.folders.map((f) => (f.path === "payments/" ? { ...f, approval } : f)) });
  assert.equal(p.hook("Read", { file_path: join(p.top, "payments/pay.ts") }).stdout, "", "the map is read anew for every call");
  assert.equal(p.hook("Edit", { file_path: join(p.top, "payments/pay.ts"), old_string: "a", new_string: "b" }).stdout, "");
});

test("the map is an added wall: a call the map lets through is still decided by the config's own rules, and the off switch and the repository's rule come first", () => {
  const p = project(ALLOWED);
  // The example rules send a write to a settings file to the person at the keyboard. The map lets it through first.
  const asked = p.hook("Write", { file_path: join(p.top, "web/.env"), content: "x" });
  assert.equal(asked.decision, "ask");
  assert.match(asked.reason, /writes a system, settings or credential file/);
  assert.deepEqual(p.lines("calls.jsonl").at(-1)!.map.change, [0], "the call log still says what the map said of it");
  // A call the map refuses is not weighed by the rules at all.
  const denied = p.hook("Write", { file_path: join(p.top, "data/customers/.env"), content: "x" });
  assert.equal(denied.decision, "deny");
  assert.match(denied.reason, /No AI on our code/);
  // With a rule for the whole repository in the same config, that rule answers, and the map is not asked.
  p.setConfig({ repository: { ai: "no", reason: "The contract forbids AI tools", contact: "the account lead" } });
  const whole = p.hook("Read", { file_path: join(p.top, "src/apply.ts") });
  assert.match(whole.reason, /no AI may be used in this repository/);
  assert.equal(p.lines("decisions.jsonl").at(-1)!.repository, "no");
  assert.equal(p.lines("calls.jsonl").at(-1)!.map, undefined);
  // The decision itself, without the command: a config that names a map and is handed none refuses.
  const config: HookConfig = { policy: example.policy, tools: example.tools, map: join(p.top, MAP_FILE) };
  const bare = hookDecide(config, { tool: "Read", args: { file_path: join(p.top, "src/apply.ts") }, at: new Date(), passport: undefined, verifier: null, usage: memoryUsage() });
  assert.equal(bare.outcome, "deny");
  assert.equal(bare.map?.refused, "map_unreadable");
  const handed = hookDecide(config, { tool: "Read", args: { file_path: join(p.top, "src/apply.ts") }, at: new Date(), passport: undefined, verifier: null, usage: memoryUsage(), map: { map: loadMap(config.map, p.cfgAt), cwd: p.top } });
  assert.equal(handed.outcome, "pass");
  assert.deepEqual(handed.map, { fingerprint: mapFingerprint(ALLOWED), read: [0], change: [] });
});

test("a map that is missing, cannot be read or is not valid refuses every tool call and stops every prompt; a map with something open lets a prompt go on and writes nothing", () => {
  const prompt = { session_id: "sess-0001", hook_event_name: "UserPromptSubmit", cwd: "/work", prompt: `${MARK} please read the customers` };
  for (const [name, map, says] of [["missing", undefined, /the map file is not there/], ["not JSON", "{ nope", /not valid JSON/], ["not valid", { gatecheck_map: 1, folders: [] }, /"rest" is missing/]] as const) {
    const p = project(map);
    for (const [tool, input] of [["Read", { file_path: join(p.top, "web/index.html") }], ["Bash", { command: "ls" }], ["WebSearch", { query: "x" }], ["Task", { prompt: "x" }]] as const) {
      const r = p.hook(tool, input);
      assert.equal(r.decision, "deny", `${name}: ${tool}`);
      assert.match(r.reason, /a map that cannot be read closes every folder/);
      assert.match(r.reason, says);
      assert.equal(p.lines("decisions.jsonl").at(-1)!.map, "map_unreadable");
    }
    const stopped = p.hook("", {}, { event: prompt });
    assert.equal(stopped.decision, "block", name);
    assert.match(stopped.reason, /^Gatecheck stopped this prompt: the map \(gatecheck-map\.json\) cannot be read/);
    const line = p.lines("decisions.jsonl").at(-1)!;
    assert.deepEqual({ event: line.event, decision: line.decision, map: line.map, traffic_setting: line.traffic_setting }, { event: "prompt", decision: "stopped", map: "map_unreadable", traffic_setting: false });
    assert.ok(!p.everything().includes(MARK) && !stopped.stdout.includes(MARK) && !stopped.stderr.includes(MARK), "nothing of the prompt is written");
  }
  // A map that opens nothing today stops prompts too; one with a folder open does not.
  const closed = project({ gatecheck_map: 1, folders: [], rest: { ai: "ask", contact: "the account lead" } });
  assert.equal(closed.hook("", {}, { event: prompt }).decision, "block");
  assert.equal(closed.lines("decisions.jsonl").at(-1)!.map, "folder_ask");
  assert.equal(closed.hook("WebSearch", { query: "x" }).decision, "deny");
  for (const map of [STOPPED, ALLOWED]) {
    const open = project(map);
    const went = open.hook("", {}, { event: prompt });
    assert.deepEqual([went.status, went.stdout, went.stderr], [0, "", ""]);
    assert.equal(existsSync(open.state), false, "a prompt that goes on writes nothing");
  }
});

test("the rules' fingerprint covers the map, and a config without a map keeps the fingerprint it had", () => {
  const rules = { policy: example.policy, tools: example.tools };
  assert.equal(canonicalRules(rules), canonicalJson({ policy: example.policy, tools: example.tools }), "no map: the form is what it always was");
  assert.equal(canonicalRules({ ...rules, repository: { ai: "no", reason: "x", contact: "y" } }), canonicalJson({ policy: example.policy, repository: { ai: "no", reason: "x", contact: "y" }, tools: example.tools }));
  assert.equal(rulesFingerprint({ ...rules, state: "/somewhere" }, STOPPED), rulesFingerprint(rules), "what is handed in for a config without a map is not looked at");
  const p = project(STOPPED);
  const config = JSON.parse(readFileSync(p.cfgAt, "utf8"));
  assert.throws(() => rulesFingerprint(config), /the map file was not given/);
  const first = rulesFingerprint(config, mapContentOf(config, p.cfgAt));
  assert.notEqual(first, rulesFingerprint(rules));
  assert.equal(canonicalRules(config, STOPPED), canonicalJson({ map: { allowed: {}, content: STOPPED }, policy: example.policy, tools: example.tools }), "the map's content, and not its path");
  assert.equal(rulesFingerprint({ ...config, map: "/another/place/gatecheck-map.json" }, STOPPED), first, "the same map in another place");
  assert.notEqual(rulesFingerprint({ ...config, map: { file: config.map, commands: ["npm test"] } }, STOPPED), first, "a command the developer allows is part of the rules");
  assert.notEqual(rulesFingerprint(config, null), first, "a map that cannot be read");
  // Through the real command: each line names its rules, and a change to the map shows as another fingerprint.
  p.hook("Read", { file_path: join(p.top, "web/index.html") });
  p.setMap(ALLOWED);
  p.hook("Read", { file_path: join(p.top, "web/index.html") });
  p.setMap("{ broken");
  p.hook("Read", { file_path: join(p.top, "web/index.html") });
  const calls = p.lines("calls.jsonl");
  assert.deepEqual(calls.map((c) => c.rules), [first, rulesFingerprint(config, ALLOWED), rulesFingerprint(config, null)]);
  assert.deepEqual(calls.map((c) => c.map.fingerprint), [mapFingerprint(STOPPED), mapFingerprint(ALLOWED), null]);
});

test("with `logArguments: false` no file of the hook holds the path that was asked about, and the map's numbers stay", () => {
  const p = project(ALLOWED, { logArguments: false });
  const asked: [string, Json][] = [["Read", { file_path: join(p.top, `data/customers/${MARK}.csv`) }], ["Write", { file_path: join(p.top, `src/${MARK}.ts`), content: MARK }], ["Bash", { command: `cat data/customers/${MARK}.csv` }], ["Grep", { pattern: MARK, path: join(p.top, "data") }], ["Bash", { command: `python3 ${MARK}.py` }], [`mcp__${MARK}__x`, {}]];
  for (const [tool, input] of asked) {
    const r = p.hook(tool, input);
    assert.ok(!r.reason.includes(MARK) && !r.stderr.includes(MARK), `the answer holds the marker: ${r.reason}`);
  }
  // The tool's own name is kept in the log, as for every call; the path, the command and the pattern are not.
  assert.ok(!p.everything().replaceAll(`mcp__${MARK}__x`, "").includes(MARK), "a file of the hook holds the marker");
  const calls = p.lines("calls.jsonl");
  assert.deepEqual(calls.map((c) => c.map.refused ?? "passed"), ["folder_no", "passed", "folder_no", "folder_no", "not_known", "not_known"]);
  assert.deepEqual(calls[1].map.change, [0]);
  for (const c of calls) assert.deepEqual(c.request.params.arguments, {});
  for (const d of p.lines("decisions.jsonl")) assert.ok((MAP_CODES as readonly string[]).includes(d.map));
  // With the arguments kept (the default), the call log holds them, as it always did; the decision log never does.
  const kept = project(ALLOWED);
  kept.hook("Read", { file_path: join(kept.top, `data/customers/${MARK}.csv`) });
  assert.ok(readFileSync(join(kept.state, "calls.jsonl"), "utf8").includes(MARK));
  assert.ok(!readFileSync(join(kept.state, "decisions.jsonl"), "utf8").includes(MARK));
});

test("the hook's own config, state and key are never changed by an agent, wherever they stand", () => {
  const p = project(ALLOWED);
  const inside = join(p.top, "tools/hook.json"), state = join(p.top, "tools/state");
  mkdirSync(join(p.top, "tools"), { recursive: true });
  writeFileSync(inside, JSON.stringify({ policy: example.policy, tools: example.tools, state, map: "../gatecheck-map.json" }));
  const run = (tool: string, input: Json) => {
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", script, inside], { input: JSON.stringify({ session_id: "s", hook_event_name: "PreToolUse", tool_name: tool, tool_input: input, cwd: p.top }), encoding: "utf8" });
    return r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput : null;
  };
  assert.equal(run("Write", { file_path: join(p.top, "tools/other.json"), content: "{}" }), null, "the folder may be changed");
  for (const path of [inside, join(state, "calls.jsonl"), join(state, "client-report-key.json")]) {
    const r = run("Write", { file_path: path, content: "{}" });
    assert.equal(r?.permissionDecision, "deny", path);
    assert.match(r.permissionDecisionReason, /an agent never changes the hook's own rules, its log or its key/);
  }
});
