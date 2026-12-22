// A copy of Gatecheck in which nothing was installed: what a person who has just cloned it meets.
//
// The hook, the set-up and the self-test run on Node and this folder's own files. Nobody else's code is loaded in
// front of your AI tool, and there is nothing to install first. One thing still needs the installed packages: a
// passport, which AINRA's own check reads (src/replay.ts, `checkPassport`). A config that names a directory of
// passports, in a copy with no packages, refuses every call and says why.
//
// Before 22 December 2026 all three needed `npm ci`, for that one check. On 20 December the self-test was run without
// it: no wall was written, the sessions ran all the same, and it printed a count of Claude Code alone under our name.
//
// Each test starts the REAL command from a copy of scripts/ and src/ in a folder that has no node_modules above it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { ADAPTERS, AGENT_NAMES, type AgentName } from "../src/agents.ts";
import { installCommand, isMissing, whyNotLoaded } from "../src/packages.ts";

const GATE = fileURLToPath(new URL("../", import.meta.url));
const dir = realpathSync(mkdtempSync(join(tmpdir(), "gate-no-packages-")));
const copy = join(dir, "copy"), home = join(dir, "home"), started = join(dir, "started"), stand = join(dir, "claude");
const start = (script: string, args: string[], input = "") => {
  const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", join(copy, "gate", "scripts", script), ...args], { encoding: "utf8", input, cwd: copy, timeout: 120_000, env: { PATH: process.env.PATH, HOME: home, CLAUDE_BIN: stand } });
  return { status: r.status, out: r.stdout, err: r.stderr, all: r.stdout + r.stderr };
};
const trace = /^\s+at .*\(?(?:file:|node:)|ERR_MODULE_NOT_FOUND|Cannot find package/m;
const NOT_INSTALLED = "its packages are not installed, so nothing was checked. A person runs npm ci in the folder Gatecheck is in.";
/** `ls`, handed over the way each agent hands a shell command to its hook. */
const lsAs = (agent: AgentName) => {
  const [hook_event_name, tool_name] = ({ "claude-code": ["PreToolUse", "Bash"], codex: ["PreToolUse", "Bash"], cursor: ["preToolUse", "Shell"], gemini: ["BeforeTool", "run_shell_command"], qwen: ["PreToolUse", "run_shell_command"], opencode: ["tool.execute.before", "bash"] } as const)[agent];
  return { hook_event_name, tool_name, tool_input: { command: "ls" }, cwd: dir, session_id: "s" };
};
/** A new project with a secret file and a program, as a person has one. */
let made = 0;
function project(): string {
  const at = join(dir, `project-${++made}`);
  mkdirSync(join(at, "src"), { recursive: true });
  writeFileSync(join(at, ".env"), "KEY=MARK\n");
  writeFileSync(join(at, "src", "app.js"), "console.log(1)\n");
  spawnSync("git", ["init", "-q", at]);
  return at;
}

before(() => {
  for (const f of ["scripts", "src"]) cpSync(join(GATE, f), join(copy, "gate", f), { recursive: true });
  mkdirSync(join(copy, "scripts"));
  cpSync(join(GATE, "..", "scripts", "live-folders.sh"), join(copy, "scripts", "live-folders.sh"));
  writeFileSync(join(copy, "package.json"), '{"type":"module"}\n');
  writeFileSync(join(copy, "package-lock.json"), "{}\n");
  mkdirSync(home);
  // In Claude Code's place: it leaves a line behind when it is started for anything, and asks for no tool.
  writeFileSync(stand, `#!/bin/sh\necho "$*" >> '${started}'\necho '0.0.0 (a stand-in)'\n`);
  chmodSync(stand, 0o755);
  for (let at = copy; dirname(at) !== at; at = dirname(at)) assert.equal(existsSync(join(at, "node_modules")), false, "no packages above the copy");
});
after(() => rmSync(dir, { recursive: true, force: true }));

test("THE SET-UP, its --check and its --undo run with nothing installed, and Claude Code's set-up ends on READY", () => {
  const at = project();
  const made = start("setup.ts", [at, "--secrets"]);
  assert.equal(made.status, 0, made.all);
  assert.equal(made.out.trimEnd().split("\n").at(-1), "READY");
  assert.doesNotMatch(made.all, trace);
  const checked = start("setup.ts", [at, "--check"]);
  assert.equal(checked.out.trimEnd().split("\n").at(-1), "READY", checked.all);
  const undone = start("setup.ts", [at, "--undo"]);
  assert.equal(undone.status, 0, undone.all);
  assert.equal(existsSync(join(at, "gatecheck-map.json")), false, undone.all);
  // The other AI tools' set-ups load the same parts: each writes its files, and none speaks of packages.
  for (const agent of ["codex", "gemini", "qwen", "opencode"]) {
    const other = project(), r = start("setup.ts", [other, "--secrets", "--agent", agent]);
    assert.equal(existsSync(join(other, "gatecheck-map.json")), true, `${agent}: ${r.all}`);
    assert.doesNotMatch(r.all, /npm ci|packages are not installed/, agent);
    assert.doesNotMatch(r.all, trace, agent);
  }
});

test("THE HOOK DECIDES with nothing installed: the secret file is refused, everyday work goes on, and the signed lines are written", () => {
  const at = project();
  assert.equal(start("setup.ts", [at, "--secrets"]).status, 0);
  const settings = JSON.parse(readFileSync(join(at, ".claude", "settings.local.json"), "utf8"));
  const [hook, config] = settings.hooks.PreToolUse[0].hooks[0].args as [string, string];
  const ask = (tool: string, input: Record<string, unknown>) => {
    const r = spawnSync(process.execPath, [hook, config], { encoding: "utf8", input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: tool, tool_input: input, cwd: at, session_id: "s", tool_use_id: "t" }), cwd: at, env: { PATH: process.env.PATH, HOME: home } });
    return { status: r.status, said: r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null, err: r.stderr };
  };
  const read = ask("Read", { file_path: join(at, ".env") });
  assert.equal(read.said?.permissionDecision, "deny", JSON.stringify(read));
  assert.equal(ask("Bash", { command: "cat .env" }).said?.permissionDecision, "deny");
  assert.deepEqual(ask("Bash", { command: "npm test" }), { status: 0, said: null, err: "" });
  assert.deepEqual(ask("Read", { file_path: join(at, "src", "app.js") }), { status: 0, said: null, err: "" });
  const state = join(home, ".gatecheck", "state"), mine = readdirSync(state).find((f) => f.startsWith(`project-${made}-`));
  const lines = readFileSync(join(state, mine!, "calls.jsonl"), "utf8").trimEnd().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.length, 4);
  assert.ok(lines.every((l) => l.alg === "ainra-hybrid-v1" && l.sig && l.sig_mldsa65), "each line is signed two ways");
});

test("A PASSPORT still needs the packages: a config that names a directory refuses every call without them, for every agent, in the agent's own form and with no path of this machine", () => {
  const config = join(dir, "passports.json");
  for (const f of ["directory.json", "roots.json"]) cpSync(join(GATE, "specimens", f), join(dir, f));
  writeFileSync(config, JSON.stringify({ policy: { mode: "auto" }, tools: [], directory: join(dir, "directory.json"), roots: join(dir, "roots.json") }));
  for (const agent of AGENT_NAMES)
    for (const script of ["agent-hook.ts", "agent-hook.mjs"]) {
      const r = start(script, [config, "--agent", agent], JSON.stringify(lsAs(agent)));
      const want = ADAPTERS[agent].refuse(NOT_INSTALLED);
      assert.deepEqual([r.status, r.out.trimEnd(), r.err.trimEnd()], [want.exit, want.stdout.trimEnd(), want.stderr.trimEnd()], `${agent}, ${script}`);
      assert.equal(r.all.includes(dir), false, `${agent}: no path`);
    }
});

test("THE SELF-TEST starts its sessions with nothing installed, with both walls written, and a run in which nothing was asked ends on NOT SHOWN", () => {
  const work = join(dir, "work");
  const r = start("try-it.ts", [work]);
  assert.doesNotMatch(r.all, /npm ci|packages are not installed/);
  assert.doesNotMatch(r.all, trace);
  assert.match(r.out, /NOT SHOWN/, "the stand-in asked for no tool, so nothing is claimed");
  assert.equal(r.status, 1, r.all);
  const asked = readFileSync(started, "utf8").trimEnd().split("\n");
  assert.ok(asked.length > 1, "sessions were started");
});

test("A SET-UP THAT FAILS ENDS THE SESSIONS' SCRIPT before a session with no wall is counted as ours: no both-walls session is started", () => {
  const at = join(dir, "sessions"), part = join(copy, "gate", "src", "everyday.ts");
  renameSync(part, `${part}.away`); // a copy that lost one of its files
  try {
    const r = spawnSync("bash", [join(copy, "scripts", "live-folders.sh"), at], { encoding: "utf8", timeout: 60_000, env: { PATH: process.env.PATH, HOME: home, CLAUDE_BIN: stand, LIVE_ONLY: "allowed-both", LIVE_RECORD: "0" } });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /the set-up of allowed-both was not written, so its sessions were not started\. What it said:/);
    assert.equal(existsSync(join(at, "out", "allowed-both-tools")), false, "no session");
  } finally {
    renameSync(`${part}.away`, part);
  }
});

test("the line names the command a person types from where they are; a file of ours that is gone, or a fault, is not called a missing package", () => {
  assert.equal(installCommand("/a/b", "/a/b"), "npm ci");
  assert.equal(installCommand("/elsewhere", "/a/b"), "cd /a/b && npm ci");
  assert.equal(installCommand("/elsewhere", "/a b/c"), 'cd "/a b/c" && npm ci');
  const gone = (code: string, message: string) => Object.assign(new Error(message), { code });
  assert.equal(isMissing(gone("ERR_MODULE_NOT_FOUND", "Cannot find package '@ainra/middleware' imported from /a/b.ts")), true);
  assert.equal(isMissing(gone("MODULE_NOT_FOUND", "Cannot find module '@ainra/middleware'\nRequire stack:\n- /a/b.ts")), true);
  assert.equal(isMissing(gone("ERR_MODULE_NOT_FOUND", "Cannot find module '/a/b/everyday.ts' imported from /a/b/setup.ts")), false);
  assert.equal(isMissing(new SyntaxError("x")), false);
  assert.match(whyNotLoaded(new SyntaxError("a path /somewhere/x")), /^a part of Gatecheck could not be loaded \(SyntaxError\)\./);
  assert.match(whyNotLoaded(gone("ERR_MODULE_NOT_FOUND", "Cannot find module '/a/b/everyday.ts' imported from /a/b/setup.ts")), /^a part of Gatecheck could not be loaded \(ERR_MODULE_NOT_FOUND\)\. This copy is not whole/);
});
