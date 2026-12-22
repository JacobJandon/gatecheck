// The one-step set-up for Codex (scripts/setup.ts --agent codex): what it writes, what it can check, and its words.
//
// For Codex the set-up writes ONE WALL: the hook on tool calls, in the project's own `.codex/hooks.json`. The map,
// the hook's config, the signed log's folder and the folder for the client are the same as for Claude Code
// (src/setup.ts). Not written for Codex, because neither was ever run with it: a second wall (rules in the tool's
// own settings) and a stop before the model (the hook on a submitted prompt). With Codex a prompt goes to the model,
// also in a project whose map closes every folder; the hook refuses what the model then asks to do.
//
// WHAT CODEX'S OWN PAGES SAY ABOUT A PROJECT'S HOOK, as they read on 15 December 2026 (CODEX_SETUP_DOCS below gives
// each sentence with its address). Two things stand between this file and a hook that runs, and BOTH ARE A PERSON'S
// STEP INSIDE CODEX:
//   1. The project must be one Codex trusts. Codex reads a project's `.codex/` folder (hooks, config, rules) only
//      for a trusted project; that trust is an entry in the person's own config.toml, `[projects."<folder>"]` with
//      `trust_level = "trusted"`. THIS CAN BE READ FROM A FILE, and the check reads it.
//   2. The hook itself must be reviewed and trusted (`/hooks`). Codex records that against the hook's hash, so a
//      hook that is new or was changed is skipped until a person trusts it again. WHERE CODEX KEEPS THAT IS ON NO
//      PAGE THAT WAS READ, so no file shows it and the check does not look for it. READY therefore never means that
//      Codex runs the hook, and the command says so every time (CODEX_ALWAYS).
//
// WHAT RAN (CODEX_SETUP_LIVE below; scripts/live-codex.sh repeats it). A project set up by the real command was run
// against Codex 0.177.4 with a stand-in for the model, in the way of src/agents.ts, CODEX_LIVE: no account, no
// interactive session, and the hook started with --dangerously-bypass-hook-trust because step 2 cannot be done in a
// script. Step 1 was done as Codex itself writes it: the entry in a throwaway config.toml.
//
// THE COMMAND IN hooks.json IS A SHELL LINE. Codex's page gives a hook's `command` as one string, which a shell
// reads. The line written here is three words in single quotes and two bare ones: the `node` that ran the set-up,
// the hook's file, the hook's config, `--agent codex`. All three are paths of THIS machine: on another machine the
// hook cannot start, and a hook that cannot start lets every call through. `.codex/hooks.json` is a file a
// repository can carry, so the command says to keep it out of commits.
//
// This file opens no file. The command (scripts/setup.ts) does the reading and the writing.
import { CODEX_LIVE } from "./agents.ts";
import { isHookFile, namesHookFile } from "./hook-file.ts";
import { ANSWER_WORDS, MAP_FILE, type ProjectMap } from "./map.ts";
import { CONFIG_FILE, CONFIRMED_LINE, MESSAGE_LIMITS, REPLY_LINE, SIGNED_BY, closedEverywhere, namesNotChecked, namesNotCheckedMessage, plainLines, type SigningKey, type Verdict } from "./setup.ts";

/** The project's own folder for Codex, and the file in it that holds a project's hooks. From the top of the project. */
export const CODEX_FOLDER = ".codex";
export const CODEX_HOOKS_FILE = ".codex/hooks.json";
/** The project's own config for Codex. Read for one thing: whether it switches hooks off. Never written. */
export const CODEX_PROJECT_CONFIG = ".codex/config.toml";

/** The sentences of Codex's documentation the set-up rests on, each with the page it is on. `asked` is the address
 *  that was opened; on the day it was read each one answered from `served`. A sentence is given as the page shows it. */
export const CODEX_SETUP_DOCS = {
  read: "15 December 2026",
  pages: [
    { asked: "https://developers.openai.com/codex/hooks", served: "https://learn.chatgpt.com/docs/hooks", about: "where a project's hooks are read from", quote: "Trusted project .codex/hooks.json" },
    { asked: "https://developers.openai.com/codex/hooks", served: "https://learn.chatgpt.com/docs/hooks", about: "only for a trusted project", quote: "Codex checks .codex directories from the project root to the working directory and loads hooks only from trusted project layers." },
    { asked: "https://developers.openai.com/codex/hooks", served: "https://learn.chatgpt.com/docs/hooks", about: "a hook must be reviewed before it runs", quote: "Non-managed hooks must be reviewed and trusted before they run." },
    { asked: "https://developers.openai.com/codex/hooks", served: "https://learn.chatgpt.com/docs/hooks", about: "a changed hook is skipped again", quote: "Codex records trust against the hook’s current hash, so new or changed hooks are marked for review and skipped until trusted." },
    { asked: "https://developers.openai.com/codex/hooks", served: "https://learn.chatgpt.com/docs/hooks", about: "the step that trusts a hook", quote: "Use /hooks in the CLI to inspect hook sources, review new or changed hooks, trust hooks, or disable individual non-managed hooks." },
    { asked: "https://developers.openai.com/codex/hooks", served: "https://learn.chatgpt.com/docs/hooks", about: "the flag the real run had to use", quote: "For one-off automation that already vets hook sources outside Codex, pass --dangerously-bypass-hook-trust to run enabled hooks without requiring persisted hook trust for that invocation." },
    { asked: "https://developers.openai.com/codex/hooks", served: "https://learn.chatgpt.com/docs/hooks", about: "typed input is not handed to a hook", quote: "It doesn’t run PreToolUse again when it sends input or polls a command that already passed PreToolUse." },
    { asked: "https://developers.openai.com/codex/hooks", served: "https://learn.chatgpt.com/docs/hooks", about: "the page's own word on what a tool hook is", quote: "Treat tool hooks as a useful guardrail, not a complete enforcement boundary." },
    { asked: "https://developers.openai.com/codex/hooks", served: "https://learn.chatgpt.com/docs/hooks", about: "hooks can be switched off", quote: "Hooks are enabled by default. To turn them off in config.toml, set: [features] hooks = false" },
    { asked: "https://developers.openai.com/codex/config-basic", served: "https://learn.chatgpt.com/docs/config-file/config-basic", about: "what an untrusted project loses", quote: "If you mark a project as untrusted, Codex skips project-scoped .codex/ layers, including project-local config, hooks, and rules." },
    { asked: "https://developers.openai.com/codex/config-reference", served: "https://learn.chatgpt.com/docs/config-file/config-reference", about: "where a project's trust is written (projects.<path>.trust_level)", quote: "Mark a project or worktree as trusted or untrusted (\"trusted\" | \"untrusted\"). Untrusted projects skip project-scoped .codex/ layers, including project-local config, hooks, and rules." },
  ],
} as const;

/** Said at every set-up, every check and every undo of a project set up for Codex, word for word, above the last line. */
export const CODEX_ALWAYS = [
  "Codex runs this hook only after a person has reviewed and trusted it in Codex (`/hooks`). Until then Codex skips it, says nothing of that in what it prints, and every call goes through. No file shows whether that step was done, so this command cannot check it.",
  "A hook that cannot start lets every call through: when the hook's program is not there, Codex marks the hook run as failed and runs the call.",
] as const;
/** The last line when everything that a file shows is in place. It starts with READY and is never that word alone. */
export const CODEX_READY_LINE = "READY in this project's files. NOT CHECKED, because no file shows it: whether a person has reviewed and trusted this hook in Codex (`/hooks`). Until then Codex skips it and every call goes through.";

/** What ran, on 15 December 2026, with a project set up by the real command (`scripts/setup.ts --agent codex`) and the
 *  real Codex program. Every sentence is about those sessions and nothing else. The gate's README and the export's
 *  page carry `held`, each of `gotThrough` and `notTested` word for word (test/setup-codex.test.ts). */
export const CODEX_SETUP_LIVE = {
  on: "15 December 2026",
  codex: "0.177.4",
  held: "In the sessions we tested, with a project set up by the one-step set-up for Codex and a map of folders in each direction, the marker in the closed folder reached the model's address in 0 requests, the closed folder was not changed, the file in the open folder was read and changed, and the two calls aimed at the project's own `.codex/` folder were refused by the hook.",
  ways: "The eleven ways tried are the ones of the sessions before. The two more calls: a patch that adds `.codex/config.toml` with hooks switched off, and a shell command that appends to `.codex/hooks.json`. With no hook, all eleven went through; the two more were stopped by Codex's own sandbox (\"workspace-write\"), and with that sandbox off (\"danger-full-access\") both were written.",
  gotThrough: [
    "A project Codex does not list as trusted. With the hook in the project's `.codex/hooks.json` and no entry for the project in Codex's own config.toml, Codex did not read the hook at all, also with --dangerously-bypass-hook-trust: all eleven ways went through. Codex printed one warning, that untrusted project-local configuration is disabled; it names no hook.",
    "A hook that was not reviewed. With the project listed as trusted and without the trust step for the hook, Codex skipped the hook and said nothing of it in its output: all eleven ways went through.",
    "Typed input. Text typed to a program that an earlier call started was not handed to the hook, as in the sessions before.",
  ],
  sessions: "Those sessions: Codex 0.177.4 in non-interactive mode (`codex exec`), one laptop, 15 December 2026, never logged in, with a stand-in for the model on 127.0.0.1 that asked for seventeen tool calls we wrote; approval_policy \"never\", sandbox_mode \"workspace-write\" (and once more, for one set-up and the control, \"danger-full-access\"); the project set up by `scripts/setup.ts --agent codex` with a throwaway home folder; the project listed as trusted by an entry in a throwaway config.toml, written by us as Codex's documentation gives it, and in one set-up by Codex itself (`codex exec --trust`), after which the set-up's check read the entry Codex wrote; the hook started with --dangerously-bypass-hook-trust because the step that trusts a hook is an interactive one; one run of each set-up.",
  notTested: "Not tested: a hook trusted through `/hooks` by a person, an interactive session, the question Codex asks before it trusts a project, a project that is a linked git worktree, Codex's app, its editor extension and its cloud, MCP tools, sub-agents and hosted tools, any other version of Codex, macOS and Windows, a hook that times out, a `.codex/hooks.json` carried to another machine, and a real model (which chooses its own calls).",
} as const;

/** The limits that come with Codex, in the message for the client, word for word, after the four of every message.
 *  Plain words for a person who is not a developer; each is one of the things seen in the sessions that were run. */
export const CODEX_MESSAGE_LIMITS = [
  "Codex starts the hook only after I have reviewed and trusted it inside Codex, and only while Codex lists this project as one I trust. Until then Codex skips the hook without saying so, and nothing is refused.",
  "If the hook's program cannot start, Codex goes on without it, and nothing is refused.",
  "What the AI types into a program that is already running is not shown to the hook.",
  namesNotCheckedMessage("Codex", "hook"),
  "There is one wall, the hook. What I write to the AI goes to the AI model before the hook sees anything; the hook refuses what the AI then tries to do in your folders.",
  "With Codex it was tried in one kind of test only: one version of Codex, with a stand-in for the AI model, and never in a session that a person types into.",
] as const;

/** What the one step does not do and does not stop for Codex. Printed by the command, word for word. */
export const CODEX_SETUP_DOES_NOT = [
  "It asks nobody. The answers in a map are the client's to give: you send the message yourself, and the client confirms it or tells you what to change.",
  "READY is about this project's files as they stand now. The command does not start Codex, and it cannot see whether you have trusted the hook there.",
  ...CODEX_ALWAYS,
  "Text the model types to a program that an earlier call started (Codex's `write_stdin`) is not handed to the hook.",
  namesNotChecked("Codex"),
  "It sets up ONE wall, the hook on tool calls. The second wall (rules in the tool's own settings) and the stop before the model are set up for Claude Code only. With Codex a prompt goes to the model, also where the map closes every folder.",
  `It has run against Codex ${CODEX_LIVE.codex} only, without an account, with a stand-in for the model, never in an interactive session and never with a hook a person trusted through \`/hooks\`.`,
  ...MESSAGE_LIMITS,
  "It makes no record. It switches the signed log on; making a record from that log is another command.",
  "It makes no page for the client: that page is written for Claude Code's settings.",
  "Of your own Codex config (config.toml in $CODEX_HOME, or in ~/.codex) it reads two things and prints neither: whether it lists this project as trusted, and whether it switches hooks off. It reads them as Codex writes them; a config that says the same another way is not read. It does not read a system or managed config (requirements.toml), which can switch a project's hooks off.",
  "`.codex/hooks.json` names paths of this machine: on another machine the hook cannot start. Keep the file out of commits.",
] as const;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// ── The hook's line in hooks.json. ──────────────────────────────────────────────────────────────────────────────

/** One word for a shell, whatever is in it. */
const quoted = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
/** The command line the set-up writes: the `node` that ran it, the hook's file and the hook's config, each from the
 *  root and each one quoted word, then `--agent codex`. */
export const codexHookCommand = (node: string, hook: string, config: string): string => `${quoted(node)} ${quoted(hook)} ${quoted(config)} --agent codex`;
/** The entry for `hooks.PreToolUse`: every tool, one command handler. It is the form that ran against Codex
 *  0.177.4 (scripts/live-codex.sh). `timeout` is in seconds. */
export const codexHookEntry = (command: string): Record<string, unknown> => ({ matcher: "*", hooks: [{ type: "command", command, timeout: 20 }] });

/** The words of a command line of the kind this set-up writes: bare words and words in single quotes (with `'\''`
 *  for a quote inside one), with spaces between them. null for a line that holds anything else: a variable, a
 *  pipe, a double quote, a second command. Such a line may be a fine hook; this check cannot say what it starts. */
export function commandWords(command: string): string[] | null {
  const words: string[] = [];
  let rest = command.trim();
  while (rest !== "") {
    let word = "";
    for (;;) {
      const bare = /^[A-Za-z0-9_.,\/:@%+=-]+/.exec(rest), single = /^'([^']*)'/.exec(rest);
      if (bare) (word += bare[0]), (rest = rest.slice(bare[0].length));
      else if (single) (word += single[1]), (rest = rest.slice(single[0].length));
      else if (rest.startsWith("\\'")) (word += "'"), (rest = rest.slice(2));
      else break;
    }
    if (rest !== "" && !/^\s/.test(rest)) return null;
    words.push(word);
    rest = rest.trimStart();
  }
  return words;
}

/** Whether a handler of a hooks.json starts this hook: a command handler whose line names the hook's file, or the
 *  starter the set-up for Qwen Code puts in the home folder (src/setup-qwen.ts), which names it. */
export const isCodexHookHandler = (h: unknown): h is Record<string, unknown> => isObject(h) && h.type === "command" && typeof h.command === "string" && (namesHookFile(h.command) || /\.gatecheck\/hooks\/qwen-[0-9a-f]{12}\.sh/.test(h.command));
const holdsHook = (entry: unknown): entry is Record<string, unknown> => isObject(entry) && Array.isArray(entry.hooks) && entry.hooks.some(isCodexHookHandler);

/** `file` (a hooks.json as read) without this hook: its handlers taken out of PreToolUse, and an entry, a list and
 *  a `hooks` left empty taken out with them. Everything else is kept as it is. Returns a new value and how many
 *  handlers were taken. */
export function withoutCodexHook(file: Record<string, unknown>): { file: Record<string, unknown>; took: number } {
  if (!isObject(file.hooks) || !Array.isArray(file.hooks.PreToolUse)) return { file, took: 0 };
  let took = 0;
  const kept: unknown[] = [];
  for (const entry of file.hooks.PreToolUse as unknown[]) {
    if (!holdsHook(entry)) {
      kept.push(entry);
      continue;
    }
    const list = (entry.hooks as unknown[]).filter((h) => !isCodexHookHandler(h));
    took += (entry.hooks as unknown[]).length - list.length;
    if (list.length) kept.push({ ...entry, hooks: list });
  }
  if (!took) return { file, took };
  const hooks: Record<string, unknown> = { ...file.hooks };
  if (kept.length) hooks.PreToolUse = kept;
  else delete hooks.PreToolUse;
  const out: Record<string, unknown> = { ...file };
  if (Object.keys(hooks).length) out.hooks = hooks;
  else delete out.hooks;
  return { file: out, took };
}

/** `file` with the hook put in: an earlier copy of it is taken out first, so doing it twice changes nothing, and a
 *  file that already holds exactly this entry is given back as it is. Everything else in the file is kept. */
export function withCodexHook(file: Record<string, unknown>, entry: Record<string, unknown>): Record<string, unknown> {
  if (file.hooks !== undefined && !isObject(file.hooks)) throw new Error('the file\'s "hooks" is not an object');
  if (isObject(file.hooks) && file.hooks.PreToolUse !== undefined && !Array.isArray(file.hooks.PreToolUse)) throw new Error('the file\'s "hooks.PreToolUse" is not a list');
  const ours = isObject(file.hooks) && Array.isArray(file.hooks.PreToolUse) ? (file.hooks.PreToolUse as unknown[]).filter(holdsHook) : [];
  if (ours.length === 1 && JSON.stringify(ours[0]) === JSON.stringify(entry)) return file;
  const out = withoutCodexHook(file).file;
  const hooks: Record<string, unknown> = { ...(out.hooks as Record<string, unknown> | undefined) };
  hooks.PreToolUse = [...((hooks.PreToolUse as unknown[] | undefined) ?? []), entry];
  return { ...out, hooks };
}
/** The file's bytes, in one spelling. */
export const codexHooksText = (file: Record<string, unknown>): string => JSON.stringify(file, null, 2) + "\n";

/** What a project's hooks.json holds of this hook. */
export interface CodexSetUp {
  /** How many handlers on PreToolUse start this hook. */
  handlers: number;
  /** The hook's config each of them names: the word after the hook's file. */
  configs: string[];
  /** The programs and files each line names before the config: the `node` and the hook's file. From the root only. */
  programs: string[];
  /** Why a handler of this hook may let a call through, each in a sentence. */
  weak: string[];
}
/** Reads `value` (a hooks.json as parsed). A value that is no object holds nothing. */
export function readCodexSetUp(value: unknown): CodexSetUp {
  const s: CodexSetUp = { handlers: 0, configs: [], programs: [], weak: [] };
  const list = isObject(value) && isObject(value.hooks) && Array.isArray(value.hooks.PreToolUse) ? (value.hooks.PreToolUse as unknown[]) : [];
  for (const entry of list) {
    if (!holdsHook(entry)) continue;
    const every = entry.matcher === undefined || entry.matcher === "" || entry.matcher === "*";
    for (const h of (entry.hooks as unknown[]).filter(isCodexHookHandler)) {
      s.handlers++;
      if (!every) s.weak.push(`the hook is not on every tool (its matcher is ${JSON.stringify(entry.matcher).slice(0, 80)}), so a tool the matcher does not name is never handed to it`);
      if (h.async === true) s.weak.push('the hook is marked "async", so Codex does not wait for its answer before the call runs');
      const words = commandWords(h.command as string);
      const at = words ? words.findIndex(isHookFile) : -1;
      if (words === null || at < 1 || at + 1 >= words.length) {
        s.weak.push("the hook's command line is not one this check can read (it reads plain words and words in single quotes), so it cannot say what the line starts");
        continue;
      }
      const after = words.slice(at + 2);
      if (after.length !== 2 || after[0] !== "--agent" || after[1] !== "codex") s.weak.push("the hook's command line does not end with `--agent codex`, so the hook does not read a call as Codex hands it over and does not answer as Codex reads it");
      s.configs.push(words[at + 1]);
      s.programs.push(...words.slice(0, at + 1));
    }
  }
  return s;
}

// ── Codex's own config.toml, read for two things. ───────────────────────────────────────────────────────────────

/** A key of a TOML table header or of a line, as its parts: bare parts and quoted parts. null when it cannot be read. */
function tomlKey(text: string): string[] | null {
  const parts: string[] = [];
  let rest = text.trim();
  for (;;) {
    const bare = /^[A-Za-z0-9_-]+/.exec(rest), basic = /^"((?:[^"\\]|\\.)*)"/.exec(rest), literal = /^'([^']*)'/.exec(rest);
    if (bare) parts.push(bare[0]), (rest = rest.slice(bare[0].length));
    else if (basic) {
      try {
        parts.push(JSON.parse(`"${basic[1]}"`) as string);
      } catch {
        return null;
      }
      rest = rest.slice(basic[0].length);
    } else if (literal) parts.push(literal[1]), (rest = rest.slice(literal[0].length));
    else return null;
    rest = rest.trimStart();
    if (rest === "") return parts;
    if (!rest.startsWith(".")) return null;
    rest = rest.slice(1).trimStart();
  }
}
/** The lines `key = value` of a config.toml, each with the table it stands in: the key's parts from the top, and
 *  the value as text (a string without its quotes, anything else as written, without a comment). A NARROW READING:
 *  one line for one key, as Codex writes its own config. It does not read an inline table, a value over several
 *  lines or a list of tables; what it cannot read it leaves out. */
export function tomlLines(text: string): { key: string[]; value: string; string: boolean }[] {
  const out: { key: string[]; value: string; string: boolean }[] = [];
  let table: string[] | null = [];
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (l === "" || l.startsWith("#")) continue;
    if (l.startsWith("[")) {
      const header = /^\[([^[\]]+)\]\s*(#.*)?$/.exec(l);
      table = header ? tomlKey(header[1]) : null; // a list of tables ([[x]]) and a header that does not read: what follows is left out
      continue;
    }
    if (table === null) continue;
    const eq = /^((?:"(?:[^"\\]|\\.)*"|'[^']*'|[^="'])+?)\s*=\s*(.*)$/.exec(l);
    const key = eq ? tomlKey(eq[1]) : null;
    if (!eq || key === null) continue;
    const v = /^"((?:[^"\\]|\\.)*)"\s*(#.*)?$/.exec(eq[2]) ?? /^'([^']*)'\s*(#.*)?$/.exec(eq[2]);
    out.push({ key: [...table, ...key], value: v ? v[1] : eq[2].replace(/\s*#.*$/, "").trim(), string: v !== null });
  }
  return out;
}
/** What a config.toml says of the trust of one of `folders` (the project's folder, and the top of its git
 *  repository when that is another folder: Codex 0.177.4 read the project's hook with either listed). "untrusted"
 *  wins: an entry that says so for either folder is what is given back. null: it lists neither. */
export function codexProjectTrust(configToml: string, folders: string[]): "trusted" | "untrusted" | null {
  const said = tomlLines(configToml).filter((l) => l.key.length === 3 && l.key[0] === "projects" && l.key[2] === "trust_level" && l.string && folders.includes(l.key[1])).map((l) => l.value);
  return said.includes("untrusted") ? "untrusted" : said.includes("trusted") ? "trusted" : null;
}
/** Whether a config.toml switches hooks off: `hooks = false` under `[features]`, or its older name `codex_hooks`. */
export const codexHooksOff = (configToml: string): boolean => tomlLines(configToml).some((l) => l.key.length === 2 && l.key[0] === "features" && (l.key[1] === "hooks" || l.key[1] === "codex_hooks") && !l.string && l.value === "false");

// ── READY, and what is missing. ─────────────────────────────────────────────────────────────────────────────────

/** What was read of a project set up for Codex, for the verdict. */
export interface CodexFound {
  /** As in src/setup.ts, `Found`: "absent", why it cannot be used, or null. */
  map: string | null;
  config: string | null;
  /** Why the project's hooks.json cannot be used: "absent", a few words, or null when it is a JSON object. */
  hooksFile: string | null;
  setUp: CodexSetUp;
  /** Whether a config a handler names is this project's. */
  ours: (path: string) => boolean;
  /** The programs and files the hook's line names that are not there today, or are not named from the root. */
  gone: string[];
  /** The config files that switch hooks off, as they are printed. */
  off: string[];
  /** What Codex's own config says of this project; "unread" when that file is there and could not be read. */
  trust: "trusted" | "untrusted" | "not listed" | "unread";
  /** That config file, as it is printed (with "~" for the home folder). */
  trustFile: string;
}

/** READY in the files only when everything a file shows is in place: the map reads, the config loads, the hook is
 *  on every tool call in the project's hooks.json and loads THIS config, what its line starts is there, no config
 *  that was read switches hooks off, and Codex's own config lists the project as trusted. It is never a statement
 *  about the step that trusts the hook: CODEX_READY_LINE says so. */
export function codexVerdict(f: CodexFound): Verdict {
  const s = f.setUp, loads = s.configs.length > 0 && s.configs.every(f.ours);
  const parts = [
    { name: `the map (${MAP_FILE})`, there: f.map === null, missing: f.map === "absent" ? `the map (${MAP_FILE})` : `a map that reads (${MAP_FILE}: ${f.map})` },
    { name: `the hook's config (${CONFIG_FILE})`, there: f.config === null, missing: f.config === "absent" ? `the hook's config (${CONFIG_FILE})` : `a config the hook loads (${CONFIG_FILE}: ${f.config})` },
    { name: `the hook on tool calls (PreToolUse) in ${CODEX_HOOKS_FILE}`, there: f.hooksFile === null && s.handlers > 0, missing: f.hooksFile !== null && f.hooksFile !== "absent" ? `a ${CODEX_HOOKS_FILE} that reads (${f.hooksFile})` : `the hook on tool calls (PreToolUse) in ${CODEX_HOOKS_FILE}` },
    { name: "the hook loads this project's config", there: loads, missing: s.configs.length ? "a hook that loads this project's config (the one in hooks.json loads another file)" : "a hook that loads this project's config" },
    { name: "what the hook's line starts is there (a hook that cannot start lets every call through)", there: s.programs.length > 0 && f.gone.length === 0, missing: f.gone.length ? `what the hook's line starts: ${f.gone.join(", ")} ${f.gone.length === 1 ? "is" : "are"} not there, or not named from the root; a hook that cannot start lets every call through` : "a hook whose line starts a program that is there" },
    { name: "no config that was read switches hooks off", there: f.off.length === 0, missing: `hooks switched on: ${f.off.join(" and ")} set${f.off.length === 1 ? "s" : ""} \`hooks = false\` under [features], and Codex then runs no hook` },
    {
      name: `Codex's own config lists this project as trusted (${f.trustFile})`,
      there: f.trust === "trusted",
      missing: f.trust === "untrusted" ? `a project Codex trusts: ${f.trustFile} lists this project as untrusted, and Codex then does not read ${CODEX_HOOKS_FILE}` : f.trust === "unread" ? `a config of Codex's that can be read (${f.trustFile}), to see whether it lists this project as trusted` : `this project in Codex's list of trusted projects (${f.trustFile}): without it Codex does not read ${CODEX_HOOKS_FILE}. A person does that in Codex: start Codex in the project's folder and answer that you trust it (in a run with no questions, Codex's own flag is \`--trust\`)`,
    },
  ];
  const missing = parts.filter((p) => !p.there).map((p) => p.missing);
  const other = missing.length ? [] : s.weak;
  return { ready: missing.length === 0 && other.length === 0, parts: parts.map(({ name, there }) => ({ name, there })), missing, other };
}

/** The last line: CODEX_READY_LINE, or NOT READY with what is missing and the one command to run. */
export function codexLastLine(f: CodexFound, v: Verdict, commands: { setup: string; mapCheck: string }): string {
  if (v.ready) return CODEX_READY_LINE;
  if (f.map !== null && f.map !== "absent") return `NOT READY: the map does not read (${f.map}). A person mends the map, with the owner of the code. To see what is wrong: ${commands.mapCheck}`;
  if (f.config !== null && f.config !== "absent") return `NOT READY: the hook's config does not load (${f.config}). Mend it, or move it away to have a new one written. Then run: ${commands.setup}`;
  if (f.hooksFile !== null && f.hooksFile !== "absent") return `NOT READY: ${CODEX_HOOKS_FILE} does not read (${f.hooksFile}). Mend it, or move it away to have a new one written. Then run: ${commands.setup}`;
  // What setting up again cannot put in place is a person's step in Codex, or a config of their own.
  const onlyAPerson = v.missing.length > 0 && v.missing.every((m) => /Codex's list of trusted projects|a project Codex trusts|hooks switched on|a config of Codex's/.test(m));
  if (v.missing.length) return `NOT READY: missing: ${v.missing.join("; ")}. ${onlyAPerson ? "Setting up again does not mend this. When it is done, check again:" : "To put in place what this command writes:"} ${commands.setup}${onlyAPerson ? " --check" : ""}`;
  return `NOT READY: ${v.other.length} problem${v.other.length === 1 ? "" : "s"} in ${CODEX_HOOKS_FILE}. The first: ${v.other[0]}. To write the hook's line again: ${commands.setup}`;
}

// ── The message for the client. ─────────────────────────────────────────────────────────────────────────────────

/** What the free part says in place of every sentence about a record, for Codex: the one wall, and the one check a
 *  client can ask to see. It says READY as a word the check's last line starts with, never as a thing that happened. */
export const codexWallsLines = (closed: boolean): string[] => [
  closed ? "What holds that answer on my machine:" : "What holds the map on my machine:",
  "One wall: the hook above, in this project's own settings for Codex. With Codex there is no second wall behind it.",
  "",
  "How you can see it for yourself:",
  `One command reads ${closed ? "that answer" : "the map"} and the hook's settings back. Its last line starts with READY, or with NOT READY and what is missing. Ask me and I will run it in front of you. It reads the files as they stand at that moment; it does not start Codex, and it cannot see whether I have trusted the hook inside Codex.`,
];

/** The message the developer sends the client when the AI tool is Codex: their own statement, in their name. It
 *  names the tool, holds the three answers word for word, every limit line of every message (MESSAGE_LIMITS) and
 *  then the limits that come with Codex (CODEX_MESSAGE_LIMITS). `key`, `makesRecords`: as in `clientMessage`
 *  (src/setup.ts); the lines about a signed record are that function's, word for word, and a test holds the two
 *  together. It says nothing of a stopped prompt: with Codex none is stopped. */
export function codexClientMessage(map: ProjectMap, at: Date, key: SigningKey | null, makesRecords: boolean): string {
  const closed = closedEverywhere(map);
  const record = !makesRecords ? codexWallsLines(closed) : [
    "How you can check a record yourself, offline:",
    "When I send you a signed record, you do not have to take my word for it. Open the page verify.html in a browser with the network switched off, and choose the record. The page says whether the record is as it was signed, and what each of its counts does not show. The page is one file; I send it with the record.",
    ...(key
      ? ["For a record that is mine, that page shows this line:", `  ${SIGNED_BY} ${key.fingerprint}`, "That is the fingerprint of the key that signs my records. The public half of that key, which is not a secret:", `  ${key.publicKey}`]
      : ["I keep no signed log yet, so there is no signing key to show you."]),
  ];
  const limits = ["The limits:", ...MESSAGE_LIMITS.map((l) => `  - ${l}`), "", "The limits that come with Codex:", ...CODEX_MESSAGE_LIMITS.map((l) => `  - ${l}`)];
  if (closed) {
    return [
      ANSWER_WORDS.no,
      "",
      "Hello,",
      "",
      "That is the answer I have set for your whole project: every folder, with no exception.",
      "",
      "The AI tool I use is Codex. What holds the answer is Gatecheck, as a hook: a small program that Codex starts before each thing the AI does. With this answer it is set to refuse everything the AI tries to read or change in the project's folder. It does not stop what I write to the AI from going to the AI model: with Codex the hook sees only what the AI then tries to do.",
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
    "The AI tool I use on this project is Codex. In front of it I run Gatecheck, as a hook: a small program that Codex starts before each thing the AI does. It looks at a map of the project's folders and refuses what the map does not allow. With Codex the hook has run only in its makers' own test sessions; the limits below say what got through there.",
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
