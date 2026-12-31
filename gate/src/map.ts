// The map: who may touch what in one project, in one file the developer and the client agree on.
//
// Each folder gets one of the three answers a client gives:
//   "no"    "No AI on our code."    the agent may neither read nor change anything in it.
//   "ask"   "Ask us first."         the same, until the client's approval is written down: who (a role), the day, and
//                                   optionally the moment it ends. From that moment it is closed again.
//   "only"  "Yes, but only this."   the agent may do what "may" says and nothing more: "read", or "change" (which
//                                   includes reading).
// `rest` is the answer for everything the list does not name. It must be written: nothing is open because it was
// forgotten. The answer of the closest folder wins: with "src/" open and "src/payments/" closed, the second is closed.
//
// `shares` is for people and not for agents: a name for a piece of work, and the folders a person hired for it gets
// (the share, a tool of its own). It opens nothing for an agent.
//
// `secrets` is a list of FILE NAMES, and the one place a map takes a pattern: ".env", ".env.*", "*.pem", ".aws". A
// path is closed, to read and to change, when ANY of its names is on the list: the file itself, or a folder above
// it, at any depth. So ".aws" closes everything in every folder called .aws. The answer is always "No AI on our
// code.", and it wins over every folder's answer and over `rest`: a secret file in an open folder is closed. A
// pattern leaves four names open, made to be copied and shared (EXAMPLE_NAMES: ".env.example" and its like); to close
// one, its name is written out on the list. The second wall, Claude Code's own deny rules, is written from the same
// list with the same four exceptions (src/project-settings.ts): the two walls close the same names. A name that is
// not on the list is not closed by it. The list a new map gets, with the reason for each name, is
// src/secrets.ts. A map without the member closes no file by its name.
//
// ONE FILE, READ BY EVERYTHING: the hook before each call, the page for the client, the check on the client's own
// repository, and the share. Its fingerprint (`mapFingerprint`) is how two sides see that they hold the same map.
//
// WHAT THIS FILE IS NOT. It decides about a path it is given. Which paths a call touches is the caller's work
// (src/map-calls.ts), and for a shell command that can not always be known. A link inside the project can lead out of
// a folder or into one: the caller resolves links before it asks.
// Node's own modules only: the hook is a new process for every call and this is on its path.
import { starTest, type NameTest } from "./pattern.ts";
import { approvalProblem, approvalStop } from "./repository.ts";
import { canonicalJson, fingerprintOfCanonical } from "./rules.ts";

/** The file's name, at the top of the project. */
export const MAP_FILE = "gatecheck-map.json";
export const MAP_VERSION = 1;
/** What an agent may never change, whatever the map says: the map, the list of keys the client accepts (read by the
 *  check on the client's repository), the agent's own settings and our folder. An agent that could
 *  change them could open a folder for itself, or accept its own key. Reading them is decided like any other path. */
export const ALWAYS_KEPT = [MAP_FILE, "gatecheck-keys.json", ".claude/", ".gatecheck/"] as const;
/** What the hook keeps from an agent: the same, Codex's folder in a project (`.codex/`), Gemini CLI's (`.gemini/`),
 *  Qwen Code's (`.qwen/`), and OpenCode's folder and config files (`.opencode/`, `opencode.json`, `opencode.jsonc`).
 *  The hook for Codex stands in `.codex/hooks.json` (src/setup-codex.ts), and Codex skips a hook that was changed
 *  since a person trusted it; the hook for Gemini CLI stands in `.gemini/settings.json` (src/setup-gemini.ts), where a
 *  project can also switch every hook off (`hooksConfig.enabled`); the hook for Qwen Code stands in
 *  `.qwen/settings.json` (src/setup-qwen.ts), where a project can switch every hook off (`disableAllHooks`); the
 *  plugin for OpenCode stands in `.opencode/plugins/gatecheck.js` (src/setup-opencode.ts), and a project's config
 *  files can add plugins and rules of OpenCode's own. An agent that could write any of them could switch its own hook
 *  off. The rules written into Claude Code's settings (src/project-settings.ts) are made from ALWAYS_KEPT and do not
 *  name these. Only the ones at the top of the project are kept: OpenCode started in a folder below the top reads the
 *  files of that folder too. */
export const HOOK_KEPT = [...ALWAYS_KEPT, ".codex/", ".gemini/", ".qwen/", ".opencode/", "opencode.json", "opencode.jsonc"] as const;

export type Act = "read" | "change";
export type Answer = "no" | "ask" | "only";
export interface MapAnswer {
  ai: Answer;
  /** With "only": what the agent may do there. */
  may?: Act;
  /** Why, in plain words. Optional, and shown to the developer and to the client. */
  reason?: string;
  /** With "ask": who to ask, as a role or a team. */
  contact?: string;
  /** With "ask": the client's approval, once given (`RepositoryApproval`). */
  approval?: unknown;
}
export interface MapFolder extends MapAnswer {
  /** From the top of the project, with "/" between names: "src/payments/" is a folder and all in it, "src/keys.ts"
   *  one file. No wildcard. */
  path: string;
}
export interface ProjectMap {
  gatecheck_map: typeof MAP_VERSION;
  /** Who at the client agreed to this map, as a role, and the day. Absent: the client has not agreed yet. */
  agreed?: { by: string; on: string };
  folders: MapFolder[];
  rest: MapAnswer;
  shares?: Record<string, string[]>;
  /** Names of secret files, closed wherever they stand: one name each, with "*" for any run of characters in it. */
  secrets?: string[];
}

/** The three answers, word for word. */
export const ANSWER_WORDS: Record<Answer, string> = { no: "No AI on our code.", ask: "Ask us first.", only: "Yes, but only this." };

/** Why the map closes a path, as a code. A log line and a record carry the code and never a path. A code is never
 *  taken away or given another meaning. */
export const MAP_CODES = ["folder_no", "folder_ask", "folder_ended", "folder_read_only", "map_kept", "map_unreadable", "outside_project", "not_known", "secret_file", "tripwire"] as const;
export type MapCode = (typeof MAP_CODES)[number];
export const isMapCode = (v: unknown): v is MapCode => typeof v === "string" && (MAP_CODES as readonly string[]).includes(v);
export const MAP_CODE_WORDS: Record<MapCode, string> = {
  folder_no: "a folder where no AI is allowed",
  folder_ask: "a folder that waits for the client's approval",
  folder_ended: "a folder whose approval ended",
  folder_read_only: "a change in a folder the agent may only read",
  map_kept: "a change to the map or to the agent's own settings",
  map_unreadable: "a map that cannot be read",
  outside_project: "a path outside the project",
  not_known: "a command whose files cannot be known",
  secret_file: "a file the map closes as a secret, by its name",
  tripwire: "a call that carries the marker of a closed folder",
};

export interface MapStop {
  code: MapCode;
  /** Plain words, for the developer. It can name a folder of the map, never the path that was asked about. */
  why: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const line = (v: string, max: number) => v.replace(/\s+/g, " ").trim().slice(0, max);
const sentence = (v: string) => line(v, 500).replace(/([^.!?])$/, "$1.");
const worded = (v: unknown, max: number) => typeof v === "string" && line(v, max + 1) !== "" && line(v, max + 1).length <= max;
/** One spelling for two names a file system may take for one: macOS and Windows ignore case, macOS the form of an accent. */
const fold = (p: string) => (/^[\0-\x7f]*$/.test(p) ? p.toLowerCase() : p.normalize("NFC").toLowerCase().normalize("NFC"));

/** A character that does not show itself, or that turns the direction of the text round it. With one in its name a
 *  folder looks like another one, so a client could agree to a map that closes a folder that is not there. The readers
 *  of a record show the same characters as codes (record-check.ts, `visible`); a test holds the two lists together. */
const UNSEEN = /[\u0080-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff9-\ufffb]|\udb40[\udc00-\udfff]/;

/** What is wrong with a path of the map, or null. */
export function mapPathProblem(v: unknown): string | null {
  if (typeof v !== "string" || v === "") return "it is not text";
  if (v.length > 500) return "it is longer than 500 characters";
  if (/[\u0000-\u001f\u007f]/.test(v)) return "it has a control character, or a space at an end";
  const unseen = UNSEEN.exec(v);
  if (unseen) return `it has a character that does not show itself (U+${unseen[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}), so it can look like another folder's name`;
  if (v !== v.trim()) return "it has a control character, or a space at an end";
  if (v.includes("\\")) return 'it has a "\\": write "/" between names';
  if (/[*?[\]{}]/.test(v)) return "it has a wildcard: name the folder itself";
  if (v.startsWith("/") || v.startsWith("~") || /^[A-Za-z]:/.test(v)) return "it does not start at the top of the project";
  if (v.replace(/\/$/, "").split("/").some((part) => part === "" || part === "." || part === "..")) return 'it has an empty part, "." or ".."';
  return null;
}

/** Folders a package manager fills. What stands in them was made by other people and is no secret of the project's: a
 *  package brings its test keys, pip its list of public certificates. A search does not look into them for a secret
 *  file; a path into one is still read by its names. */
export const DEPENDENCIES: ReadonlySet<string> = new Set(["node_modules", "bower_components", "site-packages", "dist-packages", ".tox", ".nox", "__pycache__"]);
/** At most this many names in a map's `secrets`. */
export const MAX_SECRET_NAMES = 100;
/** What is wrong with one name of a map's `secrets`, or null. One name of a file or a folder, never a path: letters,
 *  digits, ".", "_" and "-", and "*" for any run of characters in the name. Nothing else, so that the same text is
 *  also a pattern Claude Code's deny rules read the same way. */
export function secretNameProblem(v: unknown): string | null {
  if (typeof v !== "string" || v === "") return "it is not text";
  if (v.length > 100) return "it is longer than 100 characters";
  if (!/^[A-Za-z0-9._*-]+$/.test(v)) return 'it holds something other than letters, digits, ".", "_", "-" and "*": write one name, not a path';
  if (v.includes("**")) return 'it holds "**": one "*" stands for any run of characters in a name';
  if (!/[A-Za-z0-9]/.test(v)) return "it holds no letter and no digit, so it would close every name";
  return null;
}
/** Names of files made to be copied and shared: what a settings file looks like, with nothing secret in it. A pattern
 *  of the list (".env.*") does not close them. A list that writes one of them out in full closes it. */
export const EXAMPLE_NAMES = [".env.example", ".env.sample", ".env.template", ".env.dist"] as const;
const isExample = (folded: string) => (EXAMPLE_NAMES as readonly string[]).includes(folded);
/** The list as tests for one name of a path, each beside the name as the map writes it. Made once for each list: a
 *  search of a project asks it about every name on the disk. Both sides are folded, as a path of the map is. */
const TESTS = new WeakMap<readonly string[], { secret: string; test: NameTest; pattern: boolean }[]>();
function secretTests(secrets: readonly string[]) {
  let tests = TESTS.get(secrets);
  if (!tests) TESTS.set(secrets, (tests = secrets.map((secret) => ({ secret, test: starTest(fold(secret)), pattern: secret.includes("*") }))));
  return tests;
}
/** The name on the map's list of secret files that closes `path`, as the map writes it, or null: the first name of
 *  the list that one of the path's own names matches. `map` must read (`mapProblem`); `path` is from the top of the
 *  project, with "/" between names. */
export function secretOf(map: ProjectMap, path: string): string | null {
  if (!map.secrets?.length) return null;
  const names = fold(path).split("/").filter((n) => n !== "");
  if (!names.length) return null;
  for (const { secret, test, pattern } of secretTests(map.secrets)) if (names.some((n) => test.test(n) && !(pattern && isExample(n)))) return secret;
  return null;
}
/** The name on the map's list that closes one NAME (a file's or a folder's own name, no "/"), or null. Folded as
 *  `secretOf` folds. */
export function secretNameOf(map: ProjectMap, name: string): string | null {
  if (!map.secrets?.length || name === "") return null;
  const n = fold(name);
  for (const { secret, test, pattern } of secretTests(map.secrets)) if (test.test(n) && !(pattern && isExample(n))) return secret;
  return null;
}
/** The rules for Claude Code's own settings (`permissions.deny`) that close one name of `secrets` at any depth under the
 *  project's folder. A pattern that would close one of the names made to be shared is written from the folder the
 *  session is started in, with an exception for each: Claude Code reads an exception only beside a rule that is not
 *  anchored. Seen with 2.1.346: .env.example read and changed, .env.local refused, at the top and in a folder. */
export const secretDenyRules = (tool: "Read" | "Edit", secret: string): string[] => {
  const open = secret.includes("*") ? EXAMPLE_NAMES.filter((n) => starTest(fold(secret)).test(n)) : [];
  return open.length ? [`${tool}(**/${secret})`, ...open.map((n) => `${tool}(!**/${n})`)] : [`${tool}(/**/${secret})`];
};
/** Whether Claude Code's own search leaves every secret file out by itself: `deny` (the rules in the project's settings)
 *  holds the rule for each name of the list, and no exception but the ones that go with them. */
export const secretsRuledOut = (map: ProjectMap, deny: readonly string[]): boolean => {
  const own = (map.secrets ?? []).map((s) => secretDenyRules("Read", s));
  return own.every(([rule]) => deny.includes(rule)) && deny.every((r) => !/^Read\(\s*!/.test(r) || own.some((rules) => rules.includes(r)));
};
/** Whether one of those rules closes a name as it is spelled: they are read letter by letter, and the hook folds. */
export const secretSpelled = (map: ProjectMap, name: string): boolean => (map.secrets ?? []).some((s) => starTest(s).test(name));

/** The stop for a path that a name of `secrets` closes. It names the list's own entry, never the path asked about. */
export const secretStop = (secret: string): MapStop => ({ code: "secret_file", why: `the map closes every file named like "${line(secret, 100)}" as a secret, wherever it stands, and the answer for a secret file is "${ANSWER_WORDS.no}" A person takes a name off that list, in the map; an agent never does.` });

function answerProblem(v: Record<string, unknown>, more: string[]): string | null {
  for (const key of Object.keys(v)) if (!["ai", "may", "reason", "contact", "approval", ...more].includes(key) && !key.startsWith("_")) return `it has a member this version does not know: ${line(key, 40)}`;
  if (v.ai !== "no" && v.ai !== "ask" && v.ai !== "only") return '"ai" is none of "no", "ask" and "only"';
  if (v.ai === "only" ? v.may !== "read" && v.may !== "change" : v.may !== undefined) return v.ai === "only" ? '"may" must say "read" or "change"' : `"may" stands beside "${v.ai}": only "only" has one`;
  if (v.ai === "ask" ? !worded(v.contact, 200) : v.contact !== undefined && !worded(v.contact, 200)) return '"contact" is missing or too long: write who to ask, as a role (at most 200 characters)';
  if (v.reason !== undefined && !worded(v.reason, 500)) return '"reason" is empty or longer than 500 characters';
  if (v.approval !== undefined) {
    if (v.ai !== "ask") return `an approval stands beside "${v.ai}": only "ask" has one`;
    const bad = approvalProblem(v.approval);
    if (bad !== null) return `its approval cannot be read (${bad})`;
  }
  return null;
}

/** A name that one object of a JSON text holds twice, in a few words, or null when there is none. A program reads the
 *  last one and a person may stop at the first: `"rest"` written once with "no" and again with "change" looks closed
 *  and opens. `JSON.parse` keeps no trace of it, so it is asked of the text. For a text that JSON.parse has taken. */
export function writtenTwice(text: string): string | null {
  const open: (Set<string> | null)[] = [];
  let before = "";
  for (const [t] of text.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\]:]/g)) {
    if (t === "{") open.push(new Set());
    else if (t === "[") open.push(null);
    else if (t === "}" || t === "]") open.pop();
    else if (t === ":") {
      const names = open[open.length - 1]!, name = JSON.parse(before) as string;
      if (names.has(name)) return `"${line(name, 40)}" is written twice in one place`;
      names.add(name);
    }
    before = t;
  }
  return null;
}

/** What is wrong with a map, in a few words, or null when it reads. A map that does not read opens nothing. */
export function mapProblem(v: unknown): string | null {
  if (!isObject(v)) return "it is not an object";
  for (const key of Object.keys(v)) if (!["gatecheck_map", "agreed", "folders", "rest", "shares", "secrets"].includes(key) && !key.startsWith("_")) return `it has a member this version does not know: ${line(key, 40)}`;
  if (v.gatecheck_map !== MAP_VERSION) return `"gatecheck_map" is not ${MAP_VERSION}, the one version this program reads`;
  if (v.agreed !== undefined) {
    // An agreement is written like an approval, without an end: a map is replaced, it does not run out.
    if (isObject(v.agreed) && v.agreed.until !== undefined) return '"agreed" has an end: write the end in a folder\'s approval';
    const bad = approvalProblem(v.agreed);
    if (bad !== null) return `"agreed" cannot be read (${bad})`;
  }
  if (!isObject(v.rest)) return '"rest" is missing: say what holds for everything the list does not name';
  const rest = answerProblem(v.rest, []);
  if (rest !== null) return `"rest": ${rest}`;
  if (!Array.isArray(v.folders)) return '"folders" is not a list';
  if (v.folders.length > 500) return '"folders" has more than 500 entries';
  const seen = new Set<string>();
  for (const [i, f] of v.folders.entries()) {
    if (!isObject(f)) return `entry ${i + 1} of "folders" is not an object`;
    const bad = mapPathProblem(f.path);
    if (bad !== null) return `entry ${i + 1} of "folders": its path cannot be used: ${bad}`;
    const name = fold((f.path as string).replace(/\/$/, ""));
    if (seen.has(name)) return `"${line(f.path as string, 80)}" stands in "folders" twice (capital letters and a "/" at the end do not count)`;
    seen.add(name);
    const wrong = answerProblem(f, ["path"]);
    if (wrong !== null) return `"${line(f.path as string, 80)}": ${wrong}`;
  }
  if (v.shares !== undefined) {
    if (!isObject(v.shares)) return '"shares" is not an object';
    for (const [name, paths] of Object.entries(v.shares)) {
      if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name)) return 'a name in "shares" is not small letters, digits and "-" (at most 40)';
      if (!Array.isArray(paths) || paths.length === 0) return `the share "${name}" names no folder`;
      for (const p of paths) {
        const bad = mapPathProblem(p);
        if (bad !== null) return `the share "${name}" has a path that cannot be used: ${bad}`;
      }
    }
  }
  if (v.secrets !== undefined) {
    if (!Array.isArray(v.secrets)) return '"secrets" is not a list of names';
    if (v.secrets.length > MAX_SECRET_NAMES) return `"secrets" has more than ${MAX_SECRET_NAMES} names`;
    const names = new Set<string>();
    for (const [i, name] of v.secrets.entries()) {
      const bad = secretNameProblem(name);
      if (bad !== null) return `name ${i + 1} of "secrets" cannot be used: ${bad}`;
      if (names.has(fold(name as string))) return `"${line(name as string, 80)}" stands in "secrets" twice (capital letters do not count)`;
      names.add(fold(name as string));
    }
  }
  return null;
}

/** Whether `entry` (a path of the map) is `path` or holds it. Both folded, `path` with no "/" at its end. An entry
 *  written without the "/" holds what is in it too: in case it is a folder, it is not left open. */
const holds = (entry: string, path: string) => {
  const e = fold(entry).replace(/\/$/, "");
  return path === e || path.startsWith(`${e}/`);
};

/** The answer that holds for a path: the closest folder's, or `rest`. `map` must read (`mapProblem`). */
export function answerFor(map: ProjectMap, path: string): { path: string | null; answer: MapAnswer } {
  const p = fold(path).replace(/\/$/, "");
  let best: MapFolder | null = null;
  for (const f of map.folders) if (holds(f.path, p) && (best === null || f.path.replace(/\/$/, "").length > best.path.replace(/\/$/, "").length)) best = f;
  return best ? { path: best.path, answer: best } : { path: null, answer: map.rest };
}

function stopOf(map: ProjectMap, path: string, act: Act, at: Date): MapStop | null {
  const { path: entry, answer } = answerFor(map, path);
  const where = entry === null ? "this part of the project, which the map does not name," : `"${line(entry, 120)}"`;
  const why = answer.reason ? ` Reason given: ${sentence(answer.reason)}` : "";
  const ask = answer.contact ? ` Who to ask: ${sentence(answer.contact)}` : "";
  if (answer.ai === "no") return { code: "folder_no", why: `the client's answer for ${where} is "${ANSWER_WORDS.no}"${why}${ask}` };
  if (answer.ai === "ask") {
    const stop = approvalStop(answer.approval, at);
    if (stop === null) return null;
    const ended = stop === "approval_ended";
    return { code: ended ? "folder_ended" : "folder_ask", why: `the client's answer for ${where} is "${ANSWER_WORDS.ask}", and ${ended ? "the approval has ended" : "the map holds no approval that counts today"}.${why}${ask}` };
  }
  if (act === "change" && answer.may !== "change") return { code: "folder_read_only", why: `the client's answer for ${where} is "${ANSWER_WORDS.only}", and that is reading.${why}${ask}` };
  return null;
}

/** May an agent do `act` on `path` at `at`? null: yes. `map` is the file's content as read: one that does not read
 *  closes everything. `path` is from the top of the project, "/" between names, links already resolved, with no "."
 *  or ".."; "" is the project's own folder. A path that is not so is outside the project, and closed. */
export function mapStop(map: unknown, path: string, act: Act, at: Date): MapStop | null {
  const bad = mapProblem(map);
  if (bad !== null) return { code: "map_unreadable", why: `the map (${MAP_FILE}) cannot be read (${bad}), and a map that cannot be read closes every folder.` };
  if (path !== "" && (path.startsWith("/") || path.includes("\\") || path.replace(/\/$/, "").split("/").some((x) => x === "" || x === "." || x === "..")))
    return { code: "outside_project", why: "the map covers one project, and this path is not in it." };
  const p = fold(path).replace(/\/$/, "");
  if (act === "change" && HOOK_KEPT.some((k) => holds(k, p))) return { code: "map_kept", why: "an agent never changes the map or its own settings. A person does that, with the client." };
  // A secret file is closed whatever its folder's answer is: to read and to change.
  const secret = secretOf(map as ProjectMap, path);
  if (secret !== null) return secretStop(secret);
  return stopOf(map as ProjectMap, path, act, at);
}

/** The same question for a folder AND everything under it: a search, a delete, a copy. The first closed part decides.
 *  It reads the map and no disk: whether a secret file stands under the folder today is the caller's to look up
 *  (src/map-calls.ts does, before a search). */
export function mapStopUnder(map: unknown, folder: string, act: Act, at: Date): MapStop | null {
  const own = mapStop(map, folder, act, at);
  if (own !== null) return own;
  const p = fold(folder).replace(/\/$/, "");
  const under = (entry: string) => p === "" || fold(entry).startsWith(`${p}/`);
  if (act === "change" && HOOK_KEPT.some(under)) return { code: "map_kept", why: "this would also reach the map or the agent's own settings, and an agent never changes those." };
  for (const f of (map as ProjectMap).folders) {
    if (!under(f.path)) continue;
    const stop = stopOf(map as ProjectMap, f.path, act, at);
    if (stop !== null) return { code: stop.code, why: `this would also reach another folder: ${stop.why}` };
  }
  return null;
}

/** The map in one fixed spelling, and its SHA-256: 64 hex digits. The whole file counts, approvals and notes too, so
 *  two sides with the same fingerprint hold the same map. */
export const mapFingerprint = (map: object): string => fingerprintOfCanonical(canonicalJson(map));
