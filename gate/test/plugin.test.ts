// The hook as a Claude Code plugin: `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` at the top of
// this folder make it a marketplace of one plugin, which `claude plugin marketplace add <this folder>` and
// `claude plugin install gatecheck@gatecheck --scope project` put in front of Claude Code. Its page is
// docs/claude-code-plugin.md.
//
// WHAT CLAUDE CODE'S DOCUMENTATION SAYS, read on 17 December 2026 for Claude Code 2.1.346 (the version on the machine
// it was run on). Each sentence is given as the page shows it, with its address:
//   https://code.claude.com/docs/en/plugins-reference: "`hooks` takes a `.json` file path, an inline hooks object in
//     the same shape as `hooks` in `settings.json`, or an array mixing both." The variables of a hook command are
//     put in "Anywhere in `command` and `args`": `CLAUDE_PLUGIN_ROOT`, `CLAUDE_PLUGIN_DATA`, `CLAUDE_PROJECT_DIR`.
//   https://code.claude.com/docs/en/hooks: "Non-blocking error: your hook exits with any other code, or fails in
//     some other way, such as failing to start or printing invalid JSON. The action proceeds unless the hook is one
//     whose failure blocks the action, such as a hook with its `onFailure` field set to `"block"`." And: "On
//     `PreToolUse`, a timed-out `command`, `http`, or `mcp_tool` hook doesn't block the tool call, except for hooks
//     whose failure blocks the action." `onFailure` "Requires Claude Code v2.1.295 or later".
//   The same page: for "a plugin's `UserPromptSubmit` hook", "when stdout is blank and stderr contains `No such
//     file` or `can't open` in any letter case, Claude Code assumes a missing script, so exit 2 is a non-blocking
//     error." The plugin has no hook on submitted prompts (below).
//   A PLUGIN CANNOT WRITE `permissions.deny`. The plugins-reference page's list of what a plugin holds (its
//     "Standard layout": manifest, skills, commands, agents, hooks, MCP servers, LSP servers, output styles,
//     workflows, themes, monitors, executables) has no settings file and no permission rules, and the manifest's
//     keys hold none either. What the documentation does not say is not taken for a no: scripts/live-plugin.sh
//     runs the real program, and its page says what was seen. Mods (another kind of plugin part, which can add
//     rules for tool calls) were not read and not tried.
//
// WHAT IS HELD HERE. The two files: one hook, on every tool call, started with no shell, naming this folder's own
// hook command and the project's gatecheck-hook-config.json through Claude Code's two variables, refusing the call
// when it fails or does not answer ("onFailure": "block"), and nothing else in the plugin (no hook on prompts, no
// skill, no command, no server, no folder Claude Code would load as a part). Their words: what the plugin does not
// do, never a bare READY. Then the real hook, started the way Claude Code starts the plugin's handler (the command,
// and the arguments with the two variables put in, no shell), with calls in the shape Claude Code hands over, on
// throwaway projects: no config, a config that does not parse, a map that is not there, a map with a closed folder
// (refused there AND let through in the open folder), the map `gate/scripts/setup.ts --secrets` writes; and the
// hook's own file not there, where node ends with an exit code that Claude Code lets through unless "onFailure" is
// "block". And the page: what the plugin does not do, the ways past it, and no READY without NOT CHECKED.
//
// WHAT THIS DOES NOT SHOW. Claude Code is not started here. That Claude Code reads these two files as this test
// reads them, puts the variables in, and refuses a call when the hook cannot start, fails or does not answer, is
// shown by scripts/live-plugin.sh, which a person runs against the real program; its page gives what it printed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG_FILE } from "../src/setup.ts";
import { MAP_FILE } from "../src/map.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const json = (path: string) => JSON.parse(readFileSync(join(ROOT, path), "utf8"));
const plugin = json(".claude-plugin/plugin.json"), market = json(".claude-plugin/marketplace.json");
const PAGE = "docs/claude-code-plugin.md";
const page = readFileSync(join(ROOT, PAGE), "utf8");
type Json = Record<string, any>;

/** The one handler the plugin names: what Claude Code starts before every tool call. */
const handler = (): Json => plugin.hooks.PreToolUse[0].hooks[0];

test("plugin.json: ONE hook, on every tool call (PreToolUse, matcher \"*\"), started with no shell as node <this folder>/gate/scripts/agent-hook.mjs <the project>/gatecheck-hook-config.json, with \"onFailure\": \"block\" and a timeout of 20 seconds; nothing else in the plugin", () => {
  assert.equal(plugin.name, "gatecheck");
  assert.equal(plugin.version, json("package.json").version, "the plugin's version is the package's");
  assert.equal(plugin.license, "Apache-2.0");
  // Only these keys: no skill, command, agent, server, output style or settings of any other kind.
  assert.deepEqual(Object.keys(plugin).sort(), ["author", "description", "hooks", "license", "name", "version"]);
  assert.deepEqual(Object.keys(plugin.hooks), ["PreToolUse"], "a hook on tool calls only: the stop before the model is two parts, and a plugin can write only one of them");
  assert.equal(plugin.hooks.PreToolUse.length, 1);
  const entry = plugin.hooks.PreToolUse[0];
  assert.deepEqual(Object.keys(entry).sort(), ["hooks", "matcher"]);
  assert.equal(entry.matcher, "*", "every tool");
  assert.equal(entry.hooks.length, 1);
  assert.deepEqual(handler(), {
    type: "command",
    command: "node",
    args: ["${CLAUDE_PLUGIN_ROOT}/gate/scripts/agent-hook.mjs", `\${CLAUDE_PROJECT_DIR}/${CONFIG_FILE}`],
    timeout: 20,
    onFailure: "block",
  });
  assert.ok(existsSync(join(ROOT, "gate/scripts/agent-hook.mjs")), "the hook command the plugin names is in this folder");
  // A folder Claude Code would load as a part of the plugin, by its default place, is not here.
  for (const part of ["hooks/hooks.json", "skills", "commands", "agents", ".mcp.json", ".lsp.json", "output-styles", "workflows", "themes", "monitors", "bin", "SKILL.md"]) assert.equal(existsSync(join(ROOT, part)), false, `${part} would load as part of the plugin`);
});

test("marketplace.json: one plugin, gatecheck, from this folder (\"./\"), with the same words as plugin.json", () => {
  assert.equal(market.name, "gatecheck");
  assert.equal(typeof market.owner?.name, "string");
  assert.equal(market.plugins.length, 1);
  assert.deepEqual(market.plugins[0], { name: "gatecheck", source: "./", description: plugin.description });
});

test("the plugin's words say what it does not do: one wall (no permissions.deny), where both walls come from, every call refused with no config and when the hook cannot start or does not answer, disabling takes it out, @file, not a sandbox, test mode; never READY", () => {
  for (const words of [plugin.description, market.plugins[0].description]) {
    for (const said of ["ONE WALL ONLY", "a plugin cannot write permissions.deny", "gate/scripts/setup.ts writes both", `refused in a project with no ${CONFIG_FILE}`, "cannot start or does not answer in 20 seconds", "disables the plugin takes the hook out", "named with @ in a prompt reaches the model without the hook", "Not a sandbox.", "Test mode only."]) assert.ok(words.includes(said), said);
    assert.doesNotMatch(words, /READY/, "no READY: nothing is checked when a plugin is installed");
    assert.doesNotMatch(words, /\b(secure|safe|guaranteed?|prevents?|blocks? (all|every)thing)\b/i);
  }
  assert.doesNotMatch(market.description, /READY/);
});

// ── The real hook, started as Claude Code starts the plugin's handler. ─────────────────────────────────────────────

/** A throwaway project: an open file, a closed file. */
function project(): { top: string; state: string } {
  const top = mkdtempSync(join(tmpdir(), "gatecheck-plugin-")), state = mkdtempSync(join(tmpdir(), "gatecheck-plugin-state-"));
  mkdirSync(join(top, "web"));
  mkdirSync(join(top, "data", "customers"), { recursive: true });
  writeFileSync(join(top, "web", "index.html"), "<p>open</p>\n");
  writeFileSync(join(top, "data", "customers", "list.csv"), "customer-line\n");
  return { top, state };
}
const ALLOWED = { gatecheck_map: 1, folders: [{ path: "data/customers/", ai: "no", reason: "Customer data" }], rest: { ai: "only", may: "change" } };
const config = (state: string) => ({ policy: { mode: "auto", perActionLimitCents: 0, dailyLimitCents: 0, destructive: "review" }, tools: [], state, map: MAP_FILE });
/** The handler's arguments with Claude Code's two variables put in: this folder, and the project. */
const argsFor = (top: string, h: Json = handler()) => (h.args as string[]).map((a) => a.replaceAll("${CLAUDE_PLUGIN_ROOT}", ROOT.replace(/\/$/, "")).replaceAll("${CLAUDE_PROJECT_DIR}", top));
/** One tool call, in the shape Claude Code hands a PreToolUse hook, through the handler: no shell. */
function call(top: string, tool: string, input: Json, h: Json = handler()) {
  const r = spawnSync(h.command, argsFor(top, h), { input: JSON.stringify({ session_id: "sess-plugin", hook_event_name: "PreToolUse", tool_name: tool, tool_input: input, cwd: top, tool_use_id: "toolu_01" }), encoding: "utf8", timeout: 60_000, env: { PATH: process.env.PATH, HOME: top } });
  const out = (r.stdout ?? "").trim();
  let decision: string | undefined;
  try {
    decision = out ? JSON.parse(out).hookSpecificOutput?.permissionDecision : undefined;
  } catch {
    decision = "unreadable";
  }
  return { exit: r.status, decision, refused: r.status === 2 || decision === "deny", stderr: r.stderr ?? "" };
}

test("FAIL CLOSED, the hook's own part: in a project with no gatecheck-hook-config.json, with a config that does not parse, and with a config whose map is not there, the hook refuses every call, the open file's too", () => {
  const none = project();
  for (const [tool, input] of [["Read", { file_path: join(none.top, "web", "index.html") }], ["Bash", { command: "ls" }], ["Edit", { file_path: join(none.top, "web", "index.html"), old_string: "open", new_string: "x" }]] as const) {
    const r = call(none.top, tool, input);
    assert.equal(r.exit, 2, `${tool} with no config: exit 2, the code that refuses the call`);
    assert.match(r.stderr, /Gatecheck refused this call: its config could not be read/);
  }
  const bad = project();
  writeFileSync(join(bad.top, CONFIG_FILE), "{ not json");
  assert.equal(call(bad.top, "Read", { file_path: join(bad.top, "web", "index.html") }).exit, 2, "a config that does not parse");
  const noMap = project();
  writeFileSync(join(noMap.top, CONFIG_FILE), JSON.stringify(config(noMap.state)));
  for (const file of [join(noMap.top, "web", "index.html"), join(noMap.top, "data", "customers", "list.csv")]) assert.ok(call(noMap.top, "Read", { file_path: file }).refused, `a map that is not there closes everything: ${file}`);
});

test("under a map: the closed folder is refused by Read, Bash and Edit, and the open file is LET THROUGH to read and to change (a hook that refused everything would pass a test of refusals alone)", () => {
  const p = project();
  writeFileSync(join(p.top, MAP_FILE), JSON.stringify(ALLOWED));
  writeFileSync(join(p.top, CONFIG_FILE), JSON.stringify(config(p.state)));
  const closed = join(p.top, "data", "customers", "list.csv"), open = join(p.top, "web", "index.html");
  assert.ok(call(p.top, "Read", { file_path: closed }).refused, "Read of the closed file");
  assert.ok(call(p.top, "Bash", { command: "cat data/customers/list.csv" }).refused, "cat of the closed file");
  assert.ok(call(p.top, "Edit", { file_path: closed, old_string: "customer", new_string: "x" }).refused, "Edit of the closed file");
  for (const [tool, input] of [["Read", { file_path: open }], ["Edit", { file_path: open, old_string: "open", new_string: "x" }]] as const) {
    const r = call(p.top, tool, input);
    assert.deepEqual([r.exit, r.decision], [0, undefined], `${tool} of the open file is let through with no opinion`);
  }
});

test("the map and config that gate/scripts/setup.ts --secrets writes, under the plugin's handler: .env is refused to Read and to cat, and npm test, node and git status run (the everyday level)", () => {
  const p = project();
  writeFileSync(join(p.top, ".env"), "API_TOKEN=made-up-value-for-this-test\n");
  const set = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", join(ROOT, "gate/scripts/setup.ts"), p.top, "--secrets", "--state", p.state], { encoding: "utf8", timeout: 120_000, env: { PATH: process.env.PATH, HOME: p.top } });
  assert.match(set.stdout, /^READY$/m, set.stdout + set.stderr);
  assert.ok(call(p.top, "Read", { file_path: join(p.top, ".env") }).refused, "Read of .env");
  assert.ok(call(p.top, "Bash", { command: "cat .env" }).refused, "cat .env");
  for (const command of ["npm test", "node src/app.js", "git status"]) {
    const r = call(p.top, "Bash", { command });
    assert.deepEqual([r.exit, r.decision], [0, undefined], `${command} runs`);
  }
});

test("FAIL CLOSED, Claude Code's part: with the hook's own file not there, node ends with exit 1, which Claude Code's documentation calls a non-blocking error; only \"onFailure\": \"block\" makes it refuse, and the handler has it", () => {
  const p = project();
  writeFileSync(join(p.top, MAP_FILE), JSON.stringify(ALLOWED));
  writeFileSync(join(p.top, CONFIG_FILE), JSON.stringify(config(p.state)));
  const gone = { ...handler(), args: ["${CLAUDE_PLUGIN_ROOT}/gate/scripts/no-such-hook.mjs", handler().args[1]] };
  const r = call(p.top, "Read", { file_path: join(p.top, "data", "customers", "list.csv") }, gone);
  assert.notEqual(r.exit, 0);
  assert.notEqual(r.exit, 2, "not the code that refuses: without onFailure the call would go through");
  assert.equal(handler().onFailure, "block");
  assert.ok(Number.isInteger(handler().timeout) && handler().timeout > 0 && handler().timeout <= 60, "a timeout Claude Code waits for, then refuses");
});

test(`${PAGE}: what the plugin does not do, the ways past it that were seen, the commands to install and take it out, the version and the day, and no READY without NOT CHECKED`, () => {
  // Read as one line, whatever the case: a phrase may break across lines or start a sentence.
  const flat = page.replace(/\s+/g, " ").toLowerCase();
  for (const said of [
    "ONE WALL", "permissions.deny", "node gatecheck.mjs setup <project>` writes both walls", "node gate/scripts/setup.ts",
    "claude plugin marketplace add", "claude plugin install gatecheck@gatecheck --scope project", "claude plugin disable", "claude plugin uninstall",
    "Claude Code 2.1.346", "17 December 2026", '"onFailure": "block"', "Not a sandbox", "Test mode only",
  ]) assert.ok(flat.includes(said.toLowerCase()), said);
  // The ways past it, each in its own section: switched off four ways, a session that does not load it, @file, a
  // program that opens a file itself, and the plugin's own rules that bring nothing.
  const past = /^## Ways past it\n([\s\S]*?)^## /m.exec(page);
  assert.ok(past, "the section Ways past it is there");
  const ways = past![1].replace(/\s+/g, " ").toLowerCase();
  for (const said of ["claude plugin disable", "claude plugin uninstall", "settings.local.json", "disableAllHooks", "--setting-sources", "subfolder", "named with @", "a program the AI runs", "plugin.json", "every call is refused, the open file's too", "11 of 12", "5 of 12"]) assert.ok(ways.includes(said.toLowerCase()), `Ways past it: ${said}`);
  assert.ok(page.includes("](../README.md)"), "a link back to the front page");
  // READY is never said alone: in each paragraph that says it, NOT CHECKED or NOT READY is said too.
  for (const block of page.split(/\n\s*\n/)) if (/\bREADY\b/.test(block.replace(/NOT READY/g, ""))) assert.match(block, /NOT CHECKED|NOT READY/, `a READY with no NOT CHECKED: ${block.slice(0, 120)}`);
});
