// A hook that stays: the settings an organisation installs for Claude Code so that a developer who edits their own
// settings files does not take the hook out.
//
// Claude Code calls these "managed settings": a file in a system folder, which it reads above the user's, the
// project's and the command line's settings. Everything this file says about them is from Claude Code's own
// documentation, read on 13 December 2026 (MANAGED_DOCS below gives each sentence with its address). Nothing here
// was taken from the program's code, and nothing is claimed that those pages do not say.
//
// WHAT MANAGED SETTINGS STOP: a developer taking the hook out by editing a settings file of their own
// (~/.claude/settings.json, the project's .claude/settings.json and settings.local.json) or by a `--settings`
// value. The documentation says a hook in managed settings is not removed by hooks in those files, and that
// `disableAllHooks` in them does not switch a managed hook off.
//
// WHAT THEY DO NOT STOP, in the documentation's own words where it has them:
//   - An administrator of the machine. Whoever can write the system folder can edit or delete the file.
//   - The agent run from another program. Managed settings bind Claude Code only: a developer who calls the model
//     from another tool is not under them.
//   - Another agent. Codex, Cursor and Gemini CLI do not read this file.
//   - A developer who changes what runs. The hook is started as the developer, with the environment Claude Code was
//     started in ("Handlers run in the current directory with Claude Code's environment"): a variable that changes
//     what `node` loads (NODE_OPTIONS) changes the hook, and a developer can start another copy of the program.
//     test/managed.test.ts shows the first as a test.
//   - A hook file, a rules file or a `node` the developer can write. The settings only name them. Put all three in
//     folders that only an administrator can write, parent folders included (`writableByOthers` below checks).
//   - The hook's own state folder. The hook runs as the developer and writes its logs there, so the developer can
//     delete them. A record made from them shows a gap or a broken chain; it does not prevent one.
//   - An older Claude Code. `"onFailure": "block"` needs v2.1.295 or later; before it, a hook that fails or times
//     out lets the call through.
//   - `--bare`. The documentation says bare mode skips "auto-discovery of your hooks"; it does not say whether a
//     hook in managed settings runs in bare mode. Not tested here.
//   - On WSL the documentation says `/etc/claude-code` is "user-writable as well".
//
// THE STOP BEFORE THE MODEL (src/repository.ts). Where the hook's config holds a rule for the whole repository, the
// settings need two more things, and `promptStop` writes them TOGETHER, never one alone: the same handler on the
// `UserPromptSubmit` event, and `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` in `env`. In the sessions we tested, the
// handler alone still let two small requests with the typed line reach the model's address. The variable also
// switches off what its documentation lists (updates, telemetry, error reporting, feedback, release notes,
// availability checks, feature flags), so it is written only when asked for.
import { statSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { PROMPT_EVENT, TRAFFIC_ENV } from "./repository.ts";

/** Where Claude Code reads the managed settings file, by operating system, as its documentation gives them. */
export const MANAGED_SETTINGS_PATHS = {
  linux: "/etc/claude-code/managed-settings.json",
  macos: "/Library/Application Support/ClaudeCode/managed-settings.json",
  windows: "C:\\Program Files\\ClaudeCode\\managed-settings.json",
} as const;

/** The sentences of Claude Code's documentation this file rests on, each with the page it is on. Read on
 *  13 December 2026. A sentence is given as the page shows it; a link inside one is left out. */
export const MANAGED_DOCS: { url: string; about: string; quote: string }[] = [
  { url: "https://code.claude.com/docs/en/managed-settings", about: "what managed settings are", quote: "Managed settings are the settings your organization deploys to every developer's machine. Claude Code applies them above every other level, so no user, project, local, or `--settings` value overrides them, apart from a few security-sensitive exceptions where a stricter value from a lower level still counts." },
  { url: "https://code.claude.com/docs/en/managed-settings", about: "where the file goes", quote: "Save the file as `managed-settings.json` in the system directory for the operating system, using whatever tooling already places files on your fleet: macOS: `/Library/Application Support/ClaudeCode/managed-settings.json` Linux and WSL: `/etc/claude-code/managed-settings.json` Windows: `C:\\Program Files\\ClaudeCode\\managed-settings.json`" },
  { url: "https://code.claude.com/docs/en/hooks", about: "a user's hooks do not replace a managed hook", quote: "Hook entries merge across settings levels rather than replacing each other: user, project, and local settings add their own hooks without removing managed ones, and the `disableAllHooks` setting can't disable managed hooks from outside managed settings." },
  { url: "https://code.claude.com/docs/en/hooks", about: "a user cannot switch a managed hook off", quote: "If an administrator has configured hooks through managed policy settings, `disableAllHooks` set in user, project, or local settings can't disable those managed hooks. Only `disableAllHooks` set at the managed settings level can disable managed hooks." },
  { url: "https://code.claude.com/docs/en/hooks", about: "a refusal wins over another hook's yes", quote: "When multiple PreToolUse hooks return different decisions, precedence is `deny` > `defer` > `ask` > `allow`." },
  { url: "https://code.claude.com/docs/en/hooks", about: "a hook that fails lets the call through unless told otherwise", quote: "On most events, when a hook fails or times out, Claude Code still carries out the action. A policy hook with a wrong path or a crashing script then lets everything through. To block the action instead, set `\"onFailure\": \"block\"` on a `command`, `http`, or `mcp_tool` hook. Requires Claude Code v2.1.295 or later." },
  { url: "https://code.claude.com/docs/en/hooks", about: "a command with its arguments as a list is started with no shell", quote: "Exec form runs when `args` is present. Claude Code resolves `command` as an executable on `PATH` and spawns it directly with `args` as the argument vector." },
  { url: "https://code.claude.com/docs/en/settings-reference#allowmanagedhooksonly", about: "the setting that stops every hook but the managed ones (`allowManagedHooksOnly`)", quote: "Restrict hook execution to hooks your organization deploys." },
  { url: "https://code.claude.com/docs/en/settings-reference#allowmanagedhooksonly", about: "what `allowManagedHooksOnly` blocks", quote: "Everything else is blocked: user, project, and local hooks, hooks and mods from other installed plugins, and hooks declared in agent frontmatter." },
  { url: "https://code.claude.com/docs/en/settings-reference#allowmanagedhooksonly", about: "where the hook's script must be", quote: "If the hook runs a script, put the script on each machine in a directory that only an administrator can write to, parent directories included." },
  { url: "https://code.claude.com/docs/en/managed-settings", about: "an administrator of the machine is not stopped", quote: "Local admin rights: a developer who is an administrator on the machine can edit the managed source itself" },
  { url: "https://code.claude.com/docs/en/managed-settings", about: "another tool is not stopped", quote: "Other tools: managed settings bind Claude Code only. A developer who calls the API from another tool isn't under them." },
];

/** What the documentation read on that day does NOT say. Written out so that nobody takes silence for a yes. */
export const MANAGED_DOCS_DO_NOT_SAY = [
  "whether a hook in managed settings runs in bare mode (`--bare`): the page on it says bare mode skips \"auto-discovery of your hooks\" and that a hook in `~/.claude/settings.json` does not run, and does not name managed settings",
  "any variable or command-line flag that points Claude Code at a managed settings file somewhere else: only the system paths, the operating system's own policy stores, settings fetched from a server, and an option an embedding program passes are named",
] as const;

export interface ManagedOptions {
  /** The `node` that runs the hook, as an absolute path on the developer's machine. */
  node: string;
  /** The hook command's file (scripts/agent-hook.ts), as an absolute path on the developer's machine. */
  hook: string;
  /** The hook's config (the rules file with what the hook needs beside it), as an absolute path on that machine. */
  config: string;
  /** Seconds Claude Code waits for the hook. Default 20, as in the README. */
  timeoutSeconds?: number;
  /** Also set `allowManagedHooksOnly`: no hook but the managed ones runs. It stops the developer's own hooks too
   *  (a formatter, a linter), so it is not the default. */
  onlyManagedHooks?: boolean;
  /** Also write the two parts that stop a prompt before the model, together: the handler on `UserPromptSubmit`,
   *  and `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` in `env`. For a config with a `repository` rule. */
  promptStop?: boolean;
}

/** One command handler for the hook: started with no shell (`args`), and set to refuse when the hook itself fails
 *  (`"onFailure": "block"`). The same handler serves both events. */
export interface HookHandler { type: "command"; command: string; args: [string, string]; timeout: number; onFailure: "block" }

/** The settings for one hook: one `PreToolUse` entry for every tool (`"matcher": "*"`), started with no shell
 *  (`args`), and set to refuse the call when the hook itself fails (`"onFailure": "block"`). With `promptStop`, the
 *  same handler on `UserPromptSubmit` (an event with no matcher) and the variable in `env`, both or neither. Every
 *  path must be absolute: the hook is started in whatever folder the developer is working in. The same value serves
 *  as managed settings and, merged into a file by src/project-settings.ts, as a project's own. */
export function managedSettings(o: ManagedOptions): Record<string, unknown> {
  for (const [name, path] of [["node", o.node], ["hook", o.hook], ["config", o.config]] as const) {
    if (typeof path !== "string" || !(isAbsolute(path) || /^[A-Za-z]:[\\/]/.test(path))) throw new Error(`the path of the ${name} is not absolute: ${JSON.stringify(path)}. The hook is started in the folder the developer works in, so a relative path would name another file there`);
    if (/\$\{|\$[A-Za-z_]/.test(path)) throw new Error(`the path of the ${name} holds a variable: ${JSON.stringify(path)}. Write the path out`);
  }
  const timeout = o.timeoutSeconds ?? 20;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600) throw new Error("the timeout is a whole number of seconds from 1 to 600");
  const handler: HookHandler = { type: "command", command: o.node, args: [o.hook, o.config], timeout, onFailure: "block" };
  return {
    ...(o.onlyManagedHooks ? { allowManagedHooksOnly: true } : {}),
    ...(o.promptStop ? { env: { [TRAFFIC_ENV]: "1" } } : {}),
    hooks: { PreToolUse: [{ matcher: "*", hooks: [handler] }], ...(o.promptStop ? { [PROMPT_EVENT]: [{ hooks: [{ ...handler }] }] } : {}) },
  };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** What is wrong with a value as the managed settings this file makes, held against the shape the documentation
 *  gives for a command hook: nothing, or one line for each problem. It does not ask Claude Code; it reads the value. */
export function managedSettingsProblems(value: unknown): string[] {
  const out: string[] = [];
  if (!isObject(value)) return ["it is not a JSON object (Claude Code refuses to start on a managed settings file that is not one)"];
  for (const key of Object.keys(value)) if (key !== "hooks" && key !== "allowManagedHooksOnly" && key !== "env") out.push(`it has a member this command does not write: ${key}`);
  // The stop before the model is two parts, and one without the other is a problem said as one.
  const env = value.env;
  if ("env" in value && (!isObject(env) || Object.keys(env).length !== 1 || env[TRAFFIC_ENV] !== "1")) out.push(`env is not exactly { "${TRAFFIC_ENV}": "1" }`);
  const traffic = isObject(env) && typeof env[TRAFFIC_ENV] === "string" && env[TRAFFIC_ENV] !== "";
  const onPrompt = isObject(value.hooks) && PROMPT_EVENT in value.hooks;
  if (onPrompt && !traffic) out.push(`ONLY ONE PART of the stop before the model is here: the hook on ${PROMPT_EVENT}, without ${TRAFFIC_ENV} in env. In the sessions we tested, Claude Code then still sent the typed line to the model's address`);
  if (traffic && !onPrompt) out.push(`ONLY ONE PART of the stop before the model is here: ${TRAFFIC_ENV} in env, without the hook on ${PROMPT_EVENT}. No prompt is stopped`);
  if ("allowManagedHooksOnly" in value && value.allowManagedHooksOnly !== true) out.push("allowManagedHooksOnly is not true");
  if ("disableAllHooks" in value) out.push("disableAllHooks in managed settings switches the managed hook off too");
  const hooks = value.hooks;
  if (!isObject(hooks) || !Array.isArray(hooks.PreToolUse) || hooks.PreToolUse.length !== 1) return [...out, "hooks.PreToolUse is not a list of one entry"];
  for (const key of Object.keys(hooks)) if (key !== "PreToolUse" && key !== PROMPT_EVENT) out.push(`hooks names an event other than PreToolUse and ${PROMPT_EVENT}: ${key}`);
  const entry = hooks.PreToolUse[0];
  if (!isObject(entry) || entry.matcher !== "*") out.push('the entry\'s matcher is not "*" (every tool)');
  const list = isObject(entry) ? entry.hooks : null;
  if (!Array.isArray(list) || list.length !== 1 || !isObject(list[0])) return [...out, "the entry's hooks is not a list of one handler"];
  const h = list[0];
  if (onPrompt) {
    // The same handler, on the event that has no matcher.
    const on = hooks[PROMPT_EVENT], first = Array.isArray(on) && on.length === 1 && isObject(on[0]) ? on[0] : null;
    const mine = first && Array.isArray(first.hooks) && first.hooks.length === 1 ? first.hooks[0] : null;
    if (!first || "matcher" in first) out.push(`hooks.${PROMPT_EVENT} is not a list of one entry with no matcher`);
    else if (JSON.stringify(mine) !== JSON.stringify(h)) out.push(`the handler on ${PROMPT_EVENT} is not the same as the one on PreToolUse`);
  }
  if (h.type !== "command") out.push('the handler\'s type is not "command"');
  if (typeof h.command !== "string" || !(isAbsolute(h.command) || /^[A-Za-z]:[\\/]/.test(h.command))) out.push("the handler's command is not an absolute path");
  if (!Array.isArray(h.args) || h.args.length !== 2 || h.args.some((a) => typeof a !== "string" || !(isAbsolute(a) || /^[A-Za-z]:[\\/]/.test(a)))) out.push("the handler's args are not two absolute paths (the hook's file, then its config)");
  if (typeof h.timeout !== "number" || h.timeout < 1) out.push("the handler's timeout is not a number of seconds");
  if (h.onFailure !== "block") out.push('the handler\'s onFailure is not "block": a hook that fails would let the call through');
  for (const key of Object.keys(h)) if (!["type", "command", "args", "timeout", "onFailure"].includes(key)) out.push(`the handler has a member this command does not write: ${key}`);
  return out;
}

/** The folders and files on the way to `path` (itself included) that somebody who is not the administrator can
 *  write: owned by a user other than root, or writable by its group or by everyone. Empty when none is, and null
 *  where this cannot be read (the path is not there, or the system is Windows, where it is not checked). It reads
 *  owners and permission bits only: not access lists, not what `sudo` allows. */
export function writableByOthers(path: string): string[] | null {
  if (process.platform === "win32" || !isAbsolute(path)) return null;
  const out: string[] = [];
  for (let p = path; ; p = dirname(p)) {
    let s;
    try {
      s = statSync(p);
    } catch {
      return null;
    }
    if (s.uid !== 0 || (s.mode & 0o022) !== 0) out.push(p);
    if (dirname(p) === p) break;
  }
  return out;
}
