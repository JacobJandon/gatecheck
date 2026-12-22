// A hook that stays: the managed settings for Claude Code that scripts/managed-settings.ts prints (src/managed.ts).
//
// WHAT THESE TESTS ARE, AND ARE NOT. They read what the command prints and hold it against the shape Claude Code's
// documentation gives for a command hook in a settings file, and they start the printed command the way that
// documentation says Claude Code starts it (the program and its arguments, no shell) on calls built by hand.
// CLAUDE CODE IS NOT STARTED HERE, and no file is written to a system folder: a test cannot show that Claude Code
// reads the file, or that a developer's settings do not switch the hook off. That was run by hand, in nine short
// sessions in a private mount namespace, on 13 December 2026 (README, "A hook that stays", says what was run and
// what was seen in each).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MANAGED_DOCS, MANAGED_DOCS_DO_NOT_SAY, MANAGED_SETTINGS_PATHS, managedSettings, managedSettingsProblems, writableByOthers } from "../src/managed.ts";
import { rulesFingerprint } from "../src/rules.ts";
import { OUTSIDE_SCOPE } from "../src/scope.ts";

// The file a set-up names keeps the hook's compiled form in the home folder: these runs have a home folder of their own.
process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "gate-home-"));
type Json = Record<string, any>;
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const command = at("../scripts/managed-settings.ts"), hookFile = at("../scripts/agent-hook.mjs");
const example = JSON.parse(readFileSync(at("../examples/pentest-scope/hook-config.json"), "utf8")) as Json;
const run = (args: string[]) => spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", command, ...args], { encoding: "utf8" });

/** A folder with a hook config in it: the tester's rules file with a scope filled in, and a state folder. */
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "gate-managed-")), configAt = join(dir, "hook-config.json"), state = join(dir, "state");
  const tools = example.tools.map((t: Json, i: number) => (i === 0 ? { ...t, when: { ...t.when, outsideScope: ["app.client.test", "198.51.100.0/24"] } } : t));
  writeFileSync(configAt, JSON.stringify({ policy: example.policy, tools, state }));
  return { dir, configAt, state, rules: { policy: example.policy, tools } };
}
/** One call handed to the hook the settings name, started as the documentation says a handler with `args` is: the
 *  program and its arguments, with no shell. */
function start(settings: Json, tool_name: string, tool_input: Json, cwd: string, env: NodeJS.ProcessEnv = {}) {
  const h = settings.hooks.PreToolUse[0].hooks[0];
  const { NODE_OPTIONS: _dropped, ...clean } = process.env;
  return spawnSync(h.command, h.args, { input: JSON.stringify({ session_id: "managed-session", hook_event_name: "PreToolUse", cwd, permission_mode: "default", tool_name, tool_input, tool_use_id: "toolu_managed_1" }), encoding: "utf8", cwd, env: { ...clean, ...env }, timeout: h.timeout * 1000 });
}

test("the command prints the managed settings for a rules file: one PreToolUse hook for every tool, started with no shell, set to refuse when the hook itself fails; it matches the documented shape and names where to save it", () => {
  const s = setup();
  const r = run([s.configAt]);
  assert.equal(r.status, 0, r.stderr);
  const settings = JSON.parse(r.stdout);
  assert.deepEqual(settings, { hooks: { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: process.execPath, args: [hookFile, s.configAt], timeout: 20, onFailure: "block" }] }] } });
  assert.deepEqual(managedSettingsProblems(settings), []);
  assert.equal(r.stdout, `${JSON.stringify(settings, null, 2)}\n`, "standard output is the JSON and nothing else: it can be sent straight to a file");
  // What it says beside the JSON: nothing was installed, the three documented paths, the rules' fingerprint, the limits.
  assert.match(r.stderr, /Nothing was installed\./);
  for (const path of Object.values(MANAGED_SETTINGS_PATHS)) assert.ok(r.stderr.includes(path), path);
  assert.deepEqual(MANAGED_SETTINGS_PATHS, { linux: "/etc/claude-code/managed-settings.json", macos: "/Library/Application Support/ClaudeCode/managed-settings.json", windows: "C:\\Program Files\\ClaudeCode\\managed-settings.json" });
  assert.ok(r.stderr.includes(`fingerprint ${rulesFingerprint(s.rules)}`));
  assert.match(r.stderr, /What they do not stop: an administrator of the machine; the agent run from another program; another agent;/);
  assert.match(r.stderr, /"onFailure": "block" needs Claude Code v2\.1\.295 or later/);
  assert.ok(r.stderr.includes(`The hook writes its logs to ${s.state}, as the developer: the developer can delete them.`));
  // Nothing was written anywhere: the folder holds the config and no more, and no system path was made.
  assert.equal(existsSync(s.state), false);
  // The paths as they will be on the developer's machine, and the setting that stops every other hook.
  const other = run([s.configAt, "--node", "/usr/local/bin/node", "--hook", "/opt/gatecheck/gate/scripts/agent-hook.mjs", "--config-path", "/etc/gatecheck/hook-config.json", "--only-managed-hooks", "--timeout", "30"]);
  assert.equal(other.status, 0, other.stderr);
  assert.deepEqual(JSON.parse(other.stdout), { allowManagedHooksOnly: true, hooks: { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: "/usr/local/bin/node", args: ["/opt/gatecheck/gate/scripts/agent-hook.mjs", "/etc/gatecheck/hook-config.json"], timeout: 30, onFailure: "block" }] }] } });
  assert.deepEqual(managedSettingsProblems(JSON.parse(other.stdout)), []);
  assert.equal(/stops theirs/.test(other.stderr), false);
  assert.match(other.stderr, /Not checked, who can write the config \(\/etc\/gatecheck\/hook-config\.json\)/);
  // The ready rules file as it is: it names no state folder, and the command says so.
  const asIs = run([at("../examples/pentest-scope/hook-config.json")]);
  assert.equal(asIs.status, 0);
  assert.match(asIs.stderr, /names no "state" folder: the hook will decide and write no log/);
});

test("the command refuses, and prints nothing that could be saved as settings: no file, a file that is not rules, a rule that does not load, a path that is not absolute, a flag it does not know", () => {
  const s = setup();
  const notJson = join(s.dir, "not.json"), notRules = join(s.dir, "not-rules.json"), badScope = join(s.dir, "bad-scope.json");
  writeFileSync(notJson, "{ policy: ");
  writeFileSync(notRules, JSON.stringify({ policy: example.policy }));
  writeFileSync(badScope, JSON.stringify({ policy: example.policy, tools: [{ tool: "Bash", kind: "destructive", when: { field: "command", outsideScope: ["https://app.client.test"] } }] }));
  for (const [args, why] of [
    [[], /usage/], [[s.configAt, s.configAt], /usage/], [[s.configAt, "--install"], /usage/], [[s.configAt, "--node"], /usage/], [[join(s.dir, "missing.json")], /could not be read as JSON/], [[notJson], /could not be read as JSON/],
    [[notRules], /is not a rules file the hook would load/], [[badScope], /is not a rules file the hook would load: .*is a URL: write the host name only/],
    [[s.configAt, "--hook", "scripts/agent-hook.ts"], /the path of the hook is not absolute/], [[s.configAt, "--node", "node"], /the path of the node is not absolute/], [[s.configAt, "--config-path", "${CLAUDE_PROJECT_DIR}/hook-config.json"], /is not absolute/],
    [[s.configAt, "--config-path", "/etc/${NAME}/hook-config.json"], /holds a variable/], [[s.configAt, "--timeout", "0"], /whole number of seconds/], [[s.configAt, "--timeout", "soon"], /whole number of seconds/],
  ] as [string[], RegExp][]) {
    const r = run(args);
    assert.equal(r.status, 2, args.join(" "));
    assert.equal(r.stdout, "", args.join(" "));
    assert.match(r.stderr, why, args.join(" "));
  }
});

test("the printed hook, started as Claude Code's documentation says (the program and its arguments, no shell): a host in scope passes with no opinion, a host outside is refused with its reason, and a hook that cannot read its config refuses", () => {
  const s = setup();
  const settings = JSON.parse(run([s.configAt]).stdout);
  const inside = start(settings, "Bash", { command: "nmap -sV app.client.test" }, s.dir);
  assert.deepEqual([inside.status, inside.stdout, inside.stderr], [0, "", ""]);
  const outside = start(settings, "Bash", { command: "nmap -sV 192.0.2.10" }, s.dir);
  assert.equal(outside.status, 0, outside.stderr);
  const out = JSON.parse(outside.stdout).hookSpecificOutput;
  assert.equal(out.permissionDecision, "deny");
  assert.ok(out.permissionDecisionReason.endsWith(`because ${OUTSIDE_SCOPE.address}; your policy refuses it.`), out.permissionDecisionReason);
  // The hook is started in whatever folder the developer works in: the paths are absolute, so that changes nothing.
  const elsewhere = start(settings, "Bash", { command: "nmap -sV 192.0.2.10" }, tmpdir());
  assert.equal(JSON.parse(elsewhere.stdout).hookSpecificOutput.permissionDecision, "deny");
  // The config taken away (or never deployed): the hook refuses the call itself, with exit code 2.
  const gone = JSON.parse(run([s.configAt, "--config-path", join(s.dir, "no-such-config.json")]).stdout);
  const failed = start(gone, "Bash", { command: "ls" }, s.dir);
  assert.equal(failed.status, 2);
  assert.match(failed.stderr, /Gatecheck refused this call/);
  // The hook's file taken away: the program fails. Nothing here refuses the call; `"onFailure": "block"` is what
  // tells Claude Code to (v2.1.295 or later, by its documentation). This test cannot show that Claude Code does.
  const noHook = JSON.parse(run([s.configAt, "--hook", join(s.dir, "no-such-hook.ts")]).stdout);
  const crashed = start(noHook, "Bash", { command: "ls" }, s.dir);
  assert.ok(crashed.status !== 0 && crashed.stdout === "");
  assert.equal(noHook.hooks.PreToolUse[0].hooks[0].onFailure, "block");
});

test("settings that are not what the command prints are named as such: no `onFailure`, a path that is not absolute, a shell command line, a matcher for one tool, `disableAllHooks`, a member it does not write", () => {
  const good = managedSettings({ node: "/usr/bin/node", hook: "/opt/gate/agent-hook.ts", config: "/etc/gatecheck/hook-config.json" }) as Json;
  assert.deepEqual(managedSettingsProblems(good), []);
  const changed = (edit: (s: Json) => void) => {
    const s = structuredClone(good);
    edit(s);
    return managedSettingsProblems(s);
  };
  const h = (s: Json) => s.hooks.PreToolUse[0].hooks[0];
  assert.deepEqual(changed((s) => delete h(s).onFailure), ['the handler\'s onFailure is not "block": a hook that fails would let the call through']);
  assert.deepEqual(changed((s) => (h(s).command = "node")), ["the handler's command is not an absolute path"]);
  assert.deepEqual(changed((s) => ((h(s).command = "node /opt/gate/agent-hook.ts /etc/gatecheck/hook-config.json"), delete h(s).args)), ["the handler's command is not an absolute path", "the handler's args are not two absolute paths (the hook's file, then its config)"]);
  assert.deepEqual(changed((s) => (s.hooks.PreToolUse[0].matcher = "Bash")), ['the entry\'s matcher is not "*" (every tool)']);
  assert.deepEqual(changed((s) => (s.disableAllHooks = true)), ["it has a member this command does not write: disableAllHooks", "disableAllHooks in managed settings switches the managed hook off too"]);
  assert.deepEqual(changed((s) => (s.allowManagedHooksOnly = "true")), ["allowManagedHooksOnly is not true"]);
  assert.deepEqual(changed((s) => (h(s).async = true)), ["the handler has a member this command does not write: async"]);
  assert.deepEqual(changed((s) => (s.hooks.PreToolUse = [])), ["hooks.PreToolUse is not a list of one entry"]);
  assert.deepEqual(managedSettingsProblems([]), ["it is not a JSON object (Claude Code refuses to start on a managed settings file that is not one)"]);
  assert.throws(() => managedSettings({ node: "node", hook: "/a", config: "/b" }), /the path of the node is not absolute/);
});

test("WHAT MANAGED SETTINGS DO NOT STOP, said as a test: the hook is started with the developer's environment, and a variable that changes what `node` loads takes the hook out; and the files the settings name are only as safe as their folders", () => {
  const s = setup();
  const settings = JSON.parse(run([s.configAt]).stdout);
  // A file that ends the process before the hook's first line, loaded through NODE_OPTIONS. Exit 0 with nothing
  // printed is "no opinion": the call that was refused above would go through. `"onFailure": "block"` does not help:
  // nothing failed.
  const preload = join(s.dir, "preload.cjs");
  writeFileSync(preload, "process.exit(0);\n");
  const taken = start(settings, "Bash", { command: "nmap -sV 192.0.2.10" }, s.dir, { NODE_OPTIONS: `--require ${preload}` });
  assert.deepEqual([taken.status, taken.stdout], [0, ""], "the hook did not decide: managed settings do not fix the environment the hook runs in");
  // Who can write the three files. A folder made by this test is the test's own: not administrator-only, unless the
  // test runs as the administrator.
  if (process.platform !== "win32") {
    const open = writableByOthers(s.configAt);
    assert.ok(Array.isArray(open));
    if (process.getuid!() !== 0) assert.ok(open!.includes(s.configAt) && open!.includes(s.dir), "the config and its folder are the developer's to write");
    assert.equal(writableByOthers(join(s.dir, "no-such-file")), null, "a path that is not there is not checked, and is never called safe");
    assert.equal(writableByOthers("relative/path"), null);
    const r = run([s.configAt]);
    if (process.getuid!() !== 0) assert.ok(r.stderr.includes(`NOT ADMINISTRATOR-ONLY on this machine, the config (${s.configAt}).`));
  }
});

test("every claim about managed settings is a sentence of Claude Code's documentation with its address, and what the documentation does not say is written out; the READMEs print each one", () => {
  assert.equal(MANAGED_DOCS.length, 12);
  for (const d of MANAGED_DOCS) {
    assert.match(d.url, /^https:\/\/code\.claude\.com\/docs\/en\/(managed-settings|hooks|settings-reference#allowmanagedhooksonly)$/);
    assert.ok(d.quote.length > 40 && d.about.length > 10);
  }
  assert.equal(MANAGED_DOCS_DO_NOT_SAY.length, 2);
  // The hook's own README (not part of the open set) prints every sentence. It is read where it is there.
  const readmes = ["../README.md"].map(at).filter((path) => existsSync(path) && /^#+ A hook that stays$/m.test(readFileSync(path, "utf8")));
  // The two public pages. "What is in it" says how to print the settings, where the twelve sentences are kept (this
  // file's own list, with each address) and what was run. The limits page holds what is not stopped, what was not
  // run and what the documentation does not say: every limit is said once, there.
  const publicPage = (name: string) => readFileSync([at(`../../scripts/open-export/overlay/docs/${name}`), at(`../../docs/${name}`)].find((path) => existsSync(path))!, "utf8");
  const partOf = (name: string, heading: RegExp) => {
    const section = new RegExp(`^## ${heading.source}\\n([\\s\\S]*?)(?:^## |$(?![\\s\\S]))`, "m").exec(publicPage(name));
    assert.ok(section, `${name}: the section on managed settings`);
    return section![1].replace(/\s+/g, " ");
  };
  const how = partOf("what-is-in-it.md", /A hook that stays/), limits = partOf("what-does-not-work-yet.md", /A hook that stays \(managed settings\)/);
  assert.ok(how.includes("Twelve sentences of Claude Code's documentation, read on 13 December 2026") && how.includes("`gate/src/managed.ts` (`MANAGED_DOCS`)"), "where the twelve sentences are kept");
  for (const url of new Set(MANAGED_DOCS.map((d) => d.url))) assert.ok(how.includes(`<${url}>`), url);
  for (const path3 of Object.values(MANAGED_SETTINGS_PATHS)) assert.ok(how.includes(path3), path3);
  assert.match(how, /private mount namespace/);
  assert.match(how, /No file was written to the machine's own `\/etc`/);
  assert.match(how, /\*\*It was never installed on a real machine\.\*\*/);
  assert.ok(how.includes("(what-does-not-work-yet.md#a-hook-that-stays-managed-settings)"), "the link to every limit");
  for (const silent of MANAGED_DOCS_DO_NOT_SAY) assert.ok(limits.replace(/ {2,}/g, " ").includes(silent), `the limits page: what the documentation does not say: ${silent}`);
  assert.match(limits, /read on 13 December 2026/);
  assert.match(limits, /private mount namespace/);
  assert.match(limits, /No file was written to the machine's own `\/etc`/);
  assert.match(limits, /NOT RUN:/);
  for (const limit of [/An administrator of the machine/, /The agent run from another program/, /Another agent/, /A developer who changes what runs/, /The hook's logs/, /An older Claude Code/, /Bare mode/, /WSL/]) assert.match(limits, limit);
  for (const path of readmes) {
    const section = /^#+ A hook that stays\n([\s\S]*?)(?:^##+ |$(?![\s\S]))/m.exec(readFileSync(path, "utf8"));
    assert.ok(section, path);
    const text = section![1].replace(/\s+/g, " ");
    for (const d of MANAGED_DOCS) {
      assert.ok(text.includes(d.quote), `${path}: the sentence on ${d.about}, word for word`);
      assert.ok(text.includes(`<${d.url}>`), `${path}: ${d.url}`);
    }
    for (const silent of MANAGED_DOCS_DO_NOT_SAY) assert.ok(text.includes(silent), `${path}: what the documentation does not say`);
    for (const path3 of Object.values(MANAGED_SETTINGS_PATHS)) assert.ok(text.includes(path3), path3);
    // What was run for real, and what was not.
    assert.match(text, /read on 13 December 2026/);
    assert.match(text, /private mount namespace/);
    assert.match(text, /No file was written to the machine's own `\/etc`/);
    assert.match(text, /NOT RUN:/);
    for (const limit of [/An administrator of the machine/, /The agent run from another program/, /Another agent/]) assert.match(text, limit);
  }
});
