// The third wall: programs the AI runs, held by the operating system.
//
// WHY. The hook reads a command line, not what a program does. So a program the AI runs (a test, a script it wrote a
// moment before) could open a closed file itself; and because of that, under a map that closes a folder, no test run
// and no build was let through at all. Claude Code has a sandbox for the shell commands it runs: the operating system
// starts each of them with some files out of reach (bubblewrap on Linux, Seatbelt on a Mac). It is off until it is
// switched on, and it already keeps the Read and Edit rules in "permissions.deny", which our set-up writes from the
// map. This file says what our set-up adds to switch it on, and whether it stands.
//
// WHO SWITCHES IT ON. The hook's config: `"map": { "file": "gatecheck-map.json", "programs": true }`, which
// `setup --programs` writes. It is asked for and never the default, because the same sandbox shuts other things too
// (PROGRAMS_DOES_NOT).
//
// WHAT THE HOOK THEN DOES (src/map-calls.ts, `mapCall`). It reads every command as before. A command that it knows to
// touch a closed part is refused as before. A command it cannot read (a program, a test run, a build), which was refused
// because of that alone, goes on, IF this wall stands at that moment. `wallGap` reads the settings again at every
// call, so a wall that was switched off, or widened, is seen at the next command, and the hook reads strictly again.
//
// GIT IS THE EXCEPTION. git keeps every file of the past in its own store, the closed ones too. Under a map that
// closes a folder that store is shut to programs, and git itself then runs outside the sandbox ("excludedCommands":
// "git *"). So a line that holds the word git, however it is written, is never let through by this wall: the hook reads
// it strictly, as before. Seen on 22 December 2026 with Claude Code 2.1.346: `env git show HEAD:<closed file>` also ran
// outside. With --secrets alone git's store stays open, so that everyday work with git goes on as before.
//
// It reads files and starts nothing. Node's own modules and the map's only: with "programs" it is on the hook's path.
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { mapStop, type ProjectMap } from "./map.ts";
import { denyOf, mapDenyRules, type Lister } from "./project-settings.ts";

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : []);

/** The one pattern our set-up puts in `sandbox.excludedCommands`. */
export const GIT_OUTSIDE = "git *";
/** What does not work, or gets through, with this wall on. Said wherever it is offered, word for word. */
export const PROGRAMS_DOES_NOT = [
  "Some work stops for the AI's own commands: a database or a server on this machine, Docker, a dev server you open in your browser, a push over SSH. Claude Code's sandbox shuts those, and it asks you before a command reaches a new website. Run them yourself, or take this wall out again.",
  "Claude Code's own pages say: \"Bash sandboxing isn't a security boundary.\" It is one more wall, not a safe.",
  "A session that somebody starts with other settings on its command line, or a command a person types after \"!\", does not have it.",
  "Two sessions under one folder at the same moment: now and then a command does not start (\"bwrap: Can't find source path\"). Nothing got through by it: run the command again. The sandbox can also leave empty files behind in .git.",
  "Run on one Linux laptop with Claude Code 2.1.346, with commands we wrote. Never on a Mac. On Windows it is not there.",
] as const;
/** What it does, in one sentence, by what the map closes. */
export const PROGRAMS_ON = {
  secrets: "Third wall, on: the operating system keeps a secret file from the programs the AI runs too, also from one that opens it by itself.",
  folder: "Third wall, on: every program runs (a test, a build, a script), and the operating system keeps the closed folders and git's store of old versions from it. A line that holds the word git is read as before, and goes on only when it reads open files.",
} as const;
/** What is said beside them when the map closes nothing but the secret files. */
export const PROGRAMS_SECRETS_DOES_NOT = [
  "A program that needs a secret file does not get it: a test or an app that loads .env fails, or runs without it, when the AI starts it.",
  "A secret file that was once committed: a program can ask git for the old copy. The hook refuses the git commands that name it, and cannot see one inside a program.",
] as const;
/** What is said beside them when the map closes a folder. */
export const PROGRAMS_FOLDER_DOES_NOT = [
  "Commits stay with you: the AI may not commit while a folder is closed. git's store is shut to programs, so a test or a build that asks git for something fails.",
  "It holds only while the rest of the project is open to change. A map that closes everything but a folder needs the closed files for its tests, so there a test run stays refused until you list it.",
] as const;

/** Whether the map closes, or keeps from change, anything but the secret files today. */
export const closesFolder = (map: ProjectMap, at: Date): boolean => ["", ...map.folders.map((f) => f.path)].some((p) => mapStop(map, p, "change", at) !== null);

/** The lists our set-up adds to, and the values it sets, in the `sandbox` part of a settings file. */
export interface Wall {
  set: { enabled: true; failIfUnavailable: true; allowUnsandboxedCommands: false };
  denyRead: string[];
  denyWrite: string[];
  allowRead: string[];
  excludedCommands: string[];
}
/** A path as our set-up writes it for the sandbox: from the project's top when it stands in it, else from the root. */
const placed = (top: string, at: string): string => (relative(top, at).startsWith("..") || isAbsolute(relative(top, at)) ? at : `./${relative(top, at).split(/[\\/]/).join("/")}`);
/** The wall a map asks for at `at`. `top`: the project's top folder. `configAt`: the hook's config, and `state`: the signed
 *  log's folder or null, both from the root. A program must not read the key that signs the log, nor change the
 *  config; the map and the settings are closed to change by the rules in "permissions.deny". */
export function wallFor(map: ProjectMap, at: Date, o: { top: string; configAt: string; state: string | null; home?: string; rules: readonly string[] }): Wall {
  const own = join(o.home ?? homedir(), ".gatecheck"), folder = closesFolder(map, at);
  const elsewhere = o.state !== null && relative(own, o.state).startsWith("..") ? [o.state] : [];
  return {
    set: { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false },
    denyRead: [...(folder ? ["./.git"] : []), own, ...elsewhere],
    denyWrite: [placed(o.top, o.configAt)],
    // The names the list of secret files leaves open (`.env.example`): the sandbox reads our rules without their
    // exceptions, so each is opened again by name. Not when a folder is closed: it would open that name in there too.
    allowRead: folder ? [] : [...new Set(o.rules.flatMap((r) => (/^Read\(!\*\*\/([^/*?[\]{}()]+)\)$/.exec(r) ?? []).slice(1)))].map((n) => `./**/${n}`),
    excludedCommands: folder ? [GIT_OUTSIDE] : [],
  };
}

const LISTS = [["filesystem", "denyRead"], ["filesystem", "denyWrite"], ["filesystem", "allowRead"], [null, "excludedCommands"]] as const;
/** What our set-up wrote into the `sandbox` part of one settings file: what stood at each value before, and the words
 *  it added to each list. The part of the note that `withoutWall` takes it out by. */
export interface WallNote {
  was: Partial<Record<keyof Wall["set"], unknown>>;
  added: Partial<Record<"denyRead" | "denyWrite" | "allowRead" | "excludedCommands", string[]>>;
}
/** `settings` with the wall in it. What else the file holds is kept. Throws, in words, when `sandbox` is no object. */
export function withWall(settings: Obj, wall: Wall): { settings: Obj; note: WallNote } {
  if (settings.sandbox !== undefined && !isObject(settings.sandbox)) throw new Error('its "sandbox" is not an object');
  const sandbox: Obj = { ...(settings.sandbox as Obj | undefined) }, note: WallNote = { was: {}, added: {} };
  if (sandbox.filesystem !== undefined && !isObject(sandbox.filesystem)) throw new Error('its "sandbox.filesystem" is not an object');
  for (const [key, value] of Object.entries(wall.set) as [keyof Wall["set"], boolean][]) {
    if (sandbox[key] === value) continue;
    note.was[key] = sandbox[key] ?? null;
    sandbox[key] = value;
  }
  for (const [part, key] of LISTS) {
    const holder = part === null ? sandbox : ((sandbox[part] as Obj | undefined) ?? {}), had = strings(holder[key]);
    const added = wall[key].filter((w) => !had.includes(w));
    if (!added.length) continue;
    note.added[key] = added;
    if (part === null) sandbox[key] = [...had, ...added];
    else sandbox[part] = { ...holder, [key]: [...had, ...added] };
  }
  return { settings: { ...settings, sandbox }, note };
}
/** `settings` without what `withWall` wrote, by its note. A value a person changed since is theirs and stays. */
export function withoutWall(settings: Obj, note: WallNote | undefined): Obj {
  if (note === undefined || !isObject(settings.sandbox)) return settings;
  const sandbox: Obj = { ...settings.sandbox }, wrote: Obj = { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false };
  for (const [key, was] of Object.entries(note.was)) {
    if (!Object.hasOwn(wrote, key) || sandbox[key] !== wrote[key]) continue;
    if (was === null) delete sandbox[key];
    else sandbox[key] = was;
  }
  for (const [part, key] of LISTS) {
    const ours = note.added[key] ?? [], holder = part === null ? sandbox : sandbox[part];
    if (!ours.length || !isObject(holder)) continue;
    const left = strings(holder[key]).filter((w) => !ours.includes(w)), next: Obj = { ...holder };
    if (left.length) next[key] = left;
    else delete next[key];
    if (part === null) (delete sandbox[key], left.length && (sandbox[key] = left));
    else if (Object.keys(next).length) sandbox[part] = next;
    else delete sandbox[part];
  }
  const { sandbox: _, ...others } = settings;
  return Object.keys(sandbox).length ? { ...settings, sandbox } : others;
}
/** A note as read from the disk; undefined for anything that is not one. */
export function readWallNote(v: unknown): WallNote | undefined {
  if (!isObject(v) || !isObject(v.was) || !isObject(v.added)) return undefined;
  const was: WallNote["was"] = {}, added: WallNote["added"] = {};
  for (const key of ["enabled", "failIfUnavailable", "allowUnsandboxedCommands"] as const) if (key in v.was) was[key] = typeof v.was[key] === "boolean" ? v.was[key] : null;
  for (const key of ["denyRead", "denyWrite", "allowRead", "excludedCommands"] as const) if (key in v.added) added[key] = strings(v.added[key]);
  return { was, added };
}

/** Whether a command line may hold a call of git, however it is written: quotes, backslashes and line ends are taken
 *  out first, and a line with a quote that is decoded (`$'...'`) counts as one that may. Said too often, never too
 *  seldom: the answer "yes" only means that the hook reads the line strictly. */
export function mayCallGit(command: string): boolean {
  if (/\$'|\$"/.test(command)) return true;
  return /(^|[^a-z0-9])git([^a-z0-9]|$)/i.test(command.replace(/\\\r?\n/g, "").replace(/['"\\]/g, ""));
}

const read = (at: string): unknown => {
  try {
    return statSync(at).size > 1_048_576 ? undefined : JSON.parse(readFileSync(at, "utf8"));
  } catch {
    return undefined;
  }
};
/** The settings files that can switch the sandbox, the strongest first: an organisation's, the project's two, the
 *  person's own. One that is there and cannot be read is `undefined` under its name, and no wall then counts. */
export function settingsThatCount(top: string, home: string, configDir?: string): { name: string; at: string; value: unknown }[] {
  const managed = process.platform === "darwin" ? "/Library/Application Support/ClaudeCode" : "/etc/claude-code";
  const more = (() => {
    try {
      return readdirSync(`${managed}/managed-settings.d`).filter((n) => n.endsWith(".json")).sort().reverse().map((n) => `${managed}/managed-settings.d/${n}`);
    } catch {
      return [];
    }
  })();
  return [...more, `${managed}/managed-settings.json`, `${top}/.claude/settings.local.json`, `${top}/.claude/settings.json`, `${configDir ?? join(home, ".claude")}/settings.json`]
    .filter((at) => existsSync(at)).map((at) => ({ name: at, at, value: read(at) }));
}
/** What stands in a folder of the project, by name; a link counts as a file. */
const listerOf = (top: string): Lister => (folder) => {
  try {
    return readdirSync(join(top, folder), { withFileTypes: true }).map((e) => ({ name: e.name, folder: e.isDirectory() }));
  } catch {
    return null;
  }
};
/** Why git's store cannot be shut to programs as one folder of the project, or null. */
function gitGap(top: string): string | null {
  for (const other of [".hg", ".svn", ".jj", ".bzr"]) if (existsSync(join(top, other))) return `the project holds ${other}, a store of old versions that this wall does not shut`;
  const at = join(top, ".git");
  let stat;
  try {
    stat = lstatSync(at);
  } catch {
    // No repository here. One further up holds the closed files' old versions out of this wall's reach.
    for (let up = resolve(top, ".."); ; up = resolve(up, "..")) {
      if (existsSync(join(up, ".git"))) return "the project is a part of a larger git repository, whose store stands above it";
      if (up === resolve(up, "..")) return null;
    }
  }
  if (!stat.isDirectory()) return "the project's .git is a file or a link that leads to a store somewhere else (a work tree or a submodule)";
  // An empty one names no store: Claude Code's sandbox leaves such files behind (seen with 2.1.346).
  const says = (file: string): boolean => {
    try {
      return lstatSync(join(at, file)).size > 0;
    } catch {
      return false;
    }
  };
  return says("objects/info/alternates") || says("commondir") ? "the project's git repository borrows from a store somewhere else" : null;
}

/** Why the third wall does not stand at this moment, in a few words for the developer; null when it stands. Read from
 *  the disk every time. `map` must read. Nothing is started, so it cannot show that the sandbox itself runs: with
 *  "failIfUnavailable" Claude Code does not start without it, by its own pages. */
export function wallGap(map: ProjectMap, at: Date, o: { top: string; configAt: string; state: string | null; home?: string; configDir?: string }): string | null {
  const home = o.home ?? homedir(), folder = closesFolder(map, at), files = settingsThatCount(o.top, home, o.configDir);
  const unread = files.find((f) => !isObject(f.value));
  if (unread) return `${unread.name.startsWith(o.top) ? unread.name.slice(o.top.length + 1) : unread.name} cannot be read`;
  const boxes = files.map((f) => (f.value as Obj).sandbox).filter(isObject), part = (b: Obj, name: string): Obj => (isObject(b[name]) ? (b[name] as Obj) : {});
  const first = (key: string) => boxes.find((b) => b[key] !== undefined)?.[key];
  if (first("enabled") !== true) return "Claude Code's sandbox is not switched on in the settings";
  if (first("failIfUnavailable") !== true) return 'the settings do not say "failIfUnavailable", so commands could run without the sandbox';
  if (first("allowUnsandboxedCommands") !== false) return "the settings let a command be run again outside the sandbox";
  if (boxes.some((b) => part(b, "filesystem").disabled === true)) return "the settings switch off the part of the sandbox that shuts files";
  const all = (name: string | null, key: string): string[] => boxes.flatMap((b) => strings((name === null ? b : part(b, name))[key]));
  const rulesHere = denyOf(files.filter((f) => f.at.startsWith(join(o.top, ".claude"))));
  const want = mapDenyRules(map, at, listerOf(o.top)), wall = wallFor(map, at, { ...o, home, rules: want.deny });
  if (want.deny.some((r) => !rulesHere.includes(r))) return 'the rules in "permissions.deny" are not the ones the map asks for today: run the set-up again';
  if (wall.denyRead.some((p) => !all("filesystem", "denyRead").includes(p)) || wall.denyWrite.some((p) => !all("filesystem", "denyWrite").includes(p))) return "the sandbox does not shut all that this map needs shut: run the set-up again";
  if (!folder) return null;
  // From here on: a client's closed folder. Everything that could widen the sandbox ends the wall.
  if (mapStop(map, "", "change", at) !== null) return "the map closes the rest of the project, or keeps it from change";
  if (want.fromDisk) return "a closed folder holds an open one, so it is closed name by name and a new name in it would not be";
  if (want.notSaid.length) return "a name the map closes cannot be written as a rule";
  if (all(null, "excludedCommands").some((c) => c !== GIT_OUTSIDE)) return 'the settings let other commands run outside the sandbox ("excludedCommands")';
  if (all("filesystem", "allowRead").length) return 'the settings open files to the sandbox again ("allowRead")';
  const wider = boxes.some((b) => b.enableWeakerNestedSandbox === true || b.allowNestedUserNamespaces === true || b.bwrapPath !== undefined || part(b, "network").allowAllUnixSockets === true || strings(part(b, "network").allowUnixSockets).length > 0);
  if (wider) return "the settings make the sandbox weaker (nested sandboxes, or sockets such as Docker's)";
  const real = (p: string): string | null => {
    try {
      return realpathSync(p);
    } catch {
      return null;
    }
  };
  const realTop = real(o.top);
  for (const f of map.folders) {
    if (mapStop(map, f.path, "change", at) === null) continue;
    const place = f.path.replace(/\/$/, ""), stands = real(join(o.top, place));
    if (stands !== null && realTop !== null && (isAbsolute(relative(realTop, stands)) || relative(realTop, stands).split(/[\\/]/).join("/").toLowerCase() !== place.toLowerCase())) return "a closed folder is a link to another place, where programs could open it";
  }
  return gitGap(o.top);
}
