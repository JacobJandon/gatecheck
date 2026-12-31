// The check on the client's own repository: when a change arrives there, does it fit the map the client agreed to?
// It answers in one word: Allowed, Stopped or Not known. This file decides; src/change-git.ts asks git; the command
// is scripts/change-check.ts; src/change-page.ts writes the answer for a person.
//
// WHAT IT CAN KNOW, AND WHAT IT CAN NOT. The whole design stands on this.
//   - A changed file does not say who changed it. A PERSON may change a folder whose answer is "No AI on our code."
//     So a changed file in a closed folder is not a break by itself.
//   - What the AI did stands in the developer's signed statement (`.gatecheck/change.json`, made by the statement
//     command of the developer's own tool, which is not part of this check). The developer holds that key. So the check shows what the developer signed for,
//     and whether it fits the map. It cannot prove that no other AI was used. That sentence (CHECK_SHOWS) is on the
//     result itself, every time, and a test keeps it there.
//
// WHERE EACH THING COMES FROM.
//   - The map (gatecheck-map.json) and the list of accepted keys (gatecheck-keys.json) are read from the BASE commit:
//     the branch the change wants to enter, as it is before the change. Never from the change. A change that could
//     bring its own map, or its own list of keys, would allow itself.
//   - The statement is read from the change. It is believed only when a key of the base's list signed it, and when
//     it names this map, this content (the git tree of the change with the statement left out) and this start.
//   - "Now" is the moment of the check. An approval in the map counts or does not count at that moment.
//
// THE TABLE. For each part of the map that the change touches:
//   the AI may change it there ("Yes, but only this." with change, or "Ask us first." with an approval that counts
//     now)                                                       -> Allowed, with any statement or none
//   closed to the AI, and a statement that fits says 0 changes by the AI there
//                                                                -> Allowed: "changed by a person, says the
//                                                                   developer's signed statement"
//   closed to the AI, and a statement that fits says the AI changed something there
//                                                                -> Stopped
//   closed to the AI, and no statement that fits (none, another content, another map, another start, an unknown
//     key, a log that is not whole, calls the tool did not see, calls decided under another map or none)
//                                                                -> Not known
//   the map, the list of keys, `.gatecheck/` (other than the statement), `.claude/`, the workflow file
//                                                                -> Not known: a person at the client looks at this
//   a link that leads into a closed folder, out of the project or through another link; a submodule; a file name
//     that is not text or that the map cannot place              -> Not known
// Any Stopped makes the whole Stopped; else any Not known makes it Not known; else Allowed.
//
// AN APPROVAL THAT HAS ENDED (decided here, and tested). The map says "Ask us first." with an approval, the AI worked
// in that folder while the approval counted, and the approval has ended by the time of the check. The folder is
// closed NOW, so this is not Allowed without a person. But the developer did nothing the map forbade, so it is not
// Stopped either, when the statement's own times put every change by the AI inside the approval's time. The answer
// is NOT KNOWN: the end of an approval is the client's own line, the time of the work is known only from the
// developer's clock, and one look by a person at the client settles it (or a new approval in the map). When the
// statement's times put a change by the AI outside the approval's time, it is Stopped.
//
// WHAT THIS FILE DOES NOT DO. It reads no file and starts no program: everything is handed to it. It does not read
// the content of any changed file, only names, modes and what a link holds. It does not look at the commits between
// the start and the end of a change: a file put into a closed folder and taken out again inside one change is not
// seen. CHECK_DOES_NOT_SHOW is the list of what gets past it; the page carries it word for word and a test holds
// each line that can be run.
// THE SIGNATURE (since 17 December 2026). A statement is signed two ways, Ed25519 and ML-DSA-65, both required
// (hybrid.ts, AINRA's suite `ainra-hybrid-v1`), and its key's fingerprint covers both keys. A statement signed one
// way (Ed25519 alone) is read until PLAIN_ED25519_ACCEPTED_UNTIL by the check's clock, and refused after it; one
// whose key names the suite and whose signature does not carry both is refused at once. Both refusals carry AINRA's
// code `alg_downgrade`; a signature that does not check, `sig_invalid`. The check says which way a statement was
// signed, in plain words.
// Node's own modules only, and only files that keep to that (map.ts, pattern.ts, repository.ts, rules.ts, hybrid.ts, ml-dsa65.js): the check is copied into the client's repository and run there with no package installed (CHECK_FILES).
import { createHash } from "node:crypto";
import { checkEnvelope, ed25519Fingerprint, readKey, type HybridKeyJson, type HybridSigJson, type PlainKeyJson, type PlainSigJson, type SuiteReason } from "./hybrid.ts";
import { ANSWER_WORDS, MAP_FILE, answerFor, mapFingerprint, mapProblem, mapStop, mapStopUnder, writtenTwice, type Act, type Answer, type MapCode, type ProjectMap } from "./map.ts";
import { approvalStop, type RepositoryApproval } from "./repository.ts";
import { canonicalJson } from "./rules.ts";

/** Where the developer's statement stands in a change. An agent may never write that folder (map.ts, ALWAYS_KEPT). */
export const STATEMENT_FILE = ".gatecheck/change.json";
/** The client's list of the developers' keys it accepts, at the top of the repository, read from the base commit. */
export const KEYS_FILE = "gatecheck-keys.json";
export const KEYS_VERSION = 1;
/** The domain tag: a signature over a statement can never be taken for a signature over anything else. */
export const CHANGE_STATEMENT_TAG = "CHANGE_STATEMENT_V1\n";
export const CHANGE_STATEMENT_V = "change-statement-1";
/** The most a statement may weigh: 64 KiB. A map has at most 500 folders, and a statement holds one short row for each. */
export const STATEMENT_MAX_BYTES = 65_536;
/** Where the example workflow file stands in the client's repository (examples/github-check). */
export const DEFAULT_WORKFLOW = ".github/workflows/gatecheck-check.yml";
/** Where the check's own files stand in the client's repository: read from the base commit, never from the change. */
export const CHECK_FOLDER = ".gatecheck/check";
/** The files of the check, from the folder `gate/`: all it needs to run. Each imports Node's own modules and files of
 *  this list, and nothing else (a test of this repository reads their imports). */
export const CHECK_FILES = ["scripts/change-check.ts", "src/change-check.ts", "src/change-git.ts", "src/change-page.ts", "src/map.ts", "src/pattern.ts", "src/repository.ts", "src/rules.ts", "src/hybrid.ts", "src/ml-dsa65.js"] as const;

/** On every result, word for word. */
export const CHECK_SHOWS = "This check shows what the developer signed for, and whether it fits the map. It cannot prove that no other AI was used.";
/** What gets past the check. On the page and in the example's README, word for word. */
export const CHECK_DOES_NOT_SHOW = [
  "Who changed a file. A changed file does not say who changed it, and a person may change a folder that is closed to the AI. Only the developer's signed statement speaks of that.",
  "That the statement is true. The developer holds the key that signs it, and whoever holds a key can sign any count. The check sees that an accepted key signed it, and that it speaks of this map and this content.",
  "A call of an AI that the developer's tool did not see: another AI tool, a session started in another folder, or the tool taken out of the settings. The comparison with the AI tool's own session files is made on the developer's machine, and for Claude Code only.",
  "How often the AI tried. A call that the AI tool's own deny rules blocked never reaches the developer's tool: it has no line in the log and is in no count. The count of refused calls is of the calls the developer's tool itself refused.",
  "A command the developer chose to allow by name. The developer's tool lets it through unread, it is counted under no folder, and a program it starts can change any folder.",
  "The time of the work. The times in a statement come from the developer's own clock.",
  "What happened between the start and the end of the change. Only the two ends are compared: a file put into a closed folder and taken out again in a later commit of the same change is not seen.",
  "Whether the change is good or safe. The check reads the names of changed files and a statement. It reads no line of code.",
  "A change it is not run for. An administrator can pass the check by hand, a person who can edit the workflow file can take it out, and a branch without the rule is not checked at all.",
] as const;
/** Said wherever the check on GitHub is described. GitHub's own runners are stopped for the makers' account. */
export const NEVER_ON_GITHUB = "Never run on GitHub itself. Every run was on one laptop, with two git repositories in a temporary folder and the steps of the workflow file started one by one, by the makers' live run.";

export type Result = "allowed" | "stopped" | "not_known";
/** The answer in one word. */
export const RESULT_WORDS: Record<Result, string> = { allowed: "Allowed", stopped: "Stopped", not_known: "Not known" };
/** How the command ends: anything but Allowed is not 0, so a set-up that only looks at the exit closes by default. */
export const RESULT_EXIT: Record<Result, 0 | 1 | 2> = { allowed: 0, stopped: 1, not_known: 2 };

/** A piece of a sentence: plain words of ours, or a name that someone else wrote (a folder of the map, a role, a
 *  file's name, a fingerprint). A name is never put into a sentence as it is: each page escapes it its own way. */
export type Piece = string | { name: string };
const N = (name: string): Piece => ({ name });

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
/** One spelling for two names a file system may take for one (as map.ts folds a path). */
const fold = (p: string) => p.normalize("NFC").toLowerCase().normalize("NFC");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---- The statement ----

/** One part of the map in a statement. A part is a NUMBER and never a name: 0 is the map's `rest`, n is entry n of
 *  its `folders`, counted from 1 (the numbers the hook writes into its lines). */
export interface StatementPart {
  entry: number;
  /** Calls of the AI that the developer's tool let through and that change something in this part. */
  changed: number;
  /** Calls of the AI that the developer's tool refused because of this part. */
  refused: number;
  /** With `changed` above 0: the time of the first and of the last such call, by the developer's clock. */
  changed_from?: string;
  changed_to?: string;
}
/** What the developer signs. No prompt, no file's content, no path, no command: numbers, times, three ids and a key. */
export interface ChangeStatement {
  v: typeof CHANGE_STATEMENT_V;
  /** The fingerprint of the map the counts were taken under (map.ts, `mapFingerprint`). */
  map: string;
  /** The git tree of the exact content the statement speaks for, with the statement itself left out. */
  tree: string;
  /** The commit the change starts from. */
  base: string;
  /** When the statement was made. */
  made: string;
  /** One row for EVERY part of the map, in order: the rest (0), then each entry of `folders`. */
  parts: StatementPart[];
  calls: {
    /** Lines of the call log that were counted. */
    counted: number;
    /** Of those: lines that name this map. Only they are in `parts`. */
    this_map: number;
    /** Lines that name another map, or a map that could not be read. Where those changed something is not known here. */
    other_map: number;
    /** Lines that say nothing of a map: written by a tool that read none. */
    no_map: number;
    /** Of `this_map`: calls let through that touch no part of the project the tool could name (a web search, a
     *  command or a tool on the developer's own list). */
    no_part: number;
  };
  log: {
    /** Only lines from this moment on were counted, when the developer chose a start. null: every line. */
    since: string | null;
    /** The first and the last time of a counted line. null when no line was counted. */
    from: string | null;
    to: string | null;
    /** Lines in the developer's logs, and whether every one of them is signed and the chain of signatures holds. */
    lines: number;
    whole: boolean;
  };
  /** Whether the log was compared with the AI tool's own session files (unseen.ts), and how many calls of
   *  those files have no line in the log. */
  unseen: { checked: boolean; calls: number };
  /** Both public keys (signed two ways), or, in a statement made before 17 Dec 2026, the Ed25519 key alone. */
  key: HybridKeyJson | PlainKeyJson;
}
export interface ChangeStatementFile {
  statement: ChangeStatement;
  signature: HybridSigJson | PlainSigJson;
}

/** What is signed: the tag, then the statement in one fixed spelling (rules.ts, `canonicalJson`). A statement holds
 *  whole numbers and text only, so that spelling is the same in every program that sorts keys. */
export const changeStatementSigningBytes = (statement: unknown): Uint8Array => Buffer.from(CHANGE_STATEMENT_TAG + canonicalJson(statement), "utf8");

/** A key's fingerprint: the RFC 7638 thumbprint of the public key, 43 characters. It is the value a record for a
 *  client names its key by (client-report.ts, `reportKeyFingerprint`; a test holds the two equal), so the developer
 *  gives the client ONE fingerprint for both. Worked out here with Node's own hash, because the check runs with no
 *  package installed. */
export const keyFingerprint = (publicKey: Uint8Array): string => ed25519Fingerprint(publicKey);
/** The fingerprint the developer gives the client for a key that signs two ways (hybrid.ts, `hybridFingerprint`):
 *  it covers both public keys. The value of `keyFingerprint` stays the fingerprint of a key that signs one way. */
export { hybridFingerprint } from "./hybrid.ts";
const FINGERPRINT = /^[A-Za-z0-9_-]{43}$/;
const COMMIT = /^([0-9a-f]{40}|[0-9a-f]{64})$/;
const HEX64 = /^[0-9a-f]{64}$/;
/** A moment as `Date.toISOString` writes it, and nothing else. */
const moment = (v: unknown): number | null => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)) return null;
  const ms = Date.parse(v);
  return !Number.isNaN(ms) && new Date(ms).toISOString() === v ? ms : null;
};
const only = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every((k) => keys.includes(k));

/** What is wrong with a statement's own form, in a few words, or null when it reads. Nothing is taken on trust and
 *  nothing is guessed: a member this version does not know, a number that is not a count, a row left out. */
export function statementProblem(v: unknown): string | null {
  if (!isObject(v) || !only(v, ["v", "map", "tree", "base", "made", "parts", "calls", "log", "unseen", "key"])) return "it is not a statement, or it has a member this version does not know";
  if (v.v !== CHANGE_STATEMENT_V) return `it is not a ${CHANGE_STATEMENT_V} statement`;
  if (typeof v.map !== "string" || !HEX64.test(v.map)) return "it names no map";
  if (typeof v.tree !== "string" || !COMMIT.test(v.tree) || typeof v.base !== "string" || !COMMIT.test(v.base)) return "it names no content or no starting commit";
  if (moment(v.made) === null) return "it does not say when it was made";
  if (!Array.isArray(v.parts) || v.parts.length < 1 || v.parts.length > 501) return "it has no row for each part of the map";
  for (const [i, p] of v.parts.entries()) {
    if (!isObject(p) || !only(p, ["entry", "changed", "refused", "changed_from", "changed_to"]) || p.entry !== i || !count(p.changed) || !count(p.refused)) return `row ${i + 1} of its counts cannot be read`;
    const from = p.changed_from === undefined ? null : moment(p.changed_from), to = p.changed_to === undefined ? null : moment(p.changed_to);
    if (p.changed === 0 ? p.changed_from !== undefined || p.changed_to !== undefined : from === null || to === null || from > to) return `row ${i + 1} of its counts does not say when the changes were made`;
  }
  const c = v.calls;
  if (!isObject(c) || !only(c, ["counted", "this_map", "other_map", "no_map", "no_part"]) || ![c.counted, c.this_map, c.other_map, c.no_map, c.no_part].every(count)) return "its count of calls cannot be read";
  if ((c.this_map as number) + (c.other_map as number) + (c.no_map as number) !== c.counted || (c.no_part as number) > (c.this_map as number)) return "its count of calls does not add up";
  const l = v.log;
  if (!isObject(l) || !only(l, ["since", "from", "to", "lines", "whole"]) || !count(l.lines) || typeof l.whole !== "boolean") return "what it says of the log cannot be read";
  if ((l.since !== null && moment(l.since) === null) || (l.from !== null && moment(l.from) === null) || (l.to !== null && moment(l.to) === null)) return "a time of the log cannot be read";
  if ((l.from === null) !== (l.to === null) || (l.from === null) !== (c.counted === 0)) return "the times of the log do not go with its count of calls";
  const u = v.unseen;
  if (!isObject(u) || !only(u, ["checked", "calls"]) || typeof u.checked !== "boolean" || !count(u.calls) || (!u.checked && u.calls !== 0)) return "what it says of calls that were missed cannot be read";
  if (readKey(v.key) === null) return "it holds no key";
  return null;
}

/** A statement file as read by its receiver: whether it reads, and whether its own key signed it, under a suite the
 *  check reads at `nowMs` (hybrid.ts). That the key is one the client accepts is asked afterwards (`changeCheck`): a
 *  statement signs itself with any key it likes. `suite` says which way it was signed, `words` say it plainly, and a
 *  refusal carries AINRA's reason code. */
export function readStatement(text: string, nowMs: number = Date.now()): { state: "unreadable"; why: string } | { state: "bad_signature"; fingerprint: string; reason: SuiteReason; words: string } | { state: "signed"; statement: ChangeStatement; fingerprint: string; suite: "hybrid" | "plain"; words: string } {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return { state: "unreadable", why: "it is not JSON" };
  }
  const twice = writtenTwice(text);
  if (twice !== null) return { state: "unreadable", why: twice };
  if (!isObject(file) || !only(file, ["statement", "signature"])) return { state: "unreadable", why: "it is not a statement and its signature" };
  const bad = statementProblem(file.statement);
  if (bad !== null) return { state: "unreadable", why: bad };
  const statement = file.statement as ChangeStatement, key = readKey(statement.key)!;
  if (!isObject(file.signature)) return { state: "unreadable", why: "its signature cannot be read" };
  const r = checkEnvelope(key, file.signature, changeStatementSigningBytes(statement), nowMs);
  return r.ok ? { state: "signed", statement, fingerprint: key.fingerprint, suite: r.suite, words: r.words } : { state: "bad_signature", fingerprint: key.fingerprint, reason: r.reason, words: r.words };
}

// ---- The client's list of accepted keys ----

export interface AcceptedKeys {
  gatecheck_keys: typeof KEYS_VERSION;
  /** Each developer's key the client accepts, by its fingerprint. `who`: a role or a team, not a person's name. */
  keys: { fingerprint: string; who?: string; added?: string }[];
}
/** What is wrong with a list of keys, in a few words, or null when it reads. A list that does not read accepts no key. */
export function keysProblem(v: unknown): string | null {
  if (!isObject(v)) return "it is not an object";
  for (const key of Object.keys(v)) if (!["gatecheck_keys", "keys"].includes(key) && !key.startsWith("_")) return `it has a member this version does not know: ${key.replace(/\s+/g, " ").slice(0, 40)}`;
  if (v.gatecheck_keys !== KEYS_VERSION) return `"gatecheck_keys" is not ${KEYS_VERSION}, the one version this program reads`;
  if (!Array.isArray(v.keys) || v.keys.length > 200) return '"keys" is not a list of at most 200 keys';
  const seen = new Set<string>();
  for (const [i, k] of v.keys.entries()) {
    if (!isObject(k) || !Object.keys(k).every((m) => ["fingerprint", "who", "added"].includes(m) || m.startsWith("_"))) return `entry ${i + 1} of "keys" is not a key this version reads`;
    if (typeof k.fingerprint !== "string" || !FINGERPRINT.test(k.fingerprint)) return `entry ${i + 1} of "keys" has no fingerprint (43 characters, as the developer's tool prints it)`;
    if (seen.has(k.fingerprint)) return `entry ${i + 1} of "keys" stands in the list twice`;
    seen.add(k.fingerprint);
    if (k.who !== undefined && (typeof k.who !== "string" || k.who.trim() === "" || k.who.length > 120 || k.who.includes("@"))) return `entry ${i + 1} of "keys": "who" is a role or a team in at most 120 characters, not a name or an address`;
    if (k.added !== undefined && (typeof k.added !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(k.added))) return `entry ${i + 1} of "keys": "added" is not a day written as YYYY-MM-DD`;
  }
  return null;
}

// ---- What the check is handed ----

/** A file of the base commit: not there, there but not an ordinary file of a size that is read, or its text. */
export type FileRead = { state: "none" } | { state: "unreadable"; why: string } | { state: "read"; text: string };
/** One changed file, as git names it between the start of the change and its end. Renames are not followed: a file
 *  that moved is one file taken away and one file put there, so both of its names are here. */
export interface ChangedFile {
  /** From the top of the project, "/" between names. null: its bytes are not text (not UTF-8). */
  path: string | null;
  /** git's modes before and after: "100644" a file, "100755" a program, "120000" a link, "160000" a submodule,
   *  "000000" not there. */
  oldMode: string;
  newMode: string;
  /** For a link at the end of the change: what it holds. null: it could not be read (too long, or not text). */
  linkTo?: string | null;
}
export interface CheckInput {
  /** gatecheck-map.json and gatecheck-keys.json AT THE BASE COMMIT. */
  map: FileRead;
  keys: FileRead;
  /** `.gatecheck/change.json` at the end of the change. */
  statement: FileRead;
  /** Every changed file. null: the change could not be read, and `trouble` says why in plain words. */
  changes: ChangedFile[] | null;
  trouble?: string;
  /** Every link the end of the change holds, by its path: a link that leads through another one is not followed. */
  headLinks: string[];
  /** The git tree of the end of the change with the statement left out; the commit the change starts from. */
  tree: string | null;
  start: string | null;
  now: Date;
  /** The workflow files that run this check. A change to one of them is for a person. */
  workflows?: string[];
}

export type RowKind = "folder" | "map" | "keys" | "gatecheck" | "claude" | "workflow" | "link" | "submodule" | "name";
export interface CheckRow {
  kind: RowKind;
  result: Result;
  /** For a folder: 0 the rest, n entry n of the map. */
  entry?: number;
  /** For a folder: its path as the map writes it; null for the rest. */
  folder?: string | null;
  answer?: Answer;
  may?: Act;
  /** One line of why. */
  why: Piece[];
  /** How many changed files the row is about, and the first of their names (null: a name that is not text). */
  files: number;
  names: (string | null)[];
}
export type StatementState = "none" | "unreadable" | "bad_signature" | "no_keys" | "unknown_key" | "other_map" | "other_content" | "other_start" | "log_not_whole" | "calls_missed" | "missed_not_checked" | "other_map_calls" | "no_map_calls" | "fits";
export interface CheckResult {
  answer: Result;
  /** The whole answer in one sentence. */
  headline: Piece[];
  /** Why there are no rows, when the check could not begin: no map, a map that cannot be read, a change that cannot be read. */
  whole: "no_map" | "map_unreadable" | "change_unreadable" | null;
  rows: CheckRow[];
  /** Where the statement stands, the first thing wrong with it when something is, and what it says, line by line. */
  statement: { state: StatementState; needed: boolean; lines: Piece[][] };
  /** What to do next, line by line. */
  next: Piece[][];
  /** The map's fingerprint at the base, when it reads. */
  map: string | null;
  at: string;
}

/** The names a row lists. The count is always whole. */
export const ROW_NAMES = 3;
const REGULAR = new Set(["100644", "100755"]);
const LINK = "120000", SUBMODULE = "160000";

/** Where a link leads, read as text and never followed on a disk. null: it stays inside one part of the map, or
 *  leads to a place the AI may read and change. Otherwise why a person has to look. */
function linkTrouble(map: ProjectMap, path: string, to: string | null | undefined, links: Set<string>, now: Date): Piece[] | null {
  if (to === null || to === undefined || to === "" || to.includes("\0")) return ["A link in this change could not be read."];
  if (to.startsWith("/")) return ["A link in this change leads out of the project."];
  const parts = path.split("/").slice(0, -1);
  for (const part of to.split("/")) {
    if (part === "" || part === ".") continue;
    if (part !== "..") parts.push(part);
    else if (parts.pop() === undefined) return ["A link in this change leads out of the project."];
  }
  const target = parts.join("/");
  for (let i = 1; i <= parts.length; i++) if (links.has(fold(parts.slice(0, i).join("/")))) return ["A link in this change leads through another link, and the check follows no link."];
  const stops = [mapStopUnder(map, target, "read", now), mapStopUnder(map, target, "change", now)];
  if (stops.every((x) => x === null)) return null;
  if (stops.some((x) => x?.code === "map_kept")) return ["A link in this change leads to the map, to the AI tool's own settings or into the folder .gatecheck/."];
  if (stops.some((x) => x?.code === "outside_project")) return ["A link in this change leads to a place the map cannot name."];
  const own = answerFor(map, path).path, inside = target !== "" && answerFor(map, target).path === own && !map.folders.some((f) => fold(f.path).startsWith(`${fold(target)}/`));
  return inside ? null : ["A link in this change leads into a part of the project that is closed to the AI, or that the AI may only read."];
}

const KEPT_WORDS: Record<"map" | "keys" | "gatecheck" | "claude" | "workflow", string> = {
  map: `This change touches the map itself (${MAP_FILE}). A change must not allow itself, so the check used the map as it was before.`,
  keys: `This change touches the list of accepted keys (${KEYS_FILE}). A change must not accept its own key, so the check used the list as it was before.`,
  gatecheck: "This change touches the folder .gatecheck/ beyond the statement. The check's own files stand there.",
  claude: "This change touches .claude/, the AI tool's own settings. The developer's tool that keeps the map is switched on there.",
  workflow: "This change touches the workflow file that runs this check.",
};
const PERSON = " A person at the client looks at this.";

/** The map's answer for a part, said in a few words: for the start of a row's line. */
function answerWords(map: ProjectMap, entry: number, code: MapCode | null): Piece[] {
  const a = entry === 0 ? map.rest : map.folders[entry - 1];
  const where: Piece[] = entry === 0 ? ["The map's answer for everything it does not name is "] : ["The map's answer for ", N(map.folders[entry - 1].path), " is "];
  const approval = a.approval as RepositoryApproval | undefined;
  if (a.ai === "no") return [...where, `"${ANSWER_WORDS.no}"`];
  if (a.ai === "only") return [...where, `"${ANSWER_WORDS.only}", and that ${a.may === "change" ? "includes changes." : "is reading."}`];
  if (code === null) return [...where, `"${ANSWER_WORDS.ask}", and the client's approval counts now (given by `, N(approval!.by), ` on ${approval!.on}${approval!.until ? `, until ${approval!.until}` : ", with no end"}).`];
  if (code === "folder_ended") return [...where, `"${ANSWER_WORDS.ask}", and the approval ended at ${approval!.until}.`];
  return [...where, `"${ANSWER_WORDS.ask}", and the map holds no approval that counts now.`];
}

/** Reads the statement of a change against the map, the keys, the content and the start. The first thing that is
 *  wrong decides; a statement with anything wrong is not used for any folder. */
function statementReading(i: CheckInput, map: ProjectMap, mapPrint: string): { state: StatementState; statement: ChangeStatement | null; wrong: Piece[] | null; lines: Piece[][] } {
  const no = (state: StatementState, wrong: Piece[], lines: Piece[][] = []) => ({ state, statement: null, wrong, lines: [wrong, ...lines] });
  if (i.statement.state === "none") return no("none", [`This change holds no statement from the developer (${STATEMENT_FILE}).`]);
  if (i.statement.state === "unreadable") return no("unreadable", [`The developer's statement cannot be read (${i.statement.why}).`]);
  const read = readStatement(i.statement.text, i.now.getTime());
  if (read.state === "unreadable") return no("unreadable", [`The developer's statement cannot be read (${read.why}).`]);
  if (read.state === "bad_signature")
    return no("bad_signature", [read.reason === "alg_downgrade" ? `The developer's statement is refused: ${read.words} (AINRA's reason code: alg_downgrade.)` : `The developer's statement does not match its signature: it was changed after it was signed, or signed by another key than the one it names. (AINRA's reason code: sig_invalid.)`]);
  const signedBy: Piece[] = ["It is signed by the key with the fingerprint ", N(read.fingerprint), `. ${read.words}`];
  let keys: unknown = undefined, keysBad: string | null = i.keys.state === "none" ? "none" : i.keys.state === "unreadable" ? i.keys.why : null;
  if (i.keys.state === "read") {
    try {
      keys = JSON.parse(i.keys.text);
      keysBad = writtenTwice(i.keys.text) ?? keysProblem(keys);
    } catch {
      keysBad = "it is not JSON";
    }
  }
  if (keysBad !== null) return no("no_keys", [i.keys.state === "none" ? `This repository holds no list of accepted keys (${KEYS_FILE}) at the base, so no statement is accepted.` : `The list of accepted keys (${KEYS_FILE}) at the base cannot be read (${keysBad}), so no statement is accepted.`], [signedBy]);
  const accepted = (keys as AcceptedKeys).keys.find((k) => k.fingerprint === read.fingerprint);
  if (!accepted) return no("unknown_key", [`The developer's statement is signed by a key that is not in the list of accepted keys (${KEYS_FILE}) at the base.`], [signedBy]);
  const s = read.statement;
  const lines: Piece[][] = [
    [...signedBy.slice(0, 2), accepted.who ? ", which the list of accepted keys holds for " : ", which the list of accepted keys holds", ...(accepted.who ? [N(accepted.who)] : []), `. ${read.words}`],
    [`It was made at ${s.made}. It counts ${plural(s.calls.counted, "call")} of the AI${s.log.from ? `, from ${s.log.from} to ${s.log.to}` : ""}${s.log.since ? `. The developer chose to count from ${s.log.since} on: calls before that are not in it` : ""}. The times are the developer's clock.`],
    [`Of those calls: decided under this map, ${s.calls.this_map}; under another map, ${s.calls.other_map}; with no map, ${s.calls.no_map}; touching no part of the project that the developer's tool could name, ${s.calls.no_part}.`],
    [`The developer's log: ${plural(s.log.lines, "line")}, ${s.log.whole ? "every one signed, and the chain of signatures holds" : "NOT whole"}. Calls the tool did not see: ${s.unseen.checked ? `${s.unseen.calls}, by a comparison with the AI tool's own session files on the developer's machine` : "not compared"}.`],
  ];
  const wrong = (state: StatementState, words: Piece[]) => ({ state, statement: null, wrong: words, lines: [words, ...lines] });
  if (s.map !== mapPrint || s.parts.length !== map.folders.length + 1) return wrong("other_map", ["The developer's statement was made for another map than the one at the base."]);
  if (i.tree === null || s.tree !== i.tree) return wrong("other_content", ["The developer's statement was made for other content than this change holds."]);
  if (i.start === null || s.base !== i.start) return wrong("other_start", ["The developer's statement was made for a change that starts from another commit."]);
  if (!s.log.whole) return wrong("log_not_whole", ["The developer's statement says that the developer's log is not whole: a line is not signed, or the chain of signatures breaks."]);
  if (!s.unseen.checked) return wrong("missed_not_checked", ["The developer's statement does not say whether calls were missed: the log was not compared with the AI tool's own session files."]);
  if (s.unseen.calls > 0) return wrong("calls_missed", [`The developer's statement says that ${plural(s.unseen.calls, "call")} of the AI ${s.unseen.calls === 1 ? "has" : "have"} no line in the developer's log: the tool did not see ${s.unseen.calls === 1 ? "it" : "them"}.`]);
  if (s.calls.other_map > 0) return wrong("other_map_calls", [`The developer's statement says that ${plural(s.calls.other_map, "call")} of the AI ${s.calls.other_map === 1 ? "was" : "were"} decided under another map. Where ${s.calls.other_map === 1 ? "it" : "they"} changed something is not known.`]);
  if (s.calls.no_map > 0) return wrong("no_map_calls", [`The developer's statement says that ${plural(s.calls.no_map, "call")} of the AI ${s.calls.no_map === 1 ? "was" : "were"} decided with no map. Where ${s.calls.no_map === 1 ? "it" : "they"} changed something is not known.`]);
  return { state: "fits", statement: s, wrong: null, lines: [["The developer's statement fits this change: an accepted key signed it, for this map, this content and this start."], ...lines] };
}

/** The check. Everything it needs is handed to it; it reads no file and starts no program. */
export function changeCheck(i: CheckInput): CheckResult {
  const at = i.now.toISOString();
  const closed = (whole: NonNullable<CheckResult["whole"]>, headline: Piece[], next: Piece[][], map: string | null = null): CheckResult => ({ answer: "not_known", headline, whole, rows: [], statement: { state: "none", needed: false, lines: [] }, next, map, at });
  // 1. The map, from the base. Without one there is nothing to hold a change against.
  if (i.map.state === "none")
    return closed("no_map", ["No map in this repository yet."], [
      [`A person at the client writes ${MAP_FILE} at the top of the repository, on the branch that changes enter: one of the three answers for each folder ("${ANSWER_WORDS.no}", "${ANSWER_WORDS.ask}", "${ANSWER_WORDS.only}"), and "rest" for everything the list does not name. gate/examples/github-check/ holds two maps to start from.`],
      [`Then ${KEYS_FILE} beside it: the fingerprint of each developer's key the client accepts.`],
      ["Until then every change is Not known. The check does not guess a map."],
    ]);
  let mapValue: unknown, mapBad: string | null = i.map.state === "unreadable" ? i.map.why : null;
  if (i.map.state === "read") {
    try {
      mapValue = JSON.parse(i.map.text);
      mapBad = writtenTwice(i.map.text) ?? mapProblem(mapValue);
    } catch {
      mapBad = "it is not JSON";
    }
  }
  if (mapBad !== null) return closed("map_unreadable", [`The map at the base (${MAP_FILE}) cannot be read (${mapBad}). A map that cannot be read closes every folder.`], [[`A person at the client mends ${MAP_FILE} on the branch that changes enter. This change cannot mend it for itself: the check reads the map as it was before the change.`]]);
  const map = mapValue as ProjectMap, mapPrint = mapFingerprint(map);
  if (i.changes === null) return closed("change_unreadable", [`The change could not be read: ${i.trouble ?? "git gave no list of changed files"}`], [["A person at the client looks at this change. Nothing of it was checked."]], mapPrint);

  // 2. Each changed file goes to one row: a part of the map, or one of the things only a person decides.
  const st = statementReading(i, map, mapPrint);
  const links = new Set(i.headLinks.map(fold)), workflows = (i.workflows ?? [DEFAULT_WORKFLOW]).map(fold);
  interface Open { kind: RowKind; entry?: number; code?: MapCode | null; why?: Piece[]; files: number; names: (string | null)[] }
  const open = new Map<string, Open>();
  const put = (key: string, row: Omit<Open, "files" | "names">, name: string | null) => {
    const r = open.get(key) ?? open.set(key, { ...row, files: 0, names: [] }).get(key)!;
    r.files++;
    if (r.names.length < ROW_NAMES) r.names.push(name);
  };
  for (const c of i.changes) {
    const p = c.path;
    if (p === null) {
      put("name", { kind: "name" }, null);
      continue;
    }
    // The statement itself is not part of what it speaks for, when it is an ordinary file or is taken away.
    if (p === STATEMENT_FILE && (c.newMode === "000000" || REGULAR.has(c.newMode)) && (c.oldMode === "000000" || REGULAR.has(c.oldMode))) continue;
    if (c.oldMode === SUBMODULE || c.newMode === SUBMODULE || p === ".gitmodules") {
      put("submodule", { kind: "submodule" }, p);
      continue;
    }
    const f = fold(p);
    if (f === fold(KEYS_FILE)) {
      put("keys", { kind: "keys" }, p);
      continue;
    }
    if (workflows.includes(f)) {
      put("workflow", { kind: "workflow" }, p);
      continue;
    }
    const stop = mapStop(map, p, "change", i.now);
    if (stop?.code === "outside_project") {
      put("name", { kind: "name" }, p);
      continue;
    }
    if (stop?.code === "map_kept") {
      const kind = f === fold(MAP_FILE) ? "map" : f === ".claude" || f.startsWith(".claude/") ? "claude" : "gatecheck";
      put(kind, { kind }, p);
      continue;
    }
    if (c.newMode === LINK) {
      const trouble = linkTrouble(map, p, c.linkTo, links, i.now);
      if (trouble !== null) put(`link:${trouble[0]}`, { kind: "link", why: trouble }, p);
    }
    const entry = answerFor(map, p).path;
    const n = entry === null ? 0 : map.folders.findIndex((x) => x.path === entry) + 1;
    put(`folder:${n}`, { kind: "folder", entry: n, code: stop?.code ?? null }, p);
  }

  // 3. Each row gets its answer.
  const rows: CheckRow[] = [];
  let needed = false;
  for (const r of open.values()) {
    const base = { kind: r.kind, files: r.files, names: r.names };
    if (r.kind === "name") rows.push({ ...base, result: "not_known", why: ["This change holds a file whose name is not text, or a name that the map cannot place (it holds a \"\\\"). The check does not guess where it belongs."] });
    else if (r.kind === "submodule") rows.push({ ...base, result: "not_known", why: ["This change touches a submodule: a pointer to another repository. The check reads this repository only, so what the pointer brings in was not checked." + PERSON] });
    else if (r.kind === "link") rows.push({ ...base, result: "not_known", why: [...r.why!, PERSON] });
    else if (r.kind !== "folder") rows.push({ ...base, result: "not_known", why: [KEPT_WORDS[r.kind] + PERSON] });
    else {
      const entry = r.entry!, a = entry === 0 ? map.rest : map.folders[entry - 1], code = r.code ?? null;
      const row = { ...base, entry, folder: entry === 0 ? null : map.folders[entry - 1].path, answer: a.ai, ...(a.may ? { may: a.may } : {}) };
      const says = answerWords(map, entry, code);
      if (code === null) {
        rows.push({ ...row, result: "allowed", why: [...says, " The AI may change it, so no statement is needed here."] });
        continue;
      }
      needed = true;
      if (st.statement === null) {
        rows.push({ ...row, result: "not_known", why: [...says, " ", ...st.wrong!, " So the check cannot say who changed this."] });
        continue;
      }
      const part = st.statement.parts[entry];
      const tried = part.refused > 0 ? ` It also counts ${plural(part.refused, "call")} of the AI that the developer's tool refused here.` : "";
      if (part.changed === 0) rows.push({ ...row, result: "allowed", why: [...says, ` Changed by a person, says the developer's signed statement: it counts 0 changes by the AI here.${tried}`] });
      else {
        const counted = `The developer's signed statement counts ${plural(part.changed, "change")} by the AI here, from ${part.changed_from} to ${part.changed_to}`;
        const inTime = code === "folder_ended" && approvalStop(a.approval, new Date(part.changed_from!)) === null && approvalStop(a.approval, new Date(part.changed_to!)) === null;
        if (inTime) rows.push({ ...row, result: "not_known", why: [...says, ` ${counted}: before the end, by the developer's own clock. A person at the client decides whether work done under an approval that has since ended may still come in.`] });
        else rows.push({ ...row, result: "stopped", why: [...says, ` ${counted}${code === "folder_ended" ? ", and not all of them fall inside the approval's time" : ""}.${tried}`] });
      }
    }
  }
  const rank: Record<Result, number> = { stopped: 0, not_known: 1, allowed: 2 };
  rows.sort((a, b) => rank[a.result] - rank[b.result] || (a.entry ?? -1) - (b.entry ?? -1) || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
  const stopped = rows.filter((r) => r.result === "stopped").length, unknown = rows.filter((r) => r.result === "not_known").length;
  const answer: Result = stopped ? "stopped" : unknown ? "not_known" : "allowed";

  // 4. The whole answer in one sentence, and what to do next.
  const headline: Piece[] =
    answer === "stopped" ? [`The developer's signed statement says that the AI changed something in ${plural(stopped, "part")} of the project that ${stopped === 1 ? "is" : "are"} closed to it.`]
    : answer === "not_known" ? [`For ${plural(unknown, "part")} of this change the check cannot say. A person at the client looks at ${unknown === 1 ? "it" : "them"}.`]
    : rows.length === 0 ? ["This change holds no changed file to hold against the map."]
    : needed ? ["Every changed file fits the map: where a folder is closed to the AI, the developer's signed statement says a person made the change."]
    : ["Every changed file is in a part of the project that the AI may change."];
  const next: Piece[][] = [];
  const has = (kind: RowKind) => rows.some((r) => r.kind === kind);
  if (answer === "allowed") next.push(["Nothing more is asked by this check. A person reviews the change as for any other change."]);
  if (stopped) next.push(["The client does not take this change in as it is. Either the developer takes the AI's changes out of the closed part and a person makes them, or a person at the client changes the map on the branch that changes enter, and the check is run again."]);
  if (rows.some((r) => r.kind === "folder" && r.result === "not_known" && st.statement !== null)) next.push([`A person at the client decides about the folder whose approval has ended: look at the change, or write a new approval into ${MAP_FILE} on the branch that changes enter.`]);
  if (needed && st.statement === null) {
    if (st.state === "none" || st.state === "unreadable" || st.state === "bad_signature" || st.state === "other_map" || st.state === "other_content" || st.state === "other_start")
      next.push([`The developer makes a statement for exactly this content and sends the change again: commit the work, make the statement with the statement command of the developer's Gatecheck tool, from the commit the change starts from, commit ${STATEMENT_FILE}, and change nothing after that.${st.state === "other_map" ? " The developer's copy of the map must be the one on the branch that changes enter." : ""}`]);
    if (st.state === "no_keys" || st.state === "unknown_key") next.push([`If the client accepts this developer's key, a person at the client adds its fingerprint to ${KEYS_FILE} on the branch that changes enter (not in this change), after comparing it with the fingerprint the developer gave them some other way.`]);
    if (st.state === "log_not_whole" || st.state === "calls_missed" || st.state === "missed_not_checked" || st.state === "other_map_calls" || st.state === "no_map_calls") next.push(["The statement itself says that it cannot speak for every call of the AI. A person at the client looks at the closed folders of this change, and asks the developer what happened."]);
  }
  if (has("map") || has("keys") || has("gatecheck") || has("claude") || has("workflow")) next.push(["A person at the client reads the change to the map, the keys, the settings or the check, and decides. It is safest as a change of its own, with nothing else in it."]);
  if (has("link") || has("submodule") || has("name")) next.push(["A person at the client looks at the links, submodules and file names listed above."]);
  if (answer === "not_known") next.push(["The check closes when it does not know. A client who would sooner go on can start it with --not-known warn: the answer still reads Not known."]);
  return { answer, headline, whole: null, rows, statement: { state: st.state, needed, lines: st.lines }, next, map: mapPrint, at };
}
