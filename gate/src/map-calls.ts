// Which paths does one tool call touch, does it read or change them, and does the map (src/map.ts) let it through?
//
// The map decides about a path it is given. This file finds the paths: for a file tool, the path it names; for a
// search, the folder searched and everything under it; for a shell command, every file its programs name. Then it
// asks the map about each one, and the first closed part decides.
//
// THE RULE IS: WHEN IN DOUBT, REFUSE. A call whose files cannot be known is refused with the code `not_known`, and
// the reason says in plain words what a person can do. So this file refuses more than it must. A refusal that was not
// needed costs a second try; a pass that was wrong shows a client's file to a model.
//
// HOW EACH KIND OF CALL IS READ
//   File tools (Read, Edit, Write, MultiEdit, NotebookEdit, NotebookRead): the one path. Edit, Write, MultiEdit and
//     NotebookEdit change; the two others read.
//   Searches (Glob, Grep, LS): the folder searched AND all under it. A search of a folder that holds a closed one is
//     refused, and the reason names the folders that can be searched instead. A Glob whose pattern begins with
//     plain folder names ("web/**/*.ts") is read as a search of that folder. Nothing else narrows a search: not a
//     Grep's `glob`, not its `type`.
//   Secret files (the map's `secrets`, src/map.ts). A path with a name on that list is closed, whatever the
//     folder's answer. A SEARCH is asked one thing more, and for that the disk is read: when a file or a folder
//     with such a name stands in or under the folder searched today, the search is refused, because it would read
//     it. Links are not followed in that look, and a folder too large to look through is refused as not known.
//     Glob and LS are not asked that: they answer with names and never with what a file holds, and the name of a
//     secret file is no secret (the map itself lists them). So a listing can show that a file called .env is
//     there. Every search in a shell is asked, a listing too (`ls -R`, `find`): which of those print only names is
//     not something this file works out.
//   Links. Each path is asked about TWICE or more: under the name it was written with, and under what that name
//     leads to on disk (the real path; for a file that is not there yet, the real path of the deepest folder that
//     is, and for a link that leads nowhere yet, the place it would lead to). Every one of them must be open.
//   Outside the project. A READ of a path outside the project is let through by the map: an agent reads its own
//     temporary files, the packages it installed and the system's headers, and the map is about one project. A read
//     that starts outside and leads in through a link is asked about like any path inside. A search of a folder
//     ABOVE the project is a search of the whole project. A CHANGE outside the project is refused.
//   The repository's own store (.git). It holds every folder's files, old and new. A read in it is treated as a
//     search of the folder it belongs to; a change in it is refused (git's configuration and hooks name programs).
//   A shell command (Bash). Let through only when ALL of this holds: every program in it is on the read-only list
//     (src/read-only.ts); no word of it is one the shell fills in (a variable, a substitution, a pattern, braces);
//     every file it names is open; it searches no folder with a closed part under it; and it follows no links while
//     it searches (`grep -R`, `rg -L`, `find -L`). git is let through for status, log, diff, show, blame, ls-files
//     and rev-parse; where one of those can print files or their names, it must be limited to open paths written
//     after ` -- `, or the whole repository must be open. A secret file that git does not track closes no part of it
//     for a command that prints names, or today's changes (`git status`, a plain `git diff`): git's own list of its
//     files is read for that (`gitWholeStop`). `rev:path` is read as that path. Anything else is refused
//     as `not_known`, with ONE way out: the hook's config can list exact command lines the developer allows
//     (`commands`). A listed command is let through unread, and a program it starts can read any folder.
//   Tools that start an agent (Task, Agent): let through. The calls that agent makes come to the hook themselves.
//     One that asks for a work tree of its own is refused: a work tree is a second copy of every folder.
//   WebFetch, WebSearch and Claude Code's own list and question tools (PASSES): they name no file. Let through.
//   Every other tool, an MCP tool included: refused, unless the hook's config lists it by name (`tools`).
//
// WHAT THIS FILE DOES NOT DO. It reads text and asks the disk where a name leads. It does not start a shell, it does
// not expand a pattern, and it does not see what a program does once it runs. MAP_DOES_NOT_STOP below is the list of
// what gets past it; a test holds each line that can be run (test/map-calls.test.ts), and the page for the example
// carries the list word for word. It was written for Claude Code's tools. For Codex, Cursor, Gemini CLI, Qwen Code
// and OpenCode the shell and the file writes are read the same way (src/agents.ts turns them into "Bash", "Write"
// and "Edit"), and each of their other tools is refused under a map unless it is listed; the own reads and searches
// of Gemini CLI and Qwen Code are read as Claude Code's (`read_file` as "Read", `list_directory`, `glob` and
// `grep_search` as "LS", "Glob" and "Grep"; Qwen Code's `zoom_image` as "Read"), and OpenCode's too (`read` as
// "Read", `glob` and `grep` as "Glob" and "Grep"). For Codex, Gemini CLI, Qwen Code and OpenCode that was run once
// each, with a stand-in for the model (CODEX_LIVE, GEMINI_LIVE, QWEN_LIVE and OPENCODE_LIVE in src/agents.ts: what was
// stopped, and what got through); for Cursor none of it was run against the tool.
// Windows paths were never run.
// Node's own modules only: the hook is a new process for every call and this is on its path.
import { createHash } from "node:crypto";
import { accessSync, constants, existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import { ANSWER_WORDS, DEPENDENCIES, MAP_CODE_WORDS, MAP_FILE, answerFor, mapFingerprint, mapProblem, mapStop, mapStopUnder, secretOf, secretSpelled, secretsRuledOut, writtenTwice, type Act, type MapCode, type MapStop, type ProjectMap } from "./map.ts";
import { CLOSERS, OPENERS, notReadOnly } from "./read-only.ts";
import { approvalStop } from "./repository.ts";
import { shellParts, shellWords, type ShellPart } from "./shell.ts";
import { EVERYDAY_NOT_NOW, everydayChangeStop, everydayHolds, everydayStop, everydayToolStop, gitWholeStop, isLevel, LEVELS, type EverydayContext, type Level } from "./everyday.ts";

/** What gets past the map. Said on every page that describes it, word for word. */
export const MAP_DOES_NOT_STOP = [
  "A file the developer names with @ in a prompt, a selection sent from an editor, and a pasted image's path: Claude Code reads those itself and no tool call is made. The second wall is for them: the deny rules that scripts/project-settings.ts writes into Claude Code's own settings.",
  "A command on the developer's own list of allowed commands. It is let through unread, and a program it starts can read and change any folder.",
  "A copy of a closed folder that stands somewhere else: a build's output, a backup, a second work tree, a package that bundles it. The map knows folders by their place.",
  "A hard link: a second name for the same file. It cannot be told from a file by its path.",
  "A link inside an open folder that leads into a closed one, when a search follows it. Named by its own path it is refused; reached by a search program that follows links it is not seen. `gate/scripts/map.ts check` lists such links.",
  "An old commit. git's history is read with today's map: a file that stood in an open folder in an old commit is shown, even if it stands in a closed one now. A file's id in git, learnt some other way, is shown too.",
  "What a listed program does because of its surroundings: an alias or a function of the developer's shell, a variable that was already set, git's own configuration.",
  "A file that changes between the check and the run: the check reads the disk a moment before the tool does.",
  "A read outside the project. The map is about one project: a file somewhere else on the machine is not its business, a key or a token included.",
  "A session that does not load the hook: one started in another folder, another coding agent, or the hook taken out of the settings by a person.",
  "What the model already holds. A folder closed today was open yesterday: what was read then is not taken back.",
] as const;

/** What was run against the real Claude Code, with a stand-in for the model on 127.0.0.1 (scripts/live-folders.sh).
 *  Every sentence here is about those sessions and nothing else. Never say it without "in the sessions we tested". */
export const MAP_LIVE_CHECK = {
  on: "15 December 2026",
  claudeCode: "2.1.346",
  both: "In the sessions we tested with both walls (the hook, and the rules in the project's settings), the marker in the closed folder reached the model's address in 0 requests, and the file in the open folder was read and changed.",
  hookAlone: "With the hook alone, a file of the closed folder that the prompt named with @ reached the model's address.",
  settingsAlone: "With the settings alone, three shell commands brought the closed file to the model's address: a search from the top of the project, git show of the last commit, and a Python one-liner.",
  sessions: "Those sessions: Claude Code 2.1.346 in print mode, one machine, 15 December 2026, with a stand-in for the model that asked for thirteen tool calls we wrote and one prompt that named the closed file with @; one run of each set-up, in each direction of a map.",
  notTested: "Not tested: an interactive session, the editor extension, a real model (which chooses its own calls), the sandbox for shell commands, any other version of Claude Code, and any other AI tool.",
} as const;

/** Tools that name no file of the project: let through by the map. `Task` and `Agent` start another agent, whose own
 *  calls come to the hook. The rest are Claude Code's own lists, questions and waits. */
export const PASSES = new Set(["Task", "Agent", "WebFetch", "WebSearch", "TodoWrite", "TodoRead", "TaskCreate", "TaskGet", "TaskList", "TaskUpdate", "TaskOutput", "TaskStop", "BashOutput", "KillShell", "KillBash", "AskUserQuestion", "ExitPlanMode", "EnterPlanMode", "ToolSearch"]);
/** The file tools: the argument that holds the path, and what the tool does with it. */
export const FILE_TOOLS: Record<string, { field: string; act: Act }> = {
  Read: { field: "file_path", act: "read" },
  Edit: { field: "file_path", act: "change" },
  MultiEdit: { field: "file_path", act: "change" },
  Write: { field: "file_path", act: "change" },
  NotebookEdit: { field: "notebook_path", act: "change" },
  NotebookRead: { field: "notebook_path", act: "read" },
};
/** The searches: each reads the folder in `path` (the agent's own folder when there is none) and all under it. */
export const SEARCH_TOOLS = new Set(["Glob", "Grep", "LS"]);

/** The hook config's `map` member, read. `file`: the map, from the config's own folder when not from the root.
 *  `commands`: exact command lines the developer allows. `tools`: tools the developer allows by name. `level`: how
 *  a shell command is read (src/everyday.ts): "strict" when the member is not there. */
export interface MapSetting {
  file: string;
  commands: string[];
  tools: string[];
  level: Level;
  /** Whether programs may run where the third wall stands (src/system-wall.ts). Only when the config says true. */
  programs?: true;
}
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const line = (v: string, max: number) => v.replace(/\s+/g, " ").trim().slice(0, max);

/** The `map` member of a hook config: the path of the map as text, or `{ "file", "commands"?, "tools"? }`. Returns
 *  what is wrong with it, in a few words, when it cannot be read: a setting that cannot be read closes everything. */
export function readMapSetting(v: unknown): MapSetting | { problem: string } {
  if (typeof v === "string") return v.trim() === "" ? { problem: 'the config\'s "map" is empty' } : { file: v, commands: [], tools: [], level: "strict" };
  if (!isObject(v)) return { problem: 'the config\'s "map" is neither the path of the map nor an object with "file"' };
  for (const key of Object.keys(v)) if (!["file", "commands", "tools", "level", "programs"].includes(key) && !key.startsWith("_")) return { problem: `the config's "map" has a member this version does not know: ${line(key, 40)}` };
  if (typeof v.file !== "string" || v.file.trim() === "") return { problem: 'the config\'s "map" names no "file"' };
  const list = (name: "commands" | "tools", ok: (s: string) => boolean, how: string): string[] | { problem: string } => {
    const l = v[name];
    if (l === undefined) return [];
    if (!Array.isArray(l) || l.length > 200 || !l.every((s): s is string => typeof s === "string" && ok(s))) return { problem: `the config's "map" has "${name}" that is not a list of ${how}` };
    return l;
  };
  const commands = list("commands", (s) => s.trim() === s && s !== "" && s.length <= 500 && !/[\r\n]/.test(s), "command lines (one line each, no space at an end, at most 500 characters)");
  if (!Array.isArray(commands)) return commands;
  const tools = list("tools", (s) => /^[A-Za-z0-9_.:-]{1,200}$/.test(s), "tool names");
  if (!Array.isArray(tools)) return tools;
  if (v.level !== undefined && !isLevel(v.level)) return { problem: `the config's "map" has a "level" that is none of ${LEVELS.map((l) => `"${l}"`).join(" and ")}` };
  if (v.programs !== undefined && typeof v.programs !== "boolean") return { problem: `the config's "map" has "programs" that is neither true nor false` };
  return { file: v.file, commands, tools, level: isLevel(v.level) ? v.level : "strict", ...(v.programs === true ? { programs: true as const } : {}) };
}

/** The map as the hook holds it for one call. */
export interface LoadedMap {
  /** The project's top folder: the folder the map file stands in. */
  top: string;
  /** The map file's content as read, or `undefined` when it could not be read. */
  value: unknown;
  /** Why it could not be read, in a few words; null when it was read (it may still not be valid: `mapProblem`). */
  problem: string | null;
  /** The map's own fingerprint (`mapFingerprint`), or null when there is no content to take one of. */
  fingerprint: string | null;
  commands: string[];
  tools: string[];
  /** How a shell command is read (src/everyday.ts). The everyday level holds only while the map closes no folder. */
  level: Level;
  /** Programs may run where the third wall stands (src/system-wall.ts). Not when it is absent. */
  programs?: boolean;
}

/** Reads the map a hook config names. `configAt` is the config file: a path of the map that does not start at the
 *  root is taken from the config's folder. The map must be the file `gatecheck-map.json`: that is the name an agent
 *  may never change (src/map.ts, ALWAYS_KEPT), so a map under another name could be rewritten by the agent it holds.
 *  Nothing is thrown: what cannot be read is said in `problem`, and closes everything. */
export function loadMap(setting: unknown, configAt: string): LoadedMap {
  const s = readMapSetting(setting);
  const none = (problem: string, top = dirname(resolve(configAt))): LoadedMap => ({ top, value: undefined, problem, fingerprint: null, commands: [], tools: [], level: "strict" });
  if ("problem" in s) return none(s.problem);
  const at = isAbsolute(s.file) ? s.file : resolve(dirname(resolve(configAt)), s.file);
  const top = dirname(at);
  if (basename(at) !== MAP_FILE) return none(`the config's "map" names a file that is not called ${MAP_FILE}`, top);
  let text: string;
  try {
    if (statSync(at).size > 1_048_576) return none("the map file is larger than 1 MiB", top);
    text = readFileSync(at, "utf8");
  } catch (e) {
    return none((e as NodeJS.ErrnoException).code === "ENOENT" ? "the map file is not there" : "the map file could not be opened", top);
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return none("the map file is not valid JSON", top); // never the parser's own words: they quote the file
  }
  const twice = writtenTwice(text);
  if (twice !== null) return none(`in the map file ${twice}`, top);
  return { top, value, problem: null, fingerprint: isObject(value) ? mapFingerprint(value) : null, commands: s.commands, tools: s.tools, level: s.level, ...(s.programs ? { programs: true } : {}) };
}

/** What the map file a config names holds, for the rules' fingerprint (src/rules.ts, `canonicalRules`): the content
 *  as read, `null` when the config names a map that cannot be read, `undefined` when the config names no map. */
export const mapContentOf = (config: unknown, configAt: string): unknown => (isObject(config) && "map" in config ? (loadMap(config.map, configAt).value ?? null) : undefined);

/** What a call is decided with: the map as loaded, the folder the agent works in, and the moment. */
export interface MapContext {
  map: LoadedMap;
  /** The folder the agent works in: a path of a call that does not start at the root is taken from it. */
  cwd: string;
  at: Date;
  /** Files and folders outside the map's own list that an agent never changes: the hook's config, its state folder
   *  and its key. From the root. */
  kept?: readonly string[];
  /** The developer's home folder, for a path that starts with "~". Default: this machine's. */
  home?: string;
  /** Qwen Code's own folder (`qwenBase`), given only when the hook stands in front of Qwen Code: its notes about THIS
   *  project may then be saved (`isQwenNote`). Absent for every other agent, and then nothing outside is changed. */
  qwen?: string;
  /** Names of files the agent reads as its own instructions and fills in by itself, with no tool call, with every
   *  file they name with @ (`QWEN_INSTRUCTIONS`). While the map closes a part to reading, an agent changes no file of
   *  these names, wherever it stands: a line it wrote there would bring a closed file to the model in a later session. */
  instructions?: readonly string[];
  /** Given in front of Claude Code only: the deny rules in the project's own settings today (`denyRulesAt`). Asked for
   *  its search tool at the everyday level: see `mapCall`. */
  denied?: () => readonly string[];
  /** Given in front of Claude Code only, when the config says "programs": why the third wall does not stand at this
   *  moment, or null when it stands (src/system-wall.ts, `wallGap`). Asked only for a command that would otherwise be
   *  refused because what it touches cannot be known. */
  wall?: (command: string) => string | null;
}
/** The deny rules in the project's two settings files of Claude Code, as they stand on the disk now. A file that is not
 *  there or cannot be read holds none. */
export function denyRulesAt(top: string): string[] {
  return ["settings.json", "settings.local.json"].flatMap((name) => {
    try {
      const at = `${top}/.claude/${name}`;
      const deny = statSync(at).size > 1_048_576 ? null : (JSON.parse(readFileSync(at, "utf8")) as { permissions?: { deny?: unknown } }).permissions?.deny;
      return Array.isArray(deny) ? deny.filter((r): r is string => typeof r === "string") : [];
    } catch {
      return [];
    }
  });
}
/** Qwen Code's two, as its package 0.30.3 names them. */
export const QWEN_INSTRUCTIONS = ["QWEN.md", "AGENTS.md"] as const;
/** Whether the map closes any folder, or the rest of the project, to reading at `at`. Secret files closed by name are
 *  not counted: src/setup-qwen.ts says so. */
export const closesReading = (map: ProjectMap, at: Date): boolean => ["", ...map.folders.map((f) => f.path)].some((p) => mapStop(map, p, "read", at)?.code.startsWith("folder_"));

// ── Qwen Code's own notes about a project. ──────────────────────────────────────────────────────────────────────
// Qwen Code keeps a memory: after an answer it asks the model what is worth keeping, and the model saves each note
// with `write_file` or `edit`, one Markdown file a note, outside the project. Read in its package 0.30.3 and seen in
// sessions with a stand-in for the model (20 December 2026):
//   <its folder>/projects/<the project's path, spelled for a file name, and a hash of it>/memory/<kind>/<name>.md
// with <kind> one of user, feedback, project, reference. A note is text that is put before the model in later sessions
// of the same project; an "@path" in it was not read as a file. NOT let through, so still refused as a change outside
// the project: the notes about the person (<its folder>/memories/), because every other project loads them, and a note
// taken from one client's code would reach another's sessions; the index MEMORY.md, which Qwen Code writes itself with
// no tool call; the list of notes to delete (.dream-operations.json); settings, hook approvals, trusted folders,
// skills, agents, commands and everything else in that folder; and every shell command.
const QWEN_NOTE = /^(?:user|feedback|project|reference)\/[A-Za-z0-9][A-Za-z0-9_-]{0,119}\.md$/;
/** Names that tools read as instructions or as an index, whatever the folder. */
const NOT_A_NOTE = new Set(["memory", "qwen", "agents", "claude", "gemini", "skill", "context"]);
/** Qwen Code's own folder: $QWEN_HOME, or .qwen in the home folder. null when $QWEN_HOME is not a path from the root
 *  (or from the home folder): then no note is let through. */
export function qwenBase(set: string | undefined, home: string): string | null {
  if (set === undefined || set === "") return resolve(home, ".qwen");
  const at = set === "~" || set.startsWith("~/") ? `${home}${set.slice(1)}` : set;
  return isAbsolute(at) ? resolve(at) : null;
}
/** The folder Qwen Code 0.30.3 keeps its notes about `project` in: the path with every character but letters and
 *  digits as "-", cut at 120, then the first 16 characters of its SHA-256. */
export const qwenNotesFolder = (base: string, project: string): string => `${base === "/" ? "" : base}/projects/${project.replace(/[^a-zA-Z0-9]/g, "-").slice(0, 120) || "root"}-${createHash("sha256").update(project).digest("hex").slice(0, 16)}/memory`;
/** Whether a "Write" or an "Edit" of `path` saves one of Qwen Code's notes about this project, and nothing else. The
 *  path must be written out in full, with no "..", no "~" and no doubled "/"; no folder below Qwen Code's own may be
 *  a link, so that it leads where it says; and a file that is there must be a plain file with no second name. */
function isQwenNote(path: unknown, base: string, top: string, realTop: string): boolean {
  if (typeof path !== "string" || !isAbsolute(path) || path !== resolve(path)) return false;
  for (const project of new Set([resolve(top), realTop])) {
    const folder = qwenNotesFolder(base, project), name = within(folder, path);
    if (name === null || !QWEN_NOTE.test(name) || NOT_A_NOTE.has(basename(name, ".md").toLowerCase())) continue;
    const realBase = realOf(base), real = realOf(path);
    if (realBase === null || real === null || real !== `${qwenNotesFolder(realBase, project)}/${name}`) return false;
    if (within(realTop, real) !== null || within(real, realTop) !== null) return false;
    const there = lstatSync(path, { throwIfNoEntry: false });
    return there === undefined || (there.isFile() && there.nlink === 1);
  }
  return false;
}
/** What the map says of one call. `read` and `change` name the parts of the map the call touches, when the map lets
 *  it through: 0 is `rest`, and n is entry n of the map's `folders`, counted from 1. Numbers and never a path. */
export interface MapVerdict {
  stop: MapStop | null;
  read: number[];
  change: number[];
  /** With a stop that one part of the map gave: that part, numbered the same way. */
  entry?: number;
}

/** One path a call touches. `path` is from the root and is NOT tidied: "a/link/../b" is kept as written, because a
 *  shell and the disk read ".." after a link in two ways, and both are asked about. */
interface Touch {
  path: string;
  act: Act;
  /** The path and all under it: a search. */
  under: boolean;
  /** A search that answers with names and never with what a file holds (Glob, LS). */
  names?: boolean;
  /** A git command that reads the whole repository: its words, and the folders it could stand in. */
  git?: { words: string[]; bases: readonly string[] };
}

const notKnown = (why: string): MapStop => ({ code: "not_known", why });
const unreadable = (problem: string): MapStop => ({ code: "map_unreadable", why: `the map (${MAP_FILE}) cannot be read (${problem}), and a map that cannot be read closes every folder. A person mends the map; an agent never changes it.` });
const isStop = (v: unknown): v is MapStop => isObject(v) && typeof v.code === "string" && typeof v.why === "string";

/** Where a name leads on disk, or null when that cannot be known (a ring of links, a folder that may not be
 *  entered). For a path that is not there yet: where its deepest folder that is there leads, with the rest put back.
 *  A link that leads nowhere yet is followed to the place it names: a write through it would make a file there. */
export function realOf(path: string, depth = 0): string | null {
  if (depth > 40) return null;
  try {
    return realpathSync.native(path);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTDIR") return null;
  }
  try {
    if (lstatSync(path).isSymbolicLink()) {
      const to = readlinkSync(path);
      return realOf(isAbsolute(to) ? to : `${dirname(path)}/${to}`, depth + 1);
    }
  } catch {
    /* not there: go up */
  }
  // The last name is taken off by hand, not with dirname(): "a/link/.." must stay three names, read from the left.
  const cut = path.replace(/\/+$/, "").lastIndexOf("/");
  if (cut < 0) return null;
  const last = path.replace(/\/+$/, "").slice(cut + 1), parent = path.slice(0, cut) || "/";
  if (parent === path) return null;
  const up = realOf(parent, depth + 1);
  if (up === null) return null;
  return last === "" || last === "." ? up : last === ".." ? dirname(up) : `${up === "/" ? "" : up}/${last}`;
}

/** `path` (from the root, tidy) as a path of the map under `top`: "" for the top itself, null when it is not in it. */
const within = (top: string, path: string): string | null => (path === top ? "" : path.startsWith(top === "/" ? "/" : `${top}/`) ? path.slice(top === "/" ? 1 : top.length + 1) : null);

/** Every way one touched path stands to the project: the paths of the map it is (by its name, and by where it leads
 *  on disk), whether any of those ways is outside the project, and whether the path holds the whole project. null:
 *  it cannot be known where it leads. */
function places(path: string, top: string, realTop: string): { inside: string[]; outside: boolean; holdsAll: boolean } | null {
  const name = resolve(path); // the name as a shell reads it: ".." taken off by the letters
  const reals = [realOf(path), realOf(name)]; // and as the disk reads it, for the path as written and for the tidy one
  if (reals.some((r) => r === null)) return null;
  const inside = new Set<string>();
  let outside = false, holdsAll = false;
  // The name. It is in the project when it is under the top as given, under the top's real path, or under any
  // folder above it whose real path is the top's (/tmp and /private/tmp are one folder on some systems).
  let named = within(top, name) ?? within(realTop, name);
  for (let up = dirname(name), tail = basename(name); named === null && up !== dirname(up); tail = `${basename(up)}/${tail}`, up = dirname(up)) if (realOf(up) === realTop) named = tail;
  if (named !== null) inside.add(named);
  else outside = true;
  for (const real of reals as string[]) {
    const r = within(realTop, real);
    if (r !== null) inside.add(r);
    else outside = true;
    if (within(real, realTop) !== null) holdsAll = true;
  }
  if (within(name, top) !== null || within(name, realTop) !== null) holdsAll = true;
  return { inside: [...inside], outside, holdsAll };
}

const index = (map: ProjectMap, path: string): number => {
  const entry = answerFor(map, path).path;
  return entry === null ? 0 : map.folders.findIndex((f) => f.path === entry) + 1;
};
const fold = (p: string) => p.normalize("NFC").toLowerCase().normalize("NFC");
/** The folder a path's `.git` belongs to, when the path is in a repository's own store: "web" for "web/.git/config",
 *  "" for ".git". null: the path is not in one. */
function storeOf(path: string): string | null {
  const parts = path.split("/"), at = parts.findIndex((p) => fold(p) === ".git");
  return at < 0 ? null : parts.slice(0, at).join("/");
}

/** The folders of the map that can be searched whole today, in one sentence: said beside a search that was refused. */
export function openToSearch(map: ProjectMap, at: Date): string {
  const open = map.folders.filter((f) => mapStopUnder(map, f.path, "read", at) === null).map((f) => `"${line(f.path, 120)}"`);
  const rest = mapStop(map, "", "read", at) === null;
  if (!open.length && !rest) return " The map opens no folder to search today.";
  return ` Search one folder at a time.${open.length ? ` Open to read, with nothing closed inside: ${open.slice(0, 12).join(", ")}${open.length > 12 ? ", and more" : ""}.` : ""}${rest ? " A folder the map does not name is open to read too, unless it holds a closed one." : ""}`;
}

/** At most this many names are looked at under one searched folder, for a name on the map's list of secret files. */
export const MAX_NAMES_LOOKED_AT = 200_000;
/** Whether a file or a folder with a name on the map's list of secret files stands under `folder` today. `folder`:
 *  from the root. `from`: the same folder from the top of the project ("" for the top). Returns the list's own
 *  entry for the first one found, null when there is none, and "too many" when the folder holds more names than
 *  are looked at. A link is not followed: it counts by its own name. A folder that cannot be listed (it is a file,
 *  it is not there, it may not be entered) holds nothing that a search of it could read. A folder that a package
 *  manager fills (DEPENDENCIES in src/map.ts) is not looked into: what stands in it is public.
 *  `leaves`: names the search leaves out by itself, with all that is under them. */
export function secretUnder(map: ProjectMap, folder: string, from: string, most = MAX_NAMES_LOOKED_AT, leaves?: (name: string) => boolean): string | null | "too many" {
  if (!map.secrets?.length) return null;
  let looked = 0;
  const todo: [string, string][] = [[folder, from]];
  while (todo.length) {
    const [at, path] = todo.pop()!;
    let names;
    try {
      names = readdirSync(at, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of names) {
      if (++looked > most) return "too many";
      const inside = path === "" ? e.name : `${path}/${e.name}`;
      const secret = secretOf(map, inside);
      if (secret !== null && leaves?.(e.name)) continue;
      if (secret !== null) return secret;
      if (e.isDirectory() && !DEPENDENCIES.has(e.name)) todo.push([`${at}/${e.name}`, inside]);
    }
  }
  return null;
}
const SECRET_WAY_OUT = "Search a folder that holds no secret file, or name the files to read, one plain word each.";
const GIT_WAY_OUT = "Name folders that hold no secret file after ` -- `, one plain word each (git diff -- src).";

/** Asks the map about every touched path. The first closed part decides. `everyday`: given when the everyday level
 *  holds. Then a change outside the project goes by what a shell command may change there (src/everyday.ts). `ruled`:
 *  the tool leaves out by itself every secret file that Claude Code's rules spell. */
function judge(touches: Touch[], c: MapContext, everyday: EverydayContext | null, ruled = false): MapVerdict {
  const map = c.map.value as ProjectMap, read = new Set<number>(), change = new Set<number>();
  const refuse = (stop: MapStop, entry?: number): MapVerdict => ({ stop, read: [], change: [], ...(entry !== undefined ? { entry } : {}) });
  const realTop = realOf(c.map.top);
  if (realTop === null) return refuse(notKnown("the project's own folder cannot be found on disk, so no path can be placed in it."));
  const kept = (c.kept ?? []).flatMap((k) => [resolve(k), realOf(k)]).filter((k): k is string => k !== null);
  const instructions = c.instructions?.length && closesReading(map, c.at) ? c.instructions.map(fold) : [];
  // One look at the disk for each folder searched, however many paths of the call lead to it.
  const looked = new Map<string, ReturnType<typeof secretUnder>>();
  const secretIn = (asked: string) => {
    if (!looked.has(asked)) looked.set(asked, secretUnder(map, asked === "" ? realTop : `${realTop}/${asked}`, asked, MAX_NAMES_LOOKED_AT, ruled ? (name) => secretSpelled(map, name) : undefined));
    return looked.get(asked)!;
  };
  for (const t of touches) {
    // /proc/self and /dev/fd mean another thing to each program: where they lead for the tool is not where they lead here.
    if (/^\/(?:proc|dev\/fd)(?:\/|$)/.test(resolve(t.path))) return refuse(notKnown("a path under /proc or /dev/fd means another file to each program, so it cannot be known where it leads. Name the file by its own path."));
    const p = places(t.path, c.map.top, realTop);
    if (p === null) return refuse(notKnown("it cannot be known where a path of this call leads (a ring of links, or a folder that cannot be entered)."));
    if (t.act === "change") {
      if (p.outside && p.inside.length === 0 && everyday !== null) {
        const stop = everydayChangeStop(t.path, everyday);
        if (stop !== null) return refuse(stop);
        continue;
      }
      if (p.outside) return refuse({ code: "outside_project", why: "the map covers one project, and an agent changes nothing outside it. If the file belongs to the project, name it by its path inside the project, without a link." });
      const name = resolve(t.path), real = realOf(t.path)!;
      if (kept.some((k) => [name, real].some((x) => within(k, x) !== null))) return refuse({ code: "map_kept", why: "an agent never changes the hook's own rules, its log or its key. A person does that." });
      const own = instructions.length ? [t.path, name, real, ...p.inside].map((x) => basename(x)).find((x) => instructions.includes(fold(x))) : undefined;
      if (own !== undefined) return refuse({ code: "map_kept", why: `while the map closes a folder, an agent does not change ${c.instructions!.join(" or ")}: a file named there with @ goes to the model without a check. A person changes them.` });
    }
    const whole = t.under && p.holdsAll;
    for (const path of whole ? [""] : p.inside) {
      const under = t.under || whole;
      // The repository's own store: a change is refused; a read is a search of the folder the store belongs to.
      const store = storeOf(path);
      if (store !== null && t.act === "change") return refuse({ code: "map_kept", why: "an agent never changes the repository's own store (.git): its configuration and its hooks name programs. A person does that." });
      const asked = store !== null ? store : path, all = under || store !== null;
      const own = mapStop(map, asked, t.act, c.at);
      // A search that is refused is told what can be searched instead, also when its own folder is the closed one.
      if (own !== null) return refuse(store !== null ? { code: own.code, why: `the repository's own store (.git) holds every folder's files, so a read in it counts as a read of the folder it belongs to: ${own.why}` } : all && t.act === "read" ? { code: own.code, why: `${own.why}${openToSearch(map, c.at)}` } : own, index(map, asked));
      if (all) {
        const stop = mapStopUnder(map, asked, t.act, c.at);
        if (stop !== null) {
          const e = fold(asked).replace(/\/$/, "");
          const first = map.folders.find((f) => (e === "" || fold(f.path).startsWith(`${e}/`)) && mapStop(map, f.path, t.act, c.at) !== null);
          return refuse({ code: stop.code, why: `${store !== null ? "the repository's own store (.git) holds every folder's files, and " : ""}${stop.why}${openToSearch(map, c.at)}` }, first ? map.folders.indexOf(first) + 1 : undefined);
        }
        // A secret file under the folder, on the disk today: the search would read it. A listing of names would not.
        // git answers from its own list of files, not from the disk (src/everyday.ts): a secret file it does not track
        // is not in a `git status` or a plain `git diff`, and one it tracks is in the diff after it was deleted.
        const git = t.git === undefined ? null : gitWholeStop({ map, top: resolve(c.map.top), realTop, cwd: c.cwd, home: c.home ?? homedir(), kept }, t.git.words, t.git.bases);
        if (git !== null && git.stop !== null) return refuse(git.stop.code === "secret_file" ? { code: "secret_file", why: `this git command would also print a secret file that git holds, and the map closes those wherever they stand. ${GIT_WAY_OUT}` } : git.stop);
        const secret = t.names || git?.today ? null : secretIn(asked);
        if (secret === "too many") return refuse(notKnown(`the map closes secret files by their names, and this folder holds more than ${MAX_NAMES_LOOKED_AT} names, too many to look through for one before a search. Search a smaller folder, or name the files to read.`));
        if (secret !== null) return refuse({ code: "secret_file", why: `${store !== null ? "the repository's own store (.git) holds every folder's files, and " : ""}this would also read a secret file: one named like "${line(secret, 100)}" stands in or under the folder searched, and the map closes those wherever they stand. ${SECRET_WAY_OUT}` });
      }
      const into = t.act === "read" ? read : change;
      into.add(index(map, asked));
      if (all) {
        const e = fold(asked).replace(/\/$/, "");
        map.folders.forEach((f, i) => void ((e === "" || fold(f.path).startsWith(`${e}/`)) && into.add(i + 1)));
      }
    }
  }
  const sorted = (s: Set<number>) => [...s].sort((a, b) => a - b);
  return { stop: null, read: sorted(read), change: sorted(change) };
}

/** A path of a call, from the root, as written (see `Touch`): one for each folder it could be taken from. A path that
 *  starts with "~" is read both as the home folder and as a folder called "~": a shell fills it in only where it is
 *  not quoted, and the quotes are gone by the time it is read here. null: "~name", another person's home. */
function fromRoot(word: string, bases: readonly string[], home: string): string[] | null {
  if (isAbsolute(word)) return [word];
  const literal = bases.map((b) => `${b}/${word}`);
  if (word === "~" || word.startsWith("~/")) return [`${home}${word.slice(1)}`, ...literal];
  return word.startsWith("~") ? null : literal;
}

const GLOB_CHARS = /[*?[\]{}!()|+@]/;
/** The folder a Glob searches, given its pattern: the plain names the pattern begins with, when there are any and
 *  more follows. "web/**" searches "web"; "*.ts" and "{web,data}/**" search the folder they were started in. */
function globFolder(pattern: unknown): string {
  if (typeof pattern !== "string") return "";
  const parts = pattern.split("/"), plain: string[] = [];
  for (const p of parts) {
    if (GLOB_CHARS.test(p) || p.includes("\\")) break;
    plain.push(p);
  }
  return plain.join("/");
}

// ---------------------------------------------------------------------------------------------------------------
// A shell command.

/** `--name=value` whose value is no file. Only these are skipped: any other value is asked about as a path. */
const NOT_A_FILE = new Set(["--color", "--colour", "--lines", "--bytes", "--max-count", "--context", "--after-context", "--before-context", "--include", "--exclude", "--exclude-dir", "--format", "--pretty", "--sort", "--time-style", "--delimiter", "--fields", "--characters", "--key", "--field-separator", "--max-depth", "--glob", "--iglob", "--type", "--type-not", "--max-columns", "--threads", "--abbrev", "--date", "--since", "--until", "--after", "--before", "--author", "--committer", "--grep", "--skip", "--decorate", "--unified", "--stat", "--diff-filter", "--word-diff", "--porcelain", "--untracked-files", "--ignored", "--indicator-style", "--quoting-style", "--block-size", "--width", "--tabsize", "--output-delimiter", "--total"]);
/** An option that takes its value in the next word, where every kind of the program we know takes one, and the
 *  value is no file. Skipped with its value. Anything not here is not skipped: its value is asked about as a path. */
const VALUED: Record<string, Set<string>> = {
  head: new Set(["-n", "-c", "--lines", "--bytes"]),
  tail: new Set(["-n", "-c", "--lines", "--bytes"]),
  cut: new Set(["-d", "-f", "-b", "-c", "--delimiter", "--fields", "--bytes", "--characters"]),
  sort: new Set(["-k", "-t", "--key", "--field-separator"]),
  stat: new Set(["-c", "--format", "--printf"]),
};
/** A short option that names a file, for a value written onto it (`-fpatterns`). */
const FILE_LETTER: Record<string, string> = { grep: "f", rg: "f", diff: "X" };
/** A long option given in full or cut short, as GNU programs take it (`--rec` for `--recursive`). */
const long = (word: string, option: string): boolean => {
  const name = word.split("=")[0];
  return name.length > 2 && name.startsWith("--") && option.startsWith(name);
};

/** The words of a command that may be files: every word that is not an option, the value of `--name=value` unless
 *  the option is known to take no file, and a value written onto a short option that names a file. */
function fileWords(name: string, words: string[]): string[] {
  const out: string[] = [], valued = VALUED[name], letter = FILE_LETTER[name];
  let onlyFiles = false;
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    if (onlyFiles) out.push(w);
    else if (w === "--") onlyFiles = true;
    else if (w === "-") continue; // the input stream
    else if (w.startsWith("--")) {
      const eq = w.indexOf("=");
      if (eq > 0 && !NOT_A_FILE.has(w.slice(0, eq))) out.push(w.slice(eq + 1));
      else if (eq < 0 && valued?.has(w)) i++;
    } else if (w.startsWith("-")) {
      if (valued?.has(w)) i++;
      else if (name === "diff" && /^-[abBcdiNpqrstwuy]*[UCW]$/.test(w) && /^\d+$/.test(words[i + 1] ?? "")) i++;
      else if (letter && w.includes(letter) && w.slice(w.indexOf(letter) + 1) !== "") out.push(w.slice(w.indexOf(letter) + 1));
    } else out.push(w);
  }
  return out;
}

/** grep and rg. With only options known here in front, the first word that is not an option is the pattern and the
 *  rest are the files. With anything else, nothing is taken for the pattern. `letters`: a bundle of options that take no
 *  value. `joined`: a bundle whose last option has its value written onto it (`-nC3`, `-tjs`). `last`: one whose last
 *  option takes the next word (`-rnC 3`). `pairs`: long options that take the next word. */
const SEARCH_FLAGS: Record<string, { letters: RegExp; joined: RegExp; last: RegExp; long: Set<string>; pairs: Set<string> }> = {
  grep: {
    letters: /^-[rnilLHhcowxvsqEFPIa]+$/,
    joined: /^-[rnilLHhcowxvsqEFPIa]*[ABCm]\d+$/,
    last: /^-[rnilLHhcowxvsqEFPIa]*[ABCm]$/,
    long: new Set(["--recursive", "--line-number", "--ignore-case", "--files-with-matches", "--files-without-match", "--count", "--only-matching", "--word-regexp", "--line-regexp", "--invert-match", "--no-filename", "--with-filename", "--fixed-strings", "--extended-regexp", "--perl-regexp", "--no-messages", "--quiet", "--silent", "--text", "--color", "--colour"]),
    pairs: new Set(["--include", "--exclude", "--exclude-dir"]),
  },
  rg: {
    letters: /^-[nilHcowxvsSqFPIaNuU]+$/,
    joined: /^-[nilHcowxvsSqFPIaNuU]*(?:[ABCmj]\d+|[tT][a-z0-9]+|g.+)$/s,
    last: /^-[nilHcowxvsSqFPIaNuU]*[ABCmjtTg]$/,
    long: new Set(["--line-number", "--no-line-number", "--ignore-case", "--smart-case", "--case-sensitive", "--files-with-matches", "--count", "--only-matching", "--word-regexp", "--line-regexp", "--invert-match", "--no-filename", "--with-filename", "--fixed-strings", "--hidden", "--no-ignore", "--heading", "--no-heading", "--json", "--multiline", "--pcre2", "--text", "--quiet", "--column", "--vimgrep", "--trim", "--no-messages", "--files", "--stats", "--pretty", "--passthru", "--count-matches", "--files-without-match", "--null", "--no-config", "--line-buffered", "--sort-files", "--no-unicode", "--crlf", "--unrestricted"]),
    pairs: new Set(["--sort", "--sortr", "--max-depth", "--max-columns", "--max-filesize", "--encoding", "--engine", "--color", "--colors", "--threads", "--iglob", "--glob", "--type", "--type-not", "--max-count", "--context", "--after-context", "--before-context"]),
  },
};
/** Options of `git log` that print a commit's own lines and no file's name or text. A `git log` with only these is
 *  let through without a path. An option that takes its value in the next word (`--since '2 weeks ago'`) stands here
 *  without it: a value is no option, or, when it looks like one, it is asked about as one. */
export const LOG_PLAIN = /^(?:--oneline|-\d+|-n\d*|--max-count=\d+|--graph|--decorate(?:=\w+)?|--no-decorate|--all|--branches|--tags|--remotes|--(?:since|until|after|before|author|committer|grep|format|pretty|date)=.*|--(?:since|until|after|before|author|committer|grep|date|skip|max-count)|--(?:follow|all-match|invert-grep|left-right|left-only|right-only|cherry|cherry-pick|cherry-mark|simplify-by-decoration|walk-reflogs|ancestry-path|no-min-parents|no-max-parents|boundary|show-signature|no-abbrev-commit|notes|no-notes|not|source|parents|children|full-history)|--(?:min|max)-parents=\d+|--no-walk(?:=\w+)?|-g|-[EF]|--pretty|-i|--no-merges|--merges|--reverse|--abbrev-commit|--abbrev=\d+|--first-parent|--skip=\d+|--color(?:=\w+)?|--no-color|--topo-order|--date-order|-s|--no-patch)$/;
/** Tests and actions of `find` that take one value which is no file to open, and those whose value is a file. */
export const FIND_VALUED = new Set(["-name", "-iname", "-path", "-ipath", "-wholename", "-iwholename", "-regex", "-iregex", "-type", "-xtype", "-maxdepth", "-mindepth", "-size", "-mtime", "-atime", "-ctime", "-mmin", "-amin", "-cmin", "-perm", "-user", "-group", "-uid", "-gid", "-links", "-inum", "-printf", "-regextype", "-lname", "-ilname"]);
const FIND_FLAGS = new Set(["-print", "-print0", "-ls", "-prune", "-quit", "-empty", "-readable", "-writable", "-executable", "-true", "-false", "-not", "-a", "-and", "-o", "-or", "-xdev", "-mount", "-daystart", "-nouser", "-nogroup", "-H", "-P", "-noleaf"]);
const FIND_FILE = /^-(?:newer(?:[aBcmt][aBcmt])?|anewer|cnewer|samefile)$/;

const WRITE_OUT = "Write the file names out, each as one plain word.";
const SHELL_WAY_OUT = `What a person can do: name files in open folders, one plain word each; use the Read tool; or list this exact command, with the set-up (--run "...", which writes it into the hook's config, "map": { "commands": ["..."] }): a program it starts can then read any folder.`;

/** The paths a shell command touches. Only a command in which every program is on the read-only list gets this far,
 *  so every path is read, never changed. A `MapStop` when its files cannot be known. */
function shellTouches(command: string, c: MapContext): Touch[] | MapStop {
  const not = notReadOnly(command);
  if (not !== null) return notKnown(`under a map a shell command is let through only when every program in it is on the list of those that only read, and this one is not: ${not}. ${SHELL_WAY_OUT}`);
  const home = c.home ?? homedir();
  // Files a command's input is taken from (`< file`). The reader hands over every file a command opens; the ones
  // output goes to can only be /dev/null here, or the command would not have been read-only.
  const opened: string[] = [];
  let stopped = false;
  try {
    shellWords(command, { opened: (f) => void opened.push(f), stopped: () => void (stopped = true) });
  } catch {
    stopped = true;
  }
  if (stopped) return notKnown(`this command could not be read to its end. ${SHELL_WAY_OUT}`);
  // Every command of the text, the ones inside substitutions too, outermost first.
  const levels: ShellPart[][] = [];
  const collect = (text: string, depth: number): boolean => {
    if (depth > 8) return false;
    const parts = shellParts(text);
    (levels[depth] ??= []).push(...parts.commands);
    return parts.inner.every((inner) => collect(inner, depth + 1));
  };
  if (!collect(command, 0)) return notKnown(`this command is nested too deep to read. ${SHELL_WAY_OUT}`);
  const commands: string[][] = [];
  for (const part of levels.flat()) {
    let { words, open } = part;
    while (words.length > 0 && OPENERS.has(words[0]) && !open[0]) (words = words.slice(1)), (open = open.slice(1));
    if (words.length === 0 || CLOSERS.has(words[0])) continue;
    // A word the shell fills in can become any file's name, and a pattern can become a list of them: `echo` with a
    // pattern lists a folder. None is let through, for any program.
    if (open.some(Boolean)) return notKnown(`a word of this command is one the shell fills in (a variable, a substitution, a pattern or braces), so the files it names cannot be known. ${WRITE_OUT} ${SHELL_WAY_OUT}`);
    commands.push(words);
  }
  // The folders a path of this command could be taken from: the agent's own, and every folder a `cd` in the text
  // moves to, taken from every folder before it. Outer commands first: a `cd` inside a substitution starts from
  // wherever the outer text may stand. More folders than the truth, never fewer.
  let bases: string[] = [c.cwd];
  const touches: Touch[] = [];
  const add = (word: string, under: boolean, from: readonly string[] = bases): MapStop | null => {
    const paths = fromRoot(word, from, home);
    if (paths === null) return notKnown(`a path of this command starts with "~" and a name, another person's home folder, which cannot be placed. ${WRITE_OUT}`);
    for (const path of paths) touches.push({ path, act: "read", under });
    return null;
  };
  const leads = /^\s*cd\s/.test(command) && ["&&", ";", ""].includes(levels[0][0].sep);
  for (const words of commands) {
    if (words[0] !== "cd") continue;
    const args = words.slice(1).filter((w) => !["-L", "-P", "-e", "-@", "--"].includes(w));
    if (args.length > 1 || args[0] === "-" || args[0]?.startsWith("-")) return notKnown(`this command changes folder in a way that cannot be followed (cd - or cd with two words). ${SHELL_WAY_OUT}`);
    const to = fromRoot(args[0] ?? "~", bases, home);
    if (to === null) return notKnown(`this command moves into another person's home folder, which cannot be placed. ${SHELL_WAY_OUT}`);
    // The folder moved into must be open to read: what follows in the same shell is taken from it.
    for (const path of to) touches.push({ path, act: "read", under: false });
    // `cd web && ...` at the start of the line: what follows is taken from there, and from nowhere else.
    bases = leads && words === commands[0] && to.every(canEnter) ? to : [...new Set([...bases, ...to])];
    if (bases.length > 32) return notKnown(`this command changes folder too many times to follow. ${SHELL_WAY_OUT}`);
  }
  for (const f of opened) {
    if (f === "/dev/null") continue;
    if (/[$`*?[\]{}]/.test(f)) return notKnown(`this command takes its input from a file whose name the shell fills in. ${WRITE_OUT}`);
    const bad = add(f, true);
    if (bad) return bad;
  }
  for (const words of commands) {
    const name = words[0];
    let bad: MapStop | null = null;
    const each = (list: string[], under: boolean) => void list.forEach((w) => (bad ??= add(w, under)));
    if (["cd", "echo", "true", "false", "pwd", "tr", "uniq"].includes(name)) continue; // they name no file (`uniq` with a file is not read-only)
    else if (name === "ls") {
      // Sure only when every option is a known one that takes no value: then the other words are the folders.
      const recursive = words.slice(1).some((w) => /^-[^-]*R/.test(w) || long(w, "--recursive"));
      const sure = words.slice(1).every((w) => !w.startsWith("-") || /^-[alhtrSd1FGAcuXfgopsRi]+$/.test(w) || ["--all", "--almost-all", "--human-readable", "--recursive", "--reverse", "--directory", "--classify", "--size", "--inode", "--no-group", "--group-directories-first", "--color"].includes(w) || /^--(?:color|time-style|time|sort|format|block-size|indicator-style|quoting-style)=/.test(w));
      const named = fileWords(name, words);
      each(named, recursive);
      if (!sure || named.length === 0) each(["."], recursive);
    } else if (name === "grep" || name === "rg") {
      const rest = words.slice(1), flags = SEARCH_FLAGS[name];
      if (rest.some((w) => (name === "grep" ? /^-[^-]*R/.test(w) || long(w, "--dereference-recursive") : /^-[^-]*L/.test(w) || w === "--follow"))) return notKnown(`this search follows links (${name === "grep" ? "grep -R" : "rg -L"}), and a link in an open folder can lead into a closed one. Search without following links (grep -r).`);
      // The shape that is sure: only known options that take no value, then the pattern, then the files.
      // `-e PATTERN`: the pattern stands beside its option, so every other word is a file.
      let sure = true, patternGiven = false, twoWays = false, beside = false;
      const others: string[] = [];
      for (let i = 0; i < rest.length; i++) {
        const w = rest[i];
        if (w === "--") {
          others.push(...rest.slice(i + 1));
          break;
        }
        if (!w.startsWith("-") || w === "-") others.push(w);
        else if (flags.letters.test(w) || flags.long.has(w) || flags.joined.test(w)) continue;
        else if (w.startsWith("--") && w.includes("=") && NOT_A_FILE.has(w.split("=")[0])) continue;
        else if (((/^-[^-]*e$/.test(w) && (w === "-e" || flags.letters.test(w.slice(0, -1)))) || w === "--regexp") && i + 1 < rest.length) {
          i++;
          beside = true;
          continue;
        } else if (flags.pairs.has(w) && i + 1 < rest.length && !rest[i + 1].startsWith("-")) i++;
        else if (flags.last.test(w) && i + 1 < rest.length && (name === "rg" ? !rest[i + 1].startsWith("-") : /^\d+$/.test(rest[i + 1]))) {
          i++;
          // An old BSD grep takes the number after `-C` for the pattern, and the word after that for a file.
          if (name === "grep" && w.endsWith("C")) twoWays = true;
        }
        else sure = false;
        if (/^-[^-]*[ef]/.test(w) || long(w, "--regexp") || long(w, "--file")) patternGiven = true;
      }
      const noPattern = name === "rg" && rest.includes("--files");
      if (sure && !patternGiven) {
        const files = noPattern || beside || (twoWays && others[0] !== undefined && (fromRoot(others[0], bases, home) ?? []).some((p) => existsSync(p))) ? others : others.slice(1);
        const recursive = name === "rg" || rest.some((w) => /^-[^-]*r/.test(w) || w === "--recursive");
        each(files, true);
        if (files.length === 0 && recursive) each(["."], true);
      } else {
        // Not sure which word is the pattern: every word is asked about as a file, and the folder itself too.
        each(fileWords(name, words), true);
        each(["."], true);
      }
    } else if (name === "find") {
      const rest = words.slice(1);
      if (rest.some((w) => w === "-L" || w === "-follow" || long(w, "--files0-from") || w.startsWith("-files0-from"))) return notKnown("this find follows links or takes its folders from a file, so the folders it reads cannot be known. Name the folder to list, without -L.");
      let sure = true;
      const starts: string[] = [];
      for (let i = 0; i < rest.length; i++) {
        const w = rest[i];
        if (["(", ")", "!", ","].includes(w)) continue;
        if (FIND_FILE.test(w)) each(rest.slice(i + 1, ++i + 1), false);
        else if (FIND_VALUED.has(w)) i++;
        else if (w === "-f") starts.push(...rest.slice(i + 1, ++i + 1)); // BSD: a folder to start in
        else if (w.startsWith("-")) sure &&= FIND_FLAGS.has(w);
        else starts.push(w);
      }
      each(starts, true);
      if (!sure || starts.length === 0) each(["."], true);
    } else if (name === "git") bad = gitTouches(words, bases, home, touches);
    else {
      // cat, head, tail, wc, stat, cut, sort, diff: every word that may be a file is asked about, and all under it,
      // because `diff` reads a folder's files. With no file the program reads what it is piped.
      if ((name === "wc" || name === "sort") && words.slice(1).some((w) => long(w, "--files0-from"))) return notKnown("this command takes the names of its files from another file, so they cannot be known. Name the files.");
      each(fileWords(name, words), name !== "stat");
    }
    if (bad) return bad;
  }
  return touches;
}

/** Whether a `cd` to this folder works: it is a folder, and it may be entered. */
export function canEnter(folder: string): boolean {
  try {
    accessSync(folder, constants.X_OK);
    return statSync(folder).isDirectory();
  } catch {
    return false;
  }
}
/** The top folder of the repository `dir` is in: the first folder, going up, that holds `.git`. */
export function repositoryTop(dir: string): string | null {
  for (let at = resolve(dir); ; at = dirname(at)) {
    if (existsSync(`${at}/.git`)) return at;
    if (at === dirname(at)) return null;
  }
}

/** The paths in a word that names a file or folder of a commit (`HEAD:src/a.ts`, `:src/a.ts`); none when the word is a
 *  commit. git takes the first ":" that stands outside `{...}`: in `old@{now:src/x}` and `HEAD^{/fix: it}` it is part
 *  of the commit's name, and `:/text` is the commit whose message holds that text. Versions of git differ in which "{"
 *  opens such a part: every one, or only one that stands after "@" or "^". The word is read both ways, and `sure` says
 *  that it is a path by both. */
export function pathsInCommit(word: string): { paths: string[]; sure: boolean } {
  if (word.startsWith(":/")) return { paths: [], sure: false };
  const found = [true, false].map((every) => {
    let depth = 0;
    for (let i = 0; i < word.length; i++) {
      if (word[i] === "{" && (every || word[i - 1] === "@" || word[i - 1] === "^")) depth++;
      else if (word[i] === "}" && depth > 0) depth--;
      else if (word[i] === ":" && depth === 0) return word.slice(i + 1);
    }
    return null;
  });
  return { paths: [...new Set(found.filter((p): p is string => p !== null))], sure: found.every((p) => p !== null) };
}
/** THE OPTIONS OF GIT THIS RULE KNOWS. Only these are let through under a map that closes a part of the repository:
 *  an option not on the list can widen what is printed past the paths named (`--full-diff` prints the whole commit)
 *  or take names from somewhere else (`--stdin`, `--pathspec-from-file`, `--contents`). When in doubt, refused. */
const GIT_LONG = new Set("oneline stat shortstat numstat dirstat compact-summary name-only name-status summary patch no-patch patch-with-stat raw unified cached staged graph no-graph decorate no-decorate decorate-refs clear-decorations all branches tags remotes glob max-count skip since after until before author committer grep all-match invert-grep regexp-ignore-case basic-regexp extended-regexp fixed-strings perl-regexp merges no-merges min-parents max-parents first-parent reverse date date-order topo-order author-date-order format pretty abbrev-commit no-abbrev-commit abbrev no-abbrev relative-date parents children left-right cherry cherry-pick cherry-mark boundary simplify-by-decoration source color no-color color-words word-diff word-diff-regex color-moved ignore-all-space ignore-space-change ignore-space-at-eol ignore-cr-at-eol ignore-blank-lines minimal patience histogram anchored diff-algorithm diff-filter find-renames no-renames no-rename-empty irreversible-delete exit-code quiet check merge-base no-index no-ext-diff no-textconv inter-hunk-context function-context text binary full-index null short branch porcelain long show-stash ahead-behind no-ahead-behind untracked-files ignored ignore-submodules renames column no-column others exclude-standard modified deleted stage unmerged killed full-name error-unmatch directory no-empty-directory eol deduplicate show-toplevel abbrev-ref verify git-dir absolute-git-dir git-common-dir git-path is-inside-work-tree is-inside-git-dir is-bare-repository is-shallow-repository show-prefix show-cdup symbolic symbolic-full-name revs-only no-revs flags no-flags sq show-object-format local-env-vars line-porcelain incremental root show-email show-name show-number show-stats cc combined-all-paths dd diff-merges no-diff-merges pickaxe-all pickaxe-regex relative no-relative src-prefix dst-prefix no-prefix default-prefix mailmap no-mailmap use-mailmap no-notes".split(" "));
const GIT_SHORT = /^-(?:\d+|[pusqzbwvniEFPMaRWctromdkle0-9]+|[nUSGLM].*|u(?:no|all|normal))$/;
const gitKnows = (w: string): boolean => (w.startsWith("--") ? GIT_LONG.has(w.slice(2).split("=")[0]) : w === "-" ? false : GIT_SHORT.test(w));

/** The paths a git command reads. `words[0]` is "git"; the read-only list has let it through, so it is one of
 *  status, log, diff, show, blame, ls-files, rev-parse, with only `-C <folder>` and `--no-pager` in front. */
function gitTouches(words: string[], bases: readonly string[], home: string, touches: Touch[]): MapStop | null {
  let at = 1, dirs = [...bases];
  for (;;) {
    if (words[at] === "-C" && at + 1 < words.length) {
      const to = fromRoot(words[at + 1], dirs, home);
      if (to === null) return notKnown(`git is sent to another person's home folder, which cannot be placed. ${WRITE_OUT}`);
      for (const path of to) touches.push({ path, act: "read", under: false });
      dirs = to;
      at += 2;
    } else if (words[at] === "--no-pager") at++;
    else break;
  }
  const sub = words[at], rest = words.slice(at + 1);
  const dashes = rest.indexOf("--"), before = dashes < 0 ? rest : rest.slice(0, dashes), after = dashes < 0 ? [] : rest.slice(dashes + 1);
  // A folder the text could stand in that is not there cannot be where git runs.
  const tops = [...new Set(dirs.filter((d) => existsSync(d)).map(repositoryTop))];
  if (tops.length === 0 || tops.includes(null)) return notKnown("git is asked something in a folder where no repository can be found, so what it would read cannot be known.");
  const read = (path: string) => void touches.push({ path, act: "read", under: true });
  const plainLog = sub === "log" && before.every((w) => !w.startsWith("-") || LOG_PLAIN.test(w)); // a commit's own lines: no file's name or text
  const odd = plainLog ? undefined : before.find((w) => w.startsWith("-") && !w.startsWith("--contents=") && !gitKnows(w)); // the file of `--contents=` is asked about below
  if (odd !== undefined) return notKnown(`this git command has an option that is not on the list of those known to print only the paths named (${odd.slice(0, 40)}), so what it would print cannot be known. ${SHELL_WAY_OUT}`);
  // `rev:path` prints that file, or lists that folder, as it was in the commit. The path is from the repository's
  // top, or from the folder git runs in when it starts with "./" or "../". `:path` and `:1:path` are the index's.
  for (const w of before) {
    for (const inCommit of w.startsWith("-") ? [] : pathsInCommit(w).paths) {
      const path = inCommit.replace(/^[0-3]:/, "");
      for (const from of path.startsWith("./") || path.startsWith("../") || path === "." || path === ".." ? dirs : (tops as string[])) read(`${from}/${path}`);
    }
  }
  if (sub === "rev-parse") return null;
  if (sub === "blame" || (sub === "diff" && before.includes("--no-index"))) {
    // `-S FILE` gives blame a list of commits in a file, and git prints the lines of it that it cannot read.
    if (sub === "blame" && before.some((w) => w.startsWith("-S"))) return notKnown(`git blame -S reads a file of its own, and what it cannot read there it prints. Leave -S out. ${SHELL_WAY_OUT}`);
    // One file is blamed, two are compared: every word that is not an option is asked about as a file.
    for (const [i, w] of [...before, ...after].entries()) {
      if (i > 0 && i < before.length && before[i - 1] === "-L") continue; // `-L 1,20`: the lines
      const value = w.startsWith("--") && w.includes("=") ? w.slice(w.indexOf("=") + 1) : w.startsWith("-") ? null : w;
      if (value === null || (w.startsWith("--") && NOT_A_FILE.has(w.split("=")[0]))) continue;
      const inCommit = w.startsWith("-") ? { paths: [], sure: false } : pathsInCommit(value);
      for (const one of inCommit.sure ? inCommit.paths : [value, ...inCommit.paths]) {
        const paths = fromRoot(one, dirs, home);
        if (paths === null) return notKnown(`a path of this git command starts with "~" and a name, which cannot be placed. ${WRITE_OUT}`);
        paths.forEach(read);
      }
    }
    return null;
  }
  // `git show rev:path` prints that one file or lists that one folder, and no commit: the paths were asked about above.
  const named = before.filter((w) => !w.startsWith("-"));
  if (sub === "show" && after.length === 0 && named.length > 0 && named.every((w) => pathsInCommit(w).sure)) return null;
  if (plainLog) return null;
  // status, ls-files, diff, show, and a log that prints files: limited to the paths after ` -- `, each of which
  // must be open with all under it; with no such paths, the whole repository is read.
  // Without a ` -- `, a word that stands on the disk is a path: git asks for the ` -- ` when a branch has that name too.
  const paths = after.length > 0 || dashes >= 0 || !["diff", "log", "show", "status", "ls-files"].includes(sub) ? after : named.filter((w) => pathsInCommit(w).paths.length === 0 && dirs.every((d) => !existsSync(d) || existsSync(isAbsolute(w) ? w : `${d}/${w}`)));
  if (paths.length === 0) {
    for (const path of tops as string[]) touches.push({ path, act: "read", under: true, git: { words, bases } });
    return null;
  }
  for (const p of paths) {
    if (p === "" || p.startsWith(":") || /[*?[\]\\]/.test(p)) return notKnown("a path after ` -- ` in this git command is a pattern or one of git's own path forms (it starts with \":\"), so the files it reaches cannot be known. Name folders and files plainly.");
    const paths = fromRoot(p, dirs, home);
    if (paths === null) return notKnown(`a path of this git command starts with "~" and a name, which cannot be placed. ${WRITE_OUT}`);
    paths.forEach(read);
  }
  return null;
}

/** The paths a call touches, or the stop when they cannot be known. Pure but for `git` (it looks for `.git`). */
function touchesOf(tool: string, args: Record<string, unknown>, c: MapContext): Touch[] | MapStop {
  const home = c.home ?? homedir();
  const one = (v: unknown, act: Act, under: boolean, what: string): Touch[] | MapStop => {
    if (typeof v !== "string" || v === "") return notKnown(`${what} names no path that can be read, so it cannot be known what it touches.`);
    if (v.includes("\0")) return notKnown(`${what} names a path with a character no file name holds.`);
    const paths = fromRoot(v, [c.cwd], home);
    return paths === null ? notKnown(`${what} names a path that starts with "~" and a name, another person's home folder, which cannot be placed.`) : paths.map((path) => ({ path, act, under }));
  };
  const file = Object.hasOwn(FILE_TOOLS, tool) ? FILE_TOOLS[tool] : undefined;
  if (file) return one(args[file.field], file.act, false, `this ${tool} call`);
  if (SEARCH_TOOLS.has(tool)) {
    const folder = args.path === undefined || args.path === null || args.path === "" ? "." : args.path;
    if (typeof folder !== "string") return notKnown(`this ${tool} call names a folder that is not text.`);
    const narrowed = tool === "Glob" ? globFolder(args.pattern) : "";
    const searched = one(narrowed === "" ? folder : isAbsolute(narrowed) || narrowed.startsWith("~") ? narrowed : `${folder}/${narrowed}`, "read", true, `this ${tool} call`);
    return tool === "Grep" || isStop(searched) ? searched : searched.map((touch) => ({ ...touch, names: true }));
  }
  if (tool === "Bash") {
    if (typeof args.command !== "string") return notKnown("this shell call has no command as text.");
    return shellTouches(args.command, c);
  }
  return notKnown("unreachable");
}

/** The stop that holds for the whole project, or null. A map that cannot be read closes everything; so does a map
 *  that opens no part of the project to an agent today (`rest` and every folder say "no", or "ask" with no approval
 *  that holds). Then the map is a rule for the whole repository (src/repository.ts): every prompt handed to the hook
 *  is stopped and every tool call refused, whatever it touches. */
export function mapWholeStop(map: LoadedMap, at: Date): MapStop | null {
  if (map.problem !== null) return unreadable(map.problem);
  const bad = mapProblem(map.value);
  if (bad !== null) return unreadable(bad);
  const m = map.value as ProjectMap;
  if ([m.rest, ...m.folders].some((a) => a.ai === "only" || (a.ai === "ask" && approvalStop(a.approval, at) === null))) return null;
  const rest = mapStop(m, "", "read", at)!;
  return { code: rest.code, why: `the map opens no part of this project to an AI agent today. For the part the map does not name: ${rest.why}` };
}

/** May this call go on, by the map? `stop` is null when it may. Every other rule of the hook still applies to a call
 *  the map lets through. */
export function mapCall(tool: string, args: Record<string, unknown>, c: MapContext): MapVerdict {
  const refuse = (stop: MapStop): MapVerdict => ({ stop, read: [], change: [] });
  const whole = mapWholeStop(c.map, c.at);
  if (whole !== null) return refuse(whole);
  if (tool === "Bash" && typeof args.command === "string" && c.map.commands.includes(args.command.trim())) return { stop: null, read: [], change: [] };
  // At the everyday level, while the map closes no folder: a shell command, and a tool the hook does not know, are
  // read by src/everyday.ts.
  const known = Object.hasOwn(FILE_TOOLS, tool) || SEARCH_TOOLS.has(tool) || tool === "Bash" || PASSES.has(tool) || c.map.tools.includes(tool);
  const everyday = c.map.level === "everyday" && (tool === "Bash" ? typeof args.command === "string" : !known);
  let context: EverydayContext | null = null;
  if (c.map.level === "everyday" && everydayHolds(c.map.value as ProjectMap, c.at)) {
    const realTop = realOf(c.map.top);
    if (realTop === null) return refuse(notKnown("the project's own folder cannot be found on disk, so no path can be placed in it."));
    const kept = (c.kept ?? []).flatMap((k) => [resolve(k), realOf(k)]).filter((k): k is string => k !== null);
    context = { map: c.map.value as ProjectMap, top: resolve(c.map.top), realTop, cwd: c.cwd, home: c.home ?? homedir(), kept };
  }
  if (everyday && context !== null) {
    let stop: MapStop | null;
    try {
      stop = tool === "Bash" ? everydayStop(args.command as string, context) : everydayToolStop(args, context);
    } catch {
      stop = notKnown("this call could not be read, so it cannot be known what it touches.");
    }
    return stop ? refuse(stop) : { stop: null, read: [], change: [] };
  }
  if (c.qwen !== undefined && (tool === "Write" || tool === "Edit")) {
    const realTop = realOf(c.map.top);
    // A file system that will not say is no reason to let a note through: the map's own answer then stands.
    let note = false;
    try {
      note = realTop !== null && isQwenNote(args.file_path, c.qwen, c.map.top, realTop);
    } catch {
      note = false;
    }
    if (note) return { stop: null, read: [], change: [] };
  }
  if (Object.hasOwn(FILE_TOOLS, tool) || SEARCH_TOOLS.has(tool) || tool === "Bash") {
    let touches: Touch[] | MapStop;
    try {
      touches = touchesOf(tool, args, c);
    } catch {
      touches = notKnown("this call could not be read, so it cannot be known what it touches."); // never the error's own words: they can quote the call
    }
    // Claude Code's own search, at the everyday level: its rules for the secret files leave them out of what it finds,
    // from the top of the project too (seen with 2.1.346). While every one of those rules stands in the project's
    // settings, the search is let through, and that wall alone holds there. Without them it is refused as before.
    const ruled = tool === "Grep" && context !== null && c.denied !== undefined && secretsRuledOut(c.map.value as ProjectMap, c.denied());
    const verdict = isStop(touches) ? refuse(touches) : judge(touches, c, context, ruled);
    // A program, or a line that cannot be read: refused for that alone. Where the operating system holds what the map
    // closes, it may run. A command that is known to touch a closed part never comes here: its code is another.
    if (tool === "Bash" && c.map.programs && c.wall !== undefined && verdict.stop?.code === "not_known" && typeof args.command === "string") {
      const gap = args.dangerouslyDisableSandbox === true ? "this command asks to run outside the sandbox" : c.wall(args.command);
      if (gap === null) return { stop: null, read: [], change: [] };
      verdict.stop = { ...verdict.stop, why: `${verdict.stop.why} The third wall, which lets programs run, does not hold for this command: ${gap}.` };
    }
    // Asked for the everyday level, read at the strict one: the refusal says why.
    if (everyday && verdict.stop) verdict.stop = { ...verdict.stop, why: `${verdict.stop.why} ${EVERYDAY_NOT_NOW}` };
    return verdict;
  }
  if (PASSES.has(tool)) {
    // An agent started in a work tree of its own works in a second copy of every folder, closed ones included.
    if ((tool === "Task" || tool === "Agent") && args.isolation !== undefined && args.isolation !== null) return refuse(notKnown("this starts an agent in a work tree of its own, which is a second copy of every folder of the project, the closed ones too. Start it without a work tree."));
    return { stop: null, read: [], change: [] };
  }
  if (c.map.tools.includes(tool)) return { stop: null, read: [], change: [] };
  return refuse(notKnown(`under a map a tool is let through only when it is known what files it touches, and this tool is not known. What a person can do: list the tool by its name in the hook's config ("map": { "file": "...", "tools": ["..."] }); a listed tool is let through unread.`));
}

/** The three answers, for a sentence that names one. */
/** What holds for a part of the project today, in one word. stopped: "No AI on our code." waits: "Ask us first.",
 *  with no approval that counts today. ended: an approval that has run out. read: open to read. change: open to
 *  read and change (an approved "Ask us first." too). */
export type PartState = "stopped" | "waits" | "ended" | "read" | "change";
export const PART_WORDS: Record<PartState, string> = { stopped: "stopped", waits: "stopped until it is approved", ended: "stopped, the approval has ended", read: "read only", change: "read and change" };
/** The state of `path` (from the top of the project; "" is what the map's `rest` says). `map` must read. */
export function partState(map: ProjectMap, path: string, at: Date): PartState {
  const read = mapStop(map, path, "read", at);
  if (read !== null) return read.code === "folder_ask" ? "waits" : read.code === "folder_ended" ? "ended" : "stopped";
  return answerFor(map, path).answer.ai === "only" && answerFor(map, path).answer.may !== "change" ? "read" : "change";
}
/** Which way a map starts, in one sentence, and the folders that are the exceptions. A map starts one of two ways:
 *  "stopped unless allowed" (the rest is closed and the list opens folders) or "allowed unless stopped" (the rest is
 *  open and the list closes folders). The sentence is the same on the command line and on the page for the client.
 *  `map` must read. It says what the map says today; it does not say what an agent did. A map with a list of secret
 *  files gets one sentence more, with the first twelve names. */
export function mapDirection(map: ProjectMap, at: Date): { rest: PartState; sentence: string; parts: { entry: number; path: string; state: PartState }[] } {
  const rest = partState(map, "", at);
  const all = map.folders.map((f, i) => ({ entry: i + 1, path: f.path, state: partState(map, f.path, at) }));
  // A folder is an exception when what holds for it is not what holds for the rest, or when it stands inside
  // another folder of the list (then it is said beside that one, whatever it is).
  const inside = (path: string) => map.folders.some((o) => o.path !== path && `${path.replace(/\/$/, "")}/`.toLowerCase().startsWith(`${o.path.replace(/\/$/, "")}/`.toLowerCase()));
  const closed = (s: PartState) => s === "stopped" || s === "waits" || s === "ended";
  const parts = all.filter((p) => (closed(rest) ? !closed(p.state) : p.state !== rest) || inside(p.path));
  const list = parts.map((p) => `"${p.path.replace(/\s+/g, " ").slice(0, 120)}" (${PART_WORDS[p.state]})`).join(", ");
  const lead = closed(rest) ? "Everything is stopped" : rest === "read" ? "Everything is allowed to read and nothing to change" : "Everything is allowed";
  const none = closed(rest) ? "the map opens no folder today" : rest === "read" ? "the map names no folder that differs today" : "the map closes no folder today";
  const tail = rest === "waits" ? " The rest waits for an approval." : rest === "ended" ? " The approval for the rest has ended." : "";
  // The secret files: closed by name, whatever the sentence before says of the folder they stand in.
  const names = map.secrets ?? [];
  const secrets = names.length ? ` Secret files are stopped by name, wherever they stand: ${names.slice(0, 12).map((n) => line(n, 100)).join(", ")}${names.length > 12 ? `, and ${names.length - 12} more` : ""}.` : "";
  return { rest, sentence: `${parts.length ? `${lead}, except: ${list}.` : `${lead}: ${none}.`}${tail}${secrets}`, parts };
}

/** What a line of the decision log says of a call the map refused: the code's words and the number of the entry,
 *  and nothing else. The reason given to the agent names a folder of the map, and that tells where the path that was
 *  asked about lies; a line carries neither. `entry`: 0 the map's rest, n entry n of its list, none for a refusal
 *  that names no part (a command whose files cannot be known, a path outside the project). */
export const mapLogSummary = (code: MapCode, entry?: number): string => `Gatecheck refused this call by the map of folders: ${MAP_CODE_WORDS[code]} (${entry === undefined ? "no part of the map is named" : entry === 0 ? "the map's rest" : `entry ${entry} of the map's list`}).`;

export { ANSWER_WORDS };
export type { MapCode };
