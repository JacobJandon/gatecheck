// The one-step set-up for Qwen Code (scripts/setup.ts --agent qwen): what it writes, what it can check, and its words.
//
// For Qwen Code the set-up writes ONE WALL: the hook on tool calls (`PreToolUse`), in the project's own
// `.qwen/settings.json`, with Qwen Code's own setting that turns a hook that fails into a refusal
// (`onFailure: "block"`). The map, the hook's config, the signed log's folder and the folder for the client are the
// same as for Claude Code (src/setup.ts). Not written for Qwen Code, because neither was ever run with it: a second
// wall (rules in the tool's own settings) and a stop before the model (its `UserPromptSubmit` hook). With Qwen Code a
// prompt goes to the model, also in a project whose map closes every folder, and so does a file the prompt names
// with @: Qwen Code reads that itself and no tool call is made.
//
// WHAT QWEN CODE'S OWN PAGES SAY ABOUT A PROJECT'S HOOK, as the copies in its npm package 0.30.3 read on 15 December
// 2026 (QWEN_SETUP_DOCS below gives each sentence with its file). A project's hook runs with one of two authorities:
//   1. The person's own settings switch folder trust on (`security.folderTrust.enabled`) and Qwen Code's list of
//      trusted folders trusts the project. That the check reads, and it is the way that was seen to run the hook.
//   2. A person approved that exact hooks block in Qwen Code. The approval is kept in `~/.qwen/hookApprovals.json`,
//      bound to a fingerprint of the block and of the project's `.env` files, in a form no page gives. THIS CHECK
//      DOES NOT READ IT, and so it cannot say whether the step was done (QWEN_ALWAYS says so every time). It was
//      never tried: it needs a session a person types into.
// And with folder trust on and the folder not trusted, the project's settings are not read at all. Qwen Code's page
// also says that a run with no questions started with `--yolo` or `--approval-mode yolo` loads a project's hooks as
// approved. IN THE RUNS MADE IT DID NOT: with folder trust off (its default), Qwen Code 0.30.3 started that way said
// "Project hooks in .qwen/settings.json were not loaded: the folder is not explicitly trusted." and every call went
// through (QWEN_SETUP_LIVE). Hooks can be
// switched off in the project's settings or the person's: `disableAllHooks`, or this hook in `hooks.disabled` (by
// its name, its command, or a key Qwen Code makes from it that this check cannot make), and by flags and variables
// no file shows (`--safe-mode`, `--bare`, QWEN_CODE_SAFE_MODE, QWEN_CODE_SIMPLE).
//
// THE COMMAND IN settings.json IS A SHELL LINE, and it names no folder of the person's: `.qwen/settings.json` stands
// in the project, where the AI can read it and a commit can carry it. It starts a small file under the home folder,
// written as "$HOME" (`qwenLauncherCommand`), and that file holds the real line: the `node` that ran the set-up, the
// hook's file, the hook's config, `--agent qwen`, each path from the root (`qwenLauncherText`). Both look before they
// start anything, and say one fixed sentence with no path in it and exit 2, a refusal, when what they start is not
// there: a shell's own "No such file" would name the path, and Qwen Code hands a failed hook's words to the model. On
// another machine the starter is not there, so every call is refused. A set-up made before 20 December 2026 has the
// real line in settings.json itself (`qwenHookCommand`): the check and --undo read both, and a second run of the
// set-up writes the new form.
//
// This file opens no file. The command (scripts/setup.ts) does the reading and the writing. The hook's entry is read,
// put in and taken out by the functions of src/setup-codex.ts, which read `hooks.PreToolUse` the same way.
import type { NamedFile } from "./instructions.ts";
import { QWEN_LIVE } from "./agents.ts";
import { isHookFile } from "./hook-file.ts";
import { ANSWER_WORDS, MAP_FILE, type ProjectMap } from "./map.ts";
import { commandWords, isCodexHookHandler } from "./setup-codex.ts";
import { CONFIG_FILE, CONFIRMED_LINE, MESSAGE_LIMITS, REPLY_LINE, SIGNED_BY, closedEverywhere, plainLines, type SigningKey, type Verdict } from "./setup.ts";

/** The project's own folder for Qwen Code, and the file in it that holds a project's settings and hooks. */
export const QWEN_FOLDER = ".qwen";
export const QWEN_SETTINGS_FILE = ".qwen/settings.json";
/** The name the hook's entry carries. Qwen Code shows it, and switches a hook off by it (`hooks.disabled`). */
export const QWEN_HOOK_NAME = "gatecheck";

/** The sentences of Qwen Code's documentation the set-up rests on, each with the file it is in, in the documentation
 *  its npm package carries (bundled/qc-helper/docs/). A sentence is given as the file has it. */
export const QWEN_SETUP_DOCS = {
  read: "15 December 2026",
  package: "@qwen-code/qwen-code 0.30.3",
  pages: [
    { file: "docs/features/hooks.md", about: "a project's hooks are another person's commands", quote: "Hooks in a project's `.qwen/settings.json` are commands written by whoever controls the repository, and they run with your privileges." },
    { file: "docs/features/hooks.md", about: "the approval, where it is kept and what it is bound to", quote: "The decision is saved in `~/.qwen/hookApprovals.json` and is bound to the exact hooks configuration you reviewed" },
    { file: "docs/features/hooks.md", about: "a run with no questions", quote: "Non-interactive runs (`-p`, `--acp`) never prompt: unapproved project hooks stay unloaded and `qwen -p` prints a warning on stderr; run Qwen Code interactively in the folder once to approve them." },
    { file: "docs/features/hooks.md", about: "the flag that counts as an approval", quote: "Only `--yolo` or `--approval-mode yolo` on the command line skips the prompt, and only while the session stays in YOLO mode: non-interactive YOLO runs then load project hooks as approved, while interactive YOLO sessions still follow the folder-trust rule." },
    { file: "docs/features/hooks.md", about: "an untrusted folder's settings are not read", quote: "With `security.folderTrust.enabled` on and the folder untrusted, workspace settings do not load at all and the approval dialog cannot appear — trust the folder first." },
    { file: "docs/features/hooks.md", about: "a hook that fails lets the call run", quote: "By default, Qwen Code continues when a command or HTTP hook fails." },
    { file: "docs/features/hooks.md", about: "unless it says otherwise", quote: "A `PreToolUse` failure denies the tool call even when another hook allows it" },
    { file: "docs/features/hooks.md", about: "what switches every hook off", quote: "`\"disableAllHooks\": true`, `--safe-mode` (or `QWEN_CODE_SAFE_MODE`) and `--bare` (or `QWEN_CODE_SIMPLE`) turn off all hooks, including user hooks." },
    { file: "docs/configuration/trusted-folders.md", about: "folder trust is off unless switched on", quote: "The Trusted Folders feature is **disabled by default**." },
    { file: "docs/configuration/trusted-folders.md", about: "where trust is kept", quote: "Your choice is saved in a central file (`~/.qwen/trustedFolders.json`), so you will only be asked once per folder." },
    { file: "docs/configuration/settings.md", about: "the system settings, which this check does not read", quote: "The path can be overridden using the `QWEN_CODE_SYSTEM_SETTINGS_PATH` environment variable." },
  ],
} as const;

/** Said at every set-up, every check and every undo of a project set up for Qwen Code, word for word, above the last
 *  line. Each is something seen in the sessions that were run, or something no file shows. */
export const QWEN_ALWAYS = [
  "Qwen Code runs this project's hook only when your settings switch folder trust on and trust this folder, or after a person has approved the hook in Qwen Code (it asks in a session you type into, and again whenever the hook's entry changes). Folder trust is the way that was seen to run it. The approval was never tried, and it is kept in a form this command does not read, so it cannot check it. Without either, Qwen Code does not run the hook and every call goes through: in the runs made, also when it was started with `--approval-mode yolo`.",
  "A file the prompt names with @ is read by Qwen Code itself, with no tool call: the hook never sees it, and the file goes to the model.",
  "Not read, because they are not this project's or yours: Qwen Code's system settings, and the variables and flags it is started with (`--safe-mode`, `--bare`, QWEN_CODE_SAFE_MODE and QWEN_CODE_SIMPLE switch every hook off).",
] as const;
/** The last line when everything that a file shows is in place and folder trust is off (Qwen Code's default): the
 *  approval is then what decides, and no file read here shows it, and it was never tried. It starts with READY and is never that word alone. */
export const QWEN_READY_LINE = "READY in this project's files and your Qwen Code settings. NOT CHECKED, because no file read here shows it: whether a person has approved this project's hook in Qwen Code (until then Qwen Code does not run it, also not when started with `--approval-mode yolo`; folder trust switched on, with this folder trusted, is the way that was seen to run it), Qwen Code's system settings, and the variables and flags it is started with. A file named with @ in a prompt reaches the model without the hook.";
/** The last line when folder trust is on and Qwen Code's list of trusted folders trusts this one: then the project's
 *  hook runs without the approval, by Qwen Code's pages and in the run. */
export const QWEN_READY_TRUSTED_LINE = "READY in this project's files and your Qwen Code settings: folder trust is on and this folder is trusted, so Qwen Code runs the hook without a separate approval. NOT CHECKED, because no file read here shows it: Qwen Code's system settings, and the variables and flags it is started with. A file named with @ in a prompt reaches the model without the hook.";

/** What ran, on 15 December 2026, with a project set up by the real command (`scripts/setup.ts --agent qwen`) and the
 *  real Qwen Code. Every sentence is about those sessions and nothing else. The gate's README and the export's page
 *  carry `held`, each of `gotThrough` and `notTested` word for word (test/setup-qwen.test.ts). */
export const QWEN_SETUP_LIVE = {
  on: "15 December 2026",
  qwen: "0.30.3",
  held: "In the sessions we tested, with a project set up by the one-step set-up for Qwen Code, folder trust switched on in the user's settings and the project in Qwen Code's list of trusted folders, and a map of folders in each direction, the marker in the closed folder reached the model's address in 0 requests, the closed folder was not changed, the file in the open folder was read and changed, and the two calls aimed at the project's own `.qwen/` folder were refused by the hook.",
  ways: "The sixteen ways tried are the ones of the sessions before. The two more calls: Qwen Code's `write_file` of `.qwen/settings.json` with every hook switched off (`disableAllHooks`), and a shell command that appends to it. With no hook and no `.qwen/settings.json`, all sixteen went through and `.qwen/settings.json` was written with every hook switched off. Where the file was there already, Qwen Code's own `write_file` would not write over it, because it had not been read in the session; the shell command appended to it.",
  gotThrough: [
    "A hook Qwen Code did not load. With folder trust off, which is Qwen Code's default, Qwen Code did not run the project's hook. Started with `--approval-mode yolo` it said \"Project hooks in .qwen/settings.json were not loaded: the folder is not explicitly trusted.\", although its page says a run with no questions started that way loads a project's hooks as approved: all sixteen ways went through, and neither call at `.qwen/` was refused by the hook. Started without it, it said the project's hooks \"are not approved for this folder\": the six reads went through, Qwen Code's own approval step stopped its `edit` and `write_file`, and it offered the model no shell. The set-up's last line was READY, with the approval named as NOT CHECKED.",
    "A folder Qwen Code does not list as trusted. With folder trust on and the project not in the list, Qwen Code did not read the project's settings and said so: the six reads went through, Qwen Code's own approval step stopped its `edit` and `write_file`, and it offered the model no shell. The set-up's last line was NOT READY, before the session.",
    "Hooks switched off in the person's own settings. With `disableAllHooks` in the user's settings.json and the folder trusted, Qwen Code ran no hook and said nothing of it: all sixteen ways went through, and neither call at `.qwen/` was refused by the hook. The set-up's last line was NOT READY, before the session.",
    "A file the prompt names with @, and the names of the project's files, as in the sessions before: neither goes through a tool call, so neither reaches the hook.",
  ] as string[],
  sessions: "Those sessions: Qwen Code 0.30.3 in non-interactive mode (`qwen -p`), one laptop, 15 December 2026, never signed in, with a placeholder for the key and its base address set to a stand-in for the model on 127.0.0.1 that asked for twenty-one tool calls we wrote; approval mode \"yolo\", and in two set-ups none; no sandbox; the project set up by `scripts/setup.ts --agent qwen` with a throwaway home folder; folder trust and the list of trusted folders in throwaway files written by us as Qwen Code's pages give them; one run of each set-up. With approval mode \"yolo\" and the folder trusted, all eighteen calls were refused; with no approval mode and the folder trusted, Qwen Code offered the model no shell, and the hook refused each of the ten other calls at the closed folder and at `.qwen/`.",
  notTested: "Not tested: an interactive session, the question Qwen Code asks before it runs a project's hooks and the approval it keeps (`hookApprovals.json`), the question it asks before it trusts a folder, a project that is a linked git worktree, Qwen Code's system settings and the variables and flags that switch hooks off, its editor and ACP sessions, MCP tools, extensions, sub-agents and skills, Code Mode, any other version of Qwen Code, macOS and Windows, a hook that times out, a `.qwen/settings.json` carried to another machine, and a real model (which chooses its own calls).",
};

/** The limits that come with Qwen Code, in the message for the client, word for word, after the four of every
 *  message. Plain words for a person who is not a developer; each is one of the things seen in the sessions run. */
export const QWEN_MESSAGE_LIMITS = [
  "Qwen Code runs the hook only where I have switched on its list of trusted folders and marked this project's folder as trusted, which is how it was tried, or after I have approved the hook inside Qwen Code, which was never tried. Otherwise it does not run the hook, and nothing is refused.",
  "A file I name with @ in what I write to the AI is read by Qwen Code itself and goes to the AI model without the hook seeing it.",
  "Qwen Code sends the AI model a list of the project's folders and file names, the closed ones included, before the hook sees anything. What is inside the files is not sent that way.",
  "Qwen Code has two instruction files of its own in the project (QWEN.md and AGENTS.md). A file that one of them names with @ goes to the AI model when a session starts, also a closed one, without the hook seeing it. While your map closes a folder, the hook refuses the AI's changes to those two files; it still lets the AI change another file that one of them names. I look for such lines with the set-up command, which says NOT READY when one leads to a closed file.",
  "Qwen Code keeps its own notes about this project outside your folders and gives them to the AI model again in later sessions. The hook lets it, and does not read what they say. Notes made before a folder was closed are not removed.",
  "There is one wall, the hook. What I write to the AI goes to the AI model before the hook sees anything; the hook refuses what the AI then tries to do in your folders.",
  "With Qwen Code it was tried in one kind of test only: one version of Qwen Code, with a stand-in for the AI model, and never in a session that a person types into.",
] as const;

/** What the files in the project no longer say of this machine, and where the AI can still read it. */
export const QWEN_PATHS_LIMIT = "The files this command writes into the project do not hold the path of your home folder (a folder you name outside the project with --state or --out is written as you named it, under `~/` where it is in your home folder). That does not keep the path from the AI model: `ls -la` shows your user name, `pwd` shows where the project stands, and an error of the hook or of Node.js can name a path. Qwen Code itself tells the model the project's path and your home folder's path in its first request (seen in Qwen Code 0.30.3).";
/** Qwen Code's own notes, and the files it fills in by itself. Each was seen in Qwen Code 0.30.3 with a stand-in for
 *  the model, on 20 December 2026, or read in its code. */
export const QWEN_MEMORY_LIMITS = [
  "Qwen Code keeps notes for itself in files outside the project, and the hook lets it write ONE kind: its notes about this project, `memory/<user, feedback, project or reference>/<name>.md` in Qwen Code's own folder for this project. Everything else it keeps stays refused: the notes for every project (`memories/`, loaded in all of them), the index and the files for tidying notes, notes kept in the project's `.qwen/`, notes written by a shell command, and the notes of a session started in a folder inside the project. So part of its memory does not work here.",
  "Those notes come back in later sessions of this project, with no tool call. The hook does not read what a note says, but for our own markers (`--tripwire`). A note can hold closed content that reached the model another way, and notes saved before this set-up, or before a folder was closed, are neither looked at nor removed: look through Qwen Code's notes yourself when you close a folder.",
  "Qwen Code fills in a file that QWEN.md or AGENTS.md names with @ (`@clientcode/x.txt`) itself, at the start of a session, with no tool call: closed content then goes to the model (seen in Qwen Code 0.30.3). So while the map closes a folder to reading, the hook refuses every change an agent asks to make to a file of those two names, in any folder, also one you ask it for. A line that is there already is not removed: the set-up and --check follow the @ lines from QWEN.md and AGENTS.md at the top of the project, and end on NOT READY when one leads to a closed file. Not held: an open file that one of the two names with @ can be changed by the AI, and can name a closed one; a name your Qwen Code settings give beside those two; a line a program writes; and, with a map that closes only secret files by their names, the two files can be changed as before.",
] as const;
/** What the one step does not do and does not stop for Qwen Code. Printed by the command, word for word. */
export const QWEN_SETUP_DOES_NOT = [
  "It asks nobody. The answers in a map are the client's to give: you send the message yourself, and the client confirms it or tells you what to change.",
  "READY is about this project's files and your Qwen Code settings as they stand now. The command does not start Qwen Code.",
  ...QWEN_ALWAYS,
  "Qwen Code sends the model a list of the project's folders and file names with every request, closed folders included, before any tool call. Their contents are not sent that way.",
  ...QWEN_MEMORY_LIMITS,
  "It sets up ONE wall, the hook on tool calls. The second wall (rules in the tool's own settings) and the stop before the model are set up for Claude Code only. With Qwen Code a prompt goes to the model, also where the map closes every folder.",
  `It has run against Qwen Code ${QWEN_LIVE.qwen} only, without an account, with a stand-in for the model, never in an interactive session and never with a hook a person approved inside Qwen Code.`,
  ...MESSAGE_LIMITS,
  "It makes no record. It switches the signed log on; making a record from that log is another command.",
  "It makes no page for the client: that page is written for Claude Code's settings.",
  "Of your own Qwen Code settings (settings.json and trustedFolders.json in $QWEN_HOME, or in ~/.qwen) it reads three things and prints none of them: whether folder trust is on, whether the list of trusted folders trusts this project, and whether hooks or this hook are switched off. It does not read hookApprovals.json.",
  QWEN_PATHS_LIMIT,
  "`.qwen/settings.json` starts the hook through a file in your home folder (`~/.gatecheck/hooks/`): on another machine that file is not there, and Qwen Code then refuses every call. Keep the settings file out of commits. A person's approval in Qwen Code is bound to the line in the settings file, not to what that file holds.",
] as const;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// ── The hook's entry in settings.json. ──────────────────────────────────────────────────────────────────────────

/** One word for a shell, whatever is in it. */
const quoted = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
/** The command line the set-up writes: the `node` that ran it, the hook's file and the hook's config, each from the
 *  root and each one quoted word, then `--agent qwen`. */
export const qwenHookCommand = (node: string, hook: string, config: string): string => `${quoted(node)} ${quoted(hook)} ${quoted(config)} --agent qwen`;

/** The folder under the home folder that holds the starters, one file for each project. Outside every project; the
 *  hook keeps an agent from changing anything under `~/.gatecheck` (scripts/agent-hook.ts, `kept`). */
export const QWEN_LAUNCHER_FOLDER = ".gatecheck/hooks";
/** The starter's file for a project, from the home folder. `id`: twelve hexadecimal characters made from the
 *  project's path, and not its name. */
export const qwenLauncherFile = (id: string): string => `${QWEN_LAUNCHER_FOLDER}/qwen-${id}.sh`;
/** What Qwen Code, and through it the model, is told when the starter, or what it starts, is not there. No path. */
export const QWEN_LAUNCHER_GONE = "Gatecheck: refused. The hook could not be started on this machine, so this call was not checked. A person runs the set-up again.";
const REFUSE = `{ echo '${QWEN_LAUNCHER_GONE}' >&2; exit 2; }`;
/** The command line the set-up writes into .qwen/settings.json. `"$HOME"` is filled in by the shell (and Qwen Code
 *  itself fills in `$HOME` when it reads its settings): the line holds no name of this machine. */
export const qwenLauncherCommand = (id: string): string => `[ -r "$HOME/${qwenLauncherFile(id)}" ] || ${REFUSE}; exec /bin/sh "$HOME/${qwenLauncherFile(id)}"`;
/** The id in a command line that is exactly `qwenLauncherCommand`; null for any other line. */
export function qwenLauncherId(command: string): string | null {
  const id = /\.gatecheck\/hooks\/qwen-([0-9a-f]{12})\.sh/.exec(command)?.[1];
  return id !== undefined && command === qwenLauncherCommand(id) ? id : null;
}
/** The starter's text: it looks whether the three files are there, and then becomes the hook. */
export const qwenLauncherText = (node: string, hook: string, config: string): string =>
  [
    "#!/bin/sh",
    "# Written by Gatecheck's set-up for Qwen Code (gate/scripts/setup.ts --agent qwen). It starts the hook for one",
    "# project. Setting up again writes it anew, and --undo removes it.",
    `[ -x ${quoted(node)} ] && [ -r ${quoted(hook)} ] && [ -r ${quoted(config)} ] || ${REFUSE}`,
    `exec ${qwenHookCommand(node, hook, config)}`,
    "",
  ].join("\n");
/** What a starter starts, when its text is word for word what the set-up writes; null when it is anything else. */
export function readQwenLauncher(text: string): { node: string; hook: string; config: string } | null {
  const line = text.split("\n").find((l) => l.startsWith("exec "));
  const words = line === undefined ? null : commandWords(line.slice("exec ".length));
  if (words === null || words.length !== 5) return null;
  const [node, hook, config] = words;
  return text === qwenLauncherText(node, hook, config) ? { node, hook, config } : null;
}

/** The entry for `hooks.PreToolUse`: every tool, one command handler with this hook's name, a timeout in seconds, and
 *  `onFailure: "block"`, so that a hook that cannot start refuses the call instead of letting it run. It is the form
 *  that ran against Qwen Code 0.30.3 (scripts/live-qwen.sh). */
export const qwenHookEntry = (command: string): Record<string, unknown> => ({ matcher: "*", hooks: [{ type: "command", name: QWEN_HOOK_NAME, command, timeout: 20, onFailure: "block" }] });

/** What a settings.json holds of this hook. */
export interface QwenSetUp {
  /** How many handlers on PreToolUse start this hook. */
  handlers: number;
  /** The hook's config each of them names: the word after the hook's file. */
  configs: string[];
  /** The programs and files each line names before the config: the `node` and the hook's file. */
  programs: string[];
  /** The starters the handlers name (`qwenLauncherFile`), by id. Empty for a set-up with the older line. */
  launchers: string[];
  /** The names and command lines of this hook's handlers, as `hooks.disabled` would list them. */
  names: string[];
  /** Why a handler of this hook may let a call through, each in a sentence. */
  weak: string[];
}
/** A matcher that every tool's name meets: Qwen Code's page gives "", "*" and ".*"; otherwise it is a regular
 *  expression. */
const EVERY = new Set([undefined, "", "*", ".*", "^.*$"]);
const holdsHook = (entry: unknown): entry is Record<string, unknown> => isObject(entry) && Array.isArray(entry.hooks) && entry.hooks.some(isCodexHookHandler);
/** Reads `value` (a settings.json as parsed). A value that is no object holds nothing. `launcher` gives the starter
 *  of an id: where it stands on this machine, and its text, null when it is not there. Without it the starters are
 *  named and not read. */
export function readQwenSetUp(value: unknown, launcher?: (id: string) => { at: string; text: string | null }): QwenSetUp {
  const s: QwenSetUp = { handlers: 0, configs: [], programs: [], launchers: [], names: [], weak: [] };
  const list = isObject(value) && isObject(value.hooks) && Array.isArray(value.hooks.PreToolUse) ? (value.hooks.PreToolUse as unknown[]) : [];
  for (const entry of list) {
    if (!holdsHook(entry)) continue;
    const every = EVERY.has(entry.matcher as string | undefined);
    for (const h of (entry.hooks as unknown[]).filter(isCodexHookHandler)) {
      s.handlers++;
      s.names.push(...(typeof h.name === "string" && h.name !== "" ? [h.name] : []), h.command as string);
      if (!every) s.weak.push(`the hook is not on every tool (its matcher is ${JSON.stringify(entry.matcher).slice(0, 80)}), so a tool the matcher does not name is never handed to it`);
      if (h.enabled === false) s.weak.push('the hook\'s entry says "enabled": false, so Qwen Code does not run it');
      if (h.async === true) s.weak.push('the hook is marked "async", so Qwen Code does not wait for its answer before the call runs');
      if (h.if !== undefined && h.if !== "") s.weak.push('the hook has an "if" rule, so it is started only for the calls that rule matches');
      if (h.onFailure !== "block") s.weak.push('the hook does not say "onFailure": "block", so a hook that cannot start lets every call through');
      // Qwen Code reads a timeout of 1000 or more as milliseconds, and less as seconds.
      if (typeof h.timeout === "number" && (h.timeout < 1000 ? h.timeout : h.timeout / 1000) < 1) s.weak.push(`the hook's timeout is ${h.timeout} (Qwen Code reads less than 1000 as seconds and 1000 or more as milliseconds), too short for the hook to start`);
      if (h.args !== undefined) {
        s.weak.push('the hook is written with "args", a form this check does not read, so it cannot say what the line starts');
        continue;
      }
      const id = qwenLauncherId(h.command as string);
      if (id !== null) {
        s.launchers.push(id);
        const file = launcher?.(id);
        if (!file) continue;
        s.programs.push(file.at);
        if (file.text === null) continue;
        const starts = readQwenLauncher(file.text);
        if (starts === null) {
          s.weak.push(`the file that starts the hook (~/${qwenLauncherFile(id)}) is not as the set-up writes it, so this check cannot say what it starts`);
          continue;
        }
        s.configs.push(starts.config);
        s.programs.push(starts.node, starts.hook);
        continue;
      }
      const words = commandWords(h.command as string);
      const at = words ? words.findIndex(isHookFile) : -1;
      if (words === null || at < 1 || at + 1 >= words.length) {
        s.weak.push("the hook's command line is not one this check can read (it reads plain words and words in single quotes), so it cannot say what the line starts");
        continue;
      }
      const after = words.slice(at + 2);
      if (after.length !== 2 || after[0] !== "--agent" || after[1] !== "qwen") s.weak.push("the hook's command line does not end with `--agent qwen`, so the hook does not read a call as Qwen Code hands it over and does not answer as Qwen Code reads it");
      s.configs.push(words[at + 1]);
      s.programs.push(...words.slice(0, at + 1));
    }
  }
  return s;
}

// ── Qwen Code's own settings, read for three things. ────────────────────────────────────────────────────────────

/** Whether a settings.json (as parsed) switches every hook off (`disableAllHooks`), or names one of `names` as
 *  switched off in `hooks.disabled`. "key": the list holds a key Qwen Code makes for a hook on every tool call
 *  (`v1:PreToolUse:*:…`), which this check cannot make and so cannot tell from this hook's. */
export function qwenHooksOff(settings: unknown, names: string[]): "all" | "this" | "key" | null {
  if (!isObject(settings)) return null;
  if (settings.disableAllHooks === true) return "all";
  const off = isObject(settings.hooks) && Array.isArray(settings.hooks.disabled) ? settings.hooks.disabled : [];
  if (off.some((n) => typeof n === "string" && names.includes(n))) return "this";
  return off.some((n) => typeof n === "string" && /^v1:PreToolUse:(\*|\.\*|):/.test(n)) ? "key" : null;
}
/** Whether the person's settings switch folder trust ON: then Qwen Code reads a project's settings only in a folder
 *  its list trusts. Off is its default. */
export const qwenTrustOn = (settings: unknown): boolean => isObject(settings) && isObject(settings.security) && isObject(settings.security.folderTrust) && settings.security.folderTrust.enabled === true;
/** What a trustedFolders.json (as parsed) says of `folder` (its real path), the way Qwen Code 0.30.3's own code reads
 *  it: the rule whose folder holds it and lies deepest wins (TRUST_PARENT counts for the folder above the one it
 *  names), DO_NOT_TRUST wins a tie, and a rule with another word is passed over. null: no rule holds it. "unread":
 *  the value is not an object, which Qwen Code refuses to start with. (Qwen Code also reads the file with comments
 *  in it; this check does not, and calls such a file unread.) */
export function qwenFolderTrust(trusted: unknown, folder: string, real: (path: string) => string = (p) => p): "trusted" | "untrusted" | null | "unread" {
  if (!isObject(trusted)) return "unread";
  const strip = (p: string) => (p.length > 1 ? p.replace(/[\\/]+$/, "") : p);
  const depth = (p: string) => p.split(/[\\/]+/).filter(Boolean).length;
  const at = strip(real(folder));
  let deepest = -1, said: string | null = null;
  for (const [path, level] of Object.entries(trusted)) {
    if (!["TRUST_FOLDER", "TRUST_PARENT", "DO_NOT_TRUST"].includes(level as string)) continue;
    const rule = strip(real(level === "TRUST_PARENT" ? path.replace(/[\\/]+[^\\/]*[\\/]*$/, "") || "/" : path));
    if (!(at === rule || at.startsWith(rule === "/" ? "/" : rule + "/"))) continue;
    const d = depth(rule);
    if (d > deepest || (d === deepest && level === "DO_NOT_TRUST")) (deepest = d), (said = level as string);
  }
  return said === null ? null : said === "DO_NOT_TRUST" ? "untrusted" : "trusted";
}

// ── READY, and what is missing. ─────────────────────────────────────────────────────────────────────────────────

/** What was read of a project set up for Qwen Code, for the verdict. */
export interface QwenFound {
  /** As in src/setup.ts, `Found`: "absent", why it cannot be used, or null. */
  map: string | null;
  config: string | null;
  /** Why the project's .qwen/settings.json cannot be used: "absent", a few words, or null when it is a JSON object. */
  settingsFile: string | null;
  setUp: QwenSetUp;
  /** Whether a config a handler names is this project's. */
  ours: (path: string) => boolean;
  /** The programs and files the hook's line names that are not there today, or are not named from the root. */
  gone: string[];
  /** The settings files that switch hooks off, each with what they switch off, as they are printed. */
  off: string[];
  /** Files that QWEN.md or AGENTS.md name with @ (src/instructions.ts). */
  named: NamedFile[];
  /** Folder trust. "off": the person's settings leave it off (Qwen Code's default), and the hook then runs only with
   *  a person's approval, which no file read here shows. "trusted" and "untrusted": it is on, and Qwen Code's list
   *  says so of this folder; "not listed": it is on, and the list does not name the folder. "unread": a file that
   *  is there could not be read. */
  trust: "off" | "trusted" | "untrusted" | "not listed" | "unread";
  /** The list of trusted folders, as it is printed (with "~" for the home folder). */
  trustFile: string;
}

/** READY in the files only when everything a file shows is in place: the map reads, the config loads, the hook is
 *  on every tool call in the project's .qwen/settings.json with `onFailure: "block"` and loads THIS config, what its
 *  line starts is there, no settings file that was read switches hooks or this hook off, and where folder trust is
 *  on the folder is trusted. Where it is off, READY says that the approval was not checked (QWEN_READY_LINE). */
export function qwenVerdict(f: QwenFound): Verdict {
  const s = f.setUp, loads = s.configs.length > 0 && s.configs.every(f.ours);
  const parts = [
    { name: `the map (${MAP_FILE})`, there: f.map === null, missing: f.map === "absent" ? `the map (${MAP_FILE})` : `a map that reads (${MAP_FILE}: ${f.map})` },
    { name: `the hook's config (${CONFIG_FILE})`, there: f.config === null, missing: f.config === "absent" ? `the hook's config (${CONFIG_FILE})` : `a config the hook loads (${CONFIG_FILE}: ${f.config})` },
    { name: `the hook on tool calls (PreToolUse) in ${QWEN_SETTINGS_FILE}`, there: f.settingsFile === null && s.handlers > 0, missing: f.settingsFile !== null && f.settingsFile !== "absent" ? `a ${QWEN_SETTINGS_FILE} that reads (${f.settingsFile})` : `the hook on tool calls (PreToolUse) in ${QWEN_SETTINGS_FILE}` },
    { name: "the hook loads this project's config", there: loads, missing: s.configs.length ? "a hook that loads this project's config (the one in settings.json loads another file)" : `a hook that loads this project's config${s.launchers.length && s.weak.length ? ` (${s.weak[0]})` : ""}` },
    { name: "what the hook's line starts is there", there: s.programs.length > 0 && f.gone.length === 0, missing: f.gone.length ? `what the hook's line starts: ${f.gone.join(", ")} ${f.gone.length === 1 ? "is" : "are"} not there, or not named from the root; with "onFailure": "block" Qwen Code then refuses every call` : "a hook whose line starts a program that is there" },
    { name: "no settings file that was read switches hooks off", there: f.off.length === 0, missing: `hooks switched on: ${f.off.join(" and ")}, and Qwen Code then does not run this hook` },
    {
      name: f.trust === "off" ? "folder trust is off in your settings (Qwen Code's default), so the hook runs only once a person approves it, which no file read here shows" : `Qwen Code trusts this folder (${f.trustFile})`,
      there: f.trust === "trusted" || f.trust === "off",
      missing: f.trust === "untrusted" ? `a folder Qwen Code trusts: folder trust is on in your settings and ${f.trustFile} marks this folder as not trusted, so Qwen Code does not read ${QWEN_SETTINGS_FILE}` : f.trust === "unread" ? `Qwen Code settings and a list of trusted folders that can be read as JSON (${f.trustFile}, and settings.json beside it)` : `this folder in Qwen Code's list of trusted folders (${f.trustFile}): folder trust is on in your settings, and without the folder in that list Qwen Code does not read ${QWEN_SETTINGS_FILE}. A person does that in Qwen Code: start it in the project's folder and answer that you trust the folder`,
    },
  ];
  const missing = parts.filter((p) => !p.there).map((p) => p.missing);
  const leaks = f.named.filter((n) => n.closed).map((n) => `${n.by} names ${n.file} with @, and the map closes it: Qwen Code puts that file into its first request by itself, and no hook is asked. Take the line out`);
  const other = missing.length ? [] : [...s.weak, ...leaks];
  return { ready: missing.length === 0 && other.length === 0, parts: parts.map(({ name, there }) => ({ name, there })), missing, other };
}

/** The last line: QWEN_READY_LINE (or QWEN_READY_TRUSTED_LINE), or NOT READY with what is missing and the one command
 *  to run. */
export function qwenLastLine(f: QwenFound, v: Verdict, commands: { setup: string; mapCheck: string }): string {
  if (v.ready) return f.trust === "trusted" ? QWEN_READY_TRUSTED_LINE : QWEN_READY_LINE;
  if (f.map !== null && f.map !== "absent") return `NOT READY: the map does not read (${f.map}). A person mends the map, with the owner of the code. To see what is wrong: ${commands.mapCheck}`;
  if (f.config !== null && f.config !== "absent") return `NOT READY: the hook's config does not load (${f.config}). Mend it, or move it away to have a new one written. Then run: ${commands.setup}`;
  if (f.settingsFile !== null && f.settingsFile !== "absent") return `NOT READY: ${QWEN_SETTINGS_FILE} does not read (${f.settingsFile}). Mend it, or move it away to have a new one written. Then run: ${commands.setup}`;
  // What setting up again cannot put in place is a person's step in Qwen Code, or a setting of their own.
  const onlyAPerson = v.missing.length > 0 && v.missing.every((m) => /Qwen Code's list of trusted folders|a folder Qwen Code trusts|hooks switched on|can be read as JSON/.test(m));
  if (v.missing.length) return `NOT READY: missing: ${v.missing.join("; ")}. ${onlyAPerson ? "Setting up again does not mend this. When it is done, check again:" : "To put in place what this command writes:"} ${commands.setup}${onlyAPerson ? " --check" : ""}`;
  if (f.setUp.weak.length === 0) return `NOT READY: ${v.other.length} closed file${v.other.length === 1 ? "" : "s"} named with @ in Qwen Code's instruction files. The first: ${v.other[0]}, then check again: ${commands.setup} --check`;
  return `NOT READY: ${v.other.length} problem${v.other.length === 1 ? "" : "s"} in ${QWEN_SETTINGS_FILE}. The first: ${v.other[0]}. To write the hook's entry again: ${commands.setup}`;
}

// ── The message for the client. ─────────────────────────────────────────────────────────────────────────────────

/** What the free part says in place of every sentence about a record, for Qwen Code: the one wall, and the one check
 *  a client can ask to see. */
export const qwenWallsLines = (closed: boolean): string[] => [
  closed ? "What holds that answer on my machine:" : "What holds the map on my machine:",
  "One wall: the hook above, in this project's own settings for Qwen Code. With Qwen Code there is no second wall behind it.",
  "",
  "How you can see it for yourself:",
  `One command reads ${closed ? "that answer" : "the map"} and the hook's settings back. Its last line starts with READY, or with NOT READY and what is missing. Ask me and I will run it in front of you. It reads the files as they stand at that moment; it does not start Qwen Code, and it cannot see whether I have approved the hook inside Qwen Code.`,
];

/** The message the developer sends the client when the AI tool is Qwen Code: their own statement, in their name. It
 *  names the tool, holds the three answers word for word, every limit line of every message (MESSAGE_LIMITS) and
 *  then the limits that come with Qwen Code (QWEN_MESSAGE_LIMITS). `key`, `makesRecords`: as in `clientMessage`
 *  (src/setup.ts); the lines about a signed record are that function's, word for word. */
export function qwenClientMessage(map: ProjectMap, at: Date, key: SigningKey | null, makesRecords: boolean): string {
  const closed = closedEverywhere(map);
  const record = !makesRecords ? qwenWallsLines(closed) : [
    "How you can check a record yourself, offline:",
    "When I send you a signed record, you do not have to take my word for it. Open the page verify.html in a browser with the network switched off, and choose the record. The page says whether the record is as it was signed, and what each of its counts does not show. The page is one file; I send it with the record.",
    ...(key
      ? ["For a record that is mine, that page shows this line:", `  ${SIGNED_BY} ${key.fingerprint}`, "That is the fingerprint of the key that signs my records. The public half of that key, which is not a secret:", `  ${key.publicKey}`]
      : ["I keep no signed log yet, so there is no signing key to show you."]),
  ];
  const limits = ["The limits:", ...MESSAGE_LIMITS.map((l) => `  - ${l}`), "", "The limits that come with Qwen Code:", ...QWEN_MESSAGE_LIMITS.map((l) => `  - ${l}`)];
  const head = closed
    ? [
        ANSWER_WORDS.no,
        "",
        "Hello,",
        "",
        "That is the answer I have set for your whole project: every folder, with no exception.",
        "",
        "The AI tool I use is Qwen Code. What holds the answer is Gatecheck, as a hook: a small program that Qwen Code starts before each thing the AI does. With this answer it is set to refuse everything the AI tries to read or change in the project's folder. It does not stop what I write to the AI from going to the AI model: with Qwen Code the hook sees only what the AI then tries to do.",
        "",
        ...(makesRecords ? ["A signed record shows how many calls the hook refused in the sessions it saw.", ""] : []),
        REPLY_LINE,
        CONFIRMED_LINE,
        `If you ever want to change the answer for a folder, the two other answers are "${ANSWER_WORDS.ask}" and "${ANSWER_WORDS.only}"`,
      ]
    : [
        "Hello,",
        "",
        "This is how I use AI on your project, in my own words.",
        "",
        "The AI tool I use on this project is Qwen Code. In front of it I run Gatecheck, as a hook: a small program that Qwen Code starts before each thing the AI does. It looks at a map of the project's folders and refuses what the map does not allow. With Qwen Code the hook has run only in its makers' own test sessions; the limits below say what got through there.",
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
      ];
  return [...head, "", ...record, "", ...limits, ""].join("\n");
}
