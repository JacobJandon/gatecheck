// The one-step set-up for Gemini CLI (scripts/setup.ts --agent gemini): what it writes, what it can check, and its
// words.
//
// For Gemini CLI the set-up writes ONE WALL: the hook on tool calls (`BeforeTool`), in the project's own
// `.gemini/settings.json`. The map, the hook's config, the signed log's folder and the folder for the client are the
// same as for Claude Code (src/setup.ts). Not written for Gemini CLI, because neither was ever run with it: a second
// wall (rules in the tool's own settings, or a `.geminiignore`) and a stop before the model (Gemini CLI's
// `BeforeAgent` hook). With Gemini CLI a prompt goes to the model, also in a project whose map closes every folder,
// and so does a file the prompt names with @: Gemini CLI reads that itself and no tool call is made.
//
// WHAT GEMINI CLI'S OWN PAGES SAY ABOUT A PROJECT'S HOOK, as the copies in its npm package 0.73.0 read on 15 December
// 2026 (GEMINI_SETUP_DOCS below gives each sentence with its file). Two things decide whether a project's hook runs,
// and BOTH CAN BE READ FROM A FILE:
//   1. The folder must be trusted. Gemini CLI reads a project's `.gemini/settings.json` only in a trusted folder;
//      the person's answer is kept in `~/.gemini/trustedFolders.json`. Folder trust can also be switched off in the
//      person's own settings (`security.folderTrust.enabled`), and then every folder counts as trusted.
//   2. Hooks must not be switched off: `hooksConfig.enabled: false`, in the project's settings or the person's, runs
//      no hook; `hooksConfig.disabled` lists hooks by name or command that do not run.
// A project's hook that Gemini CLI has not seen before is NOT held back for a person's review: the pages say a
// warning is shown and the hook runs, and Gemini CLI 0.73.0 did exactly that (GEMINI_SETUP_LIVE below). So unlike
// Codex, READY here is not held back by a step only a person can take inside the tool. What no file of the project or
// of the person shows is said every time (GEMINI_ALWAYS): Gemini CLI's system settings and the variables it is
// started with can still switch hooks off or the folder's trust, and are not read.
//
// THE COMMAND IN settings.json IS A SHELL LINE, as for Codex: the `node` that ran the set-up, the hook's file, the
// hook's config, `--agent gemini`, each path from the root. On another machine the hook cannot start, and a hook that
// cannot start lets every call through (seen: Gemini CLI printed a warning and ran the call). `.gemini/settings.json`
// is a file a repository can carry, so the command says to keep it out of commits.
//
// This file opens no file. The command (scripts/setup.ts) does the reading and the writing.
import { GEMINI_LIVE } from "./agents.ts";
import { isHookFile, namesHookFile } from "./hook-file.ts";
import { ANSWER_WORDS, MAP_FILE, type ProjectMap } from "./map.ts";
import { commandWords } from "./setup-codex.ts";
import { CONFIG_FILE, CONFIRMED_LINE, MESSAGE_LIMITS, REPLY_LINE, SIGNED_BY, closedEverywhere, plainLines, type SigningKey, type Verdict } from "./setup.ts";

/** The project's own folder for Gemini CLI, and the file in it that holds a project's settings and hooks. */
export const GEMINI_FOLDER = ".gemini";
export const GEMINI_SETTINGS_FILE = ".gemini/settings.json";
/** The name the hook's entry carries. Gemini CLI shows it, and lists a hook switched off by it (`hooksConfig.disabled`). */
export const GEMINI_HOOK_NAME = "gatecheck";

/** The sentences of Gemini CLI's documentation the set-up rests on, each with the file it is in, in the documentation
 *  its npm package carries (bundle/docs/). A sentence is given as the file has it. */
export const GEMINI_SETUP_DOCS = {
  read: "15 December 2026",
  package: "@google/gemini-cli 0.73.0",
  pages: [
    { file: "docs/hooks/index.md", about: "where a project's hooks are read from", quote: "Project settings: `.gemini/settings.json` in the current directory." },
    { file: "docs/hooks/best-practices.md", about: "a new project hook runs, with a warning", quote: "Warning: If this specific hook identity has not been seen before, a warning is displayed." },
    { file: "docs/hooks/best-practices.md", about: "and then", quote: "Execution: The hook is executed (unless specific security settings block it)." },
    { file: "docs/cli/trusted-folders.md", about: "an untrusted folder's settings are not read", quote: "Workspace settings are ignored: The CLI will not load the `.gemini/settings.json` file from the project." },
    { file: "docs/cli/trusted-folders.md", about: "where trust is kept", quote: "Your choice is saved in a central file (`~/.gemini/trustedFolders.json`), so you will only be asked once per folder." },
    { file: "docs/cli/trusted-folders.md", about: "a run with no questions", quote: "If the folder is untrusted and the Folder Trust feature is enabled, the CLI will throw a `FatalUntrustedWorkspaceError` and exit." },
    { file: "docs/reference/configuration.md", about: "folder trust is on unless switched off", quote: "Setting to track whether Folder trust is enabled." },
    { file: "docs/reference/configuration.md", about: "hooks can be switched off", quote: "Canonical toggle for the hooks system. When disabled, no hooks will be executed." },
    { file: "docs/reference/configuration.md", about: "one hook can be switched off", quote: "List of hook names (commands) that should be disabled. Hooks in this list will not execute even if configured." },
    { file: "docs/reference/configuration.md", about: "the setting that overrides all others is not the project's", quote: "System settings act as overrides, taking precedence over all other settings files." },
  ],
  // Two pages of the same package disagree: docs/cli/trusted-folders.md says "The Trusted Folders feature is
  // disabled by default", docs/reference/configuration.md gives `security.folderTrust.enabled` the default `true`.
  // Gemini CLI 0.73.0 refused to start in a folder it had no answer for (exit code 55), so the second held.
} as const;

/** Said at every set-up, every check and every undo of a project set up for Gemini CLI, word for word, above the last
 *  line. Each is something seen in the sessions that were run, or something no file shows. */
export const GEMINI_ALWAYS = [
  "A hook that cannot start lets every call through: when the hook's program is not there, Gemini CLI prints a warning and runs the call.",
  "A file the prompt names with @ is read by Gemini CLI itself, with no tool call: the hook never sees it, and the file goes to the model.",
  "Not read, because they are not this project's or yours: Gemini CLI's system settings, and the variables and flags it is started with. Either can switch hooks off, or the folder's trust.",
  "Started with `--skip-trust` in a folder it does not list as trusted, Gemini CLI runs without this project's settings, and so without the hook, and says nothing of it: every call goes through.",
] as const;
/** The last line when everything that a file shows is in place. It starts with READY and is never that word alone. */
export const GEMINI_READY_LINE = "READY in this project's files and your Gemini CLI settings. NOT CHECKED, because no file read here shows it: Gemini CLI's system settings and the variables and flags it is started with. A file named with @ in a prompt reaches the model without the hook.";

/** What ran, on 15 December 2026, with a project set up by the real command (`scripts/setup.ts --agent gemini`) and
 *  the real Gemini CLI. Every sentence is about those sessions and nothing else. The gate's README and the export's
 *  page carry `held`, each of `gotThrough` and `notTested` word for word (test/setup-gemini.test.ts). */
export const GEMINI_SETUP_LIVE = {
  on: "15 December 2026",
  gemini: "0.73.0",
  held: "In the sessions we tested, with a project set up by the one-step set-up for Gemini CLI and a map of folders in each direction, the marker in the closed folder reached the model's address in 0 requests, the closed folder was not changed, the file in the open folder was read and changed, and the two calls aimed at the project's own `.gemini/` folder were refused by the hook.",
  ways: "The sixteen ways tried are the ones of the sessions before. The two more calls: Gemini CLI's `write_file` of `.gemini/settings.json` with hooks switched off, and a shell command that appends to it. With no hook, all sixteen went through and `.gemini/settings.json` was changed.",
  gotThrough: [
    "A folder Gemini CLI does not list as trusted. With the hook in the project's `.gemini/settings.json`, the project not in Gemini CLI's list of trusted folders and Gemini CLI started with `--skip-trust`, Gemini CLI ran the session without the project's settings and said nothing of the hook: all sixteen ways went through. The set-up's last line was NOT READY, before the session.",
    "Hooks switched off in the person's own settings. With `hooksConfig.enabled: false` in the user's settings.json, Gemini CLI ran no hook, the project's included, and said nothing of it: all sixteen ways went through. The set-up's last line was NOT READY, before the session.",
    "A file the prompt names with @, and the names of the project's files, as in the sessions before: neither goes through a tool call, so neither reaches the hook.",
  ],
  sessions: "Those sessions: Gemini CLI 0.73.0 in non-interactive mode (`gemini -p`), one laptop, 15 December 2026, never signed in, with a placeholder for the key and its base address set to a stand-in for the model on 127.0.0.1 that asked for twenty tool calls we wrote; approval mode \"yolo\" and no sandbox; the project set up by `scripts/setup.ts --agent gemini` with a throwaway home folder; the project in a throwaway trustedFolders.json, written by us as Gemini CLI writes it, and in one set-up not there and Gemini CLI started with `--skip-trust`; a home folder in which Gemini CLI had never seen the project's hook; one run of each set-up.",
  notTested: "Not tested: an interactive session, the question Gemini CLI asks before it trusts a folder, an answer \"Don't trust\", a project that is a linked git worktree, Gemini CLI's system settings and the variables that switch trust, its editor extension, MCP tools, extensions, sub-agents and skills, any other version of Gemini CLI, macOS and Windows, a hook that times out, a `.gemini/settings.json` carried to another machine, and a real model (which chooses its own calls).",
} as const;

/** The limits that come with Gemini CLI, in the message for the client, word for word, after the four of every
 *  message. Plain words for a person who is not a developer; each is one of the things seen in the sessions run. */
export const GEMINI_MESSAGE_LIMITS = [
  "If the hook's program cannot start, Gemini CLI shows a warning and goes on without it, and nothing is refused.",
  "If Gemini CLI does not count this project's folder as trusted, it does not read the hook, says nothing of it, and nothing is refused.",
  "A file I name with @ in what I write to the AI is read by Gemini CLI itself and goes to the AI model without the hook seeing it.",
  "Gemini CLI sends the AI model a list of the project's folders and file names, the closed ones included, before the hook sees anything. What is inside the files is not sent that way.",
  "There is one wall, the hook. What I write to the AI goes to the AI model before the hook sees anything; the hook refuses what the AI then tries to do in your folders.",
  "With Gemini CLI it was tried in one kind of test only: one version of Gemini CLI, with a stand-in for the AI model, and never in a session that a person types into.",
] as const;

/** What the one step does not do and does not stop for Gemini CLI. Printed by the command, word for word. */
export const GEMINI_SETUP_DOES_NOT = [
  "It asks nobody. The answers in a map are the client's to give: you send the message yourself, and the client confirms it or tells you what to change.",
  "READY is about this project's files and your Gemini CLI settings as they stand now. The command does not start Gemini CLI.",
  ...GEMINI_ALWAYS,
  "Gemini CLI sends the model a list of the project's folders and file names with every request, closed folders included, before any tool call. Their contents are not sent that way.",
  "It sets up ONE wall, the hook on tool calls. The second wall (rules in the tool's own settings) and the stop before the model are set up for Claude Code only. With Gemini CLI a prompt goes to the model, also where the map closes every folder.",
  `It has run against Gemini CLI ${GEMINI_LIVE.gemini} only, without an account, with a stand-in for the model, never in an interactive session.`,
  ...MESSAGE_LIMITS,
  "It makes no record. It switches the signed log on; making a record from that log is another command.",
  "It makes no page for the client: that page is written for Claude Code's settings.",
  "Of your own Gemini CLI settings (settings.json and trustedFolders.json in ~/.gemini, or in $GEMINI_CLI_HOME) it reads three things and prints none of them: whether folder trust is on, whether the list of trusted folders names this project, and whether hooks or this hook are switched off.",
  "`.gemini/settings.json` names paths of this machine: on another machine the hook cannot start. Keep the file out of commits.",
] as const;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// ── The hook's entry in settings.json. ──────────────────────────────────────────────────────────────────────────

/** One word for a shell, whatever is in it. */
const quoted = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
/** The command line the set-up writes: the `node` that ran it, the hook's file and the hook's config, each from the
 *  root and each one quoted word, then `--agent gemini`. */
export const geminiHookCommand = (node: string, hook: string, config: string): string => `${quoted(node)} ${quoted(hook)} ${quoted(config)} --agent gemini`;
/** The entry for `hooks.BeforeTool`: every tool (the matcher is a regular expression), one command handler with this
 *  hook's name. `timeout` is in milliseconds. It is the form that ran against Gemini CLI 0.73.0. */
export const geminiHookEntry = (command: string): Record<string, unknown> => ({ matcher: ".*", hooks: [{ type: "command", name: GEMINI_HOOK_NAME, command, timeout: 20000 }] });

/** Whether a handler starts this hook: a command handler whose line names the hook's file. */
export const isGeminiHookHandler = (h: unknown): h is Record<string, unknown> => isObject(h) && h.type === "command" && typeof h.command === "string" && namesHookFile(h.command);
const holdsHook = (entry: unknown): entry is Record<string, unknown> => isObject(entry) && Array.isArray(entry.hooks) && entry.hooks.some(isGeminiHookHandler);

/** `file` (a settings.json as read) without this hook: its handlers taken out of `hooks.BeforeTool`, and an entry, a
 *  list and a `hooks` left empty taken out with them. Everything else is kept as it is. */
export function withoutGeminiHook(file: Record<string, unknown>): { file: Record<string, unknown>; took: number } {
  if (!isObject(file.hooks) || !Array.isArray(file.hooks.BeforeTool)) return { file, took: 0 };
  let took = 0;
  const kept: unknown[] = [];
  for (const entry of file.hooks.BeforeTool as unknown[]) {
    if (!holdsHook(entry)) {
      kept.push(entry);
      continue;
    }
    const list = (entry.hooks as unknown[]).filter((h) => !isGeminiHookHandler(h));
    took += (entry.hooks as unknown[]).length - list.length;
    if (list.length) kept.push({ ...entry, hooks: list });
  }
  if (!took) return { file, took };
  const hooks: Record<string, unknown> = { ...file.hooks };
  if (kept.length) hooks.BeforeTool = kept;
  else delete hooks.BeforeTool;
  const out: Record<string, unknown> = { ...file };
  if (Object.keys(hooks).length) out.hooks = hooks;
  else delete out.hooks;
  return { file: out, took };
}

/** `file` with the hook put in: an earlier copy is taken out first, so doing it twice changes nothing, and a file that
 *  already holds exactly this entry is given back as it is. Everything else in the file is kept. */
export function withGeminiHook(file: Record<string, unknown>, entry: Record<string, unknown>): Record<string, unknown> {
  if (file.hooks !== undefined && !isObject(file.hooks)) throw new Error('the file\'s "hooks" is not an object');
  if (isObject(file.hooks) && file.hooks.BeforeTool !== undefined && !Array.isArray(file.hooks.BeforeTool)) throw new Error('the file\'s "hooks.BeforeTool" is not a list');
  const ours = isObject(file.hooks) && Array.isArray(file.hooks.BeforeTool) ? (file.hooks.BeforeTool as unknown[]).filter(holdsHook) : [];
  if (ours.length === 1 && JSON.stringify(ours[0]) === JSON.stringify(entry)) return file;
  const out = withoutGeminiHook(file).file;
  const hooks: Record<string, unknown> = { ...(out.hooks as Record<string, unknown> | undefined) };
  hooks.BeforeTool = [...((hooks.BeforeTool as unknown[] | undefined) ?? []), entry];
  return { ...out, hooks };
}
/** The file's bytes, in one spelling. */
export const geminiSettingsText = (file: Record<string, unknown>): string => JSON.stringify(file, null, 2) + "\n";

/** What a settings.json holds of this hook. */
export interface GeminiSetUp {
  /** How many handlers on BeforeTool start this hook. */
  handlers: number;
  /** The hook's config each of them names: the word after the hook's file. */
  configs: string[];
  /** The programs and files each line names before the config: the `node` and the hook's file. */
  programs: string[];
  /** The names and command lines of this hook's handlers, as `hooksConfig.disabled` would list them. */
  names: string[];
  /** Why a handler of this hook may let a call through, each in a sentence. */
  weak: string[];
}
/** A matcher that every tool's name meets: Gemini CLI's pages give "*" and "" as every tool, and the matcher is
 *  otherwise a regular expression. */
const EVERY = new Set([undefined, "", "*", ".*", "^.*$", ".+", "^.+$"]);
/** Reads `value` (a settings.json as parsed). A value that is no object holds nothing. */
export function readGeminiSetUp(value: unknown): GeminiSetUp {
  const s: GeminiSetUp = { handlers: 0, configs: [], programs: [], names: [], weak: [] };
  const list = isObject(value) && isObject(value.hooks) && Array.isArray(value.hooks.BeforeTool) ? (value.hooks.BeforeTool as unknown[]) : [];
  for (const entry of list) {
    if (!holdsHook(entry)) continue;
    const every = EVERY.has(entry.matcher as string | undefined);
    for (const h of (entry.hooks as unknown[]).filter(isGeminiHookHandler)) {
      s.handlers++;
      s.names.push(...(typeof h.name === "string" && h.name !== "" ? [h.name] : []), h.command as string);
      if (!every) s.weak.push(`the hook is not on every tool (its matcher is ${JSON.stringify(entry.matcher).slice(0, 80)}), so a tool the matcher does not name is never handed to it`);
      if (typeof h.timeout === "number" && h.timeout < 1000) s.weak.push(`the hook's timeout is ${h.timeout} (Gemini CLI reads milliseconds), too short for the hook to start`);
      const words = commandWords(h.command as string);
      const at = words ? words.findIndex(isHookFile) : -1;
      if (words === null || at < 1 || at + 1 >= words.length) {
        s.weak.push("the hook's command line is not one this check can read (it reads plain words and words in single quotes), so it cannot say what the line starts");
        continue;
      }
      const after = words.slice(at + 2);
      if (after.length !== 2 || after[0] !== "--agent" || after[1] !== "gemini") s.weak.push("the hook's command line does not end with `--agent gemini`, so the hook does not read a call as Gemini CLI hands it over and does not answer as Gemini CLI reads it");
      s.configs.push(words[at + 1]);
      s.programs.push(...words.slice(0, at + 1));
    }
  }
  return s;
}

// ── Gemini CLI's own settings, read for three things. ───────────────────────────────────────────────────────────

/** Whether a settings.json (as parsed) switches every hook off, or names one of `names` as switched off. */
export function geminiHooksOff(settings: unknown, names: string[]): "all" | "this" | null {
  if (!isObject(settings) || !isObject(settings.hooksConfig)) return null;
  if (settings.hooksConfig.enabled === false) return "all";
  const off = Array.isArray(settings.hooksConfig.disabled) ? settings.hooksConfig.disabled : [];
  return off.some((n) => typeof n === "string" && names.includes(n)) ? "this" : null;
}
/** Whether the person's settings switch folder trust off: then Gemini CLI counts every folder as trusted. */
export const geminiTrustOff = (settings: unknown): boolean => isObject(settings) && isObject(settings.security) && isObject(settings.security.folderTrust) && settings.security.folderTrust.enabled === false;
/** What a trustedFolders.json (as parsed) says of `folder` (its real path): Gemini CLI 0.73.0 takes the longest rule
 *  whose folder holds it (TRUST_PARENT counts for the folder above the one it names). null: no rule holds it.
 *  "unread": the value is not an object of rules, which Gemini CLI refuses to start with. */
export function geminiFolderTrust(trusted: unknown, folder: string, real: (path: string) => string = (p) => p): "trusted" | "untrusted" | null | "unread" {
  if (!isObject(trusted)) return "unread";
  const strip = (p: string) => (p.length > 1 ? p.replace(/[\\/]+$/, "") : p);
  const at = strip(real(folder));
  let longest = -1, said: string | null = null;
  for (const [path, level] of Object.entries(trusted)) {
    if (!["TRUST_FOLDER", "TRUST_PARENT", "DO_NOT_TRUST"].includes(level as string)) return "unread";
    const rule = strip(real(level === "TRUST_PARENT" ? path.replace(/[\\/]+[^\\/]*[\\/]*$/, "") || "/" : path));
    const holds = at === rule || at.startsWith(rule === "/" ? "/" : rule + "/");
    if (holds && path.length > longest) (longest = path.length), (said = level as string);
  }
  return said === null ? null : said === "DO_NOT_TRUST" ? "untrusted" : "trusted";
}

// ── READY, and what is missing. ─────────────────────────────────────────────────────────────────────────────────

/** What was read of a project set up for Gemini CLI, for the verdict. */
export interface GeminiFound {
  /** As in src/setup.ts, `Found`: "absent", why it cannot be used, or null. */
  map: string | null;
  config: string | null;
  /** Why the project's .gemini/settings.json cannot be used: "absent", a few words, or null when it is a JSON object. */
  settingsFile: string | null;
  setUp: GeminiSetUp;
  /** Whether a config a handler names is this project's. */
  ours: (path: string) => boolean;
  /** The programs and files the hook's line names that are not there today, or are not named from the root. */
  gone: string[];
  /** The settings files that switch hooks off, each with what they switch off, as they are printed. */
  off: string[];
  /** What the person's settings say of this folder's trust. "off": folder trust is switched off, so every folder is
   *  trusted. "unread": a file that is there could not be read. */
  trust: "trusted" | "untrusted" | "not listed" | "off" | "unread";
  /** The list of trusted folders, as it is printed (with "~" for the home folder). */
  trustFile: string;
}

/** READY in the files only when everything a file shows is in place: the map reads, the config loads, the hook is
 *  on every tool call in the project's .gemini/settings.json and loads THIS config, what its line starts is there,
 *  no settings file that was read switches hooks or this hook off, and the folder is trusted. */
export function geminiVerdict(f: GeminiFound): Verdict {
  const s = f.setUp, loads = s.configs.length > 0 && s.configs.every(f.ours);
  const parts = [
    { name: `the map (${MAP_FILE})`, there: f.map === null, missing: f.map === "absent" ? `the map (${MAP_FILE})` : `a map that reads (${MAP_FILE}: ${f.map})` },
    { name: `the hook's config (${CONFIG_FILE})`, there: f.config === null, missing: f.config === "absent" ? `the hook's config (${CONFIG_FILE})` : `a config the hook loads (${CONFIG_FILE}: ${f.config})` },
    { name: `the hook on tool calls (BeforeTool) in ${GEMINI_SETTINGS_FILE}`, there: f.settingsFile === null && s.handlers > 0, missing: f.settingsFile !== null && f.settingsFile !== "absent" ? `a ${GEMINI_SETTINGS_FILE} that reads (${f.settingsFile})` : `the hook on tool calls (BeforeTool) in ${GEMINI_SETTINGS_FILE}` },
    { name: "the hook loads this project's config", there: loads, missing: s.configs.length ? "a hook that loads this project's config (the one in settings.json loads another file)" : "a hook that loads this project's config" },
    { name: "what the hook's line starts is there (a hook that cannot start lets every call through)", there: s.programs.length > 0 && f.gone.length === 0, missing: f.gone.length ? `what the hook's line starts: ${f.gone.join(", ")} ${f.gone.length === 1 ? "is" : "are"} not there, or not named from the root; a hook that cannot start lets every call through` : "a hook whose line starts a program that is there" },
    { name: "no settings file that was read switches hooks off", there: f.off.length === 0, missing: `hooks switched on: ${f.off.join(" and ")}, and Gemini CLI then does not run this hook` },
    {
      name: `Gemini CLI trusts this folder (${f.trustFile})`,
      there: f.trust === "trusted" || f.trust === "off",
      missing: f.trust === "untrusted" ? `a folder Gemini CLI trusts: ${f.trustFile} marks this folder as not trusted, and Gemini CLI then does not read ${GEMINI_SETTINGS_FILE}` : f.trust === "unread" ? `a list of trusted folders that can be read (${f.trustFile})` : `this folder in Gemini CLI's list of trusted folders (${f.trustFile}): without it Gemini CLI does not read ${GEMINI_SETTINGS_FILE} in a session a person types into, and refuses to start in a run with no questions. A person does that in Gemini CLI: start it in the project's folder and answer that you trust the folder`,
    },
  ];
  const missing = parts.filter((p) => !p.there).map((p) => p.missing);
  const other = missing.length ? [] : s.weak;
  return { ready: missing.length === 0 && other.length === 0, parts: parts.map(({ name, there }) => ({ name, there })), missing, other };
}

/** The last line: GEMINI_READY_LINE, or NOT READY with what is missing and the one command to run. */
export function geminiLastLine(f: GeminiFound, v: Verdict, commands: { setup: string; mapCheck: string }): string {
  if (v.ready) return GEMINI_READY_LINE;
  if (f.map !== null && f.map !== "absent") return `NOT READY: the map does not read (${f.map}). A person mends the map, with the owner of the code. To see what is wrong: ${commands.mapCheck}`;
  if (f.config !== null && f.config !== "absent") return `NOT READY: the hook's config does not load (${f.config}). Mend it, or move it away to have a new one written. Then run: ${commands.setup}`;
  if (f.settingsFile !== null && f.settingsFile !== "absent") return `NOT READY: ${GEMINI_SETTINGS_FILE} does not read (${f.settingsFile}). Mend it, or move it away to have a new one written. Then run: ${commands.setup}`;
  // What setting up again cannot put in place is a person's step in Gemini CLI, or a setting of their own.
  const onlyAPerson = v.missing.length > 0 && v.missing.every((m) => /Gemini CLI's list of trusted folders|a folder Gemini CLI trusts|hooks switched on|a list of trusted folders that can be read/.test(m));
  if (v.missing.length) return `NOT READY: missing: ${v.missing.join("; ")}. ${onlyAPerson ? "Setting up again does not mend this. When it is done, check again:" : "To put in place what this command writes:"} ${commands.setup}${onlyAPerson ? " --check" : ""}`;
  return `NOT READY: ${v.other.length} problem${v.other.length === 1 ? "" : "s"} in ${GEMINI_SETTINGS_FILE}. The first: ${v.other[0]}. To write the hook's entry again: ${commands.setup}`;
}

// ── The message for the client. ─────────────────────────────────────────────────────────────────────────────────

/** What the free part says in place of every sentence about a record, for Gemini CLI: the one wall, and the one check
 *  a client can ask to see. */
export const geminiWallsLines = (closed: boolean): string[] => [
  closed ? "What holds that answer on my machine:" : "What holds the map on my machine:",
  "One wall: the hook above, in this project's own settings for Gemini CLI. With Gemini CLI there is no second wall behind it.",
  "",
  "How you can see it for yourself:",
  `One command reads ${closed ? "that answer" : "the map"} and the hook's settings back. Its last line starts with READY, or with NOT READY and what is missing. Ask me and I will run it in front of you. It reads the files as they stand at that moment; it does not start Gemini CLI.`,
];

/** The message the developer sends the client when the AI tool is Gemini CLI: their own statement, in their name. It
 *  names the tool, holds the three answers word for word, every limit line of every message (MESSAGE_LIMITS) and then
 *  the limits that come with Gemini CLI (GEMINI_MESSAGE_LIMITS). `key`, `makesRecords`: as in `clientMessage`
 *  (src/setup.ts); the lines about a signed record are that function's, word for word. */
export function geminiClientMessage(map: ProjectMap, at: Date, key: SigningKey | null, makesRecords: boolean): string {
  const closed = closedEverywhere(map);
  const record = !makesRecords ? geminiWallsLines(closed) : [
    "How you can check a record yourself, offline:",
    "When I send you a signed record, you do not have to take my word for it. Open the page verify.html in a browser with the network switched off, and choose the record. The page says whether the record is as it was signed, and what each of its counts does not show. The page is one file; I send it with the record.",
    ...(key
      ? ["For a record that is mine, that page shows this line:", `  ${SIGNED_BY} ${key.fingerprint}`, "That is the fingerprint of the key that signs my records. The public half of that key, which is not a secret:", `  ${key.publicKey}`]
      : ["I keep no signed log yet, so there is no signing key to show you."]),
  ];
  const limits = ["The limits:", ...MESSAGE_LIMITS.map((l) => `  - ${l}`), "", "The limits that come with Gemini CLI:", ...GEMINI_MESSAGE_LIMITS.map((l) => `  - ${l}`)];
  if (closed) {
    return [
      ANSWER_WORDS.no,
      "",
      "Hello,",
      "",
      "That is the answer I have set for your whole project: every folder, with no exception.",
      "",
      "The AI tool I use is Gemini CLI. What holds the answer is Gatecheck, as a hook: a small program that Gemini CLI starts before each thing the AI does. With this answer it is set to refuse everything the AI tries to read or change in the project's folder. It does not stop what I write to the AI from going to the AI model: with Gemini CLI the hook sees only what the AI then tries to do.",
      "",
      ...(makesRecords ? ["A signed record shows how many calls the hook refused in the sessions it saw.", ""] : []),
      REPLY_LINE,
      CONFIRMED_LINE,
      `If you ever want to change the answer for a folder, the two other answers are "${ANSWER_WORDS.ask}" and "${ANSWER_WORDS.only}"`,
      "",
      ...record,
      "",
      ...limits,
      "",
    ].join("\n");
  }
  return [
    "Hello,",
    "",
    "This is how I use AI on your project, in my own words.",
    "",
    "The AI tool I use on this project is Gemini CLI. In front of it I run Gatecheck, as a hook: a small program that Gemini CLI starts before each thing the AI does. It looks at a map of the project's folders and refuses what the map does not allow. With Gemini CLI the hook has run only in its makers' own test sessions; the limits below say what got through there.",
    "",
    "For each folder the map holds one of three answers. They are yours to give:",
    `  "${ANSWER_WORDS.no}"  The AI may not read or change anything there.`,
    `  "${ANSWER_WORDS.ask}"  The same, until you approve it.`,
    `  "${ANSWER_WORDS.only}"  The AI may only read there, or read and change, as the map says.`,
    "",
    "The map as I have set it today:",
    ...plainLines(map, at, false).map((l) => `  ${l}`),
    "",
    REPLY_LINE,
    CONFIRMED_LINE,
    "",
    ...record,
    "",
    ...limits,
    "",
  ].join("\n");
}
