// Set up one project for one client, in one step: the map, both walls, a check, and what you send the client.
//   node scripts/setup.ts <project folder> [--start closed|ask|read|open] [--open <folder>[:read|change]]...
//                                          [--close <folder>[:ask]]... [--run "<exact line>"]... [--all]
//                                          [--contact <role>] [--state <folder>] [--shared] [--out <folder>]
//                                          [--no-secrets] [--level strict|everyday] [--tripwire | --no-tripwire]
//   node scripts/setup.ts <project folder> --secrets [--level everyday|strict] [--state <folder>] [--shared | --agent codex]
//   node scripts/setup.ts <project folder> --check
//   node scripts/setup.ts <project folder> --undo
//   node scripts/setup.ts <project folder> --agent codex [the same options, without --shared]
//   node scripts/setup.ts <project folder> --agent gemini [the same options, without --shared]
//   node scripts/setup.ts <project folder> --agent qwen [the same options, without --shared]
//   node scripts/setup.ts <project folder> --agent opencode [the same options, without --shared]
// --agent says which AI tool the project is set up for: claude (the default, Claude Code) or codex. FOR CODEX the
// steps are the same but 5. and 6.: ONE wall is written, the hook on tool calls in the project's own
// .codex/hooks.json, and no page is made. The last line then starts with READY and is never that word alone: Codex
// runs a hook only after a person has reviewed and trusted it in Codex (`/hooks`), no file shows whether that was
// done, and the command says so every time. src/setup-codex.ts holds what Codex's pages say, what the check reads
// and what ran. FOR GEMINI CLI (--agent gemini) it is the same, with the hook in the project's own
// .gemini/settings.json; src/setup-gemini.ts holds what Gemini CLI's pages say, what the check reads and what ran.
// FOR QWEN CODE (--agent qwen) it is the same, with the hook in the project's own .qwen/settings.json;
// src/setup-qwen.ts holds what Qwen Code's pages say, what the check reads and what ran.
// There no step inside the tool holds a new hook back, so READY says what no file read here shows instead.
// FOR OPENCODE (--agent opencode) the one wall is a plugin, our own short file in the project's
// .opencode/plugins/gatecheck.js, which hands every tool call to the same hook and stops the call unless the hook
// lets it go on; src/setup-opencode.ts holds what OpenCode's pages say, what the check reads and what ran.
// A project is set up for one tool at a time. --check and --undo read the tool from the set-up's note.
// SECRET FILES ARE CLOSED BY DEFAULT. Every new map also closes the secret files by their names (.env, keys,
// tokens: the list, with the reason for each name, is src/secrets.ts), wherever they stand in the project and
// whatever the folder's answer is. --no-secrets writes a map without that list. A map that is there is kept as it
// is, with or without one.
// --secrets IS FOR A DEVELOPER WITH NO CLIENT: keep the AI out of the secret files, and nothing else. It writes a map
// where everything is allowed except the secret files, whose answer is "No AI on our code.", then the config and
// both walls as below, and ends on the same last line. It writes nothing for a client: no message, no folder. It
// goes with --level, --state, --shared, --agent codex, --agent gemini, --agent qwen and --agent opencode, and with no
// other option. --check and --undo are the same for it. With --agent codex, gemini, qwen or opencode it is the same map
// and ONE wall, the hook (for OpenCode, the plugin that starts it), as for that tool below: the secret files are
// closed by the hook alone, and the last line is that tool's.
// --level SAYS HOW THE HOOK READS A SHELL COMMAND (src/everyday.ts). everyday: every program runs, except a command
// line that names a secret file or reads, copies or prints a whole folder that holds one; it holds only while the
// map closes no folder. strict: a command runs only when every program in it is on the read-only list and its
// files can be known. --secrets writes everyday unless --level strict is given; every other start writes strict,
// and takes --level everyday only when the map it writes closes no folder. The level goes into the hook's config,
// and a config that is there is kept with its own level: the command says which level holds, and what it does not do.
// SET UP. In this order, and only what is missing is written:
//   1. THE MAP (gatecheck-map.json, src/map.ts). --start says what holds for everything the map does not name:
//      closed (the default: everything is stopped, and each --open is an exception), ask (stopped until the owner of
//      the code approves), read (everything may be read, nothing changed) or open (everything is allowed). --open
//      names a folder the agent may work in: `--open src` to read, `--open src:change` to read and change; it may be
//      given several times. --contact is who to ask, as a role and never a person's name. A MAP THAT IS THERE IS
//      KEPT AND, BUT FOR --close, NEVER WRITTEN OVER; the command says so, and says when the options ask for another map.
//      --close names a folder the agent may not work in (`:ask`: stopped until approved). A new map needs --start
//      beside it. On a map that is there it may only narrow what the map allows: the one change made to such a map.
//      --run puts one exact command line in the hook's config, to be let through as written; not at the everyday level.
//      --programs asks for the third wall (src/system-wall.ts): Claude Code's own sandbox for shell commands, so that every
//      program runs and the operating system keeps what the map closes from it. For Claude Code, on Linux or a Mac, and
//      only with a map that leaves the rest open to change. It is never the default: the sandbox shuts other things too.
//   The account on the screen fits one page; --all prints every line of it.
//   2. THE HOOK'S CONFIG (gatecheck-hook-config.json, beside the map). One that is there is kept. One that is there
//      and does not load, or names another map, stops the command: nothing more is written.
//   3. THE SIGNED LOG'S FOLDER, outside the project: --state, or a folder under ~/.gatecheck/state/ named after the
//      project. The key that signs the log is made there, for its owner only. Only its public half and its
//      fingerprint are ever read out. A folder inside the project is refused: a commit could carry the key away.
//   4. WHAT YOU SEND THE CLIENT, in gatecheck-for-client/ in the project (or --out): message.txt, your own
//      statement in plain words, and map-in-plain-words.txt, one line for each folder. A file there that you
//      changed by hand is kept and not written over. The message promises nothing this part cannot make: only where
//      the paid part stands beside this file (6.) does it speak of a signed record and show the key's line. Without
//      it the message says what was set up here: the map, both walls, and the check that ends on READY.
//   5. BOTH WALLS, TOGETHER, by the settings command (project-settings.ts beside this file): the hook on tool calls
//      and on prompts with the setting that goes with it, and the rules in `permissions.deny`. Never one without the
//      other. --shared writes .claude/settings.json (the file a repository shares) and not settings.local.json.
//   6. THE PAGE FOR THE CLIENT, when the command that makes it stands beside this file. It is the paid part and is
//      started as a command of its own; this file imports nothing of it. Where it is not there, one line says so.
//   7. THE CHECK, by the same function the settings command checks with: the hook is on tool calls, it loads THIS
//      config, both parts of the stop before the model are there, and the rules the map asks for today are in
//      `permissions.deny`. THE LAST LINE IS `READY` OR `NOT READY: <what is missing, and the one command to run>`.
//      Exit 0 only for READY.
// Doing it twice is the same as doing it once: every file it writes is the same, byte for byte. The one thing a
// second run changes is the paid page, which carries the minute it was made.
// CHECK. Reads, writes nothing, and ends with the same last line.
// UNDO. Takes out what the set-up put in: its entries in the settings (by the settings command's own --remove), the
// files for the client, and the config and the map ONLY when the set-up wrote them and they are as it wrote them
// (the note .gatecheck/setup.json holds their fingerprints). A file you changed is kept and named. A settings file
// nobody changed since is given back BYTE FOR BYTE: its text from before the set-up is kept beside the signed log,
// outside the project and for its owner only, until then. Nothing else is removed, and the signed log and its key are
// never touched: they are outside the project and a record is made from them. The last line is `UNDONE` or
// `NOT UNDONE: <why>`; exit 0 for UNDONE. Where nothing of a set-up is left, it says so and exits 0.
// MARKERS IN CLOSED FOLDERS (--tripwire, src/tripwire.ts). OFF unless asked. With it the set-up puts one file,
// gatecheck-marker.txt, with a random marker of its own, into each folder the map closes to read today (the
// project's top too, when the map's rest closes it), and the SHA-256 of each marker into .gatecheck/tripwires.json,
// which the hook reads for every call. Both are kept out of git by a block of the repository's own .git/info/exclude,
// never .gitignore. It never puts a marker into an open folder, into a path that is not a folder of the project (a
// file, a link, nothing), or over a file of that name that is not its own marker. A later set-up keeps the markers
// in step with the map: a folder that is open now loses its marker, a folder closed since gets one. --no-tripwire
// takes them all out; so does --undo. --check says, for each marker, whether it is there and kept out of git. The
// message for the client says that the files are there. WHY OFF BY DEFAULT: it writes files into the client's
// closed folders, which git does not take but a build, a copy, an archive or a deploy of untracked files can; and
// it has been run against one AI tool only (the live run, live-tripwire.sh, in the repository). It goes with no
// client (--secrets): that map closes no folder.
// WHAT THIS DOES NOT DO: SETUP_DOES_NOT in src/setup.ts, printed at every set-up. It makes no network call.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { command, shown, typed } from "../src/door.ts";
import { HOOK_STARTER } from "../src/hook-file.ts";
import { loadOrCreateReportKey, publicBytes } from "../src/lines.ts";
import { loadMap, mapDirection, readMapSetting, realOf } from "../src/map-calls.ts";
import { MAP_FILE, mapFingerprint, mapProblem, mapStop, writtenTwice, type Act, type ProjectMap } from "../src/map.ts";
import { MARKER_FILE, OWN_BLOCK, TRIPWIRES_FILE, TRIPWIRE_DOES_NOT, loadTripwires, markerHash, markerIn, markerPath, markerText, newMarker, tripwiresText, withExcludeBlock, withTripwireMessage, withoutExcludeBlock, type Tripwire } from "../src/tripwire.ts";
import { SETTINGS_NOTE, checkSetUp, denyOf, denyState, mapDenyRules, programsGone, readSettingsNote, readSetUp, trafficSet, type Lister, type SetUpCheck } from "../src/project-settings.ts";
import { hybridFingerprint, hybridPublic } from "../src/hybrid.ts";
import { whyNotLoaded } from "../src/packages.ts";
import { namedByInstructions } from "../src/instructions.ts";
import { canonicalJson, rulesFingerprint } from "../src/rules.ts";
import { TRAFFIC_ENV } from "../src/repository.ts";
import { CODEX_ALWAYS, CODEX_FOLDER, CODEX_HOOKS_FILE, CODEX_PROJECT_CONFIG, CODEX_SETUP_DOES_NOT, codexClientMessage, codexHookCommand, codexHookEntry, codexHooksOff, codexHooksText, codexLastLine, codexProjectTrust, codexVerdict, readCodexSetUp, withCodexHook, withoutCodexHook, type CodexFound } from "../src/setup-codex.ts";
import { GEMINI_ALWAYS, GEMINI_FOLDER, GEMINI_SETTINGS_FILE, GEMINI_SETUP_DOES_NOT, geminiClientMessage, geminiFolderTrust, geminiHookCommand, geminiHookEntry, geminiHooksOff, geminiLastLine, geminiSettingsText, geminiTrustOff, geminiVerdict, readGeminiSetUp, withGeminiHook, withoutGeminiHook, type GeminiFound } from "../src/setup-gemini.ts";
import { QWEN_ALWAYS, QWEN_FOLDER, QWEN_SETTINGS_FILE, QWEN_SETUP_DOES_NOT, qwenClientMessage, qwenFolderTrust, qwenHookEntry, qwenHooksOff, qwenLastLine, qwenLauncherCommand, qwenLauncherFile, qwenLauncherText, qwenTrustOn, qwenVerdict, readQwenLauncher, readQwenSetUp, type QwenFound } from "../src/setup-qwen.ts";
import { OPENCODE_ALWAYS, OPENCODE_FOLDER, OPENCODE_PLUGIN_FILE, OPENCODE_SETUP_DOES_NOT, opencodeClientMessage, opencodeLastLine, opencodePluginText, opencodeVerdict, readOpencodePlugin, type OpencodeFound } from "../src/setup-opencode.ts";
import { SECRETS_LIMITS, SECRET_NAMES } from "../src/secrets.ts";
import { EVERYDAY_DOES_NOT, EVERYDAY_NOT_NOW, LEVEL_DOES_NOT, LEVEL_WORDS, everydayHolds, isLevel, type Level } from "../src/everyday.ts";
import { PROGRAMS_DOES_NOT, PROGRAMS_FOLDER_DOES_NOT, PROGRAMS_ON, PROGRAMS_SECRETS_DOES_NOT, closesFolder, wallGap } from "../src/system-wall.ts";
import { CLIENT_FOLDER, CONFIG_FILE, MESSAGE_FILE, MESSAGE_LIMITS, OPEN_SESSION_LINE, PAGE_FILES, PAID_LINE, PLAIN_FILE, SECRETS_MODE_LINE, SECRETS_SETUP_DOES_NOT, SETUP_DOES_NOT, SETUP_NOTE, STARTS, START_WORDS, clientMessage, closedEverywhere, lastLine, newConfig, newMap, plainLines, readFolder, readOpen, readSetupNote, setupNoteText, shortAnswers, verdict, withClosed, withCommands, withPrograms, type Found, type SetupNote, type SigningKey, type Start } from "../src/setup.ts";

const USAGE = [
  "usage: setup <project folder> [--start closed|ask|read|open] [--open <folder>[:read|change]]... [--close <folder>[:ask]]... [--run <exact command>]... [--programs] [--contact <role>] [--state <folder>] [--shared] [--out <folder>] [--agent claude|codex|gemini|qwen|opencode] [--no-secrets] [--level strict|everyday] [--tripwire | --no-tripwire] [--all]",
  "       setup <project folder> --secrets [--programs] [--level everyday|strict] [--state <folder>] [--shared | --agent codex|gemini|qwen|opencode] [--all]",
  "       setup <project folder> --check",
  "       setup <project folder> --undo",
].join("\n");
const say = (line = "") => console.log(line);
/** The whole account, printed only with --all. Without it the set-up prints one screen: what the AI may do, what was
 *  written, the limits, the commands that go with it, and the last line. */
let all = false;
const more = (line = "") => {
  if (all) say(line);
};
/** What a person must see before they trust the last line: printed right above it, and counted in it. */
const notes: string[] = [];
const heed = (line: string) => void notes.push(line);
/** The command ends not ready: why, in plain words, as the last line. Exit 2 for a command line that cannot be read. */
const notReady = (why: string, exit = 1): never => {
  if (exit === 2) console.error(USAGE);
  say(`NOT READY: ${why}`);
  process.exit(exit);
};
/** Why a file could not be read or written, in words. */
const WHY: Record<string, string> = { EACCES: "permission denied", EPERM: "permission denied", EROFS: "the disk is read-only", ENOSPC: "the disk is full" };
/** What goes wrong on the disk in the middle of the work ends the command in one line too, never in Node's own account. */
process.on("uncaughtException", (e: NodeJS.ErrnoException) => {
  if (typeof e.code !== "string" || typeof e.path !== "string") {
    console.error(e.stack ?? String(e));
    process.exit(1);
  }
  say(`${process.argv.includes("--undo") ? "NOT UNDONE" : "NOT READY"}: ${shown(e.path)}: ${WHY[e.code] ?? e.code}. The work stopped there. Mend that and run the same command again${process.argv.includes("--undo") || process.argv.includes("--check") ? "" : `, or take out what was written: ${command(fileURLToPath(import.meta.url), [...process.argv.slice(2, 3).map((p) => typed(resolve(p))), "--undo"])}`}.`);
  process.exit(1);
});
// The two large parts are loaded here, where a failure can be said in one line (src/packages.ts).
const notLoaded = (e: unknown): never => notReady(`${whyNotLoaded(e)}. Nothing was written.`);
const { ruleFinder } = await import("../src/replay.ts").catch(notLoaded);
const { fromHome } = await import("../src/hook.ts").catch(notLoaded);
const argv = process.argv.slice(2);
const flags = new Set<string>(), valued: Record<string, string> = {}, opened: string[] = [], closing: string[] = [], runs: string[] = [], rest: string[] = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--all") all = true;
  else if (["--shared", "--check", "--undo", "--secrets", "--no-secrets", "--tripwire", "--no-tripwire", "--programs"].includes(a)) flags.add(a);
  else if (a === "--open") opened.push(argv[++i] ?? notReady(`--open names no folder. Nothing was written.`, 2));
  else if (a === "--close") closing.push(argv[++i] ?? notReady(`--close names no folder. Nothing was written.`, 2));
  else if (a === "--run") runs.push(argv[++i] ?? notReady(`--run names no command. Nothing was written.`, 2));
  else if (["--start", "--contact", "--state", "--out", "--agent", "--level"].includes(a)) valued[a] = a in valued ? notReady(`${a} is given twice. Nothing was written.`, 2) : (argv[++i] ?? notReady(`${a} has no value. Nothing was written.`, 2));
  else if (a.startsWith("--")) notReady(`the command line holds something this command does not know (${a.slice(0, 40)}). Nothing was written.`, 2);
  else rest.push(a);
}
if (rest.length !== 1) notReady(`name one project folder. Nothing was written.`, 2);
// The AI tool: said with --agent, or (for --check and --undo) read from the note of the set-up further down.
const agentAsked = valued["--agent"];
delete valued["--agent"];
if (agentAsked !== undefined && !["claude", "claude-code", "codex", "gemini", "qwen", "opencode"].includes(agentAsked)) notReady(`--agent is claude, codex, gemini, qwen or opencode. It was "${agentAsked.slice(0, 40)}". Nothing was written.`, 2);
if ((flags.has("--check") || flags.has("--undo")) && (flags.size !== 1 || opened.length || closing.length || runs.length || Object.keys(valued).length)) notReady(`--check and --undo take the project folder and nothing else. Nothing was written.`, 2);
/** For a developer with no client: one fixed map, and nothing written for a client. */
const secretsOnly = flags.has("--secrets");
if (secretsOnly && (flags.has("--no-secrets") || opened.length || closing.length || ["--start", "--contact", "--out"].some((o) => o in valued))) notReady(`--secrets writes one fixed map (everything allowed, the secret files closed) and nothing for a client: it goes with --level, --state, --shared, --agent codex, --agent gemini, --agent qwen and --agent opencode, and with no other option. Nothing was written.`, 2);
if (flags.has("--tripwire") && flags.has("--no-tripwire")) notReady(`--tripwire puts the markers in and --no-tripwire takes them out: give one of the two. Nothing was written.`, 2);
if (secretsOnly && flags.has("--tripwire")) notReady(`--tripwire puts a marker into each folder the map closes, and the map --secrets writes closes no folder (only secret files, by name). Nothing was written.`, 2);
for (const c of runs) if (c === "" || c.trim() !== c || c.length > 500 || /[\r\n]/.test(c)) notReady(`--run takes one command line as it is typed: no space at an end, one line, at most 500 characters. Nothing was written.`, 2);
const levelAsked = valued["--level"];
if (levelAsked !== undefined && !isLevel(levelAsked)) notReady(`--level is everyday or strict. It was "${levelAsked.slice(0, 40)}". Nothing was written.`, 2);
/** How the hook reads a shell command, for a config this command writes: everyday for --secrets, strict otherwise. */
const level: Level = (levelAsked as Level | undefined) ?? (secretsOnly ? "everyday" : "strict");
if (runs.length && level === "everyday") notReady(`--run lists a command for the strict level, and at the everyday level every program already runs. Nothing was written.`, 2);

/** The third wall (src/system-wall.ts): Claude Code's own sandbox, so that programs run and still cannot open what is closed. */
const programsAsked = flags.has("--programs");

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isFolder = (at: string) => existsSync(at) && statSync(at).isDirectory();
const real = (at: string) => {
  try {
    return realpathSync(at);
  } catch {
    return resolve(at);
  }
};
if (!isFolder(rest[0])) notReady(`${rest[0]} is not a folder. Name the project's folder. Nothing was written.`, 2);
const project = resolve(rest[0]);
const mapAt = join(project, MAP_FILE), configAt = join(project, CONFIG_FILE), noteAt = join(project, SETUP_NOTE);
const here = dirname(fileURLToPath(import.meta.url));
const settingsCommand = join(here, "project-settings.ts"), mapCommand = join(here, "map.ts"), pageCommand = join(here, "client-answer.ts");
/** Whether the paid part stands beside this file. It decides two things and no more: whether the page for the client
 *  is made, and whether the message speaks of a signed record (making one a client can open is the paid part). */
const paidThere = existsSync(pageCommand);

const print = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const printOf = (at: string): string | null => {
  try {
    return print(readFileSync(at));
  } catch {
    return null;
  }
};
const json = (at: string): unknown => {
  try {
    return JSON.parse(readFileSync(at, "utf8"));
  } catch {
    return undefined;
  }
};
/** One of this folder's commands, started as a process of its own, with what it printed. */
const run = (script: string, args: string[]) => spawnSync(process.execPath, [...process.execArgv, script, ...args], { encoding: "utf8", timeout: 120_000 });
/** What stands in a folder of the project today, by name. A link is not followed: it counts as a file. */
const lister = (top: string): Lister => (folder) => {
  try {
    return readdirSync(join(top, folder), { withFileTypes: true }).map((e) => ({ name: e.name, folder: e.isDirectory() })).sort((a, b) => (a.name < b.name ? -1 : 1));
  } catch {
    return null;
  }
};
const settingsFiles = () => [join(project, ".claude", "settings.json"), join(project, ".claude", "settings.local.json")].filter((name) => existsSync(name)).map((name) => ({ name, value: json(name) }));

/** Why the map on the disk cannot be used: "absent", a few words, or null. */
function mapWhy(): string | null {
  if (!existsSync(mapAt)) return "absent";
  const v = json(mapAt);
  return v === undefined ? "it is not valid JSON" : (writtenTwice(readFileSync(mapAt, "utf8")) ?? mapProblem(v));
}
/** Why the hook's config on the disk cannot be used: "absent", a few words, or null. It must be what the hook
 *  loads, and it must name the map at the top of THIS project. */
function configWhy(): string | null {
  if (!existsSync(configAt)) return "absent";
  const config = json(configAt);
  if (!isObject(config)) return "it is not a JSON object";
  const twice = writtenTwice(readFileSync(configAt, "utf8"));
  if (twice !== null) return twice;
  if (!isObject(config.policy) || !Array.isArray(config.tools)) return 'it needs "policy" and "tools"';
  if (!("map" in config)) return 'it names no "map"';
  const setting = readMapSetting(config.map);
  if ("problem" in setting) return setting.problem;
  if (real(isAbsolute(setting.file) ? setting.file : resolve(project, setting.file)) !== real(mapAt)) return "it names a map that is not this project's";
  try {
    rulesFingerprint(config, loadMap(config.map, configAt).value ?? null);
    ruleFinder(config.tools as never);
  } catch (e) {
    return `its rules do not load: ${(e as Error).message.replace(/\s+/g, " ").slice(0, 200)}`;
  }
  return null;
}
/** Why this machine cannot start Claude Code's sandbox, or null. On Linux its two programs are looked for, and one is
 *  started on `true`; on a Mac the sandbox is a part of the system, and was never tried by us. */
function systemGap(): string | null {
  if (process.platform === "darwin") return null;
  if (process.platform !== "linux") return "Claude Code has no sandbox for commands on this system";
  const there = (name: string) => (process.env.PATH ?? "").split(":").some((d) => d !== "" && existsSync(join(d, name)));
  const gone = [["bwrap", "bubblewrap"], ["socat", "socat"]].filter(([name]) => !there(name)).map(([, packed]) => packed);
  if (gone.length) return `this machine lacks ${gone.join(" and ")}, which Claude Code's sandbox needs. Install ${gone.length > 1 ? "both" : "it"} (for example: sudo apt install ${gone.join(" ")}) and run this again`;
  const tried = spawnSync("bwrap", ["--ro-bind", "/", "/", "--dev", "/dev", "--unshare-net", "true"], { encoding: "utf8", timeout: 20_000 });
  return tried.status === 0 ? null : "bubblewrap is on this machine and could not start. On Ubuntu a rule of AppArmor can stop it: Claude Code's page \"sandbox-troubleshooting\" has the way out";
}
/** The folder of the signed log a config names, from the root, or null. */
const stateIn = (config: Record<string, unknown>): string | null => (typeof config.state === "string" ? fromHome(config.state) : null);
/** What is read of the project, for the verdict. */
function found(): Found {
  const files = settingsFiles().filter((f) => isObject(f.value)), at = new Date();
  const ours = (top: string) => Object.values(readSettingsNote(json(join(top, SETTINGS_NOTE)))).flatMap((n) => n.deny);
  const check: SetUpCheck = checkSetUp(files, project, { rules: (path) => json(path), map: loadMap, lister, ours, real, there: existsSync, wall: (m, top, rulesAt, config) => systemGap() ?? wallGap(m, at, { top, configAt: rulesAt, state: stateIn(config), ...(process.env.CLAUDE_CONFIG_DIR ? { configDir: process.env.CLAUDE_CONFIG_DIR } : {}) }) }, at);
  const map = mapWhy();
  // The second wall, counted from this project's own map whether or not a hook names it yet.
  let deny: Found["deny"] = null;
  if (map === null) {
    const want = mapDenyRules(json(mapAt) as ProjectMap, at, lister(project)), state = denyState(want, denyOf(files), ours(project));
    deny = { want: want.deny.length, missing: state.missing.length, stale: state.stale.length };
  }
  return { map, config: configWhy(), check, ours: (path) => real(resolve(project, path)) === real(configAt), gone: programsGone(check.setUp, existsSync).map(shown), deny };
}
const note = (): SetupNote | null => readSetupNote(json(noteAt));
/** Whether this run is about Codex: --agent says so. Without it a set-up is for Claude Code, and --check and --undo
 *  read the tool from the note of the set-up. */
const codex = agentAsked !== undefined ? agentAsked === "codex" : (flags.has("--check") || flags.has("--undo")) && note()?.codex !== undefined;
if (codex && flags.has("--shared")) notReady(`--shared names a settings file of Claude Code. For Codex the hook goes into ${CODEX_HOOKS_FILE}. Nothing was written.`, 2);
/** The same for Gemini CLI. A project is set up for one tool, so at most one of the two is true. */
const gemini = agentAsked !== undefined ? agentAsked === "gemini" : (flags.has("--check") || flags.has("--undo")) && note()?.gemini !== undefined;
if (gemini && flags.has("--shared")) notReady(`--shared names a settings file of Claude Code. For Gemini CLI the hook goes into ${GEMINI_SETTINGS_FILE}. Nothing was written.`, 2);
const geminiAt = join(project, GEMINI_SETTINGS_FILE);
/** The same for OpenCode. A project is set up for one tool, so at most one of the three is true. */
const opencode = agentAsked !== undefined ? agentAsked === "opencode" : (flags.has("--check") || flags.has("--undo")) && note()?.opencode !== undefined;
if (opencode && flags.has("--shared")) notReady(`--shared names a settings file of Claude Code. For OpenCode the plugin goes into ${OPENCODE_PLUGIN_FILE}. Nothing was written.`, 2);
const pluginAt = join(project, OPENCODE_PLUGIN_FILE);
const textOf = (at: string): string | null => {
  try {
    return readFileSync(at, "utf8");
  } catch {
    return null;
  }
};
/** What is read of a project set up for OpenCode, for the verdict (src/setup-opencode.ts). Nothing of the person's
 *  own OpenCode settings is read: no file there was found that switches a project's plugin off. */
function foundOpencode(): OpencodeFound {
  const plugin = existsSync(pluginAt) ? readOpencodePlugin(textOf(pluginAt)) : null;
  const named = plugin !== null && plugin.ours ? plugin : null;
  return {
    map: mapWhy(),
    config: configWhy(),
    plugin: plugin === null ? "absent" : named === null ? "not ours" : { node: named.node, hook: named.hook, config: named.config },
    ours: (path) => isAbsolute(path) && real(path) === real(configAt),
    gone: named === null ? [] : [...new Set([named.node, named.hook].filter((program) => !isAbsolute(program) || !existsSync(program)).map(shown))],
  };
}
/** Gemini CLI's own folder on this machine, as its pages give it: .gemini in $GEMINI_CLI_HOME, or in the home folder. */
const geminiHome = () => join(process.env.GEMINI_CLI_HOME ? resolve(process.env.GEMINI_CLI_HOME) : homedir(), ".gemini");
/** What is read of a project set up for Gemini CLI, for the verdict (src/setup-gemini.ts). Of the person's own
 *  settings, three things are read and none is printed. */
function foundGemini(): GeminiFound {
  const settings = existsSync(geminiAt) ? json(geminiAt) : undefined;
  const setUp = readGeminiSetUp(settings);
  const own = join(geminiHome(), "settings.json"), ownValue = existsSync(own) ? json(own) : undefined;
  const list = process.env.GEMINI_CLI_TRUSTED_FOLDERS_PATH ? resolve(process.env.GEMINI_CLI_TRUSTED_FOLDERS_PATH) : join(geminiHome(), "trustedFolders.json");
  const said = !existsSync(list) ? null : geminiFolderTrust(json(list), project, real);
  const off = [[GEMINI_SETTINGS_FILE, settings], [shown(own), ownValue]].flatMap(([name, v]) => {
    const o = geminiHooksOff(v, setUp.names);
    return o === "all" ? [`${name as string} sets \`hooksConfig.enabled\` to false`] : o === "this" ? [`${name as string} lists this hook in \`hooksConfig.disabled\``] : [];
  });
  return {
    map: mapWhy(),
    config: configWhy(),
    settingsFile: !existsSync(geminiAt) ? "absent" : isObject(settings) ? null : "it is not a JSON object",
    setUp,
    ours: (path) => isAbsolute(path) && real(path) === real(configAt),
    gone: [...new Set(setUp.programs.filter((program) => !isAbsolute(program) || !existsSync(program)).map(shown))],
    off,
    trust: geminiTrustOff(ownValue) ? "off" : existsSync(own) && ownValue === undefined ? "unread" : said === "unread" ? "unread" : said ?? "not listed",
    trustFile: shown(list),
  };
}
/** The same for Qwen Code. */
const qwen = agentAsked !== undefined ? agentAsked === "qwen" : (flags.has("--check") || flags.has("--undo")) && note()?.qwen !== undefined;
if (qwen && flags.has("--shared")) notReady(`--shared names a settings file of Claude Code. For Qwen Code the hook goes into ${QWEN_SETTINGS_FILE}. Nothing was written.`, 2);
const qwenAt = join(project, QWEN_SETTINGS_FILE);
/** This project's part of the name of the file that starts the hook (src/setup-qwen.ts): from its path, not its name. */
const qwenId = print(real(project)).slice(0, 12);
/** Qwen Code's own folder on this machine: $QWEN_HOME (read from the folder the command runs in, with ~ for the home
 *  folder), or .qwen in the home folder. */
const qwenHome = () => {
  const q = process.env.QWEN_HOME;
  return q ? resolve(q === "~" || q.startsWith("~/") ? join(homedir(), q.slice(1)) : q) : join(homedir(), ".qwen");
};
/** The starter of an id (src/setup-qwen.ts, `qwenLauncherFile`): where it stands on this machine, and its text. */
const qwenLauncher = (id: string) => {
  const at = join(homedir(), qwenLauncherFile(id));
  return { at, text: existsSync(at) ? textOf(at) : null };
};
/** What is read of a project set up for Qwen Code, for the verdict (src/setup-qwen.ts). Of the person's own settings,
 *  three things are read and none is printed. hookApprovals.json is not read. */
function foundQwen(): QwenFound {
  const settings = existsSync(qwenAt) ? json(qwenAt) : undefined;
  const setUp = readQwenSetUp(settings, qwenLauncher);
  const own = join(qwenHome(), "settings.json"), ownValue = existsSync(own) ? json(own) : undefined;
  const list = process.env.QWEN_CODE_TRUSTED_FOLDERS_PATH ? resolve(process.env.QWEN_CODE_TRUSTED_FOLDERS_PATH) : join(qwenHome(), "trustedFolders.json");
  const said = !existsSync(list) ? null : qwenFolderTrust(json(list), project, real);
  const off = [[QWEN_SETTINGS_FILE, settings], [shown(own), ownValue]].flatMap(([name, v]) => {
    const o = qwenHooksOff(v, setUp.names);
    return o === "all" ? [`${name as string} sets \`disableAllHooks\` to true`] : o === "this" ? [`${name as string} lists this hook in \`hooks.disabled\``] : o === "key" ? [`${name as string} lists a key of a hook on every tool call in \`hooks.disabled\`, which this check cannot tell from this hook's`] : [];
  });
  return {
    map: mapWhy(),
    config: configWhy(),
    settingsFile: !existsSync(qwenAt) ? "absent" : isObject(settings) ? null : "it is not a JSON object",
    setUp,
    ours: (path) => isAbsolute(path) && real(path) === real(configAt),
    gone: [...new Set(setUp.programs.filter((program) => !isAbsolute(program) || !existsSync(program)).map(shown))],
    off,
    named: mapWhy() === null ? namedByInstructions(project, json(mapAt) as ProjectMap, new Date()) : [],
    trust: existsSync(own) && ownValue === undefined ? "unread" : !qwenTrustOn(ownValue) ? "off" : said === "unread" ? "unread" : said ?? "not listed",
    trustFile: shown(list),
  };
}
const thisTool = codex ? "Codex" : gemini ? "Gemini CLI" : qwen ? "Qwen Code" : opencode ? "OpenCode" : "Claude Code";
const hooksAt = join(project, CODEX_HOOKS_FILE);
/** Codex's own folder on this machine, as its pages give it: $CODEX_HOME, or .codex in the home folder. */
const codexHome = () => (process.env.CODEX_HOME ? resolve(process.env.CODEX_HOME) : join(homedir(), ".codex"));
/** Whether a folder is the top of a git repository: its .git is a file (a work tree) or a folder with a HEAD, as git
 *  itself asks. An empty folder of that name is not one. */
const isRepository = (at: string): boolean => existsSync(join(at, ".git")) && (!isFolder(join(at, ".git")) || existsSync(join(at, ".git", "HEAD")));
/** The top of the git repository the project stands in, when that is another folder: the nearest folder above it
 *  that holds `.git`. Codex 0.177.4 read a project's hook when its own config listed either folder as trusted. */
const gitTop = (): string | null => {
  for (let at = dirname(real(project)); ; at = dirname(at)) {
    if (isRepository(at)) return at;
    if (dirname(at) === at) return null;
  }
};
/** What is read of a project set up for Codex, for the verdict (src/setup-codex.ts). */
function foundCodex(): CodexFound {
  const text = (at: string): string | null | undefined => {
    if (!existsSync(at)) return undefined;
    try {
      return readFileSync(at, "utf8");
    } catch {
      return null;
    }
  };
  const hooks = existsSync(hooksAt) ? json(hooksAt) : undefined;
  const setUp = readCodexSetUp(hooks);
  const own = join(codexHome(), "config.toml"), ownText = text(own), projectText = text(join(project, CODEX_PROJECT_CONFIG));
  const folders = [...new Set([project, real(project), ...(isRepository(project) ? [] : [gitTop()].filter((t): t is string => t !== null))])];
  const said = typeof ownText === "string" ? codexProjectTrust(ownText, folders) : null;
  return {
    map: mapWhy(),
    config: configWhy(),
    hooksFile: !existsSync(hooksAt) ? "absent" : isObject(hooks) ? null : "it is not a JSON object",
    setUp,
    ours: (path) => isAbsolute(path) && real(path) === real(configAt),
    gone: [...new Set(setUp.programs.filter((program) => !isAbsolute(program) || !existsSync(program)).map(shown))],
    off: [...(typeof ownText === "string" && codexHooksOff(ownText) ? [shown(own)] : []), ...(typeof projectText === "string" && codexHooksOff(projectText) ? [CODEX_PROJECT_CONFIG] : [])],
    trust: ownText === null ? "unread" : said ?? "not listed",
    trustFile: shown(own),
  };
}
// ── The markers in the closed folders (--tripwire, src/tripwire.ts). ─────────────────────────────────────────────
const tripwiresAt = join(project, TRIPWIRES_FILE);
const gitLine = (args: string[]): string | null => {
  const r = spawnSync("git", ["-C", project, ...args], { encoding: "utf8", timeout: 20_000 });
  return r.status === 0 ? r.stdout.trim() : null;
};
/** The repository the project stands in: its top folder and its own exclude file. null: not in one, or no git. */
const gitPlace = (): { top: string; exclude: string } | null => {
  const top = gitLine(["rev-parse", "--show-toplevel"]), exclude = gitLine(["rev-parse", "--path-format=absolute", "--git-path", "info/exclude"]);
  return top && exclude ? { top, exclude } : null;
};
/** A path of the project as git names it: from the top of the repository. */
const fromGitTop = (top: string, path: string) => relative(real(top), join(real(project), path)).split(sep).join("/");
/** The folders that get a marker: the map's rest ("") and each folder of its list whose marker file the map closes
 *  to read at `at`, and that stands on the disk as a folder of the project, not through a link. `skipped`: closed
 *  parts that get none, and why. */
function closedFolders(map: ProjectMap, at: Date): { folders: string[]; skipped: string[] } {
  const folders: string[] = [], skipped: string[] = [], top = real(project);
  for (const folder of ["", ...map.folders.map((f) => f.path)]) {
    if (mapStop(map, markerPath(folder), "read", at) === null) continue; // open: never a marker
    const name = folder === "" ? "the project's top folder" : `"${folder}"`, dir = join(project, folder);
    let isDir = false;
    try {
      isDir = lstatSync(dir).isDirectory();
    } catch {
      skipped.push(`${name}: nothing stands there`);
      continue;
    }
    if (!isDir) skipped.push(`${name}: it is a file or a link, not a folder`);
    else if (real(dir) !== (folder === "" ? top : join(top, folder.replace(/\/$/, "")))) skipped.push(`${name}: a link leads to it`);
    else folders.push(folder);
  }
  return { folders, skipped };
}
/** Takes out the marker of `folder` when its file holds the marker whose hash is `sha256`. A file that holds
 *  anything else is kept, and said. */
function takeMarker(folder: string, sha256: string, kept: string[]): void {
  const at = join(project, markerPath(folder)), text = textOf(at);
  if (text === null) return;
  const m = markerIn(text);
  if (m !== null && markerHash(m) === sha256) rmSync(at);
  else kept.push(`${markerPath(folder)} (it is not the marker the set-up put there, so it was not removed)`);
}
/** Writes the block of .git/info/exclude for these paths of the project (none: the block is taken out). Says what it did. */
function excludeMarkers(paths: string[]): string {
  const git = gitPlace();
  if (git === null) return "not in a git repository (or git is not on this machine): there is nothing to keep them out of";
  const was = textOf(git.exclude) ?? "", next = withExcludeBlock(was, paths.map((p) => fromGitTop(git.top, p)));
  if (next !== was) {
    mkdirSync(dirname(git.exclude), { recursive: true });
    writeFileSync(git.exclude, next);
  }
  return paths.length ? `Kept out of git by the repository's own exclude file (${shown(git.exclude)}), never .gitignore` : "The set-up's block in git's exclude file was taken out";
}
/** The set-up's own files in git's exclude file, or (none) their block out of it. True when the file is as asked. */
function excludeOwn(paths: string[]): boolean {
  const git = gitPlace();
  if (git === null) return false;
  try {
    const was = textOf(git.exclude), next = withExcludeBlock(was ?? "", paths.map((p) => fromGitTop(git.top, p) + (p.endsWith("/") ? "/" : "")), OWN_BLOCK);
    if (next !== (was ?? "")) {
      mkdirSync(dirname(git.exclude), { recursive: true });
      writeFileSync(git.exclude, next);
    }
    return true;
  } catch {
    return false; // a repository this person cannot write to: the set-up says to keep the files out by hand
  }
}
/** Every marker out, tripwires.json out, the exclude block out. Returns the files it kept. */
function takeAllMarkers(): string[] {
  const kept: string[] = [], set = loadTripwires(project);
  for (const m of set?.markers ?? []) takeMarker(m.folder, m.sha256, kept);
  if (set?.problem) kept.push(`${TRIPWIRES_FILE} (it could not be read: ${set.problem}; a ${MARKER_FILE} it named stays where it is)`);
  else rmSync(tripwiresAt, { force: true });
  const git = gitPlace();
  if (git !== null) {
    const was = textOf(git.exclude);
    if (was !== null && withoutExcludeBlock(was) !== was) writeFileSync(git.exclude, withoutExcludeBlock(was));
  }
  return kept;
}
/** The markers in step with the map today: one in each closed folder, none in an open one. Returns the lines to say. */
function syncMarkers(map: ProjectMap, at: Date): string[] {
  const lines: string[] = [], kept: string[] = [], before = loadTripwires(project);
  if (before?.problem) return [`Markers in closed folders: NOT WRITTEN. ${TRIPWIRES_FILE} is there and cannot be read (${before.problem}). Nothing was changed. Move it away, then run this again.`];
  const old = new Map((before?.markers ?? []).map((m) => [m.folder, m.sha256]));
  const { folders, skipped } = closedFolders(map, at);
  const next: Tripwire[] = [];
  let placed = 0;
  for (const folder of folders) {
    const file = join(project, markerPath(folder)), text = textOf(file);
    if (text !== null || existsSync(file)) {
      const m = text === null ? null : markerIn(text);
      if (m !== null) next.push({ folder, sha256: markerHash(m) });
      else kept.push(`${markerPath(folder)} is there and is not a marker of the set-up, so it was not written over, and ${folder === "" ? "the project's top folder" : `"${folder}"`} has no marker`);
      continue;
    }
    const marker = newMarker();
    writeFileSync(file, markerText(marker), { flag: "wx", mode: 0o644 });
    next.push({ folder, sha256: markerHash(marker) });
    placed++;
  }
  // A folder that is open now, or no longer in the map, loses its marker.
  let taken = 0;
  for (const [folder, sha256] of old) if (!folders.includes(folder)) (takeMarker(folder, sha256, kept), taken++);
  if (next.length) {
    mkdirSync(dirname(tripwiresAt), { recursive: true });
    if (textOf(tripwiresAt) !== tripwiresText(next)) writeFileSync(tripwiresAt, tripwiresText(next));
  } else rmSync(tripwiresAt, { force: true });
  lines.push(`Markers in closed folders: ${next.length} (${placed} new, ${next.length - placed} kept${taken ? `, ${taken} taken out of a folder that is open now` : ""}), each a ${MARKER_FILE} with a random marker; the hook matches on their hashes in ${TRIPWIRES_FILE}.`);
  lines.push(`  ${excludeMarkers(next.length ? [...next.map((m) => markerPath(m.folder)), TRIPWIRES_FILE] : [])}.`);
  for (const k of skipped) lines.push(`  NO MARKER: ${k}.`);
  for (const k of kept) lines.push(`  KEPT: ${k}.`);
  return lines;
}
/** What --check says of the markers: for each, whether it is there, armed today and kept out of git. */
function markerLines(): string[] {
  const set = loadTripwires(project);
  if (set === null) return ["Markers in closed folders: none (the set-up ran without --tripwire)."];
  if (set.problem) return [`Markers in closed folders: ${TRIPWIRES_FILE} cannot be read (${set.problem}), so the hook arms no marker.`];
  const map = json(mapAt), reads = mapProblem(map) === null, now = new Date(), git = gitPlace();
  const out = [`Markers in closed folders (${set.markers.length}):`];
  for (const m of set.markers) {
    const path = markerPath(m.folder), text = textOf(join(project, path)), inside = text === null ? null : markerIn(text);
    const there = inside !== null && markerHash(inside) === m.sha256, closed = reads && mapStop(map, path, "read", now) !== null;
    out.push(`  ${there ? "yes" : "NO "}  ${path}: ${there ? "its marker is there" : "its marker is missing or changed; run the set-up again"}`);
    out.push(`  ${closed ? "yes" : "NO "}  ${path}: ${closed ? "armed, the map closes it today" : "not armed, the map opens it today; run the set-up again to take it out"}`);
    if (git !== null) {
      const name = fromGitTop(git.top, path);
      const tracked = spawnSync("git", ["-C", project, "ls-files", "--error-unmatch", "--", name], { stdio: "ignore" }).status === 0;
      const ignored = spawnSync("git", ["-C", project, "check-ignore", "-q", "--no-index", "--", name], { stdio: "ignore" }).status === 0;
      out.push(`  ${ignored && !tracked ? "yes" : "NO "}  ${path}: ${tracked ? "git holds it (added or committed); take it out with git rm --cached" : ignored ? "kept out of git" : "not kept out of git; run the set-up again"}`);
    }
  }
  if (git === null) out.push("  not in a git repository: nothing to keep out of git");
  return out;
}

/** The folder of the signed log, as the hook's config on the disk names it, or null. */
const stateNamed = (): string | null => {
  const c = json(configAt), named = isObject(c) ? c.state : undefined;
  return typeof named === "string" && isAbsolute(fromHome(named)) ? fromHome(named) : null;
};
/** Where the text of a settings file from before the set-up is kept: beside the signed log, so outside the project and
 *  in a folder for its owner only. A settings file can hold a person's own values, so no copy of it goes elsewhere. */
const beforeFile = (state: string, file: string) => join(state, `before-${file.replaceAll("/", "-")}`);
/** Keeps that text, before the first time the set-up writes into the file. Without the file, an old copy goes. */
function keepBefore(state: string | null, file: string): void {
  if (state === null) return;
  const at = join(project, file), copy = beforeFile(state, file);
  if (!existsSync(at)) return void rmSync(copy, { force: true });
  writeFileSync(copy, readFileSync(at), { mode: 0o600 });
}
/** Gives the file back byte for byte, once what the set-up put in was taken out: only when what is left says the same
 *  as the text from before. What anybody changed since stays as it is. The copy goes in both cases. */
function giveBack(file: string): boolean {
  const state = stateNamed(), copy = state === null ? null : beforeFile(state, file), text = copy === null ? null : textOf(copy);
  if (text === null) return false;
  rmSync(copy!, { force: true });
  /** What a settings file says: without members that hold nothing, which taking an entry out can leave or drop. */
  const says = (v: unknown): unknown => (!isObject(v) ? v : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, says(x)]).filter(([, x]) => !(isObject(x) && !Object.keys(x).length) && !(Array.isArray(x) && !x.length))));
  const at = join(project, file), left = existsSync(at) ? json(at) : {};
  try {
    if (!isObject(left) || canonicalJson(says(JSON.parse(text))) !== canonicalJson(says(left))) return false;
  } catch {
    return false;
  }
  if (textOf(at) !== text) {
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, text);
  }
  return true;
}
/** The first of these paths that takes no write, or null. A path that is not there counts by its folder. */
const noWrite = (paths: string[]): string | null => {
  for (const at of paths) {
    if (!existsSync(at)) continue;
    try {
      accessSync(at, isFolder(at) ? constants.W_OK | constants.X_OK : constants.W_OK);
    } catch {
      return at;
    }
  }
  return null;
};
/** What the set-up and --undo write into, whichever tool it is for. */
const written = () => [project, ...[".gatecheck", codex ? CODEX_FOLDER : gemini ? GEMINI_FOLDER : qwen ? QWEN_FOLDER : opencode ? OPENCODE_FOLDER : ".claude"].map((f) => join(project, f)), noteAt, join(project, SETTINGS_NOTE)];

/** The commands the last line can name, with --shared when that is the file this project was set up in. */
const commands = (n: SetupNote | null) => ({
  setup: command(fileURLToPath(import.meta.url), [typed(project), ...(codex ? ["--agent", "codex"] : gemini ? ["--agent", "gemini"] : qwen ? ["--agent", "qwen"] : opencode ? ["--agent", "opencode"] : []), ...(flags.has("--shared") || (n !== null && "settings.json" in n.settings && !("settings.local.json" in n.settings)) ? ["--shared"] : [])]),
  mapCheck: command(mapCommand, ["check", typed(project)]),
  settingsCheck: command(settingsCommand, ["--check", typed(project)]),
});
/** What is true of the project now, that files in place do not show: a folder the map names that is not there, and a
 *  project that is one folder of a larger repository. Said by the set-up and by --check. */
function standing(): void {
  if (mapWhy() === null) {
    const map = json(mapAt) as ProjectMap;
    for (const f of map.folders) if (!existsSync(join(project, f.path))) heed(`"${f.path}" is in the map, and nothing stands there today. Check the spelling: a name with a mistake in it ${mapStop(map, f.path, "read", new Date()) === null ? "opens" : "closes"} nothing.`);
  }
  if (thisTool === "Claude Code") for (const f of settingsFiles()) {
    const own = isObject(f.value) ? trafficSet(f.value) : null;
    if (own !== null && own !== "1") heed(`${TRAFFIC_ENV} is "${own.slice(0, 40)}" in ${relative(project, f.name)}, and it was left as you set it. Claude Code's documentation counts any value that is not empty as "on"; we tested "1" only.`);
  }
  const top = isRepository(project) ? null : gitTop();
  if (top !== null) heed(`this folder is a part of the git repository ${shown(top)}. The set-up holds for ${thisTool} started in this folder. Start it here: started in ${shown(top)}, it may not load this set-up, and then nothing here is closed.`);
}
/** Prints what was checked and the last line, and ends. */
function conclude(): never {
  standing();
  /** The last line, with the notes above it. READY is never said over a note without saying that there is one. */
  function end(line: string, ready: boolean): never {
    for (const n of notes) say(`  NOTE: ${n}`);
    say(notes.length ? line.replace(/^READY( in)?/, (_, more?: string) => `READY, with ${notes.length} note${notes.length === 1 ? "" : "s"} above${more ? ", in" : ""}`) : line);
    process.exit(ready ? 0 : 1);
  }
  const short = !all && !flags.has("--check");
  const parts = (title: string, v: { parts: { name: string; there: boolean }[] }) => {
    const missing = v.parts.filter((p) => !p.there);
    if (short) say(`${title} ${v.parts.length - missing.length} of ${v.parts.length} parts are in place.`);
    else say(title);
    for (const p of short ? missing : v.parts) say(`  ${p.there ? "yes" : "NO "}  ${p.name}`);
  };
  if (existsSync(tripwiresAt)) for (const l of markerLines()) say(l);
  if (qwen) {
    const f = foundQwen(), v = qwenVerdict(f);
    parts("Checked, for Qwen Code:", v);
    const closedNamed = f.named.filter((n) => n.closed).length;
    say(`  ${closedNamed ? "NO " : "yes"}  QWEN.md and AGENTS.md at the top of the project name no closed file with @`);
    for (const n of f.named.filter((x) => !x.closed)) say(`  NOTE: ${n.by} names ${n.file} with @, which is open. Qwen Code fills it in by itself, and an @ line the AI writes into it would be filled in too.`);
    for (const o of v.other) say(`  PROBLEM: ${o}`);
    say("Not shown by these files:");
    for (const l of QWEN_ALWAYS) say(`  ${l}`);
    end(qwenLastLine(f, v, commands(note())), v.ready);
  }
  if (opencode) {
    const f = foundOpencode(), v = opencodeVerdict(f);
    parts("Checked, for OpenCode:", v);
    say("Not shown by these files:");
    for (const l of OPENCODE_ALWAYS) say(`  ${l}`);
    end(opencodeLastLine(f, v, commands(note())), v.ready);
  }
  if (gemini) {
    const f = foundGemini(), v = geminiVerdict(f);
    parts("Checked, for Gemini CLI:", v);
    for (const o of v.other) say(`  PROBLEM: ${o}`);
    say("Not shown by these files:");
    for (const l of GEMINI_ALWAYS) say(`  ${l}`);
    end(geminiLastLine(f, v, commands(note())), v.ready);
  }
  if (codex) {
    const f = foundCodex(), v = codexVerdict(f);
    parts("Checked, for Codex:", v);
    for (const o of v.other) say(`  PROBLEM: ${o}`);
    say("Not checked, and it decides whether the hook runs at all:");
    for (const l of CODEX_ALWAYS) say(`  ${l}`);
    end(codexLastLine(f, v, commands(note())), v.ready);
  }
  const f = found(), v = verdict(f);
  parts("Checked:", v);
  for (const o of v.other) say(`  PROBLEM: ${o}`);
  end(lastLine(f, v, commands(note())), v.ready);
}

// ── --check: read, write nothing, say the last line. ────────────────────────────────────────────────────────────
if (flags.has("--check")) {
  say(`Project: ${shown(project)}`);
  conclude();
}

// ── --undo: take out what the set-up put in, and nothing else. ──────────────────────────────────────────────────
if (flags.has("--undo")) {
  const notUndone = (why: string): never => {
    say(`NOT UNDONE: ${why}`);
    process.exit(1);
  };
  say(`Project: ${shown(project)}`);
  const n = note();
  if (n === null && !existsSync(noteAt)) {
    // No note, and no hook of ours in any file a set-up writes: an --undo that is done already, or one before any set-up.
    const s = readSetUp(settingsFiles());
    const anyHook = s.tool.length > 0 || s.prompt.length > 0 || readCodexSetUp(json(hooksAt)).handlers > 0 || readGeminiSetUp(json(geminiAt)).handlers > 0 || readQwenSetUp(json(qwenAt)).handlers > 0 || readOpencodePlugin(textOf(pluginAt)).ours;
    if (!anyHook) {
      const left = [mapAt, configAt].filter((at) => existsSync(at)).map((at) => basename(at));
      say(`Nothing of Gatecheck runs in this project: no settings file here holds its hook.${left.length ? ` Still here, because the set-up did not write ${left.length === 1 ? "it" : "them"} or somebody changed ${left.length === 1 ? "it" : "them"}: ${left.join(" and ")}. Remove ${left.length === 1 ? "it" : "them"} by hand if you do not want ${left.length === 1 ? "it" : "them"}.` : ""}`);
      say("UNDONE: there was nothing to take out");
      process.exit(0);
    }
  }
  if (n === null) notUndone(`this project holds no note of a set-up that can be read (${SETUP_NOTE}), so nothing here is known to be the set-up's. Nothing was changed. To take the hook out of the settings by hand: ${command(settingsCommand, ["--remove", typed(project)])}`);
  const stuck = noWrite([...written(), ...Object.keys(n!.settings).map((name) => join(project, ".claude", name)), configAt, mapAt]);
  if (stuck !== null) notUndone(`${shown(stuck)} cannot be written to (permission denied). Nothing was changed. Give yourself the right to write there, and run this again.`);
  const kept: string[] = [];
  // The settings: by the settings command's own --remove, which takes this hook and the rules it noted, and keeps
  // what a person wrote. A file that held the hook before the set-up first ran is left as it is.
  let hookStays = false;
  for (const [name, s] of Object.entries(n!.settings)) {
    const at = join(project, ".claude", name);
    if (s.held_before) {
      hookStays ||= existsSync(at);
      kept.push(`.claude/${name} (it held this hook before the set-up ran; to take the hook out: ${command(settingsCommand, ["--remove", typed(project), ...(name === "settings.json" ? ["--shared"] : [])])})`);
      continue;
    }
    if (!existsSync(at)) continue;
    const took = run(settingsCommand, ["--remove", project, ...(name === "settings.json" ? ["--shared"] : [])]);
    if (took.status === 0) say(giveBack(`.claude/${name}`) ? `Settings: .claude/${name} is as it was before the set-up, byte for byte.` : `Settings: this hook and what the set-up wrote with it were taken out of .claude/${name}. What else the file held is kept.`);
    else if (/holds nothing of this hook/.test(took.stderr ?? "")) say(`Settings: .claude/${name} held nothing of this hook. It was left as it is.`);
    else notUndone(`the settings could not be mended (.claude/${name}): ${(took.stderr ?? "").trim().split("\n")[0]?.slice(0, 300) || "the settings command did not finish"} Nothing else was removed.`);
  }
  // Codex's hooks.json in the project: this hook's line is taken out, and what else the file held is kept. The file
  // goes when the set-up made it and nothing else is left in it.
  if (n!.codex) {
    const v = existsSync(hooksAt) ? json(hooksAt) : undefined;
    if (n!.codex.held_before) {
      hookStays ||= existsSync(hooksAt);
      kept.push(`${CODEX_HOOKS_FILE} (it held this hook before the set-up ran; take the hook's entry out of "PreToolUse" by hand)`);
    } else if (isObject(v)) {
      const took = withoutCodexHook(v);
      if (!took.took) say(`Codex: ${CODEX_HOOKS_FILE} held nothing of this hook. It was left as it is.`);
      else if (n!.codex.made && Object.keys(took.file).length === 0) {
        rmSync(hooksAt);
        say(`Codex: ${CODEX_HOOKS_FILE} held this hook and nothing else. It was removed.`);
      } else {
        writeFileSync(hooksAt, codexHooksText(took.file));
        say(giveBack(CODEX_HOOKS_FILE) ? `Codex: ${CODEX_HOOKS_FILE} is as it was before the set-up, byte for byte.` : `Codex: this hook was taken out of ${CODEX_HOOKS_FILE}. What else the file held is kept.`);
      }
    } else if (v !== undefined || existsSync(hooksAt)) kept.push(`${CODEX_HOOKS_FILE} (it is not a JSON object, so nothing was taken out of it)`);
  }
  // Gemini CLI's settings.json in the project: the same as Codex's hooks.json.
  if (n!.gemini) {
    const v = existsSync(geminiAt) ? json(geminiAt) : undefined;
    if (n!.gemini.held_before) {
      hookStays ||= existsSync(geminiAt);
      kept.push(`${GEMINI_SETTINGS_FILE} (it held this hook before the set-up ran; take the hook's entry out of "hooks.BeforeTool" by hand)`);
    } else if (isObject(v)) {
      const took = withoutGeminiHook(v);
      if (!took.took) say(`Gemini CLI: ${GEMINI_SETTINGS_FILE} held nothing of this hook. It was left as it is.`);
      else if (n!.gemini.made && Object.keys(took.file).length === 0) {
        rmSync(geminiAt);
        say(`Gemini CLI: ${GEMINI_SETTINGS_FILE} held this hook and nothing else. It was removed.`);
      } else {
        writeFileSync(geminiAt, geminiSettingsText(took.file));
        say(giveBack(GEMINI_SETTINGS_FILE) ? `Gemini CLI: ${GEMINI_SETTINGS_FILE} is as it was before the set-up, byte for byte.` : `Gemini CLI: this hook was taken out of ${GEMINI_SETTINGS_FILE}. What else the file held is kept.`);
      }
    } else if (v !== undefined || existsSync(geminiAt)) kept.push(`${GEMINI_SETTINGS_FILE} (it is not a JSON object, so nothing was taken out of it)`);
  }
  // The file in the home folder that starts the hook for Qwen Code: removed with the line that names it, when it is
  // word for word the set-up's and starts this project's hook. The folder it stands in goes with the last of them.
  const takeLaunchers = (ids: string[]) => {
    for (const { at, text } of [...new Set(ids)].map(qwenLauncher)) {
      if (text === null) continue;
      const starts = readQwenLauncher(text);
      if (starts === null) kept.push(`${shown(at)} (changed since the set-up wrote it)`);
      else if (resolve(starts.config) !== resolve(configAt)) kept.push(`${shown(at)} (it starts the hook of another project)`);
      else {
        rmSync(at);
        say(`Qwen Code: the file that starts the hook, ${shown(at)}, was removed.`);
        if (readdirSync(dirname(at)).length === 0) rmdirSync(dirname(at));
      }
    }
  };
  // Qwen Code's settings.json in the project: the same as Codex's hooks.json, whose functions read hooks.PreToolUse
  // the same way.
  if (n!.qwen) {
    const v = existsSync(qwenAt) ? json(qwenAt) : undefined;
    if (n!.qwen.held_before) {
      hookStays ||= existsSync(qwenAt);
      kept.push(`${QWEN_SETTINGS_FILE} (it held this hook before the set-up ran; take the hook's entry out of "hooks.PreToolUse" by hand)`);
      for (const id of readQwenSetUp(v).launchers) if (existsSync(qwenLauncher(id).at)) kept.push(`${shown(qwenLauncher(id).at)} (it starts the hook that stays in ${QWEN_SETTINGS_FILE})`);
    } else if (isObject(v)) {
      const starters = readQwenSetUp(v).launchers;
      const took = withoutCodexHook(v);
      if (!took.took) say(`Qwen Code: ${QWEN_SETTINGS_FILE} held nothing of this hook. It was left as it is.`);
      else if (n!.qwen.made && Object.keys(took.file).every((k) => k === "$version")) {
        // "$version" is written into the file by Qwen Code itself when it reads it (seen with 0.30.3).
        rmSync(qwenAt);
        say(`Qwen Code: ${QWEN_SETTINGS_FILE} held this hook and nothing else${"$version" in took.file ? ' (apart from "$version", which Qwen Code writes into it)' : ""}. It was removed.`);
      } else {
        writeFileSync(qwenAt, geminiSettingsText(took.file));
        say(giveBack(QWEN_SETTINGS_FILE) ? `Qwen Code: ${QWEN_SETTINGS_FILE} is as it was before the set-up, byte for byte.` : `Qwen Code: this hook was taken out of ${QWEN_SETTINGS_FILE}. What else the file held is kept.`);
      }
      takeLaunchers(starters);
    } else if (v !== undefined || existsSync(qwenAt)) kept.push(`${QWEN_SETTINGS_FILE} (it is not a JSON object, so nothing was taken out of it)`);
    else takeLaunchers([qwenId]);
  }
  // OpenCode's plugin in the project: our file, taken out when it is our plugin byte for byte. A file that was
  // changed, or that held our plugin before the set-up first ran, is kept.
  if (n!.opencode) {
    const plugin = existsSync(pluginAt) ? readOpencodePlugin(textOf(pluginAt)) : null;
    if (plugin === null) say(`OpenCode: ${OPENCODE_PLUGIN_FILE} is not there. Nothing to take out.`);
    else if (n!.opencode.held_before) {
      hookStays = true;
      kept.push(`${OPENCODE_PLUGIN_FILE} (it held this plugin before the set-up ran; remove the file by hand)`);
    } else if (!plugin.ours) {
      hookStays = true;
      kept.push(`${OPENCODE_PLUGIN_FILE} (changed since the set-up wrote it, so it was not removed; read it, and remove it by hand)`);
    } else {
      rmSync(pluginAt);
      say(`OpenCode: the plugin ${OPENCODE_PLUGIN_FILE} was removed.`);
    }
  }
  // The files for the client: each one the set-up wrote, when it is as it was written.
  for (const [folder, c] of Object.entries(n!.client)) {
    const at = isAbsolute(fromHome(folder)) ? fromHome(folder) : join(project, folder);
    for (const [name, was] of Object.entries(c.files)) {
      const now = printOf(join(at, name));
      if (now === was) rmSync(join(at, name));
      else if (now !== null) kept.push(`${join(folder, name)} (changed since the set-up wrote it)`);
    }
    if (c.made && isFolder(at) && readdirSync(at).length === 0) rmdirSync(at);
  }
  // The config and the map: only when the set-up wrote them and they are as it wrote them. While a hook stays in
  // the settings, both stay: it loads them, and without them it refuses every call.
  for (const [what, at, was] of [["the hook's config", configAt, n!.config], ["the map", mapAt, n!.map]] as const) {
    const now = printOf(at);
    if (now === null) continue;
    if (was === null) kept.push(`${basename(at)} (${what} was there before the set-up)`);
    else if (now !== was) kept.push(`${basename(at)} (${what} was changed since the set-up wrote it)`);
    else if (hookStays) kept.push(`${basename(at)} (the hook that stays in the settings loads it)`);
    else rmSync(at);
  }
  // The markers: each file that holds the marker the set-up put there, the hashes, and the block in git's exclude file.
  if (existsSync(tripwiresAt)) {
    kept.push(...takeAllMarkers());
    say(`Markers: taken out of the closed folders, with ${TRIPWIRES_FILE} and the set-up's block in git's exclude file.`);
  }
  excludeOwn([]);
  rmSync(noteAt, { force: true });
  // The deepest first: .opencode/plugins before .opencode.
  for (const made of [...n!.made].sort((a, b) => b.length - a.length)) {
    const at = join(project, made);
    if (isFolder(at) && readdirSync(at).length === 0) rmdirSync(at);
    else if (made === OPENCODE_FOLDER && isFolder(at)) kept.push(`${OPENCODE_FOLDER}/ (the set-up made it; it now holds files that are not the set-up's: ${readdirSync(at).sort().slice(0, 6).join(", ")}. OpenCode writes files of its own there when it starts)`);
  }
  say("Removed: what the set-up wrote and nobody changed since. Nothing else was touched.");
  for (const k of kept) say(`  KEPT: ${k}`);
  say("Not touched: the signed log and its key. They stand outside the project, and a record is made from them. Remove that folder yourself when you no longer need them.");
  if (n!.opencode) say("A session of OpenCode that is already open keeps the plugins it loaded when it started. Start a new one.");
  else if (n!.codex) say("A session of Codex that is already open was not looked at. Start a new one.");
  else if (n!.gemini) say("A session of Gemini CLI that is already open keeps the settings it started with. Start a new one.");
  else if (n!.qwen) say("A session of Qwen Code that is already open was not looked at. Start a new one.");
  else say(OPEN_SESSION_LINE);
  say(`UNDONE${kept.length ? `, with ${kept.length} thing${kept.length === 1 ? "" : "s"} kept (above)` : ""}`);
  process.exit(0);
}

// ── Set up. First everything that can stop the command is read; only then is anything written. ──────────────────
const start = (secretsOnly ? "open" : (valued["--start"] ?? "closed")) as Start;
if (!(STARTS as readonly string[]).includes(start)) notReady(`--start is one of ${STARTS.join(", ")}. It was "${start.slice(0, 40)}". Nothing was written.`, 2);
const opens: { path: string; may: Act }[] = [];
for (const value of opened) {
  const o = readOpen(value);
  if ("problem" in o) notReady(`${o.problem} Nothing was written.`, 2);
  else {
    const at = join(project, o.path);
    if (!existsSync(at)) notReady(`--open names "${o.path}", and nothing stands there in the project. Check the spelling. Nothing was written.`, 2);
    opens.push({ path: isFolder(at) ? `${o.path.replace(/\/$/, "")}/` : o.path, may: o.may });
  }
}
const closes: { path: string; ask: boolean }[] = [];
for (const value of closing) {
  const ask = value.endsWith(":ask"), o = readFolder(ask ? value.slice(0, -4) : value);
  if ("problem" in o) notReady(`--close ${o.problem} Nothing was written.`, 2);
  else {
    const at = join(project, o.path);
    if (!existsSync(at)) notReady(`--close names "${o.path}", and nothing stands there in the project. Check the spelling. Nothing was written.`, 2);
    closes.push({ path: isFolder(at) ? `${o.path.replace(/\/$/, "")}/` : o.path, ask });
  }
}
if (closes.length && valued["--start"] === undefined && !opens.length && !existsSync(mapAt)) notReady(`--close names what is closed, and nothing says what holds for the rest. Add --start open (the rest may be read and changed), --start read (the rest may be read) or --start closed. Nothing was written.`, 2);
const asked = newMap({ start, open: opens, close: closes, ...(valued["--contact"] !== undefined ? { contact: valued["--contact"] } : {}), secrets: !flags.has("--no-secrets") });
if ("problem" in asked) notReady(`${asked.problem} Nothing was written.`, 2);
const wanted = asked as ProjectMap;
if (level === "everyday" && !secretsOnly && !everydayHolds(wanted, new Date())) notReady(`--level everyday is for a map that opens every folder to read and change and closes nothing but the secret files, and these options close or limit a folder. A client's closed folders are read at the strict level. Nothing was written.`, 2);

say(`Project: ${shown(project)}`);
const before = note();
// One tool for one project: the message for the client names one tool, and the walls of the two are not the same.
const otherTool = before === null ? null : Object.keys(before.settings).length ? "Claude Code" : before.codex !== undefined ? "Codex" : before.gemini !== undefined ? "Gemini CLI" : before.qwen !== undefined ? "Qwen Code" : before.opencode !== undefined ? "OpenCode" : null;
if (opencode && otherTool !== null && otherTool !== thisTool) notReady(`this project is set up for ${otherTool}, and this command sets a project up for one AI tool at a time. Nothing was written. To change the tool, take the set-up out first: ${command(fileURLToPath(import.meta.url), [typed(project), "--undo"])}`);
if (!opencode && before?.opencode !== undefined) notReady(`this project is set up for OpenCode, and this command sets a project up for one AI tool at a time. Nothing was written. To set it up for OpenCode again, add --agent opencode. To change the tool, take the set-up out first: ${command(fileURLToPath(import.meta.url), [typed(project), "--undo"])}`);
if (gemini && otherTool !== null && otherTool !== thisTool) notReady(`this project is set up for ${otherTool}, and this command sets a project up for one AI tool at a time. Nothing was written. To change the tool, take the set-up out first: ${command(fileURLToPath(import.meta.url), [typed(project), "--undo"])}`);
if (qwen && otherTool !== null && otherTool !== thisTool) notReady(`this project is set up for ${otherTool}, and this command sets a project up for one AI tool at a time. Nothing was written. To change the tool, take the set-up out first: ${command(fileURLToPath(import.meta.url), [typed(project), "--undo"])}`);
if (!qwen && before?.qwen !== undefined) notReady(`this project is set up for Qwen Code, and this command sets a project up for one AI tool at a time. Nothing was written. To set it up for Qwen Code again, add --agent qwen. To change the tool, take the set-up out first: ${command(fileURLToPath(import.meta.url), [typed(project), "--undo"])}`);
if (!gemini && before?.gemini !== undefined) notReady(`this project is set up for Gemini CLI, and this command sets a project up for one AI tool at a time. Nothing was written. To set it up for Gemini CLI again, add --agent gemini. To change the tool, take the set-up out first: ${command(fileURLToPath(import.meta.url), [typed(project), "--undo"])}`);
if (before !== null && codex && Object.keys(before.settings).length) notReady(`this project is set up for Claude Code, and this command sets a project up for one AI tool at a time. Nothing was written. To change the tool, take the set-up out first: ${command(fileURLToPath(import.meta.url), [typed(project), "--undo"])}`);
if (before !== null && !codex && before.codex !== undefined) notReady(`this project is set up for Codex, and this command sets a project up for one AI tool at a time. Nothing was written. To set it up for Codex again, add --agent codex. To change the tool, take the set-up out first: ${command(fileURLToPath(import.meta.url), [typed(project), "--undo"])}`);
const mapWas = mapWhy(), configWas = configWhy();
if (mapWas !== null && mapWas !== "absent") {
  say(`Map: ${shown(mapAt)} is there and does not read. It was left untouched, and nothing was written.`);
  notReady(`the map does not read (${mapWas}). A person mends the map, with the owner of the code. To see what is wrong: ${commands(before).mapCheck}`);
}
if (configWas !== null && configWas !== "absent") {
  say(`Hook's config: ${shown(configAt)} is there and does not load. It was left untouched, and nothing was written.`);
  notReady(`the hook's config does not load (${configWas}). Mend it, or move it away to have a new one written. Then run: ${commands(before).setup}`);
}
// The third wall: asked now, or by a config that is there. Whether it can hold here is said before anything is written.
if (programsAsked) {
  if (codex || gemini || qwen || opencode) notReady(`--programs switches on Claude Code's own sandbox. ${thisTool} has one wall here, and this command does not touch its sandbox. Nothing was written.`, 2);
  const m = mapWas === "absent" ? wanted : withClosed(json(mapAt) as ProjectMap, closes, new Date()).map;
  if (mapStop(m, "", "change", new Date()) !== null) notReady("--programs goes with a map that leaves the rest of the project open to change (--secrets, or --start open --close <folder>). This map closes the rest, and tests and builds need files of it, so a test run is let through by its exact line: --run \"npm test\". Nothing was written.", 2);
  const gap = systemGap();
  if (gap !== null) notReady(`${gap}. Nothing was written.`);
}
const settingsName = flags.has("--shared") ? "settings.json" : "settings.local.json";
const settingsAt = join(project, ".claude", settingsName);
if (codex && existsSync(hooksAt) && !isObject(json(hooksAt))) notReady(`${shown(hooksAt)} is not a JSON object, so the hook cannot be added to it. It was left untouched, and nothing was written. Mend the file, then run: ${commands(before).setup}`);
if (codex && existsSync(join(project, CODEX_FOLDER)) && !isFolder(join(project, CODEX_FOLDER))) notReady(`${shown(join(project, CODEX_FOLDER))} is there and is not a folder. Nothing was written.`);
if (gemini && existsSync(geminiAt) && !isObject(json(geminiAt))) notReady(`${shown(geminiAt)} is not a JSON object, so the hook cannot be added to it. It was left untouched, and nothing was written. Mend the file, then run: ${commands(before).setup}`);
if (gemini && existsSync(join(project, GEMINI_FOLDER)) && !isFolder(join(project, GEMINI_FOLDER))) notReady(`${shown(join(project, GEMINI_FOLDER))} is there and is not a folder. Nothing was written.`);
if (qwen && existsSync(qwenAt) && !isObject(json(qwenAt))) notReady(`${shown(qwenAt)} is not a JSON object, so the hook cannot be added to it. It was left untouched, and nothing was written. Mend the file, then run: ${commands(before).setup}`);
if (qwen && existsSync(join(project, QWEN_FOLDER)) && !isFolder(join(project, QWEN_FOLDER))) notReady(`${shown(join(project, QWEN_FOLDER))} is there and is not a folder. Nothing was written.`);
if (opencode && existsSync(pluginAt) && !readOpencodePlugin(textOf(pluginAt)).ours) notReady(`${shown(pluginAt)} is there and is not the plugin this command writes, so it was not written over. Nothing was written. Move it away, then run: ${commands(before).setup}`);
for (const folder of [OPENCODE_FOLDER, `${OPENCODE_FOLDER}/plugins`]) if (opencode && existsSync(join(project, folder)) && !isFolder(join(project, folder))) notReady(`${shown(join(project, folder))} is there and is not a folder. Nothing was written.`);
if (!codex && !gemini && !qwen && !opencode && existsSync(settingsAt) && !isObject(json(settingsAt))) notReady(`${shown(settingsAt)} is not a JSON object, so the walls cannot be added to it. It was left untouched, and nothing was written. Mend the file, then run: ${commands(before).setup}`);
const out = resolve(valued["--out"] ?? join(project, CLIENT_FOLDER));
if (!secretsOnly && existsSync(out) && !isFolder(out)) notReady(`${shown(out)} is there and is not a folder. Nothing was written. Name another folder with --out.`, 2);

// Everything the set-up writes into must take a write: asked before the first one, so that a project that does not is
// left as it was, with no key made for it either.
const stuck = noWrite([...written(), ...(codex ? [hooksAt] : gemini ? [geminiAt] : qwen ? [qwenAt] : opencode ? [join(project, OPENCODE_FOLDER, "plugins")] : [settingsAt]), ...(secretsOnly ? [] : [out]), ...(closes.length ? [mapAt] : []), ...(runs.length ? [configAt] : [])]);
if (stuck !== null) notReady(`${shown(stuck)} cannot be written to (permission denied). Nothing was written. Give yourself the right to write there, and run this again.`);

// The folder of the signed log. A config that is there says where it is; a new one gets --state, or a folder of its
// own under the developer's home. It is never inside the project: the key that signs the log stands in it.
const within = (parent: string, child: string) => {
  const p = realOf(parent) ?? resolve(parent), c = realOf(child) ?? resolve(child);
  return c === p || c.startsWith(p + sep);
};
let state: string | null;
if (configWas === "absent") {
  state = resolve(valued["--state"] ?? join(homedir(), ".gatecheck", "state", `${basename(project).replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 40) || "project"}-${print(real(project)).slice(0, 12)}`));
  if (within(project, state)) notReady(`the folder for the signed log (${shown(state)}) is inside the project. The key that signs the log stands in that folder, and a commit or an open folder could carry it away. Nothing was written. Name a folder outside the project with --state.`, 2);
} else {
  state = stateNamed();
}
// The key that signs the log: made now when it is not there, as the hook would make it on its first call. Only its
// public half is read out. The secret half is never printed, and is written nowhere but its own file.
let key: SigningKey | null = null;
if (state !== null) {
  try {
    // The fingerprint is the one the page and the command line show for a record signed two ways: of both public
    // keys. The message's "public half of that key" stays the Ed25519 half (43 characters); the ML-DSA-65 half is
    // 2,603 characters and is in every record. The message's words are unchanged (a test holds them byte for byte).
    const secret = loadOrCreateReportKey(join(state, "client-report-key.json")).secret;
    key = { fingerprint: hybridFingerprint(hybridPublic(secret)), publicKey: Buffer.from(publicBytes(secret)).toString("base64url") };
  } catch {
    notReady(`the key that signs the log could not be read or made in ${shown(state)}. Nothing was written in the project. Name another folder with --state, or move the key file in that folder away to have a new one made.`);
  }
}

// 1. The map.
const made: string[] = before?.made ?? [];
const record: SetupNote = before ?? { settings: {}, made, map: null, config: null, client: {} };
let closedNow: string[] = [];
if (mapWas === "absent") {
  writeFileSync(mapAt, JSON.stringify(wanted, null, 2) + "\n", { flag: "wx" });
  record.map = printOf(mapAt);
  closedNow = closes.map((c) => c.path);
  more(`Map: written, ${shown(mapAt)}`);
  more(secretsOnly ? `  ${SECRETS_MODE_LINE}` : `  It starts ${start}: ${START_WORDS[start]}.`);
} else {
  // --close on a map that is there: the folder is added to it, or its entry is closed. That only ever takes away what
  // the AI may do, so it needs nobody's leave. Nothing else of the map is touched.
  const c = withClosed(json(mapAt) as ProjectMap, closes, new Date());
  if (c.closed.length) {
    const ours = record.map !== null && record.map === printOf(mapAt);
    writeFileSync(mapAt, JSON.stringify(c.map, null, 2) + "\n");
    if (ours) record.map = printOf(mapAt);
    closedNow = c.closed;
  }
  more(c.closed.length ? `Map: ${shown(mapAt)} was already there. Closed in it now: ${c.closed.map((p) => `"${p}"`).join(", ")}. Nothing else of it was changed.` : `Map: KEPT. ${shown(mapAt)} was already there and was not written over.`);
  const same = (v: unknown) => isObject(v) && JSON.stringify({ folders: v.folders, rest: v.rest }) === JSON.stringify({ folders: wanted.folders, rest: wanted.rest });
  if (secretsOnly && !same(json(mapAt))) heed("NOT USED: --secrets. The map on the disk says something else of the folders, and it is the one that counts.");
  if ((valued["--start"] !== undefined || opened.length || valued["--contact"] !== undefined) && !same(json(mapAt))) heed("NOT USED: --start, --open and --contact. The map on the disk says something else, and it is the one that counts. Change the map by hand, with the owner of the code, and run this again.");
}
const map = json(mapAt) as ProjectMap, now = new Date();
for (const c of closes) for (const f of map.folders) if (f.path !== c.path && `${f.path.replace(/\/$/, "")}/`.toLowerCase().startsWith(c.path.toLowerCase()) && mapStop(map, f.path, "read", now) === null) heed(`"${f.path}" stands inside "${c.path}" and stays open: the map gives it an answer of its own.`);
more(`  ${mapDirection(map, now).sentence}`);
// The secret files: what the map on the disk closes by name, which is what counts.
if (map.secrets?.length) {
  more(`  Secret files: ${map.secrets.length} name${map.secrets.length === 1 ? "" : "s"}, closed wherever they stand in the project, whatever the folder's answer is${codex || gemini || qwen || opencode ? `, by the hook alone (for ${thisTool} there is no second wall)` : ""}. A name that is not on the list is not closed by it. The reason for each name: gate/src/secrets.ts.`);
  if (flags.has("--no-secrets") && mapWas !== "absent") heed("NOT USED: --no-secrets. The map on the disk holds a list of secret files, and it is the one that counts.");
} else {
  more(`  Secret files: NOT CLOSED BY NAME. ${mapWas === "absent" ? "--no-secrets was given, so the map holds no list of them." : 'The map that was kept holds no "secrets".'} A secret file is closed only where a folder's answer closes it.`);
  if (mapWas !== "absent" && !flags.has("--no-secrets")) more(`  To close them, a person adds this member to the map and runs the set-up again: "secrets": ${JSON.stringify(SECRET_NAMES)}`);
}
if (closedEverywhere(map)) more(opencode ? '  No folder is open: the answer for the whole project is "No AI on our code.". With OpenCode a prompt is NOT stopped: it goes to the model, and the plugin refuses what the model then asks to read or change.' : qwen ? '  No folder is open: the answer for the whole project is "No AI on our code.". With Qwen Code a prompt is NOT stopped: it goes to the model, a file it names with @ too, and the hook refuses what the model then asks to read or change.' : gemini ? '  No folder is open: the answer for the whole project is "No AI on our code.". With Gemini CLI a prompt is NOT stopped: it goes to the model, a file it names with @ too, and the hook refuses what the model then asks to read or change.' : codex ? '  No folder is open: the answer for the whole project is "No AI on our code.". With Codex a prompt is NOT stopped: it goes to the model, and the hook refuses what the model then asks to read or change.' : '  No folder is open: the answer for the whole project is "No AI on our code.", and every prompt in this folder is stopped too.');
more(`  Fingerprint of the map: ${mapFingerprint(map)}`);

// 2. The hook's config.
if (configWas === "absent") {
  writeFileSync(configAt, JSON.stringify(newConfig(shown(state!), level, runs, programsAsked), null, 2) + "\n", { flag: "wx" });
  record.config = printOf(configAt);
  more(`Hook's config: written, ${shown(configAt)}`);
} else {
  const w = withCommands(json(configAt) as Record<string, unknown>, runs), p = programsAsked ? withPrograms(w.config) : { config: w.config, asked: false };
  w.config = p.config;
  if (w.added.length || p.asked) {
    const ours = record.config !== null && record.config === printOf(configAt);
    writeFileSync(configAt, JSON.stringify(w.config, null, 2) + "\n");
    if (ours) record.config = printOf(configAt);
  }
  if (p.asked) more(`Hook's config: ${shown(configAt)} was already there. Added to it: the third wall ("programs").`);
  more(w.added.length ? `Hook's config: ${shown(configAt)} was already there. Added to its list of commands: ${w.added.map((r) => `"${r}"`).join(", ")}.` : `Hook's config: KEPT. ${shown(configAt)} was already there, and it loads.`);
  if (valued["--state"] !== undefined && state !== resolve(valued["--state"])) heed('NOT USED: --state. The config that is there says where the signed log goes ("state"), and it was kept.');
}
const stillBad = configWhy();
if (stillBad !== null) notReady(`the hook's config does not load (${stillBad}). Mend it, or move it away to have a new one written. Then run: ${commands(before).setup}`);
// The level the hook reads shell commands at: the config's, and only while the map closes no folder.
const setting = readMapSetting((json(configAt) as Record<string, unknown>).map);
const configLevel: Level = "problem" in setting ? "strict" : setting.level;
const inEffect: Level = configLevel === "everyday" && everydayHolds(map, now) ? "everyday" : "strict";
/** The third wall, when the config that counts asks for it: which of its two shapes. */
const third: "secrets" | "folder" | null = codex || gemini || qwen || opencode || "problem" in setting || !setting.programs ? null : closesFolder(map, now) ? "folder" : "secrets";
more(`  ${LEVEL_WORDS[inEffect]}`);
if (configLevel === "everyday" && inEffect === "strict") more(`  ${EVERYDAY_NOT_NOW}`);
if (third !== null) more(`  ${PROGRAMS_ON[third]}`);
if (configWas !== "absent" && levelAsked !== undefined && levelAsked !== configLevel) heed(`NOT USED: --level. The config that is there says "${configLevel}", and it was kept. To change it, write "level" in its "map" by hand, or move the config away and run this again.`);
else if (configWas !== "absent" && levelAsked === undefined && secretsOnly && configLevel === "strict") more('  The config that is there reads shell commands at the strict level, and it was kept. For the everyday level, write "map": { "file": "gatecheck-map.json", "level": "everyday" } in it, or move it away and run this again.');
if (state !== null) {
  more(`Signed log: ${shown(state)}, outside the project. The key that signs it stands there and is never printed.`);
  more(`  Fingerprint of that key: ${key!.fingerprint}`);
} else more('Signed log: NOT KEPT. The config that is there names no "state" folder from the root, so the hook writes no log and there is no key to show the client.');

// 3. What you send the client. A file that was changed by hand since this command wrote it, or that it never
//    wrote, is kept. With --secrets there is no client, and nothing is written for one.
// The markers (--tripwire): asked now, or put in by an earlier set-up and kept in step; --no-tripwire takes them out.
// Known before the message is written, because the message tells the client that the files are there.
const markersWanted = !flags.has("--no-tripwire") && (flags.has("--tripwire") || existsSync(tripwiresAt));
const markersOn = markersWanted && closedFolders(map, now).folders.length > 0;
const outKey = within(project, out) ? relative(project, out).split(sep).join("/") || "." : shown(out);
const client = secretsOnly ? { made: false, files: {} as Record<string, string> } : (record.client[outKey] ??= { made: false, files: {} });
if (secretsOnly) more("For a client: nothing was written. This is for yourself; a set-up for a client is this command without --secrets.");
else {
  if (!existsSync(out)) {
    mkdirSync(out, { recursive: true });
    client.made = true;
  }
  more(`For the client: ${shown(out)}`);
  const WHAT: Record<string, string> = { [MESSAGE_FILE]: "the few lines you send, in your name. Read them first.", [PLAIN_FILE]: "the map, one line for each folder." };
  const absent = map.folders.filter((f) => !existsSync(join(project, f.path))).map((f) => f.path);
  for (const [name, text] of [[MESSAGE_FILE, ((m: string) => (markersOn ? withTripwireMessage(m) : m))(opencode ? opencodeClientMessage(map, now, key, paidThere) : qwen ? qwenClientMessage(map, now, key, paidThere) : gemini ? geminiClientMessage(map, now, key, paidThere) : codex ? codexClientMessage(map, now, key, paidThere) : clientMessage(map, now, key, paidThere))], [PLAIN_FILE, plainLines(map, now, true, absent).join("\n") + "\n"]] as const) {
    const at = join(out, name), is = printOf(at);
    if (is !== null && is !== client.files[name]) {
      heed(`KEPT: ${name} was changed by hand, or was not written by this command. It was not written over, and it may no longer say what the map says. Move it away and run this again for a new one.`);
      continue;
    }
    writeFileSync(at, text);
    client.files[name] = print(text);
    more(`  ${name.padEnd(PLAIN_FILE.length)}  ${WHAT[name]}`);
  }
}
// The note, before the walls: if anything after this fails, --undo still knows what was written.
const held = (() => {
  const v = json(settingsAt);
  if (!isObject(v)) return false;
  const s = readSetUp([{ name: settingsName, value: v }]);
  return s.tool.length > 0 || s.prompt.length > 0 || settingsName in readSettingsNote(json(join(project, SETTINGS_NOTE)));
})();
const first = codex ? !record.codex : gemini ? !record.gemini : qwen ? !record.qwen : opencode ? !record.opencode : !record.settings[settingsName];
if (codex) record.codex ??= { held_before: readCodexSetUp(existsSync(hooksAt) ? json(hooksAt) : undefined).handlers > 0, made: !existsSync(hooksAt) };
else if (opencode) record.opencode ??= { held_before: existsSync(pluginAt) && readOpencodePlugin(textOf(pluginAt)).ours, made: !existsSync(pluginAt) };
else if (gemini) record.gemini ??= { held_before: readGeminiSetUp(existsSync(geminiAt) ? json(geminiAt) : undefined).handlers > 0, made: !existsSync(geminiAt) };
else if (qwen) record.qwen ??= { held_before: readQwenSetUp(existsSync(qwenAt) ? json(qwenAt) : undefined).handlers > 0, made: !existsSync(qwenAt) };
else record.settings[settingsName] ??= { held_before: held };
// The file's text from before, for --undo. The first time only: a second run would keep what the first one wrote. Not
// for a file that held this hook already (--undo leaves that one as it is), nor for OpenCode, whose file is all ours.
if (first && !opencode && !(codex ? record.codex! : gemini ? record.gemini! : qwen ? record.qwen! : record.settings[settingsName]).held_before) keepBefore(state, codex ? CODEX_HOOKS_FILE : gemini ? GEMINI_SETTINGS_FILE : qwen ? QWEN_SETTINGS_FILE : `.claude/${settingsName}`);
for (const folder of [...(opencode ? [OPENCODE_FOLDER, `${OPENCODE_FOLDER}/plugins`] : [codex ? CODEX_FOLDER : gemini ? GEMINI_FOLDER : qwen ? QWEN_FOLDER : ".claude"]), ".gatecheck"]) if (!existsSync(join(project, folder)) && !made.includes(folder)) made.push(folder);
record.made = made;
mkdirSync(dirname(noteAt), { recursive: true });
writeFileSync(noteAt, setupNoteText(record));

// The markers, before the walls: a marker at the top of a project whose rest is closed is a new name there, and the
// rules in permissions.deny are written from the disk as it stands.
if (markersWanted) for (const l of syncMarkers(map, now)) more(l);
else if (flags.has("--no-tripwire") && existsSync(tripwiresAt)) {
  const markersKept = takeAllMarkers();
  more(`Markers in closed folders: taken out (--no-tripwire), with ${TRIPWIRES_FILE} and the set-up's block in git's exclude file.`);
  for (const k of markersKept) more(`  KEPT: ${k}`);
} else if (!secretsOnly) more(`Markers in closed folders: OFF. --tripwire puts a ${MARKER_FILE} with a random marker into each closed folder, and the hook then refuses a call that carries one back (gate/src/tripwire.ts). It is off unless asked because it writes files into the client's closed folders.`);

// 4. Both walls, together: the settings command writes the hook, the stop before the model and the rules in one file.
const writeWalls = () => {
  const walls = run(settingsCommand, [project, configAt, ...(flags.has("--shared") ? ["--shared"] : [])]);
  if (walls.status === 0) return;
  for (const l of (walls.stderr ?? "").trim().split("\n").slice(0, 5)) say(`  ${l}`);
  notReady(`the two walls were not written (the lines above say why). Mend that, then run: ${commands(record).setup}`);
};
if (qwen) {
  // The one wall for Qwen Code: the hook's entry in the project's own .qwen/settings.json, with "onFailure": "block".
  // What else the file holds is kept, and a file that already holds exactly this entry is not written again.
  const was = existsSync(qwenAt) ? (json(qwenAt) as Record<string, unknown>) : {};
  let next: Record<string, unknown> = was;
  try {
    next = withCodexHook(was, qwenHookEntry(qwenLauncherCommand(qwenId)));
  } catch (e) {
    notReady(`the hook was not written into ${shown(qwenAt)}: ${(e as Error).message}. Mend the file, then run: ${commands(record).setup}`);
  }
  // The starter first, whole or not at all: the line in settings.json refuses every call while it is not there.
  const starter = qwenLauncher(qwenId), text = qwenLauncherText(process.execPath, join(here, HOOK_STARTER), configAt);
  if (starter.text !== text) {
    try {
      mkdirSync(dirname(starter.at), { recursive: true, mode: 0o700 });
      writeFileSync(`${starter.at}.new`, text, { mode: 0o600 });
      renameSync(`${starter.at}.new`, starter.at);
    } catch (e) {
      notReady(`the file that starts the hook was not written (${shown(starter.at)}: ${(e as NodeJS.ErrnoException).code ?? "it cannot be written"}), and ${QWEN_SETTINGS_FILE} was left as it was. Mend the folder, then run: ${commands(record).setup}`);
    }
  }
  if (next !== was || !existsSync(qwenAt)) {
    mkdirSync(dirname(qwenAt), { recursive: true });
    writeFileSync(qwenAt, geminiSettingsText(next));
  }
  more(`One wall, for Qwen Code: the hook on tool calls, written into ${shown(qwenAt)}`);
  more("  No second wall and no stop before the model are written for Qwen Code: neither was ever run with it.");
  more(`  Its line starts the hook through ${shown(starter.at)}, outside the project, which holds the paths of this machine. Keep the settings file out of commits: on another machine that file is not there, and Qwen Code then refuses every call.`);
  if (record.qwen!.held_before) more("  This file held the hook before the set-up first ran: it now loads this project's config, and --undo will leave the file as it is.");
} else if (opencode) {
  // The one wall for OpenCode: our plugin, in the project's own .opencode/plugins/. A file there that is not our
  // plugin was refused above; ours is written again only when its bytes would change.
  const text = opencodePluginText(process.execPath, join(here, HOOK_STARTER), configAt);
  if (textOf(pluginAt) !== text) {
    mkdirSync(dirname(pluginAt), { recursive: true });
    writeFileSync(pluginAt, text);
  }
  more(`One wall, for OpenCode: the plugin on tool calls, written into ${shown(pluginAt)}`);
  more("  It hands every tool call to the hook, and stops the call unless the hook lets it go on: also when the hook cannot start.");
  more("  No second wall and no stop before the model are written for OpenCode: neither was ever run with it.");
  more("  The file names paths of this machine. Keep it out of commits: on another machine the hook cannot start, and the plugin then stops every call.");
  if (record.opencode!.held_before) more("  This file held the plugin before the set-up first ran: it now loads this project's config, and --undo will leave the file as it is.");
} else if (gemini) {
  // The one wall for Gemini CLI: the hook's entry in the project's own .gemini/settings.json. What else the file
  // holds is kept, and a file that already holds exactly this entry is not written again.
  const was = existsSync(geminiAt) ? (json(geminiAt) as Record<string, unknown>) : {};
  let next: Record<string, unknown> = was;
  try {
    next = withGeminiHook(was, geminiHookEntry(geminiHookCommand(process.execPath, join(here, HOOK_STARTER), configAt)));
  } catch (e) {
    notReady(`the hook was not written into ${shown(geminiAt)}: ${(e as Error).message}. Mend the file, then run: ${commands(record).setup}`);
  }
  if (next !== was || !existsSync(geminiAt)) {
    mkdirSync(dirname(geminiAt), { recursive: true });
    writeFileSync(geminiAt, geminiSettingsText(next));
  }
  more(`One wall, for Gemini CLI: the hook on tool calls, written into ${shown(geminiAt)}`);
  more("  No second wall and no stop before the model are written for Gemini CLI: neither was ever run with it.");
  more("  The file names paths of this machine. Keep it out of commits: on another machine the hook cannot start.");
  if (record.gemini!.held_before) more("  This file held the hook before the set-up first ran: it now loads this project's config, and --undo will leave the file as it is.");
} else if (codex) {
  // The one wall for Codex: the hook's line in the project's own hooks.json. What else the file holds is kept, and
  // a file that already holds exactly this line is not written again.
  const was = existsSync(hooksAt) ? (json(hooksAt) as Record<string, unknown>) : {};
  let next: Record<string, unknown> = was;
  try {
    next = withCodexHook(was, codexHookEntry(codexHookCommand(process.execPath, join(here, HOOK_STARTER), configAt)));
  } catch (e) {
    notReady(`the hook was not written into ${shown(hooksAt)}: ${(e as Error).message}. Mend the file, then run: ${commands(record).setup}`);
  }
  if (next !== was || !existsSync(hooksAt)) {
    mkdirSync(dirname(hooksAt), { recursive: true });
    writeFileSync(hooksAt, codexHooksText(next));
  }
  more(`One wall, for Codex: the hook on tool calls, written into ${shown(hooksAt)}`);
  more("  No second wall and no stop before the model are written for Codex: neither was ever run with it.");
  more("  The file names paths of this machine. Keep it out of commits: on another machine the hook cannot start.");
  if (record.codex!.held_before) more("  This file held the hook before the set-up first ran: it now loads this project's config, and --undo will leave the file as it is.");
} else {
  writeWalls();
  more(`Both walls: written together into ${shown(settingsAt)}`);
  more("  The hook on tool calls and on prompts, the setting that goes with it, and the rules in \"permissions.deny\".");
  if (third !== null) more('  And the third wall beside them, in "sandbox": Claude Code\'s own sandbox for shell commands.');
  if (record.settings[settingsName].held_before) more("  This file held the hook before the set-up first ran: it now loads this project's config, and --undo will leave the file as it is.");
}

const settingsFile = codex ? CODEX_HOOKS_FILE : gemini ? GEMINI_SETTINGS_FILE : qwen ? QWEN_SETTINGS_FILE : opencode ? OPENCODE_PLUGIN_FILE : `.claude/${settingsName}`;
// Out of git, so that no commit, stash or checkout takes them. With --shared the settings file is meant to be seen.
const outOfGit = excludeOwn([CONFIG_FILE, ".gatecheck/", ...(settingsName === "settings.json" && !codex && !gemini && !qwen && !opencode ? [] : [settingsFile])]);
if (outOfGit) more("Git: the set-up's own files are kept out by the repository's own exclude file (.git/info/exclude), never .gitignore. The map is not among them.");

// 5. The page for the client: the paid part, when it is there. It is a command of its own; nothing of it is imported.
if (secretsOnly) {
  // No client, so no page for one, with the paid part beside this file or without it.
} else if (codex || gemini || qwen || opencode) more(`Page for the client: NOT MADE for ${thisTool}. That page is written for Claude Code's settings; the message is what you send.`);
else if (paidThere) {
  const changed = PAGE_FILES.filter((name) => printOf(join(out, name)) !== null && printOf(join(out, name)) !== client.files[name]);
  if (changed.length) {
    heed(`Page for the client: KEPT. ${changed.join(" and ")} changed by hand, or not written by this command. The page was not made again.`);
  } else {
    const page = run(pageCommand, [configAt, "--project", project, "--out", out]);
    if (page.status === 0 || page.status === 3) {
      for (const name of PAGE_FILES) client.files[name] = printOf(join(out, name)) ?? client.files[name];
      more(`Page for the client: ${PAGE_FILES.join(" and ")}, in the same folder, made from this project's settings.`);
      if (page.status === 3) more(`  The page is a DRAFT: some lines only you can answer are empty. Fill them: ${command(pageCommand, ["--blank-answers"])}`);
      // The page's two files are new names in the project. Where the map closes the folder they stand in name by
      // name, the rules must name them too: the walls are written once more, from the disk as it stands now.
      writeWalls();
    } else heed(`Page for the client: NOT MADE. ${(page.stderr ?? "").trim().split("\n")[0]?.slice(0, 300) || "its command did not finish"}`);
  }
  writeFileSync(noteAt, setupNoteText(record));
} else more(PAID_LINE);

// Without --all: one screen. The answers, what was written, the limits a person must know, and where the rest is said.
const self = fileURLToPath(import.meta.url), others = [...(codex || gemini || qwen || opencode ? ["--agent", codex ? "codex" : gemini ? "gemini" : qwen ? "qwen" : "opencode"] : []), ...(flags.has("--shared") ? ["--shared"] : [])];
if (!all) {
  say(`What ${thisTool} may do here:`);
  for (const l of shortAnswers(map, now)) say(`  ${l}`);
  if (closedEverywhere(map)) say(thisTool === "Claude Code" ? "  No folder is open, so every prompt in this folder is stopped too." : `  No folder is open. A prompt still goes to the model with ${thisTool}; the hook refuses what the model then asks for.`);
  if (third !== null) say(PROGRAMS_ON[third]);
  else say(`Shell commands: ${inEffect === "everyday" ? "every program runs, but a command that names a secret file, or reads a whole folder that holds one, is refused. What a program does once it runs is not watched." : "only ones that read, on files that are open. A test run, a build, a script and git commit are refused until you list the exact line."}`);
  const listed = "problem" in setting ? [] : setting.commands;
  if (inEffect === "strict" && third === null) say(listed.length ? `  Listed, and they run whatever they do inside: ${listed.map((c) => `\`${c}\``).join(", ")}` : `  To list one: ${command(self, [typed(project), ...others, "--run", '"npm test"'])}`);
  say(`Written in the project: ${MAP_FILE} (the answers), ${CONFIG_FILE}, .gatecheck/, ${settingsFile} (${codex || gemini || qwen || opencode ? "the hook" : "the hook, and rules of Claude Code's own"})${secretsOnly ? "" : `, ${outKey}/`}.`);
  if (isRepository(project) || gitTop() !== null) say(`  In git: ${MAP_FILE} may be committed. ${outOfGit ? `The others name folders of this machine: the set-up keeps them out, in .git/info/exclude${flags.has("--shared") ? `, all but ${settingsFile}` : ""}.` : "Keep the others out: they name folders of this machine."}`);
  if (state !== null) say(`Signed log: ${shown(state)}, outside the project.`);
  if (!secretsOnly) say(`For the client: read ${shown(join(out, MESSAGE_FILE))}, then send it yourself. Nothing was sent.`);
  say("What it does not do:");
  for (const l of [
    "It is not a sandbox. Whoever edits the settings can remove it.",
    thisTool === "Claude Code" ? "The names of changed files, closed ones too, can reach the model when a session starts. What is in them does not go that way." : `With ${thisTool} there is one wall, not two, and more gets through.`,
    secretsOnly ? "A secret file under a name that is not on the list is not closed." : "It cannot prove that no other AI was used.",
    ...(third !== null ? [PROGRAMS_DOES_NOT[0], third === "folder" ? PROGRAMS_FOLDER_DOES_NOT[0] : PROGRAMS_SECRETS_DOES_NOT[0]] : []),
    "Nobody outside the makers has used it.",
  ]) say(`  ${l}`);
  say(`  Every limit, and all that was done: the same command with --all`);
  say(`Read it back: ${command(self, [typed(project), "--check"])}`);
  say(`Take it out:  ${command(self, [typed(project), "--undo"])}`);
  if (thisTool === "Claude Code") say("Now start a new session of Claude Code in the project's folder. One that is already open may not be held.");
}
more("What this does not do:");
/** With --secrets there is no client: the lines about one are not said, and the limits of closing secret files are. */
const aboutAClient = (l: string) => l.startsWith("It asks nobody.") || l.startsWith("It makes no page for the client") || (MESSAGE_LIMITS as readonly string[]).includes(l);
const toolDoesNot = opencode ? OPENCODE_SETUP_DOES_NOT : qwen ? QWEN_SETUP_DOES_NOT : gemini ? GEMINI_SETUP_DOES_NOT : codex ? CODEX_SETUP_DOES_NOT : null;
const doesNot = secretsOnly ? [...SECRETS_LIMITS, ...LEVEL_DOES_NOT[inEffect], ...(toolDoesNot ? toolDoesNot.filter((l) => !aboutAClient(l)) : SECRETS_SETUP_DOES_NOT)] : [...(toolDoesNot ?? SETUP_DOES_NOT), ...(inEffect === "everyday" ? EVERYDAY_DOES_NOT : [])];
const thirdDoesNot = third === null ? [] : [PROGRAMS_ON[third], ...(third === "folder" ? PROGRAMS_FOLDER_DOES_NOT : PROGRAMS_SECRETS_DOES_NOT), ...PROGRAMS_DOES_NOT];
for (const l of [...doesNot, ...thirdDoesNot, ...(markersOn ? TRIPWIRE_DOES_NOT : [])]) more(`  ${l}`);
if (qwen) {
  more("What a map does not stop is listed in docs/what-does-not-work-yet.md; what got through the hook in Qwen Code is in docs/codex-cursor-gemini.md, \"One step for Qwen Code\".");
  say("Nothing was sent. What only a person can do, in Qwen Code:");
  say("  1. The way that was seen to run the hook: switch folder trust on in your own Qwen Code settings (\"security\": { \"folderTrust\": { \"enabled\": true } } in ~/.qwen/settings.json), start Qwen Code in the project's folder, and answer that you trust the folder. Without that answer Qwen Code does not read .qwen/settings.json at all.");
  say("  2. The other way, never tried: leave folder trust off, start Qwen Code in the project's folder in a session you type into, read the hook's line when it asks about this project's hooks, and approve it. It asks again whenever the line changes. This command cannot see that approval.");
  say("  Without one of the two, Qwen Code does not run the hook, and prints a warning in a run with no questions: in the runs made, also when started with --approval-mode yolo.");
  say(`  3. Check again: ${command(fileURLToPath(import.meta.url), [typed(project), "--check"])}`);
} else if (opencode) {
  more("What a map does not stop is listed in docs/what-does-not-work-yet.md; what got through the plugin in OpenCode is in docs/codex-cursor-gemini.md, \"One step for OpenCode\".");
  say("Nothing was sent. What only a person can do, in OpenCode:");
  say("  1. Start a new session of OpenCode in the project's folder, without --pure and without OPENCODE_DISABLE_PROJECT_CONFIG. OpenCode loads a project's plugins when it starts; a session that is already open does not have this one.");
  say(`  2. Check again: ${command(fileURLToPath(import.meta.url), [typed(project), "--check"])}`);
} else if (gemini) {
  more("What a map does not stop is listed in docs/what-does-not-work-yet.md; what got through the hook in Gemini CLI is in docs/codex-cursor-gemini.md, \"One step for Gemini CLI\".");
  say("Nothing was sent. What only a person can do, in Gemini CLI:");
  say("  1. Start Gemini CLI in the project's folder and answer that you trust the folder. Gemini CLI reads a project's .gemini/settings.json only then.");
  say("  2. The first time, Gemini CLI warns that the project has a hook, and runs it. Read the hook's line in that warning.");
  say(`  3. Check again: ${command(fileURLToPath(import.meta.url), [typed(project), "--check"])}`);
} else if (codex) {
  more("What a map does not stop is listed in docs/what-does-not-work-yet.md; what got through the hook in Codex is in docs/codex-cursor-gemini.md, \"One step for Codex\".");
  say("Nothing was sent. What only a person can do, in Codex, in this order:");
  say("  1. Start Codex in the project's folder and answer that you trust the project (in a run with no questions, Codex's own flag is `--trust`). Codex reads a project's .codex/ only then.");
  say("  2. In Codex, open `/hooks`, read this hook's line, and trust it. Do it again whenever the line changes.");
  say(`  3. Check again: ${command(fileURLToPath(import.meta.url), [typed(project), "--check"])}`);
} else {
  more("What the two walls do not stop is listed in docs/what-does-not-work-yet.md.");
  more("Nothing was sent. Start a new session of Claude Code in the project's folder.");
}
more(`To take it out again: ${command(fileURLToPath(import.meta.url), [typed(project), "--undo"])}`);
conclude();
