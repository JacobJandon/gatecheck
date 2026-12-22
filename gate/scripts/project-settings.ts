// Put the hook into ONE project's own settings for Claude Code, take it out again, or check a set-up.
//   node scripts/project-settings.ts <project folder> <hook config> [--shared] [--prompt-stop] [--node <path>]
//                                                                   [--hook <path>] [--timeout <seconds>]
//   node scripts/project-settings.ts --check <project folder | settings file>
//   node scripts/project-settings.ts --remove <project folder> [--shared]
// SET UP. <hook config> is the hook's config (a rules file with what the hook needs beside it); it is read to check
// that its rules load, and the settings name it by its absolute path. The hook is ADDED to
// <project folder>/.claude/settings.local.json (this machine only; with --shared: .claude/settings.json, the file a
// repository shares), and whatever the file holds is kept. Doing it twice changes nothing. What is added: one
// handler on `PreToolUse` for every tool, started with no shell, set to refuse the call when the hook itself fails.
// When the config holds a `repository` rule (src/repository.ts), or with --prompt-stop, the two parts of the stop
// before the model are added TOGETHER: the same handler on `UserPromptSubmit`, and
// `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` set to "1" in the file's `env`. That variable also switches off what
// Claude Code's documentation lists for it (updates, telemetry, error reporting, feedback, release notes,
// availability checks, feature flags): it is not written for a config without the rule unless you ask.
// A session of Claude Code started in that folder AFTER this reads the new settings.
// CHECK. Reads a project's two settings files (or one settings file you name, the managed one for example) and the
// rules files their handlers name, and says: whether the hook is on each event, whether the variable is set, what
// the `repository` rule does now, and IF ONLY ONE PART of the stop before the model is there. Exit 0 when nothing
// is wrong, 1 when something is. It starts nothing and changes nothing. What it does not read is printed last.
// REMOVE. Takes this hook's handlers out of the file, and the variable when this command wrote it (its note says so).
// A value of your own is never written over and never taken out. Everything else is kept; a file left empty is removed.
// A MAP OF FOLDERS. When the config names a map (src/map.ts, `"map"`), three more things happen at set-up. The map
// must read, and must stand at the top of <project folder>: otherwise nothing is written. The two parts of the
// stop before the model are written, because a map that cannot be read, or that opens nothing, stops prompts too.
// And A SECOND WALL is written into the same file: `permissions.deny` rules that Claude Code applies itself
// (`Read(/folder/**)` and `Edit(/folder/**)` for each folder the map closes today, `Edit` for each it opens to
// read only, for the map file and for `.claude/`). What Claude Code's documentation says of such rules, and the day
// it was read, is DENY_DOCS in src/project-settings.ts; what they do not stop is printed (DENY_LIMITS). Which rules
// this command wrote, and whether it wrote the variable, is noted in <project folder>/.gatecheck/settings-written.json,
// so that --remove takes out those and nothing a person wrote, and so that --check can say when THE SETTINGS NO LONGER
// MATCH THE MAP.
// It makes no network calls. It writes the settings file and that note, in the project folder you name, and only
// when setting up or removing.
// What the stop does and does not do, and what was run: src/repository.ts.
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HOOK_STARTER } from "../src/hook-file.ts";
import { managedSettings } from "../src/managed.ts";
import { loadMap, type LoadedMap } from "../src/map-calls.ts";
import { mapProblem, type ProjectMap } from "../src/map.ts";
import { DENY_DOCS_READ_ON, DENY_LIMITS, SETTINGS_NOTE, SET_UP_NOT_READ, checkSetUp, inOrderOf, mapDenyRules, readSettingsNote, trafficSet, withDeny, withHook, withoutDeny, withoutHook, type Lister, type Wrote } from "../src/project-settings.ts";
import { ruleSentence, PROMPT_EVENT, TRAFFIC_ENV } from "../src/repository.ts";
import { whyNotLoaded } from "../src/packages.ts";
import { rulesFingerprint } from "../src/rules.ts";
import { PROGRAMS_DOES_NOT, PROGRAMS_FOLDER_DOES_NOT, PROGRAMS_SECRETS_DOES_NOT, closesFolder, readWallNote, wallFor, wallGap, withWall, withoutWall, type WallNote } from "../src/system-wall.ts";

const USAGE = "usage: project-settings.ts <project folder> <hook config> [--shared] [--prompt-stop] [--node <path>] [--hook <path>] [--timeout <seconds>]\n       project-settings.ts --check <project folder | settings file>\n       project-settings.ts --remove <project folder> [--shared]";
const fail = (why: string): never => {
  console.error(why);
  process.exit(2);
};
// This large part is loaded here, where a failure can be said in one line (src/packages.ts).
const { ruleFinder } = await import("../src/replay.ts").catch((e: unknown) => fail(`${whyNotLoaded(e)}. Nothing was written.`));
const argv = process.argv.slice(2);
const flags = new Set<string>(), valued: Record<string, string> = {}, rest: string[] = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (["--shared", "--prompt-stop", "--check", "--remove"].includes(a)) flags.add(a);
  else if (["--node", "--hook", "--timeout"].includes(a)) valued[a] = argv[++i] ?? fail(USAGE);
  else if (a.startsWith("--")) fail(USAGE);
  else rest.push(a);
}
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** A settings file as read: its value, `null` when there is no such file. A file that is not a JSON object stops
 *  the command: it is never written over. */
function settingsFile(at: string): Record<string, unknown> | null {
  if (!existsSync(at)) return null;
  let v: unknown;
  try {
    v = JSON.parse(readFileSync(at, "utf8"));
  } catch (e) {
    return fail(`${at} is not valid JSON (${(e as Error).message}). It was left untouched.`);
  }
  return isObject(v) ? v : fail(`${at} does not hold a JSON object. It was left untouched.`);
}
const isFolder = (at: string) => existsSync(at) && statSync(at).isDirectory();
/** The signed log's folder a config names, from the root, or null. */
const stateOf = (config: Record<string, unknown>): string | null => (typeof config.state !== "string" ? null : /^~(?=\/|$)/.test(config.state) ? join(homedir(), config.state.slice(1)) : config.state);
const say = (line = "") => console.log(line);
/** What stands in a folder of the project today, by name. A link is not followed: it counts as a file. */
const lister = (top: string): Lister => (folder) => {
  try {
    return readdirSync(join(top, folder), { withFileTypes: true }).map((e) => ({ name: e.name, folder: e.isDirectory() })).sort((a, b) => (a.name < b.name ? -1 : 1));
  } catch {
    return null;
  }
};
/** Why a loaded map cannot be used, or null: it could not be read, or what it holds is not a map. */
const mapBad = (m: LoadedMap): string | null => m.problem ?? mapProblem(m.value);
const real = (at: string) => {
  try {
    return realpathSync(at);
  } catch {
    return resolve(at);
  }
};
/** The note of what this command wrote, for each settings file of a project: the deny rules, a map's fingerprint, and
 *  whether it wrote the variable and what stood there before. Nothing else is in it. A note that cannot be read counts
 *  as no note: nothing is taken for ours. */
const noteAt = (project: string) => join(project, SETTINGS_NOTE);
type Note = ReturnType<typeof readSettingsNote>;
function readNote(project: string): Note {
  try {
    return readSettingsNote(JSON.parse(readFileSync(noteAt(project), "utf8")));
  } catch {
    return {};
  }
}
function writeNote(project: string, note: Note): void {
  if (!Object.keys(note).length) return void rmSync(noteAt(project), { force: true });
  mkdirSync(join(project, ".gatecheck"), { recursive: true });
  writeFileSync(noteAt(project), JSON.stringify({ gatecheck_settings_note: 1, _what: `Which permissions.deny rules scripts/project-settings.ts wrote into each settings file, and whether it wrote ${TRAFFIC_ENV}, so that it can take out those and no other.`, files: note }, null, 2) + "\n");
}

if (flags.has("--check")) {
  if (rest.length !== 1 || flags.size !== 1 || Object.keys(valued).length) fail(USAGE);
  const at = resolve(rest[0]);
  if (!existsSync(at)) fail(`${at} is not there.`);
  const names = isFolder(at) ? [join(at, ".claude", "settings.json"), join(at, ".claude", "settings.local.json")] : [at];
  const files = names.map((name) => ({ name, value: settingsFile(name) }));
  for (const f of files) say(`${f.name}: ${f.value === null ? "not there" : "read"}`);
  // The check itself is one function (src/project-settings.ts, `checkSetUp`): the one-step set-up says READY by it too.
  const found = checkSetUp(files.filter((f) => f.value !== null), isFolder(at) ? at : null, {
    rules: (path) => {
      try {
        return JSON.parse(readFileSync(path, "utf8")) as unknown;
      } catch {
        return undefined;
      }
    },
    map: loadMap,
    lister,
    ours: (top) => Object.values(readNote(top)).flatMap((n) => n.deny),
    real,
    there: existsSync,
    wall: (map, top, rulesAt, config) => wallGap(map, new Date(), { top, configAt: rulesAt, state: stateOf(config), ...(process.env.CLAUDE_CONFIG_DIR ? { configDir: process.env.CLAUDE_CONFIG_DIR } : {}) }),
  }, new Date());
  for (const line of found.lines) say(line);
  say(found.problems.length ? `${found.problems.length} problem${found.problems.length === 1 ? "" : "s"} found.` : "Nothing wrong was found in what was read.");
  say("Not read, and not shown by this check:");
  for (const line of SET_UP_NOT_READ) say(`  ${line}`);
  process.exit(found.problems.length ? 1 : 0);
}

if (flags.has("--remove")) {
  if (rest.length !== 1 || flags.has("--prompt-stop") || Object.keys(valued).length) fail(USAGE);
  if (!isFolder(rest[0])) fail(`${rest[0]} is not a folder.`);
  const at = join(resolve(rest[0]), ".claude", flags.has("--shared") ? "settings.json" : "settings.local.json");
  const before = settingsFile(at);
  if (before === null) fail(`${at} is not there: nothing to take out.`);
  // The deny rules and the variable this command wrote into this file, by its note; what a person wrote stays.
  const note = readNote(resolve(rest[0])), name = basename(at);
  const unhooked = withoutHook(before!, note[name]?.traffic), took = unhooked.took;
  const wallNote = readWallNote(note[name]?.wall);
  const { settings, took: tookDeny } = withoutDeny(withoutWall(unhooked.settings, wallNote), note[name]?.deny ?? []);
  if (!took.tool && !took.prompt && !took.traffic && !tookDeny.length && !wallNote) fail(`${at} holds nothing of this hook. It was left untouched.`);
  if (Object.keys(settings).length) writeFileSync(at, JSON.stringify(settings, null, 2) + "\n");
  else rmSync(at);
  if (note[name]) (delete note[name], writeNote(resolve(rest[0]), note));
  say(`Taken out of ${at}: the hook on PreToolUse (${took.tool}), the hook on ${PROMPT_EVENT} (${took.prompt})${took.traffic ? `, and ${TRAFFIC_ENV}, which this command had written` : ""}.`);
  const left = trafficSet(settings);
  if (left !== null) say(`Kept in "env": ${TRAFFIC_ENV}, "${left.slice(0, 40)}". This command did not write it, or holds no note that it did.`);
  if (tookDeny.length) say(`Taken out of "permissions.deny": the ${tookDeny.length} rule${tookDeny.length === 1 ? "" : "s"} this command wrote for the map of folders. A rule you wrote yourself is kept.`);
  if (wallNote) say('Taken out of "sandbox": what this command wrote for the third wall. What stood there before it is back.');
  say(Object.keys(settings).length ? "What else the file held is kept." : "The file held nothing else and was removed.");
  say("Do not count on a session that is already open: start a new one.");
  process.exit(0);
}

if (rest.length !== 2) fail(USAGE);
const [projectArg, configArg] = rest;
if (!isFolder(projectArg)) fail(`${projectArg} is not a folder. Name the project's folder.`);
const project = resolve(projectArg), configAt = resolve(configArg);
let config: Record<string, unknown>;
try {
  config = JSON.parse(readFileSync(configAt, "utf8"));
} catch (e) {
  fail(`${configArg} could not be read as JSON (${(e as Error).message}).`);
}
// A map of folders: it must read, and it must stand at the top of this project, because the rules written for it
// are measured from the settings' folder.
const map: LoadedMap | null = "map" in config! ? loadMap(config!.map, configAt) : null;
if (map && mapBad(map) !== null) fail(`The map of folders that ${configArg} names cannot be read: ${mapBad(map)}. Nothing was written. Mend the map first (node scripts/map.ts check).`);
if (map && real(map.top) !== real(project)) fail(`The map stands in ${map.top} and not at the top of ${project}. Nothing was written: the rules for a map are measured from the project's own folder.`);
let fingerprint: string;
try {
  fingerprint = rulesFingerprint(config!, map ? (map.value ?? null) : undefined);
  ruleFinder(config!.tools as never);
} catch (e) {
  fail(`${configArg} is not a rules file the hook would load: ${(e as Error).message}`);
}
const hasRule = "repository" in config!, promptStop = hasRule || map !== null || flags.has("--prompt-stop");
let ours: Record<string, unknown>;
try {
  ours = managedSettings({ node: valued["--node"] ?? process.execPath, hook: valued["--hook"] ?? fileURLToPath(new URL(`./${HOOK_STARTER}`, import.meta.url)), config: configAt, promptStop, ...(valued["--timeout"] !== undefined ? { timeoutSeconds: Number(valued["--timeout"]) } : {}) });
} catch (e) {
  fail(`${(e as Error).message}.`);
}
const settingsAt = join(project, ".claude", flags.has("--shared") ? "settings.json" : "settings.local.json");
const before = settingsFile(settingsAt);
let after: Record<string, unknown>;
// The second wall: what this command wrote before is taken out, and what the map asks for today is put in.
const note = readNote(project), noteName = basename(settingsAt);
const want = map ? mapDenyRules(map.value as ProjectMap, new Date(), lister(project)) : null;
let wrote: string[] = [], wall: WallNote | undefined;
try {
  after = withHook(before ?? {}, ours!);
  after = withoutWall(withoutDeny(after, note[noteName]?.deny ?? []).settings, readWallNote(note[noteName]?.wall));
  if (want) {
    // A rule this command wrote before keeps its place in the list, and a new one goes to the end. The map's rules
    // come in the order of the names on the disk, and the first run makes new names there (.claude/, .gatecheck/):
    // without this, a second run wrote the same rules in another order.
    const was = note[noteName]?.deny ?? [];
    const put = withDeny(after, [...was.filter((r) => want.deny.includes(r)), ...want.deny.filter((r) => !was.includes(r))]);
    after = put.settings;
    wrote = put.added;
    // The third wall, when the config asks for it: Claude Code's own sandbox, which keeps these rules for programs too.
    if (map!.programs) {
      const boxed = withWall(after, wallFor(map!.value as ProjectMap, new Date(), { top: project, configAt, state: stateOf(config!), rules: want.deny }));
      after = boxed.settings;
      wall = boxed.note;
    }
  }
} catch (e) {
  fail(`${settingsAt}: ${(e as Error).message}. It was left untouched.`);
}
mkdirSync(dirname(settingsAt), { recursive: true });
// The members keep the order the file had, so a second run writes the same bytes as the first.
writeFileSync(settingsAt, JSON.stringify(inOrderOf(before ?? {}, after!), null, 2) + "\n");
// Whether this command wrote the variable: now, or in an earlier run (the note then says what stood there first).
const own = trafficSet(before), stood = isObject(before?.env) ? before.env[TRAFFIC_ENV] : undefined;
const traffic: Wrote | undefined = note[noteName]?.traffic ?? (promptStop && own === null ? (stood === undefined ? {} : { was: stood as Wrote["was"] }) : undefined);
if (wrote.length || traffic || wall) note[noteName] = { deny: wrote, map: map?.fingerprint ?? null, ...(traffic ? { traffic } : {}), ...(wall ? { wall } : {}) };
else delete note[noteName];
if (map || traffic || existsSync(noteAt(project))) writeNote(project, note);
say(`${before === null ? "Written" : "Added to what was there"}: ${settingsAt}`);
say(`Rules: ${configAt}, fingerprint ${fingerprint!}.`);
say(`  ${ruleSentence(hasRule ? (config!.repository ?? null) : undefined, new Date())}.`);
say("Tool calls: the hook is on PreToolUse, for every tool. A hook that fails refuses the call.");
if (promptStop) {
  say(`Stop before the model, BOTH PARTS written together: the hook on ${PROMPT_EVENT}, and "${TRAFFIC_ENV}": "1" in "env".`);
  if (!traffic) say(`  ${TRAFFIC_ENV} was already set in this file ("${own!.slice(0, 40)}"). It was left as it is, and --remove leaves it too.${own === "1" ? "" : ' Claude Code\'s documentation counts any value that is not empty; our sessions ran with "1" only.'}`);
  say("  In the sessions we tested (Claude Code 2.1.318 and 2.1.346, print mode and interactive, one machine) no request reached the model's address with both parts. With the hook alone, two small ones holding the typed line did in some print-mode sessions and not in others.");
  say("  Not tested: the editor extension, a prompt sent while another runs, a session started in another folder, other coding agents.");
  say(`  ${TRAFFIC_ENV} also switches off updates, telemetry, error reporting, feedback and feature flags for sessions in this project.`);
  if (map && !hasRule) say("  Written because the rules name a map of folders: a map that cannot be read, or that opens nothing, stops prompts too.");
} else say(`Stop before the model: NOT written. This rules file holds no "repository" rule. Add one and run this again, or pass --prompt-stop.`);
if (map && want) {
  say(`Map of folders: ${join(map.top, "gatecheck-map.json")}, fingerprint ${map.fingerprint}.`);
  say(`Second wall: ${want.deny.length} rule${want.deny.length === 1 ? "" : "s"} in "permissions.deny" (${wrote.length} written now, ${want.deny.length - wrote.length} already there). Claude Code applies them itself, without the hook.`);
  for (const rule of want.deny) say(`  ${rule}`);
  if (want.fromDisk) say("  A closed folder holds an open one: it is closed name by name, as it stands today. Run this again after files are added there.");
  for (const line of want.notSaid) say(`  NOT CLOSED BY THE SETTINGS: ${line}`);
  say(`  What these rules do not stop (Claude Code's documentation, read on ${DENY_DOCS_READ_ON}, and our own runs):`);
  for (const limit of DENY_LIMITS) say(`    ${limit}`);
  if (map.programs) {
    say('Third wall: Claude Code\'s own sandbox for shell commands, switched on in "sandbox". The operating system then keeps what the map closes from the programs the AI runs too.');
    for (const l of [...(closesFolder(map.value as ProjectMap, new Date()) ? PROGRAMS_FOLDER_DOES_NOT : PROGRAMS_SECRETS_DOES_NOT), ...PROGRAMS_DOES_NOT]) say(`    ${l}`);
  }
  say(`  Which rules were written is noted in ${noteAt(project)}: --remove takes out those and no rule you wrote.`);
}
if (typeof config!.state !== "string") say('This config names no "state" folder: the hook will decide and write no log.');
say("Whoever can edit this file can take the hook out. Do not count on a session that is already open: start a new one in this folder.");
say(`To check it: node ${fileURLToPath(import.meta.url)} --check ${project}`);
