// Setting up one project for one client, in one step: what the command (scripts/setup.ts) decides and words.
//
// A developer runs one command in front of one project. It writes the map of folders (src/map.ts) unless one is
// there, the hook's config beside it unless one is there, BOTH WALLS into the project's settings for Claude Code
// (src/project-settings.ts: the hook with the stop before the model, and the rules in `permissions.deny`), checks
// them with the same function the settings command checks with (`checkSetUp`), and writes a small folder with what
// the developer sends the client. The last line it prints is READY, or NOT READY with what is missing.
//
// This file holds the parts that open no file: the map a set of options asks for, the config, the map in plain
// words, the message for the client, what READY means, and the note that lets `--undo` take out what was written
// and nothing else. The command does the reading and the writing.
//
// THE MESSAGE IS THE DEVELOPER'S STATEMENT. It is written in the developer's name and the developer sends it. It
// holds the map's folders, the three answers word for word, and the limits. It holds no reason and no contact from
// the map, no path outside the project, no quote, no customer and no number. A map that closes every folder gets
// another message: it leads with "No AI on our code." and lists no folder, because a list of what an AI may do
// reads as leave to use one.
//
// THE MESSAGE PROMISES NOTHING THE PART THAT WROTE IT CANNOT MAKE. Making a record a client can open is the paid
// part. Where that part stands beside the command, the message says how a signed record is checked and gives the
// fingerprint of the key that signs the developer's records. Where it does not, the message holds no sentence about
// a record, no key and no page: it says what this part does (the map, both walls, and the check that ends on READY).
//
// SECRET FILES ARE CLOSED BY DEFAULT. Every new map gets the list of secret files (src/secrets.ts) as its
// `secrets`, unless the developer says no (`--no-secrets`). The message then names them in one plain line. A map
// that is there is kept as it is, with or without a list.
//
// FOR A DEVELOPER WITH NO CLIENT (`--secrets`). The same step with one fixed map: everything is allowed, and the
// secret files are closed. Nothing is written for a client, because there is none: no message and no folder for
// one. What that mode does not do is SECRETS_LIMITS (src/secrets.ts), printed in the words the command uses.
//
// THE LEVEL (`--level everyday|strict`, src/everyday.ts): how the hook reads a shell command. `--secrets` writes
// the everyday level unless `--level strict` is given: every program runs but a command line that names a secret
// file or reads a whole folder that holds one. Every other start writes the strict level, today's behaviour, and
// takes `--level everyday` only for a map that closes no folder. The level is written into the hook's config
// (`"map": { "file": ..., "level": "everyday" }`); the strict level is the config as it always was.
//
// WHAT THIS DOES NOT DO. It asks nobody: the answers in a map are the client's to give, and the client confirms the
// map in reply. It drafts no map from a client's own text. It sends nothing. It makes no record. It does not start
// Claude Code, so READY is about files and settings as they stand, never about a session. SETUP_DOES_NOT says so in
// the words the command prints.
import { partState } from "./map-calls.ts";
import { ANSWER_WORDS, MAP_FILE, MAP_VERSION, mapPathProblem, mapProblem, type Act, type MapAnswer, type ProjectMap } from "./map.ts";
import type { SetUpCheck } from "./project-settings.ts";
import { PROMPT_EVENT, TRAFFIC_ENV } from "./repository.ts";
import { SECRET_NAMES, secretNamesLine } from "./secrets.ts";
import type { Level } from "./everyday.ts";

/** The hook's config, at the top of the project, beside the map. Under a map the hook never lets an agent change
 *  its own config, whatever the map says of the folder it stands in. */
export const CONFIG_FILE = "gatecheck-hook-config.json";
/** What the command wrote, for `--undo`. From the top of the project. */
export const SETUP_NOTE = ".gatecheck/setup.json";
/** The folder with what the developer sends the client, in the project unless another is named. */
export const CLIENT_FOLDER = "gatecheck-for-client";
export const MESSAGE_FILE = "message.txt";
export const PLAIN_FILE = "map-in-plain-words.txt";
/** The two files of the page for a client, which the paid part makes into the same folder. */
export const PAGE_FILES = ["client-answer.html", "client-answer.md"] as const;
/** Said, word for word, where the paid part is not there. */
export const PAID_LINE = "The page for the client is the paid part; this message is enough to start.";

/** The four ways a new map starts. The default is the first: everything stopped unless opened. */
export const STARTS = ["closed", "ask", "read", "open"] as const;
export type Start = (typeof STARTS)[number];
export const START_WORDS: Record<Start, string> = {
  closed: "everything is stopped, and each folder you open is an exception",
  ask: "everything is stopped until the owner of the code approves it",
  read: "everything may be read and nothing changed",
  open: "everything is allowed, and each folder you close in the map is an exception",
};

/** The limits, in the message for the client, word for word. */
export const MESSAGE_LIMITS = ["It is not a sandbox.", "Whoever edits the settings can remove the hook.", "It cannot prove that no other AI was used.", "Nobody outside the makers has used it."] as const;
/** Said in every message, right after the client is asked to reply. */
export const CONFIRMED_LINE = 'Replying "confirmed" changes no contract. It only records what I have set up.';
export const REPLY_LINE = 'Please reply "confirmed" or tell me what to change.';

/** What to do about a session of Claude Code that is already open, and what was seen of one. MEASURED, NOT PROMISED:
 *  sessions of Claude Code 2.1.346 in print mode against a stand-in for the model on 127.0.0.1, on 15 December 2026,
 *  with a made-up secret in a throwaway project and the skill gate/skill/gatecheck run inside the session. Twice the
 *  set-up was written while the session ran: a Read of .env right after it brought the made-up value back, and six
 *  seconds later a Read was refused by the deny rule and `cat .env` by the hook. Once the set-up was undone while
 *  the session ran: a Read right after it was still refused, and six seconds later a Read and `cat .env` both brought
 *  the value back. Claude Code's documentation, read that day (code.claude.com/docs/en/settings, "When edits take
 *  effect"): "Claude Code watches your settings files and reloads them when they change, so it applies most edits to
 *  the running session without a restart, including edits to permissions, hooks". An interactive session was not
 *  run. So the one thing to count on is a new session. */
export const OPEN_SESSION_LINE =
  "Do not count on a session of Claude Code that is already open: start a new one in this folder. In the sessions we tested (Claude Code 2.1.346, print mode, 15 December 2026), a call right after the set-up was not stopped in the open session and one six seconds later was; after an undo, a call right after it was still stopped and one six seconds later was not.";
/** The names of closed files, which no hook on tool calls can hold back. MEASURED, NOT PROMISED, on 20 December 2026:
 *  four sessions of Claude Code 2.1.346 in print mode, made-up projects, a stand-in for the model on 127.0.0.1 that
 *  kept each request. A committed project with nothing changed: no file name in the request. One closed file changed
 *  and one new one, without the set-up and with it: both names in the request, inside the `git status` that Claude
 *  Code puts there, and the contents in neither. */
export const CLAUDE_NAMES_LINE =
  "The names of files in closed folders can reach the model before any tool call, so before the hook. In the sessions we tested (Claude Code 2.1.346, print mode, 20 December 2026), Claude Code sent the model the project's `git status` at the start: the names of a closed file with a change not yet committed and of a new closed file went to the model's address, their contents did not. With nothing changed, no file name was sent.";
/** The same for a client who is not a developer, after the four limits of every message. */
export const CLAUDE_MESSAGE_LIMIT =
  "When a session starts, Claude Code sends the AI model the names of files with changes that are not yet saved in the project's history, also files in a closed folder, before the hook sees anything. What is inside the files is not sent that way.";
/** The same for an AI tool where nobody looked: what was seen elsewhere, and that this one was not checked. */
export const namesNotChecked = (tool: string): string =>
  `Some AI tools send the model a list of the project's files when they start, before any tool call, closed folders included: that was seen with Qwen Code 0.30.3 and Gemini CLI 0.73.0. Whether ${tool} sends file names was not checked, so count on the names reaching the model.`;
export const namesNotCheckedMessage = (tool: string, wall: string): string =>
  `Some AI tools send the AI model a list of a project's file names, the closed ones included, before the ${wall} sees anything. Whether ${tool} does was not checked.`;

/** What the one step does not do and does not stop. Printed by the command and on the example's page, word for word. */
export const SETUP_DOES_NOT = [
  "It asks nobody. The answers in a map are the client's to give: you send the message yourself, and the client confirms it or tells you what to change.",
  "READY is about this project's files and settings as they stand now. The command does not start Claude Code, and a session started in another folder does not load these.",
  OPEN_SESSION_LINE,
  "It sets up Claude Code and no other AI tool. For Codex, Gemini CLI, Qwen Code or OpenCode, run it with --agent codex, --agent gemini, --agent qwen or --agent opencode: that writes one wall, not two, and more gets through.",
  CLAUDE_NAMES_LINE,
  ...MESSAGE_LIMITS,
  "It makes no record. It switches the signed log on; making a record from that log is another command.",
  "It does not read your own settings (~/.claude/settings.json) or managed settings. Either can add a hook or switch a project's hooks off.",
] as const;

/** What `--secrets` says it is, right after the map is written or read. */
export const SECRETS_MODE_LINE = "For yourself, with no client: the AI may read and change this project, except the secret files.";
/** What the set-up with `--secrets` does not do, beside the limits of closing secret files (src/secrets.ts,
 *  SECRETS_LIMITS). The lines of SETUP_DOES_NOT that are about a client are not said there: there is none. */
export const SECRETS_SETUP_DOES_NOT = [
  "READY is about this project's files and settings as they stand now. The command does not start Claude Code, and a session started in another folder does not load these.",
  OPEN_SESSION_LINE,
  "It sets up Claude Code and no other AI tool. For Codex, Gemini CLI, Qwen Code or OpenCode, run it with --agent codex, --agent gemini, --agent qwen or --agent opencode: that writes one wall, not two, and more gets through.",
  CLAUDE_NAMES_LINE,
  "Nobody outside the makers has used it.",
  "It does not read your own settings (~/.claude/settings.json) or managed settings. Either can add a hook or switch a project's hooks off.",
] as const;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const line = (v: string, max: number) => v.replace(/\s+/g, " ").trim().slice(0, max);

/** One `--open` value: a folder (or a file) from the top of the project, and what the agent may do there. Written
 *  `src` or `src:read` to read, `src:change` to read and change. Reading is the answer when none is written. */
export function readOpen(value: string): { path: string; may: Act } | { problem: string } {
  const cut = value.match(/^(.*):(read|change)$/);
  const path = (cut ? cut[1] : value).replace(/^\.\//, ""), may: Act = cut ? (cut[2] as Act) : "read";
  const bad = mapPathProblem(path);
  if (bad !== null) return { problem: `--open "${line(value, 80)}" cannot be used: ${bad}. Name a folder from the top of the project, as src or src:change.` };
  return { path, may };
}

/** One `--close` value: a folder (or a file) from the top of the project. */
export function readFolder(value: string): { path: string } | { problem: string } {
  const path = value.replace(/^\.\//, ""), bad = mapPathProblem(path);
  return bad !== null ? { problem: `"${line(value, 80)}" cannot be used: ${bad}. Name a folder from the top of the project, as data/customers, or data/customers:ask.` } : { path };
}

/** Said in a new map that closes the secret files, beside its `_how`. */
export const SECRETS_HOW = `"secrets" closes a file or a folder by its NAME, wherever it stands in the project: one name each, with "*" for any run of characters, and the answer is always "${ANSWER_WORDS.no}". It wins over every folder's answer, and there is no exception inside a name: ".env.*" closes ".env.example" too. A name that is not on the list is not closed by it. To open one, a person takes the name off the list and names the files to close instead. After a change, run the set-up again.`;

const closedEntry = (f: { path: string; ask: boolean }, contact?: string) => (f.ask ? { path: f.path, ai: "ask" as const, contact: contact ?? "The owner of the code" } : { path: f.path, ai: "no" as const, ...(contact !== undefined ? { contact } : {}) });
/** A map with these folders closed. ONLY NARROWS: a part that is stopped already stays as it is, and `ask` never takes
 *  the place of "no". A folder on the list gets the new answer; its may and its approval go with the old one. */
export function withClosed(map: ProjectMap, close: { path: string; ask: boolean }[], at: Date): { map: ProjectMap; closed: string[] } {
  const next = structuredClone(map), closed: string[] = [], fold = (p: string) => p.normalize("NFC").toLowerCase().replace(/\/$/, "");
  for (const c of close) {
    const state = partState(next, c.path, at), listed = next.folders.findIndex((f) => fold(f.path) === fold(c.path));
    if (state === "stopped" || (c.ask && (state === "waits" || state === "ended"))) continue;
    const entry = closedEntry(c) as ProjectMap["folders"][number];
    if (listed === -1) next.folders.push(entry);
    else next.folders[listed] = { ...entry, path: next.folders[listed].path };
    closed.push(c.path);
  }
  return { map: next, closed };
}
/** A hook's config with these command lines on its list (`"map": { "commands": [...] }`), and which were not there. */
export function withCommands(config: Record<string, unknown>, commands: string[]): { config: Record<string, unknown>; added: string[] } {
  const map = typeof config.map === "string" ? { file: config.map } : (config.map as Record<string, unknown>);
  const had = Array.isArray(map.commands) ? (map.commands as string[]) : [], added = [...new Set(commands)].filter((c) => !had.includes(c));
  return added.length ? { config: { ...config, map: { ...map, commands: [...had, ...added] } }, added } : { config, added };
}

/** `config` with the third wall asked for ("programs": true in its "map"); `asked` is false when it already was. */
export function withPrograms(config: Record<string, unknown>): { config: Record<string, unknown>; asked: boolean } {
  const map = typeof config.map === "string" ? { file: config.map } : (config.map as Record<string, unknown>);
  return map.programs === true ? { config, asked: false } : { config: { ...config, map: { ...map, programs: true } }, asked: true };
}

/** The map a set of options asks for. `open`: paths as they go into the map (a folder ends with "/"). `contact` is
 *  a role, never a person's name. `secrets`: whether the map closes the secret files (src/secrets.ts) by their
 *  names; it does unless this is false. Returns what is wrong, in words, when the options make no map that reads. */
export function newMap(o: { start: Start; open: { path: string; may: Act }[]; close?: { path: string; ask: boolean }[]; contact?: string; secrets?: boolean }): ProjectMap | { problem: string } {
  if (o.contact !== undefined && o.contact.includes("@")) return { problem: "--contact is a role, not a name or an address." };
  const contact = o.contact !== undefined ? { contact: o.contact } : {};
  const rest: MapAnswer = o.start === "closed" ? { ai: "no", ...contact } : o.start === "ask" ? { ai: "ask", contact: o.contact ?? "The owner of the code" } : { ai: "only", may: o.start === "read" ? "read" : "change", ...contact };
  const map = {
    gatecheck_map: MAP_VERSION,
    _how: `Written by the one-step set-up. Each answer is the owner's to give: the client for the client's code. Add a folder to "folders" as { "path": "name/", "ai": "no" } for "${ANSWER_WORDS.no}", { "path": "name/", "ai": "ask", "contact": "who to ask, as a role" } for "${ANSWER_WORDS.ask}", or { "path": "name/", "ai": "only", "may": "read" } (or "change") for "${ANSWER_WORDS.only}". "rest" is the answer for everything the list does not name. After a change, run the set-up again.`,
    folders: [...o.open.map((f) => ({ path: f.path, ai: "only" as const, may: f.may })), ...(o.close ?? []).map((f) => closedEntry(f, o.contact))],
    rest,
    ...(o.secrets !== false ? { _secrets_how: SECRETS_HOW, secrets: [...SECRET_NAMES] } : {}),
  };
  const bad = mapProblem(map);
  return bad === null ? (map as ProjectMap) : { problem: `These options make no map that reads: ${bad}.` };
}

/** The hook's config the command writes: the example's (examples/folder-map/hook-config.json), naming the map
 *  beside it, and the folder for the signed log when there is one. `state` is from the root and outside the project. */
export function newConfig(state?: string, level: Level = "strict", commands: string[] = [], programs = false): Record<string, unknown> {
  return {
    _about: `Written by the one-step set-up. "map" names the map file beside this file; the hook reads it again before every call, and a call must pass the map AND the rules in "tools". "tools" is empty: put your own rules in it. "state" is the folder of the signed log, outside the project; the key that signs it stands there and is never printed.${level === "everyday" ? ` "level": "everyday" reads shell commands at the everyday level (gate/src/everyday.ts): every program runs, except a command line that names a secret file or reads a whole folder that holds one; it holds only while the map closes no folder. Take "level" out for the strict level.` : ""}`,
    policy: { mode: "auto", perActionLimitCents: 0, dailyLimitCents: 0, destructive: "review" },
    tools: [],
    map: level === "everyday" || commands.length || programs ? { file: MAP_FILE, ...(level === "everyday" ? { level } : commands.length ? { commands: [...new Set(commands)] } : {}), ...(programs ? { programs } : {}) } : MAP_FILE,
    ...(state !== undefined ? { state } : {}),
  };
}

/** True when the map closes every folder with "No AI on our code.": the rest and each entry of the list. A folder
 *  that waits for an approval is closed today and is not this: its answer is "Ask us first.". */
export const closedEverywhere = (map: ProjectMap): boolean => map.rest.ai === "no" && map.folders.every((f) => f.ai === "no");

/** What holds for one answer today, as a sentence for the client. */
function holds(map: ProjectMap, path: string, answer: MapAnswer, at: Date): string {
  const state = partState(map, path, at);
  if (state === "waits") return "The AI may not read or change anything there until you approve it.";
  if (state === "ended") return "Your approval has ended: the AI may not read or change anything there.";
  if (state === "stopped") return "The AI may not read or change anything there.";
  if (state === "read") return "The AI may read there and change nothing.";
  // A map that reads holds an approval of this shape or none (src/map.ts, `mapProblem`).
  const given = answer.ai === "ask" ? (answer.approval as { on: string; until?: string } | undefined) : undefined;
  return given ? `You approved it on ${given.on}: the AI may read and change there${given.until ? ` until ${given.until}` : ""}.` : "The AI may read and change there.";
}

/** The map in plain words: one line for the rest, then one line for each folder of the list, in the map's order.
 *  Each line holds the folder, the client's answer word for word, and what holds there on the day `at`. A line holds
 *  no reason and no contact: those are free text, and this goes to a client. `map` must read (`mapProblem`).
 *  `every`: the line for the secret files names every name of the list (the file in plain words) or the count and
 *  the first three (the message, which points to that file for the rest, and so holds no number). `absent`: folders of
 *  the list that are not on the disk, each said beside its line. */
export function plainLines(map: ProjectMap, at: Date, every = true, absent: readonly string[] = []): string[] {
  const rest = `${map.folders.length ? "Everything else" : "The whole project"}: "${ANSWER_WORDS[map.rest.ai]}" ${holds(map, "", map.rest, at)}`;
  return [rest, ...map.folders.map((f) => `${line(f.path, 120)}: "${ANSWER_WORDS[f.ai]}" ${holds(map, f.path, f, at)}${absent.includes(f.path) ? " Nothing stands at this path today: check its spelling." : ""}`), ...secretsLines(map, every)];
}
/** The answers of a map as a small table for the developer's own screen: what the AI may do in each part today. */
export function shortAnswers(map: ProjectMap, at: Date): string[] {
  const words = { change: "read and change", read: "read, and change nothing", stopped: `nothing: "${ANSWER_WORDS.no}"`, waits: `nothing until approved: "${ANSWER_WORDS.ask}"`, ended: "nothing: the approval has ended" };
  const names = map.secrets ?? [];
  const rows: [string, string][] = [
    ...map.folders.map((f): [string, string] => [line(f.path, 60), words[partState(map, f.path, at)]]),
    [map.folders.length ? "everything else" : "the whole project", words[partState(map, "", at)]],
    names.length ? ["secret files", `nothing, wherever they stand: ${secretNamesLine(names, 4)}`] : ["secret files", "NOT CLOSED BY NAME: the map holds no list of them"],
  ];
  const wide = Math.max(...rows.map(([part]) => part.length));
  return rows.map(([part, may]) => `${part.padEnd(wide)}  ${may}`);
}
/** The one plain line for the secret files of a map: its names, the answer word for word, and what holds. No line
 *  for a map with no list. It says "by name", because that is all the list knows of a file. */
export const secretsLines = (map: ProjectMap, every = true): string[] => {
  const names = map.secrets ?? [];
  if (!names.length) return [];
  const which = every || names.length <= 3 ? secretNamesLine(names, names.length) : `among them ${names.slice(0, 3).map((n) => line(n, 100)).join(", ")}; the full list is in ${PLAIN_FILE}`;
  return [`Secret files, by name, wherever they stand in the project (${which}): "${ANSWER_WORDS.no}" The AI may not read or change them, whatever the folder's answer is.`];
};

/** The words the page web/verify.html puts before the fingerprint of the key that signed a record. The message shows
 *  the line as the page shows it, so the client compares two lines that read the same. A test holds the two together. */
export const SIGNED_BY = "Signed by key";

/** The public half of the key that signs the developer's records, and its fingerprint. Never the secret half. */
export interface SigningKey {
  fingerprint: string;
  publicKey: string;
}

/** What the free part says in place of every sentence about a record: what holds the answers on the developer's
 *  machine, and the one check a client can ask to see. It says READY as a word the check ends on, never as a thing
 *  that happened: the message is written before the check runs. `closed`: the map closes every folder. */
export const wallsLines = (closed: boolean): string[] => [
  closed ? "What holds that answer on my machine:" : "What holds the map on my machine:",
  `Two walls, set up together. The first is the hook above. The second is a list of rules in Claude Code's own settings for this project, which Claude Code applies itself: ${closed ? "they close the whole project to the AI" : "they are written from the same map"}.`,
  "",
  "How you can see it for yourself:",
  `One command reads ${closed ? "that answer" : "the map"} and both walls back. Its last line starts with READY, or with NOT READY and what is missing. Ask me and I will run it in front of you. It reads the files and the settings as they stand at that moment; it does not start the AI tool.`,
];

/** The message the developer sends the client: their own statement, in their name. `key`: the key that signs their
 *  records, or null when no signed log is kept. `map` must read. `makesRecords`: whether the part that makes a record
 *  a client can open stands beside the command (the paid part). With it, the message says how a signed record is
 *  checked and shows the key's line. Without it, the message says nothing of a record, of a key or of the page that
 *  checks one, and `key` is not used: it says what the free part does (`wallsLines`). */
export function clientMessage(map: ProjectMap, at: Date, key: SigningKey | null, makesRecords: boolean): string {
  const closed = closedEverywhere(map);
  const record = !makesRecords ? wallsLines(closed) : [
    "How you can check a record yourself, offline:",
    "When I send you a signed record, you do not have to take my word for it. Open the page verify.html in a browser with the network switched off, and choose the record. The page says whether the record is as it was signed, and what each of its counts does not show. The page is one file; I send it with the record.",
    ...(key
      ? ["For a record that is mine, that page shows this line:", `  ${SIGNED_BY} ${key.fingerprint}`, "That is the fingerprint of the key that signs my records. The public half of that key, which is not a secret:", `  ${key.publicKey}`]
      : ["I keep no signed log yet, so there is no signing key to show you."]),
  ];
  const limits = ["The limits:", ...MESSAGE_LIMITS.map((l) => `  - ${l}`)];
  if (closed) {
    return [
      ANSWER_WORDS.no,
      "",
      "Hello,",
      "",
      "That is the answer I have set for your whole project: every folder, with no exception.",
      "",
      "What holds it is Gatecheck, as a hook: a small program that an AI tool starts before it does anything. With this answer it is set to stop every prompt and to refuse every call in the project's folder. It is set up for Claude Code. Its makers have tested it with that tool. Nobody outside has reviewed it yet.",
      "",
      ...(makesRecords ? ["A signed record shows that AI was kept out in the sessions the hook saw: how many prompts it stopped and how many calls it refused.", ""] : []),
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
    "The AI tool I use on this project is Claude Code. In front of it I run Gatecheck, as a hook: a small program that Claude Code starts before each thing the AI does. It looks at a map of the project's folders and refuses what the map does not allow. Its makers have tested it with Claude Code. Nobody outside has reviewed it yet.",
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
    `  - ${CLAUDE_MESSAGE_LIMIT}`,
    "",
  ].join("\n");
}

// ── READY, and what is missing. ─────────────────────────────────────────────────────────────────────────────────

/** What was read of a project, for the verdict. */
export interface Found {
  /** Why the map cannot be used, in a few words; "absent" when the file is not there; null when it reads. */
  map: string | null;
  /** The same for the hook's config: it must load, and name this project's map. */
  config: string | null;
  /** The check of the project's settings (src/project-settings.ts, `checkSetUp`). */
  check: SetUpCheck;
  /** Whether a rules file that a handler names is this project's config. */
  ours: (path: string) => boolean;
  /** What the settings start and is not on the disk: the hook's file, or `node`. */
  gone: string[];
  /** The second wall, counted with the settings command's own functions (`mapDenyRules`, `denyState`): how many
   *  rules the map asks for today, how many of them the settings do not hold, and how many rules the command wrote
   *  that the map no longer asks for. Null when the map does not read: then nothing can be counted. */
  deny: { want: number; missing: number; stale: number } | null;
}
export interface Verdict {
  ready: boolean;
  /** Each thing that is checked, in the order it is printed, and whether it is in place. */
  parts: { name: string; there: boolean }[];
  /** The parts that are not in place, each in a few words. */
  missing: string[];
  /** Problems of the settings that setting up again does not mend, when every part is in place. */
  other: string[];
}

/** READY only when everything checked is in place: the map reads, the config loads, the hook is on tool calls and
 *  loads THIS config, both parts of the stop before the model are there, the rules the map asks for today are in
 *  `permissions.deny`, and the check of the settings found nothing else wrong. */
export function verdict(f: Found): Verdict {
  const s = f.check.setUp, d = f.deny;
  const loads = s.configs.some(f.ours);
  const n = (c: number) => `${c} rule${c === 1 ? "" : "s"}`;
  const parts = [
    { name: `the map (${MAP_FILE})`, there: f.map === null, missing: f.map === "absent" ? `the map (${MAP_FILE})` : `a map that reads (${MAP_FILE}: ${f.map})` },
    { name: `the hook's config (${CONFIG_FILE})`, there: f.config === null, missing: f.config === "absent" ? `the hook's config (${CONFIG_FILE})` : `a config the hook loads (${CONFIG_FILE}: ${f.config})` },
    { name: "the hook on tool calls (PreToolUse)", there: s.tool.length > 0 && f.gone.length === 0, missing: f.gone.length ? `the hook's program: the settings start ${f.gone.join(" and ")}, and nothing is there (was the folder of Gatecheck moved or deleted?)` : "the hook on tool calls (PreToolUse)" },
    { name: "the hook loads this project's config", there: loads, missing: s.tool.length > 0 || s.prompt.length > 0 ? "a hook that loads this project's config (the one in the settings loads another file)" : "a hook that loads this project's config" },
    { name: `the hook on prompts (${PROMPT_EVENT}), one part of the stop before the model`, there: s.prompt.length > 0, missing: `the hook on prompts (${PROMPT_EVENT}), one part of the stop before the model` },
    { name: `${TRAFFIC_ENV} in "env", the other part of the stop`, there: s.traffic.length > 0, missing: `${TRAFFIC_ENV} in "env", the other part of the stop before the model` },
    {
      name: d ? `the ${n(d.want)} the map asks for today in "permissions.deny" (the second wall)` : 'the rules the map asks for in "permissions.deny" (the second wall)',
      there: d !== null && d.missing === 0 && d.stale === 0,
      missing: !d ? 'the rules in "permissions.deny" (the second wall), which cannot be counted without a map that reads' : d.missing ? `${d.missing} of the ${n(d.want)} in "permissions.deny" (the second wall)` : `settings that follow the map: ${n(d.stale)} in "permissions.deny" ${d.stale === 1 ? "is" : "are"} no longer asked for by the map, and still close${d.stale === 1 ? "s" : ""} what it opens`,
    },
  ];
  const missing = parts.filter((p) => !p.there).map((p) => p.missing);
  // What the check of the settings found beside these parts: said only when every part is in place, because a
  // missing part is the cause of most of it.
  const other = missing.length ? [] : f.check.problems;
  return { ready: missing.length === 0 && other.length === 0, parts: parts.map(({ name, there }) => ({ name, there })), missing, other };
}

/** The last line the command prints: READY, or NOT READY with what is missing and the one command to run.
 *  `commands`: the command that sets the project up, the one that reads a map back, and the one that checks the
 *  settings, each as a person types it. */
export function lastLine(f: Found, v: Verdict, commands: { setup: string; mapCheck: string; settingsCheck: string }): string {
  if (v.ready) return "READY";
  if (f.map !== null && f.map !== "absent") return `NOT READY: the map does not read (${f.map}). A person mends the map, with the owner of the code. To see what is wrong: ${commands.mapCheck}`;
  if (f.config !== null && f.config !== "absent") return `NOT READY: the hook's config does not load (${f.config}). Mend it, or move it away to have a new one written. Then run: ${commands.setup}`;
  // Nothing of a set-up here: the two ways to start are named, since the check cannot know which one is meant.
  if (f.map === "absent" && f.config === "absent" && !v.parts.some((p) => p.there)) return `NOT READY: nothing of Gatecheck is set up in this project. For your own project: ${commands.setup} --secrets  For a client's: ${commands.setup} --open <folder>`;
  if (v.missing.length) return `NOT READY: missing: ${v.missing.join("; ")}. To put it in place: ${commands.setup}`;
  return `NOT READY: ${v.other.length} problem${v.other.length === 1 ? "" : "s"} that setting up again does not mend. The first: ${line(v.other[0], 400)} To see each one: ${commands.settingsCheck}`;
}

// ── The note for --undo. ────────────────────────────────────────────────────────────────────────────────────────

/** What the command wrote in a project. A fingerprint is the SHA-256 of a file's bytes, as 64 hex digits. The note
 *  holds names, yes and no, and fingerprints: never a file's content. */
export interface SetupNote {
  /** Each settings file the command wrote into (settings.local.json, settings.json). `held_before`: the file held
   *  this hook, the variable or noted rules before the command first ran, so `--undo` leaves it as it is. */
  settings: Record<string, { held_before: boolean }>;
  /** Folders of the project the command made, from its top: removed by `--undo` when they are empty again. */
  made: string[];
  /** The map's fingerprint as the command wrote it; null when a map was there and was kept. */
  map: string | null;
  /** The same for the hook's config. */
  config: string | null;
  /** The folders for the client: from the top of the project when inside it, from the root otherwise. For each,
   *  whether the command made the folder, and the files it wrote there with their fingerprints. */
  client: Record<string, { made: boolean; files: Record<string, string> }>;
  /** Only in a project set up for Codex (src/setup-codex.ts): the project's .codex/hooks.json. `held_before`: the
   *  file held this hook before the command first ran, so `--undo` leaves it as it is. `made`: the command made the file. */
  codex?: { held_before: boolean; made: boolean };
  /** The same for a project set up for Gemini CLI (src/setup-gemini.ts): the project's .gemini/settings.json. */
  gemini?: { held_before: boolean; made: boolean };
  /** The same for a project set up for Qwen Code (src/setup-qwen.ts): the project's .qwen/settings.json. */
  qwen?: { held_before: boolean; made: boolean };
  /** The same for a project set up for OpenCode (src/setup-opencode.ts): the plugin .opencode/plugins/gatecheck.js. */
  opencode?: { held_before: boolean; made: boolean };
}
const isPrint = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);

/** The note as read, or null when it is not a note of this shape: then nothing counts as written by the command. */
export function readSetupNote(v: unknown): SetupNote | null {
  if (!isObject(v) || v.gatecheck_setup !== 1 || !isObject(v.settings) || !Array.isArray(v.made) || !isObject(v.client)) return null;
  if (!(v.map === null || isPrint(v.map)) || !(v.config === null || isPrint(v.config))) return null;
  const settings: SetupNote["settings"] = {}, client: SetupNote["client"] = {};
  for (const [name, s] of Object.entries(v.settings)) {
    if ((name !== "settings.json" && name !== "settings.local.json") || !isObject(s) || typeof s.held_before !== "boolean") return null;
    settings[name] = { held_before: s.held_before };
  }
  if (!v.made.every((m): m is string => [".claude", ".gatecheck", ".codex", ".gemini", ".qwen", ".opencode", ".opencode/plugins"].includes(m as string))) return null;
  for (const tool of [v.codex, v.gemini, v.qwen, v.opencode]) if (tool !== undefined && !(isObject(tool) && typeof tool.held_before === "boolean" && typeof tool.made === "boolean")) return null;
  for (const [folder, c] of Object.entries(v.client)) {
    if (!isObject(c) || typeof c.made !== "boolean" || !isObject(c.files)) return null;
    const files: Record<string, string> = {};
    for (const [name, print] of Object.entries(c.files)) {
      // One of the four names the command writes, and nothing else: `--undo` removes these, so a note that names
      // any other file, or a path, is no note. A note can come with a repository somebody else made.
      if (!([MESSAGE_FILE, PLAIN_FILE, ...PAGE_FILES] as string[]).includes(name) || !isPrint(print)) return null;
      files[name] = print;
    }
    client[folder] = { made: c.made, files };
  }
  return { settings, made: [...v.made], map: v.map, config: v.config, client, ...(isObject(v.codex) ? { codex: { held_before: v.codex.held_before as boolean, made: v.codex.made as boolean } } : {}), ...(isObject(v.gemini) ? { gemini: { held_before: v.gemini.held_before as boolean, made: v.gemini.made as boolean } } : {}), ...(isObject(v.qwen) ? { qwen: { held_before: v.qwen.held_before as boolean, made: v.qwen.made as boolean } } : {}), ...(isObject(v.opencode) ? { opencode: { held_before: v.opencode.held_before as boolean, made: v.opencode.made as boolean } } : {}) };
}

/** The note's file, in one spelling: the same note gives the same bytes, so running the command twice changes nothing. */
export function setupNoteText(n: SetupNote): string {
  const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  return JSON.stringify({
    gatecheck_setup: 1,
    _what: "What the one-step set-up wrote in this project, so that --undo takes out that and nothing else. Each fingerprint is the SHA-256 of a file as it was written: a file that was changed since is kept.",
    settings: sorted(n.settings),
    made: [...n.made].sort(),
    map: n.map,
    config: n.config,
    client: sorted(Object.fromEntries(Object.entries(n.client).map(([k, c]) => [k, { made: c.made, files: sorted(c.files) }]))),
    ...(n.codex ? { codex: { held_before: n.codex.held_before, made: n.codex.made } } : {}),
    ...(n.gemini ? { gemini: { held_before: n.gemini.held_before, made: n.gemini.made } } : {}),
    ...(n.qwen ? { qwen: { held_before: n.qwen.held_before, made: n.qwen.made } } : {}),
    ...(n.opencode ? { opencode: { held_before: n.opencode.held_before, made: n.opencode.made } } : {}),
  }, null, 2) + "\n";
}
