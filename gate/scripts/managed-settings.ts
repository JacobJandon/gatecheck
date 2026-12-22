// Print the managed settings that put the hook in front of Claude Code for a whole machine: the JSON an administrator
// saves where a developer's own settings files do not reach. Reads one rules file and prints; makes no network calls,
// writes no file, and installs nothing.
//   node scripts/managed-settings.ts <hook config> [--node <path>] [--hook <path>] [--config-path <path>]
//                                                  [--only-managed-hooks] [--timeout <seconds>] [--prompt-stop]
// <hook config> is the hook's config on THIS machine (a rules file with what the hook needs beside it): it is read
// to check that its rules load, and to print their fingerprint. The three paths the settings name are where things
// will be on the DEVELOPER'S machine: --node (default: the node that runs this command), --hook (default: this
// repository's scripts/agent-hook.mjs), --config-path (default: <hook config> as given, made absolute). All three
// must be absolute.
// --only-managed-hooks also sets `allowManagedHooksOnly`: no hook but the managed ones runs, the developer's own
// (a formatter, a linter) included. --timeout is the seconds Claude Code waits for the hook (default 20).
// When <hook config> holds a `repository` rule (src/repository.ts), or with --prompt-stop, the two parts of the
// stop before the model are printed TOGETHER, never one alone: the same handler on `UserPromptSubmit`, and
// `"CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1"` in `env`. In the sessions we tested, the handler alone still let
// two small requests with the typed line reach the model's address. The variable also switches off what Claude
// Code's documentation lists for it (updates, telemetry, error reporting, feedback, release notes, availability
// checks, feature flags), for every session on the machine: it is not printed for a config without the rule
// unless you ask. To check a file once it is saved: scripts/project-settings.ts --check <the file>.
// What is printed, on standard output and nothing else there: one JSON object with one `PreToolUse` hook for every
// tool (and, with the stop before the model, the same hook on `UserPromptSubmit` and the variable in `env`), started without a shell, set to refuse the call when the hook itself fails (`"onFailure": "block"`).
// On standard error: where to save it, what it stops and what it does not, and each folder on the way to the three
// paths that someone who is not the administrator can write (on this machine, by owner and permission bits only).
// Where to save it, from Claude Code's documentation (https://code.claude.com/docs/en/managed-settings, read on
// 13 December 2026): /etc/claude-code/managed-settings.json on Linux and WSL,
// /Library/Application Support/ClaudeCode/managed-settings.json on macOS,
// C:\Program Files\ClaudeCode\managed-settings.json on Windows. Saving it there takes an administrator. This command
// does not do it, and never asks for more rights than it was started with.
// Exit 0 when the settings were printed; 2 for a file that cannot be read as rules, or a path that is not absolute.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HOOK_STARTER } from "../src/hook-file.ts";
import { MANAGED_SETTINGS_PATHS, managedSettings, writableByOthers } from "../src/managed.ts";
import { PROMPT_EVENT, TRAFFIC_ENV, ruleSentence } from "../src/repository.ts";
import { ruleFinder } from "../src/replay.ts";
import { mapContentOf } from "../src/map-calls.ts";
import { rulesFingerprint } from "../src/rules.ts";

const fail = (why: string): never => {
  console.error(why);
  process.exit(2);
};
const USAGE = "usage: managed-settings.ts <hook config> [--node <path>] [--hook <path>] [--config-path <path>] [--only-managed-hooks] [--timeout <seconds>] [--prompt-stop]";
const argv = process.argv.slice(2);
const valued: Record<string, string> = {};
const rest: string[] = [];
let only = false, promptStop = false;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--only-managed-hooks") only = true;
  else if (a === "--prompt-stop") promptStop = true;
  else if (a === "--node" || a === "--hook" || a === "--config-path" || a === "--timeout") {
    if (argv[i + 1] === undefined) fail(USAGE);
    valued[a] = argv[++i];
  } else if (a.startsWith("--")) fail(USAGE);
  else rest.push(a);
}
if (rest.length !== 1) fail(USAGE);
const at = rest[0];

let config: { tools?: unknown; state?: unknown; repository?: unknown };
try {
  config = JSON.parse(readFileSync(at, "utf8"));
} catch (e) {
  fail(`${at} could not be read as JSON (${(e as Error).message}).`);
}
let fingerprint: string;
try {
  fingerprint = rulesFingerprint(config! as never, mapContentOf(config!, at));
  ruleFinder(config!.tools as never);
} catch (e) {
  fail(`${at} is not a rules file the hook would load: ${(e as Error).message}`);
}

const paths = {
  node: valued["--node"] ?? process.execPath,
  hook: valued["--hook"] ?? fileURLToPath(new URL(`./${HOOK_STARTER}`, import.meta.url)),
  config: valued["--config-path"] ?? resolve(at),
};
let settings: Record<string, unknown>;
try {
  promptStop ||= "repository" in config!;
  settings = managedSettings({ ...paths, onlyManagedHooks: only, promptStop, ...(valued["--timeout"] !== undefined ? { timeoutSeconds: Number(valued["--timeout"]) } : {}) });
} catch (e) {
  fail(`${(e as Error).message}.`);
}
console.log(JSON.stringify(settings!, null, 2));

const note = (line = "") => console.error(line);
note("Managed settings for Claude Code, printed above. Nothing was installed.");
note(`Rules: ${at}, fingerprint ${fingerprint!}.`);
note("Save them as (an administrator does this; this command does not):");
note(`  Linux and WSL  ${MANAGED_SETTINGS_PATHS.linux}`);
note(`  macOS          ${MANAGED_SETTINGS_PATHS.macos}`);
note(`  Windows        ${MANAGED_SETTINGS_PATHS.windows}`);
note("If a managed settings file is there already, put this hook into it; do not replace the file.");
note("What they stop: a developer taking the hook out by editing a settings file of their own, or with --settings.");
note("What they do not stop: an administrator of the machine; the agent run from another program; another agent; a developer who changes the environment Claude Code starts in, or the files below if they can write them.");
note('"onFailure": "block" needs Claude Code v2.1.295 or later. Before it, a hook that fails lets the call through.');
note(`  ${ruleSentence("repository" in config! ? (config!.repository ?? null) : undefined, new Date())}.`);
if (promptStop) {
  note(`Stop before the model, BOTH PARTS printed together: the hook on ${PROMPT_EVENT}, and "${TRAFFIC_ENV}": "1" in "env".`);
  note("  In the sessions we tested (Claude Code 2.1.318, print mode, one machine, the settings in a project's own file) no request reached the model's address with both parts, and two small ones holding the typed line did with the hook alone. Managed settings were not part of that run: no file was installed.");
  note(`  ${TRAFFIC_ENV} also switches off updates, telemetry, error reporting, feedback and feature flags, for every session on the machine.`);
} else note(`Stop before the model: NOT printed. This rules file holds no "repository" rule. Add one and run this again, or pass --prompt-stop.`);
if (!only) note("Hooks in the developer's own settings still run beside this one. A refusal from this hook wins over their yes. --only-managed-hooks stops theirs.");
if (typeof config!.state !== "string") note("This config names no \"state\" folder: the hook will decide and write no log.");
else note(`The hook writes its logs to ${config!.state}, as the developer: the developer can delete them.`);
for (const [name, path] of Object.entries(paths)) {
  const open = writableByOthers(path);
  if (open === null) note(`Not checked, who can write the ${name} (${path}): it is not on this machine, or this is Windows.`);
  else if (open.length > 0) note(`NOT ADMINISTRATOR-ONLY on this machine, the ${name} (${path}). Writable by someone who is not the administrator: ${open.join(", ")}. Whoever can write it can change what the hook does.`);
  else note(`Administrator-only on this machine, by owner and permission bits: the ${name} (${path}).`);
}
