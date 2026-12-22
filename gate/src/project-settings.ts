// The hook in ONE project's own settings for Claude Code: put in, taken out, and read back.
//
// A project's settings are the files `.claude/settings.json` (shared with whoever clones the repository) and
// `.claude/settings.local.json` (this machine only) in the project's folder. Claude Code's documentation says hook
// entries of all settings levels are merged ("Hook entries merge across settings levels rather than replacing each
// other", read on 13 December 2026, src/managed.ts), so the hook is ADDED to whatever a file holds and nothing else
// in the file is touched.
//
// What is written is what src/managed.ts makes: one handler, started with no shell, set to refuse when the hook
// itself fails. For a rules file with a `repository` rule (src/repository.ts) the stop before the model is written
// as its TWO parts together: the same handler on `UserPromptSubmit`, and `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`
// in `env`. `readSetUp` says which parts a set-up holds, and `setUpFindings` says so in words when only one is there.
//
// A SECOND WALL FOR A MAP OF FOLDERS (src/map.ts). For a rules file that names a map, the same file also gets
// `permissions.deny` rules, which Claude Code applies itself, without the hook: `Read(/folder/**)` and
// `Edit(/folder/**)` for each folder the map closes today, `Edit(/folder/**)` for each it opens to read only, and
// `Edit` for the map file and the agent's own settings. What Claude Code's documentation says of these rules, with
// the day it was read, is DENY_DOCS; what they do not stop is DENY_LIMITS. A deny rule cannot be opened again by
// another rule, so a closed folder that holds an open one is not closed as a whole: what stands in it TODAY is
// closed name by name, and a file made there later is not covered until the command is run again (`--check` says so).
//
// SECRET FILES (the map's `secrets`: names, with "*" in them). For each name the same file gets two rules,
// `Read(/**/name)` and `Edit(/**/name)`: the name at any depth under the project's own folder. They are written
// from the list alone and not from the disk, so a secret file made later is closed without running the command
// again. They are the same names the hook closes (src/map.ts, `secretOf`): a test holds the two walls together on
// one list of paths, with a reader of gitignore patterns that is not ours. How Claude Code reads such a pattern is
// in DENY_DOCS, word for word.
//
// WHAT A PROJECT'S SETTINGS DO NOT DO. Whoever can edit the file can take the hook out: for a hook that stays, see
// src/managed.ts. A session started in another folder does not load them (src/repository.ts, NOT_SHOWN). Other
// coding agents do not read them.
import { join } from "node:path";
import { isHookFile, namesHookFile } from "./hook-file.ts";
import { ALWAYS_KEPT, MAP_FILE, mapProblem, mapStop, secretDenyRules, type Act, type ProjectMap } from "./map.ts";
import { PROMPT_EVENT, TRAFFIC_ENV, ruleSentence, repositoryStop } from "./repository.ts";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether a handler of a settings file starts this hook: a command handler whose arguments, or whose command line,
 *  name the hook's file (src/hook-file.ts). */
export function isHookHandler(h: unknown): h is Record<string, unknown> {
  if (!isObject(h) || h.type !== "command") return false;
  if (Array.isArray(h.args) && h.args.some((a) => typeof a === "string" && isHookFile(a))) return true;
  return typeof h.command === "string" && namesHookFile(h.command);
}
const holdsHook = (entry: unknown) => isObject(entry) && Array.isArray(entry.hooks) && entry.hooks.some(isHookHandler);

/** What the note says of the variable, when the set-up command wrote it: `was` is what stood in its place before, and
 *  is absent when nothing did. No `Wrote` at all: the command did not write it, so it is the person's own. */
export interface Wrote { was?: string | number | boolean | null }

/** `settings` without this hook: its handlers taken out of both events, and an entry left empty taken out with them.
 *  The variable in `env` is taken out only when this code wrote it (`wrote`) and its value is still the one it writes
 *  ("1"); what stood there before is put back. Everything else is kept as it is. Returns a new value and what was taken. */
export function withoutHook(settings: Record<string, unknown>, wrote?: Wrote): { settings: Record<string, unknown>; took: { tool: number; prompt: number; traffic: boolean } } {
  const out: Record<string, unknown> = { ...settings };
  const took = { tool: 0, prompt: 0, traffic: false };
  if (isObject(out.hooks)) {
    const hooks: Record<string, unknown> = { ...out.hooks };
    for (const [event, key] of [["PreToolUse", "tool"], [PROMPT_EVENT, "prompt"]] as const) {
      if (!Array.isArray(hooks[event])) continue;
      const kept: unknown[] = [];
      for (const entry of hooks[event] as unknown[]) {
        if (!holdsHook(entry)) {
          kept.push(entry);
          continue;
        }
        const list = ((entry as Record<string, unknown>).hooks as unknown[]).filter((h) => !isHookHandler(h));
        took[key] += ((entry as Record<string, unknown>).hooks as unknown[]).length - list.length;
        if (list.length) kept.push({ ...(entry as Record<string, unknown>), hooks: list });
      }
      if (kept.length) hooks[event] = kept;
      else delete hooks[event];
    }
    if (Object.keys(hooks).length) out.hooks = hooks;
    else delete out.hooks;
  }
  if (wrote && isObject(out.env) && out.env[TRAFFIC_ENV] === "1") {
    const env = { ...out.env };
    if ("was" in wrote) env[TRAFFIC_ENV] = wrote.was;
    else delete env[TRAFFIC_ENV];
    took.traffic = true;
    if (Object.keys(env).length) out.env = env;
    else delete out.env;
  }
  return { settings: out, took };
}

/** Whether `env` of a settings file sets the variable already. Claude Code's documentation counts any value that is
 *  not empty, so a person's own value is never written over: not "1", and not "0" either. */
export const trafficSet = (settings: Record<string, unknown> | null): string | null => {
  const v = isObject(settings?.env) ? settings.env[TRAFFIC_ENV] : undefined;
  return typeof v === "string" && v !== "" ? v : null;
};

/** `settings` with the hook put in: `ours` is what `managedSettings` made (src/managed.ts). An earlier copy of the
 *  hook in the file is replaced, so doing it twice changes nothing. Everything else in the file is kept, and so is
 *  the variable when the file sets it already. */
export function withHook(settings: Record<string, unknown>, ours: Record<string, unknown>): Record<string, unknown> {
  const out = withoutHook(settings).settings;
  if (out.hooks !== undefined && !isObject(out.hooks)) throw new Error('the file\'s "hooks" is not an object');
  if (out.env !== undefined && !isObject(out.env)) throw new Error('the file\'s "env" is not an object');
  const hooks: Record<string, unknown> = { ...(out.hooks as Record<string, unknown> | undefined) };
  for (const [event, entries] of Object.entries(ours.hooks as Record<string, unknown[]>)) {
    if (hooks[event] !== undefined && !Array.isArray(hooks[event])) throw new Error(`the file's "hooks.${event}" is not a list`);
    hooks[event] = [...((hooks[event] as unknown[] | undefined) ?? []), ...entries];
  }
  out.hooks = hooks;
  if (isObject(ours.env) && trafficSet(settings) === null) out.env = { ...(out.env as Record<string, unknown> | undefined), ...ours.env };
  return out;
}

/** `after` with its members in the order `before` had them: a member that was there keeps its place, and a new one
 *  goes to the end. `withHook` and `withoutDeny` take a member out and put it in again, which moves it to the end of
 *  the file; without this, the second run of the command wrote the same settings in another order, and "twice is
 *  the same as once" held for what the file says and not for its bytes. It orders the members of objects, at every
 *  depth. It does not touch a list: an entry of ours that a person moved goes to the end of its list again, and so
 *  does a deny rule of ours. It changes no value, adds nothing and drops nothing. */
export function inOrderOf(before: unknown, after: unknown): unknown {
  if (!isObject(after)) return after;
  const was = isObject(before) ? before : {};
  const kept = Object.keys(was).filter((k) => Object.hasOwn(after, k));
  const added = Object.keys(after).filter((k) => !Object.hasOwn(was, k));
  // Object.fromEntries, so that a member with a name like "__proto__" stays a member.
  return Object.fromEntries([...kept, ...added].map((k) => [k, inOrderOf(was[k], after[k])]));
}

/** What a set-up holds of this hook, read from the settings files given (a project's two, or one file). */
export interface SetUp {
  /** The files that hold this hook on PreToolUse, and the rules files (hook configs) those handlers name. */
  tool: string[];
  /** The files that hold this hook on UserPromptSubmit. */
  prompt: string[];
  /** The files whose `env` sets the variable to anything but nothing. */
  traffic: string[];
  /** The rules files the handlers name: the argument after the hook's file. */
  configs: string[];
  /** What the handlers start: the program and the hook's file, each as the settings name it. */
  programs: string[];
  /** A handler of this hook that would let a call or a prompt through when the hook fails, or goes through a shell. */
  weak: string[];
  /** `disableAllHooks` is true in one of the files. */
  disabled: string[];
}

export function readSetUp(files: { name: string; value: unknown }[]): SetUp {
  const s: SetUp = { tool: [], prompt: [], traffic: [], configs: [], programs: [], weak: [], disabled: [] };
  for (const { name, value } of files) {
    if (!isObject(value)) continue;
    if (value.disableAllHooks === true) s.disabled.push(name);
    const env = isObject(value.env) ? value.env[TRAFFIC_ENV] : undefined;
    if (typeof env === "string" && env !== "") s.traffic.push(name);
    const hooks = isObject(value.hooks) ? value.hooks : {};
    for (const [event, list] of [["PreToolUse", s.tool], [PROMPT_EVENT, s.prompt]] as const) {
      for (const entry of Array.isArray(hooks[event]) ? (hooks[event] as unknown[]) : []) {
        if (!holdsHook(entry)) continue;
        if (!list.includes(name)) list.push(name);
        if (event === "PreToolUse" && (entry as Record<string, unknown>).matcher !== "*" && (entry as Record<string, unknown>).matcher !== undefined && (entry as Record<string, unknown>).matcher !== "") s.weak.push(`${name}: the hook on PreToolUse is not for every tool (its matcher is ${JSON.stringify((entry as Record<string, unknown>).matcher)})`);
        for (const h of ((entry as Record<string, unknown>).hooks as unknown[]).filter(isHookHandler)) {
          if (h.onFailure !== "block") s.weak.push(`${name}: the hook on ${event} has no "onFailure": "block", so a hook that fails or is too slow lets the ${event === "PreToolUse" ? "call" : "prompt"} through`);
          const args = Array.isArray(h.args) ? h.args.filter((a): a is string => typeof a === "string") : [];
          const at = args.findIndex(isHookFile);
          if (at < 0) s.weak.push(`${name}: the hook on ${event} is started through a shell (a "command" line with no "args"); its rules file was not read`);
          else {
            if (typeof args[at + 1] === "string" && !s.configs.includes(args[at + 1])) s.configs.push(args[at + 1]);
            for (const program of [h.command as string, args[at]]) if (!s.programs.includes(program)) s.programs.push(program);
          }
        }
      }
    }
  }
  return s;
}

/** What `readSetUp` found, in words: `lines` to print, and `problems` (each also a line). `rules` is each rules file
 *  the handlers name, as read (`undefined` for a file that could not be read as JSON). */
export function setUpFindings(s: SetUp, rules: { at: string; config: unknown }[], now: Date): { lines: string[]; problems: string[] } {
  const lines: string[] = [], problems: string[] = [];
  const bad = (text: string) => void (problems.push(text), lines.push(`PROBLEM: ${text}`));
  const where = (files: string[]) => files.join(" and ");
  if (!s.tool.length && !s.prompt.length) {
    bad("this hook is in none of the settings read. No tool call is decided and no prompt is stopped.");
    if (s.traffic.length) lines.push(`${TRAFFIC_ENV} is set in ${where(s.traffic)}.`);
    return { lines, problems };
  }
  if (s.tool.length) lines.push(`Tool calls: the hook is on PreToolUse, in ${where(s.tool)}.`);
  else bad("the hook is not on PreToolUse: no tool call is decided.");
  for (const d of s.disabled) bad(`${d} sets "disableAllHooks": true, which switches a project's hooks off.`);
  for (const w of s.weak) bad(w);

  // The rules files, and whether any holds a rule for the whole repository.
  let withRule = 0;
  for (const { at, config } of rules) {
    if (typeof config !== "object" || config === null || Array.isArray(config)) {
      bad(`the rules file ${at} could not be read. The hook refuses every call and stops every prompt while it cannot read it.`);
      withRule++;
      continue;
    }
    const has = "repository" in config, rule = has ? ((config as Record<string, unknown>).repository ?? null) : undefined;
    lines.push(`Rules file ${at}: ${ruleSentence(rule, now)}.`);
    if (has) withRule++;
    if (has && repositoryStop(rule, now)?.code === "rule_unreadable") bad(`the "repository" rule in ${at} cannot be read, so it stops everything. Mend it or take it out.`);
    if (has && repositoryStop(rule, now)?.code === "approval_unreadable") bad(`the approval in ${at} does not hold, so everything is stopped: ${repositoryStop(rule, now)!.why}`);
  }

  // The stop before the model: two parts, both or neither.
  const hook = s.prompt.length > 0, traffic = s.traffic.length > 0;
  if (hook && traffic) lines.push(`Stop before the model: BOTH PARTS are here. The hook is on ${PROMPT_EVENT} (${where(s.prompt)}) and ${TRAFFIC_ENV} is set (${where(s.traffic)}).`);
  else if (hook) bad(`ONLY ONE PART of the stop before the model is here: the hook is on ${PROMPT_EVENT} (${where(s.prompt)}) and ${TRAFFIC_ENV} is not set in these settings. In the sessions we tested, Claude Code then still sent the line that was typed to the model's address, in two small requests.`);
  else if (traffic && withRule) bad(`ONLY ONE PART of the stop before the model is here: ${TRAFFIC_ENV} is set (${where(s.traffic)}) and the hook is not on ${PROMPT_EVENT}. No prompt is stopped: the prompt, and what the agent loads by itself, goes to the model, and only the tool calls after it are refused.`);
  else if (withRule) bad(`NEITHER PART of the stop before the model is here, and a rules file holds a "repository" rule. No prompt is stopped: the prompt, and what the agent loads by itself, goes to the model, and only the tool calls after it are refused.`);
  else lines.push(`Stop before the model: not set up${traffic ? ` (${TRAFFIC_ENV} is set, in ${where(s.traffic)}, and no rules file holds a "repository" rule)` : ', and no rules file holds a "repository" rule: nothing is missing'}.`);
  const withMap = rules.some(({ config }) => typeof config === "object" && config !== null && !Array.isArray(config) && "map" in config);
  if (hook && !withRule && withMap) lines.push(`The hook is on ${PROMPT_EVENT} for the map of folders: it stops a prompt only while the map cannot be read or opens nothing.`);
  else if (hook && !withRule && rules.length) lines.push(`The hook is on ${PROMPT_EVENT} and no rules file holds a "repository" rule: it lets every prompt through until one does.`);
  return { lines, problems };
}

/** Said by the command that checks a set-up, after what it found: what it did not read. */
export const SET_UP_NOT_READ = [
  "This reads the settings files named and nothing else. It does not read your own settings (~/.claude/settings.json), managed settings, or the environment Claude Code is started in; each of those can add the variable or a hook, and managed settings can switch a project's hooks off.",
  "It does not start Claude Code. Whether a session loads these settings depends on the folder it is started in: a session started in the folder above this one does not load them.",
  "It does not show that the hook, the rules file or the settings stay as they are: whoever can write them can change them.",
] as const;

// ── The second wall: `permissions.deny` rules for a map of folders. ──────────────────────────────────────────────

/** The day the two pages below were read. */
export const DENY_DOCS_READ_ON = "15 December 2026";
/** What Claude Code's documentation says of the rules this file writes, word for word, read on DENY_DOCS_READ_ON.
 *  Nothing here was worked out by us: what we saw in a run of our own is scripts/live-folders.sh. */
export const DENY_DOCS: { url: string; about: string; quote: string }[] = [
  { url: "https://code.claude.com/docs/en/permissions.md", about: "how to close a folder to the file tools", quote: "To block Claude's file tools from reading a file or directory, add a `Read` deny rule for its path, such as `Read(./.env)` or `Read(./secrets/**)`" },
  { url: "https://code.claude.com/docs/en/permissions.md", about: "what a path that starts with one slash is measured from", quote: "| `/path` | Path relative to the settings source | `Edit(/src/**/*.ts)` | `<primary working directory>/src/**/*.ts` in project settings |" },
  { url: "https://code.claude.com/docs/en/permissions.md", about: "where the rules of a local settings file are measured from", quote: "Local settings rules anchor at the session's [primary working directory](#working-directories), not at the repository root where Claude Code [stores the file](#permission-system)." },
  { url: "https://code.claude.com/docs/en/permissions.md", about: "a deny rule is not opened again by another rule", quote: "An allow rule can't carve an exception out of a deny rule." },
  { url: "https://code.claude.com/docs/en/permissions.md", about: "which tools the rules cover, and that it is an attempt", quote: "`Edit` rules apply to all built-in tools that edit files. Claude makes a best-effort attempt to apply `Read(path)` deny rules to all built-in tools that read files like Grep and Glob. It makes the same attempt to apply `Read(path)` deny rules to `@file` mentions in your prompts" },
  { url: "https://code.claude.com/docs/en/permissions.md", about: "why an Edit rule is written beside each Read rule", quote: "A `Read` deny rule also blocks the [Edit and Write tools](https://code.claude.com/docs/en/errors.md#file-is-covered-by-a-read-deny-rule) on the same path, including creating a new file there. NotebookEdit isn't covered, so add an `Edit` deny rule for paths no tool may change." },
  { url: "https://code.claude.com/docs/en/permissions.md", about: "shell commands: which the rules can reach", quote: "Read and Edit deny rules apply to Claude's built-in file tools. In a Bash command Claude Code [can analyze](#read-only-commands), they can also apply to [redirection](#redirections) targets and file commands it recognizes, such as `cat`, `head`, `tail`, `sed`, and `tee`." },
  { url: "https://code.claude.com/docs/en/permissions.md", about: "shell commands: which they do not reach", quote: "In Bash, some commands can still read or change a denied file. For example:" },
  { url: "https://code.claude.com/docs/en/permissions.md", about: "the first example it gives", quote: "A command that reads files without naming them, such as `grep -r pattern .` run from the directory that holds the file" },
  { url: "https://code.claude.com/docs/en/permissions.md", about: "the second example it gives", quote: "A subprocess that reads or writes files indirectly, like a Python or Node script that opens files itself" },
  { url: "https://code.claude.com/docs/en/permissions.md", about: "a link into a closed folder", quote: "**Deny rules**: apply when either the requested path or the file it resolves to matches. A symlink that points to a denied file is itself denied." },
  { url: "https://code.claude.com/docs/en/permissions.md", about: "a pattern for a folder covers what is in it", quote: "A pattern that matches a directory also matches the files under it" },
  { url: "https://code.claude.com/docs/en/permissions.md", about: "a secret file's name at any depth: the two stars", quote: "In gitignore patterns, `*` matches within a single path segment and can appear at any position in the pattern, while `**` matches across directories." },
  { url: "https://code.claude.com/docs/en/permissions.md", about: "a pattern with two stars in front reaches every depth, in every kind of rule", quote: "Every other pattern shape matches at the same depth in every rule type: `Edit(/src/**)` and `Edit(src/components/**)` match only at their anchored location, while `Edit(**/src/**)` matches at any depth." },
  { url: "https://code.claude.com/docs/en/permissions.md", about: "why the rule for .env.* starts with no slash: an exception (.env.example) reaches only a rule that is not anchored", quote: "Claude Code reads a `!` pattern relative to the current directory even when `/`, `~/`, or `//` follows the `!`, so the pattern can't reach a rule anchored with one of those prefixes." },
  { url: "https://code.claude.com/docs/en/permissions.md", about: "why the hook, and not the rule, refuses a search of a folder above a secret file", quote: "As an ask rule, Read(docs/**) prompts when Claude calls Grep or Glob on a matching path, but not when a search of a working directory above it returns matching files." },
  { url: "https://code.claude.com/docs/en/settings-reference.md", about: "the documentation's own example closes .env.* whole", quote: "This example denies reads of `.env` files, the `secrets` directory, and a credentials file, and blocks `curl` commands:" },
  { url: "https://code.claude.com/docs/en/sandboxing.md", about: "the sandbox for shell commands is another thing, and is off until it is turned on", quote: "Sandboxing is off until you [turn it on](https://code.claude.com/docs/en/sandbox-setup.md)." },
  { url: "https://code.claude.com/docs/en/sandboxing.md", about: "what the documentation says the sandbox is not", quote: "Bash sandboxing isn't a security boundary." },
  { url: "https://code.claude.com/docs/en/sandboxing.md", about: "what a sandboxed command can read unless told otherwise", quote: "**Reading files**: commands can read most of your files, including many credentials." },
];
/** What the deny rules do not stop. Printed by the command that writes them, and kept true by a test. */
export const DENY_LIMITS = [
  "The rules are applied by Claude Code, not by this tool. Whoever can edit the settings file can take them out, and a session started in another folder does not load them.",
  "Claude Code's documentation calls the reading rules a best-effort attempt for search tools and for a file named with @ in a prompt. What we saw in our own sessions is in scripts/live-folders.sh, and it is one version on one machine.",
  "A shell command can still read a closed folder when it does not name the file (a search from a folder above it), when it reads an old commit (git show), or when it starts a program that opens files itself. With the settings alone, all three brought a closed file to the model's address in our run. The hook in front of the agent is the wall for those, and it refuses a command whose files it cannot know.",
  "A closed folder that holds an open one is closed name by name, as it stands on the day the command is run. A file or folder made there later is not covered until the command is run again.",
  "A name that holds a wildcard character, or a space at an end, cannot be written as a rule. Such names are counted and said, and are closed by the hook only.",
  "The rules follow the map as it was when they were written. After the map changes, an approval ends or a new one is given, run the command again: --check says when the settings and the map no longer agree.",
  "Tools that are not Claude Code's own (MCP servers) and other coding agents do not read these rules.",
  "A secret file is closed by its name, as the map's list spells it, at any depth under the project's folder and nowhere else on the machine. The hook does not tell capital letters apart; whether Claude Code's rule also closes a name written with other capital letters was not tested, so count on the hook alone for that.",
] as const;

export { secretDenyRules };
const foldName = (p: string) => p.normalize("NFC").toLowerCase().normalize("NFC");
/** A name that cannot be written into a rule as itself: the rules are gitignore patterns. */
const CANNOT_SPELL = /[*?[\]\\{}\u0000-\u001f\u007f]|^\s|\s$/;
/** At most this many rules are written for one map: past it the project is said to be too large for the second wall. */
export const MAX_DENY_RULES = 2000;

/** What stands in a folder of the project today. `folder`: from the top of the project, "" for the top. Null when
 *  it cannot be listed (it is not there, or it is not a folder). A link counts as a file: it is not followed. */
export type Lister = (folder: string) => { name: string; folder: boolean }[] | null;

export interface MapDeny {
  /** The `permissions.deny` entries the map asks for, in the order they are written. */
  deny: string[];
  /** True when some of them were made from what stands on the disk today (a closed folder that holds an open one). */
  fromDisk: boolean;
  /** Sentences for what could not be written as a rule. */
  notSaid: string[];
}

/** The deny rules a map asks for at `at`. `map` must read (`mapProblem`). The top of the project is the folder the
 *  settings stand in, so each rule starts with one "/". */
export function mapDenyRules(map: ProjectMap, at: Date, list: Lister): MapDeny {
  const entries = map.folders.map((f) => f.path.replace(/\/$/, ""));
  const under = (e: string, p: string) => p === "" || foldName(e).startsWith(`${foldName(p)}/`);
  const closed = (path: string, act: Act) => mapStop(map, path, act, at) !== null;
  const notSaid: string[] = [];
  let fromDisk = false, unspelled = 0, tooMany = false;
  const out = new Set<string>();
  const add = (tool: "Read" | "Edit", path: string, whole: boolean) => {
    if (path.split("/").some((part) => CANNOT_SPELL.test(part))) return void unspelled++;
    if (out.size >= MAX_DENY_RULES) return void (tooMany = true);
    out.add(`${tool}(/${path}${whole ? (path === "" ? "**" : "/**") : ""})`);
  };
  /** Each way `path` is spelled on the disk today (the map does not tell capital letters apart; a rule does). */
  const spellings = (path: string): string[] => {
    let found = [""];
    for (const part of path.split("/")) {
      const next: string[] = [];
      for (const base of found) for (const e of list(base) ?? []) if (foldName(e.name) === foldName(part)) next.push(base === "" ? e.name : `${base}/${e.name}`);
      found = next;
      if (!found.length) break;
    }
    return [...new Set([path, ...found])];
  };
  for (const [act, tool] of [["read", "Read"], ["change", "Edit"]] as const) {
    /** Closes `root`, which the map closes for `act`: as a whole when nothing under it is open, else name by name. */
    const close = (root: string, depth: number): void => {
      const open = entries.filter((e) => under(e, root) && !closed(e, act));
      if (!open.length) return void add(tool, root, true);
      fromDisk = true;
      let here = list(root);
      // At the top, the map file and the agent's own settings count as standing there whether they do yet or not:
      // the set-up itself makes them, and the rules must not change because it ran.
      if (root === "") here = [...(here ?? []), ...ALWAYS_KEPT.map((k) => ({ name: k.replace(/\/$/, ""), folder: k.endsWith("/") })).filter((k) => !(here ?? []).some((e) => e.name === k.name))];
      if (here === null || depth > 40) return void (root === "" || here !== null ? notSaid.push(`${root === "" ? "The top of the project" : `"${root}"`} could not be listed, so what the map closes in it is not closed by the settings.`) : undefined);
      for (const e of here) {
        const path = root === "" ? e.name : `${root}/${e.name}`;
        if (open.some((o) => foldName(o) === foldName(path))) continue; // an open entry itself; what it closes inside is closed below
        if (!closed(path, act)) continue;
        if (e.folder && open.some((o) => under(o, path))) close(path, depth + 1);
        else add(tool, path, e.folder);
      }
    };
    // What is closed and stands in something open: the top when the rest is closed, and each closed entry whose
    // nearest folder above it on the map (or the rest) is open.
    const roots = closed("", act) ? [""] : [];
    for (const e of entries) {
      if (!closed(e, act)) continue;
      const above = e.includes("/") ? e.slice(0, e.lastIndexOf("/")) : "";
      if (!closed(above, act)) roots.push(e);
    }
    for (const root of roots) for (const spelled of root === "" ? [""] : spellings(root)) close(spelled, 0);
  }
  // The map and the agent's own settings: never changed by an agent, whatever the map says of the rest.
  for (const kept of ALWAYS_KEPT) add("Edit", kept.replace(/\/$/, ""), kept.endsWith("/"));
  // The secret files: each name of the list at any depth under the project's folder, to read and to change. From
  // the list alone, never from the disk. A name of the list holds only what a rule can spell (src/map.ts,
  // `secretNameProblem`), so it is written as it stands.
  for (const secret of map.secrets ?? []) {
    // An exception is left out when the list writes its name out in full: then that name is closed.
    for (const tool of ["Read", "Edit"] as const) for (const rule of secretDenyRules(tool, secret)) {
      if ((map.secrets ?? []).some((s) => rule === `${tool}(!**/${foldName(s)})`)) continue;
      if (out.size >= MAX_DENY_RULES) tooMany = true;
      else out.add(rule);
    }
  }
  if (unspelled) notSaid.push(`${unspelled} name${unspelled === 1 ? "" : "s"} the map closes cannot be written as a rule (a wildcard character, or a space at an end). The hook is the only wall for ${unspelled === 1 ? "it" : "them"}.`);
  if (tooMany) notSaid.push(`The map asks for more than ${MAX_DENY_RULES} rules, and only the first ${MAX_DENY_RULES} are written. Close whole folders in the map, or keep open folders out of closed ones.`);
  return { deny: [...out], fromDisk, notSaid };
}

/** `settings` with `rules` in `permissions.deny`: those that are not there yet are added at the end, and everything
 *  else in the file is kept. `added` is what was put in, which is what `withoutDeny` may later take out. */
export function withDeny(settings: Record<string, unknown>, rules: string[]): { settings: Record<string, unknown>; added: string[] } {
  if (settings.permissions !== undefined && !isObject(settings.permissions)) throw new Error('the file\'s "permissions" is not an object');
  const permissions: Record<string, unknown> = { ...(settings.permissions as Record<string, unknown> | undefined) };
  if (permissions.deny !== undefined && !Array.isArray(permissions.deny)) throw new Error('the file\'s "permissions.deny" is not a list');
  const deny = [...((permissions.deny as unknown[] | undefined) ?? [])];
  const added = rules.filter((r) => !deny.includes(r));
  if (!added.length) return { settings, added };
  return { settings: { ...settings, permissions: { ...permissions, deny: [...deny, ...added] } }, added };
}
/** `settings` without the rules in `ours` (what this code wrote, as its note says). A rule a person wrote is kept;
 *  a `deny` list or a `permissions` left empty is taken out with them. */
export function withoutDeny(settings: Record<string, unknown>, ours: string[]): { settings: Record<string, unknown>; took: string[] } {
  if (!isObject(settings.permissions) || !Array.isArray(settings.permissions.deny)) return { settings, took: [] };
  const took = (settings.permissions.deny as unknown[]).filter((r): r is string => typeof r === "string" && ours.includes(r));
  if (!took.length) return { settings, took };
  const permissions: Record<string, unknown> = { ...settings.permissions }, out: Record<string, unknown> = { ...settings };
  const deny = (settings.permissions.deny as unknown[]).filter((r) => !(typeof r === "string" && ours.includes(r)));
  if (deny.length) permissions.deny = deny;
  else delete permissions.deny;
  if (Object.keys(permissions).length) out.permissions = permissions;
  else delete out.permissions;
  return { settings: out, took };
}

/** The rules the map asks for today that the settings read do not hold (`missing`), and the rules this code wrote
 *  that the map no longer asks for (`stale`). `have` and `ours` as in `denyFindings`. */
export function denyState(want: MapDeny, have: string[], ours: string[]): { missing: string[]; stale: string[] } {
  return { missing: want.deny.filter((r) => !have.includes(r)), stale: ours.filter((r) => have.includes(r) && !want.deny.includes(r)) };
}
/** Every `permissions.deny` entry of the settings files read. */
export const denyOf = (files: { name: string; value: unknown }[]): string[] => files.flatMap((f) => (isObject(f.value) && isObject(f.value.permissions) && Array.isArray(f.value.permissions.deny) ? f.value.permissions.deny.filter((r): r is string => typeof r === "string") : []));

/** Whether the settings read hold what the map asks for today. `have`: every `permissions.deny` entry of the
 *  settings files read. `ours`: what this code's note says it wrote. Returns sentences, each a problem. */
export function denyFindings(want: MapDeny, have: string[], ours: string[]): string[] {
  const problems: string[] = [];
  const { missing, stale } = denyState(want, have, ours);
  const n = (c: number) => `${c} rule${c === 1 ? "" : "s"}`;
  if (missing.length === want.deny.length && want.deny.length) problems.push(`THE SETTINGS NO LONGER MATCH THE MAP: none of the ${n(want.deny.length)} the map asks for today is in "permissions.deny". The hook is the only wall. Run the set-up again.`);
  else if (missing.length) problems.push(`THE SETTINGS NO LONGER MATCH THE MAP: ${n(missing.length)} the map asks for today ${missing.length === 1 ? "is" : "are"} not in "permissions.deny" (the map changed, an approval ended, or something new stands in a closed folder). Run the set-up again.`);
  if (stale.length) problems.push(`THE SETTINGS NO LONGER MATCH THE MAP: ${n(stale.length)} this command wrote ${stale.length === 1 ? "is" : "are"} no longer asked for by the map (the map opened a folder, or a file was removed). The settings still close what the map opens. Run the set-up again.`);
  return problems;
}

// ── The check of a set-up, whole: what `scripts/project-settings.ts --check` prints, and what the one-step set-up
// (scripts/setup.ts) says READY by. One function, so that the two never say different things. ───────────────────────

/** What the check reads beside the settings files. Handed in, so that this file opens nothing itself. */
export interface CheckReads {
  /** A rules file (a hook's config) as read, or `undefined` when it cannot be read as JSON. */
  rules: (path: string) => unknown;
  /** The map a rules file names, as the hook loads it (src/map-calls.ts, `loadMap`). */
  map: (setting: unknown, rulesAt: string) => { top: string; value: unknown; problem: string | null; fingerprint: string | null };
  /** What stands in the project at `top` today. */
  lister: (top: string) => Lister;
  /** The deny rules the set-up command noted as its own, for the project at `top`. */
  ours: (top: string) => string[];
  /** One spelling for a path, links followed. */
  real: (path: string) => string;
  /** Whether a file stands at a path named from the root. */
  there: (path: string) => boolean;
  /** Why the third wall does not stand, or null when it does (src/system-wall.ts), for a config that asks for it. */
  wall?: (map: ProjectMap, top: string, rulesAt: string, config: Record<string, unknown>) => string | null;
}
/** What the handlers start and is not on the disk: the hook's folder was moved or deleted, or `node` was. A name that
 *  is not a path from the root (`node`, found by the PATH) cannot be looked for here. */
export const programsGone = (s: SetUp, there: (path: string) => boolean): string[] => s.programs.filter((p) => /^([\\/]|[A-Za-z]:)/.test(p) && !there(p));
/** What the check found. `lines` is what is printed, in order; each of `problems` is also a line. */
export interface SetUpCheck {
  lines: string[];
  problems: string[];
  setUp: SetUp;
}

/** The check of a set-up. `files`: the settings files that were read (a project's two, or one file). `folder`: the
 *  project's folder when one was named, null for a settings file named by itself. It starts nothing and changes
 *  nothing. What it does not read is SET_UP_NOT_READ. */
export function checkSetUp(files: { name: string; value: unknown }[], folder: string | null, reads: CheckReads, now: Date): SetUpCheck {
  const setUp = readSetUp(files);
  const rules = setUp.configs.map((at) => ({ at, config: reads.rules(at) }));
  const { lines, problems } = setUpFindings(setUp, rules, now);
  const bad = (text: string) => void (problems.push(text), lines.push(`PROBLEM: ${text}`));
  for (const p of programsGone(setUp, reads.there)) bad(`the hook starts ${p}, and nothing is there. A hook that cannot start refuses every call in Claude Code 2.1.295 or later, by its documentation, and lets every call through in an older one. Run the set-up again from where this tool stands now.`);
  // The map of folders, for each rules file that names one: whether it reads, and whether the settings read hold
  // the deny rules it asks for today.
  const have = denyOf(files);
  for (const { at: rulesAt, config } of rules) {
    if (!isObject(config) || !("map" in config)) continue;
    const map = reads.map(config.map, rulesAt);
    const mapBad = map.problem ?? mapProblem(map.value);
    if (mapBad !== null) {
      bad(`the map of folders that ${rulesAt} names cannot be read (${mapBad}). The hook refuses every call and stops every prompt until it is mended.`);
      continue;
    }
    lines.push(`Map of folders: ${join(map.top, MAP_FILE)}, fingerprint ${map.fingerprint}.`);
    if (folder !== null && reads.real(map.top) !== reads.real(folder)) bad(`the map stands in ${map.top} and these settings in ${folder}: the rules in "permissions.deny" are measured from the settings' folder, so they do not close the map's folders.`);
    const want = mapDenyRules(map.value as ProjectMap, now, reads.lister(map.top));
    const wrong = denyFindings(want, have, reads.ours(map.top));
    for (const w of wrong) bad(w);
    if (!wrong.length) lines.push(`Second wall: the ${want.deny.length} rules the map asks for today are in "permissions.deny"${want.fromDisk ? " (some were made from what stands in a closed folder today)" : ""}.`);
    for (const line of want.notSaid) lines.push(`  NOT CLOSED BY THE SETTINGS: ${line}`);
    if (isObject(config.map) && config.map.programs === true) {
      const gap = reads.wall === undefined ? "this check did not look" : reads.wall(map.value as ProjectMap, map.top, rulesAt, config);
      if (gap === null) lines.push("Third wall: Claude Code's sandbox is switched on in the settings, and it shuts what the map closes to programs too.");
      else bad(`THE THIRD WALL DOES NOT STAND: ${gap}. Until it does, a program is refused where the map closes a folder, and can open a secret file where the map closes only those.`);
    }
    if (!setUp.prompt.length) bad(`a rules file names a map of folders and the hook is not on ${PROMPT_EVENT}: with a map that cannot be read, or that opens nothing, no prompt is stopped and only the tool calls are refused.`);
  }
  return { lines, problems, setUp };
}

/** Where the set-up command notes which deny rules it wrote, from the top of a project. */
export const SETTINGS_NOTE = ".gatecheck/settings-written.json";
/** That note as read: for each settings file, the rules the command wrote, the map's fingerprint then, and whether it
 *  wrote the variable (`traffic`). A note that is not of this shape counts as no note: nothing is taken for ours. */
export function readSettingsNote(v: unknown): Record<string, { deny: string[]; map: string | null; traffic?: Wrote; wall?: unknown }> {
  const files = isObject(v) && isObject(v.files) ? v.files : {};
  const out: Record<string, { deny: string[]; map: string | null; traffic?: Wrote; wall?: unknown }> = {};
  for (const [name, f] of Object.entries(files)) {
    if (!isObject(f) || !Array.isArray(f.deny)) continue;
    out[name] = { deny: f.deny.filter((r): r is string => typeof r === "string"), map: typeof f.map === "string" ? f.map : null };
    // What was written for the third wall, as it stands: src/system-wall.ts reads it (`readWallNote`).
    if (isObject(f.wall)) out[name].wall = f.wall;
    // What is put back is one short value under one known name, whoever wrote the note.
    if (isObject(f.traffic)) {
      const was = f.traffic.was;
      out[name].traffic = "was" in f.traffic && (was === null || typeof was === "number" || typeof was === "boolean" || (typeof was === "string" && was.length <= 200)) ? { was } : {};
    }
  }
  return out;
}
