// The map of folders, by hand: start one, check it, write an approval into it, print its fingerprint.
//   node scripts/map.ts new [<project folder>] [--rest no|ask|read|change] [--contact <role>]
//   node scripts/map.ts check [<project folder | map file>]
//   node scripts/map.ts approve [<project folder | map file>] (--folder <path> | --rest) --by <role> --on <YYYY-MM-DD> [--until <YYYY-MM-DDTHH:MM:SSZ>]
//   node scripts/map.ts fingerprint [<project folder | map file>]
// The map is one file, `gatecheck-map.json`, at the top of a project (src/map.ts). THE OWNER OF THE CODE GIVES THE
// ANSWERS: the client for the client's code, the developer for the developer's own. This command writes down what
// that person said. It does not ask them, and it does not know whether they said it.
//
// NEW. Writes a map with an empty list and an answer for the rest, and refuses when a map is already there. A map
// starts one of two ways, and --rest chooses:
//   --rest no      everything is stopped, and each folder you add to the list opens one ("stopped unless allowed")
//   --rest ask     everything is stopped until the owner of the code approves (the default)
//   --rest read    everything may be read and nothing changed
//   --rest change  everything is allowed, and each folder you add to the list closes one ("allowed unless stopped")
// CHECK. Says what is wrong with a map in plain words, or which way it starts ("Everything is stopped, except: ..."
// or "Everything is allowed, except: ...") with each folder of the list and what holds for it TODAY. Then two lists
// read from the disk: the folders at the top of the project that the map does not name (the rest's answer holds for
// them), and the links that lead from an open folder into a closed one or out of the project. Exit 0 when the map
// reads, 1 when it does not.
// APPROVE. Writes an approval into a folder whose answer is "Ask us first." (`"ai": "ask"`): who approved, as a
// role and never a person's name, the day, and when it ends if it does. The folder is open from then until then.
// FINGERPRINT. The SHA-256 of the map in one fixed spelling: two sides with the same value hold the same map.
//
// WHAT THIS DOES NOT DO. It does not put the hook in front of an agent (scripts/project-settings.ts does), and a
// map nobody loads stops nothing. It does not walk `.git`. It makes no network calls, and it writes one file: the
// map, and only with `new` and `approve`.
import { existsSync, lstatSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { command as typedCommand, typed } from "../src/door.ts";
import { PART_WORDS, mapDirection, partState, realOf, type PartState } from "../src/map-calls.ts";
import { ALWAYS_KEPT, ANSWER_WORDS, MAP_FILE, mapFingerprint, mapProblem, writtenTwice, type ProjectMap } from "../src/map.ts";

const self = fileURLToPath(import.meta.url);
const USAGE = `usage: map.ts new [<project folder>] [--rest no|ask|read|change] [--contact <role>]
       map.ts check [<project folder | map file>]
       map.ts approve [<project folder | map file>] (--folder <path> | --rest) --by <role> --on <YYYY-MM-DD> [--until <YYYY-MM-DDTHH:MM:SSZ>]
       map.ts fingerprint [<project folder | map file>]`;
const fail = (why: string): never => {
  console.error(why);
  process.exit(2);
};
const say = (line = "") => console.log(line);
const [command, ...argv] = process.argv.slice(2);
const flags = new Set<string>(), valued: Record<string, string> = {}, rest: string[] = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--rest" && command === "approve") flags.add(a);
  else if (["--rest", "--contact", "--folder", "--by", "--on", "--until"].includes(a)) valued[a] = argv[++i] ?? fail(USAGE);
  else if (a.startsWith("--")) fail(USAGE);
  else rest.push(a);
}
if (rest.length > 1) fail(USAGE);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isFolder = (at: string) => existsSync(at) && statSync(at).isDirectory();
/** The map file a command is about: the one in the folder named (or in this folder), or the file named. */
const mapAt = isFolder(resolve(rest[0] ?? ".")) ? join(resolve(rest[0] ?? "."), MAP_FILE) : resolve(rest[0]);
const top = dirname(mapAt);
const OWNER = "The owner of the code gives the answers: the client for the client's code, the developer for the developer's own.";

/** The map as read, or the command ends: a file that is not there, or is not JSON, is said in plain words. */
function readMap(): unknown {
  if (!existsSync(mapAt)) fail(`${mapAt} is not there. Start one with: ${typedCommand(self, ["new", typed(top)])}`);
  try {
    const text = readFileSync(mapAt, "utf8"), map: unknown = JSON.parse(text), twice = writtenTwice(text);
    if (twice === null) return map;
    console.error(`${mapAt} cannot be read: ${twice}. A person may read the first one, a program reads the last. Take one out.`);
    console.error("A map that cannot be read closes every folder: the hook refuses every call until it is mended.");
    process.exit(1);
  } catch (e) {
    console.error(`${mapAt} is not valid JSON (${(e as Error).message}).`);
    console.error("A map that cannot be read closes every folder: the hook refuses every call until it is mended.");
    process.exit(1);
  }
}

if (command === "new") {
  for (const key of Object.keys(valued)) if (key !== "--rest" && key !== "--contact") fail(USAGE);
  const choice = valued["--rest"] ?? "ask";
  if (!["no", "ask", "read", "change"].includes(choice)) fail(`--rest is one of no, ask, read, change. It was "${choice}".\n${USAGE}`);
  if (!isFolder(top)) fail(`${top} is not a folder. Name the project's folder.`);
  if (basename(mapAt) !== MAP_FILE) fail(`A map is the file ${MAP_FILE} at the top of a project. Name the project's folder.`);
  if (existsSync(mapAt)) fail(`${mapAt} is already there. It was left untouched.`);
  const contact = valued["--contact"] ?? "The owner of the code";
  if (contact.includes("@")) fail("--contact is a role, not a name or an address.");
  const answer = choice === "no" ? { ai: "no" } : choice === "ask" ? { ai: "ask", contact } : { ai: "only", may: choice };
  const map = {
    gatecheck_map: 1,
    _how: `Add a folder to "folders" as { "path": "name/", "ai": "no" } for "${ANSWER_WORDS.no}", { "path": "name/", "ai": "ask", "contact": "who to ask, as a role" } for "${ANSWER_WORDS.ask}", or { "path": "name/", "ai": "only", "may": "read" } (or "change") for "${ANSWER_WORDS.only}". "rest" is the answer for everything the list does not name. Then run: node scripts/map.ts check`,
    folders: [],
    rest: answer,
  };
  const bad = mapProblem(map);
  if (bad !== null) fail(`The map could not be made: ${bad}.`);
  writeFileSync(mapAt, JSON.stringify(map, null, 2) + "\n", { flag: "wx" });
  say(`Written: ${mapAt}`);
  say(mapDirection(map as unknown as ProjectMap, new Date()).sentence);
  say(choice === "no" || choice === "ask" ? 'This map starts "stopped unless allowed": each folder you add with "only" opens one.' : 'This map starts "allowed unless stopped": each folder you add with "no" or "ask" closes one.');
  say(OWNER);
  say(`A map stops nothing by itself. To put the hook in front of the agent: ${typedCommand(join(dirname(self), "setup.ts"), [typed(top)])}`);
  say(`Fingerprint: ${mapFingerprint(map)}`);
  process.exit(0);
}

if (command === "fingerprint") {
  if (Object.keys(valued).length) fail(USAGE);
  const map = readMap();
  if (!isObject(map)) fail(`${mapAt} does not hold a JSON object.`);
  say(mapFingerprint(map as object));
  const bad = mapProblem(map);
  say(`The fingerprint of ${mapAt}: the SHA-256 of the whole map in one fixed spelling (keys sorted, no white space). Approvals and notes are part of it, so it changes when anything in the map changes.`);
  say("Two sides with the same fingerprint hold the same map. It does not show that an agent was held to it.");
  if (bad !== null) say(`THIS MAP DOES NOT READ (${bad}). The hook refuses every call until it is mended.`);
  process.exit(bad === null ? 0 : 1);
}

if (command === "approve") {
  for (const key of Object.keys(valued)) if (!["--folder", "--by", "--on", "--until"].includes(key)) fail(USAGE);
  if ((valued["--folder"] === undefined) === !flags.has("--rest") || valued["--by"] === undefined || valued["--on"] === undefined) fail(USAGE);
  const map = readMap();
  const before = mapProblem(map);
  if (before !== null) fail(`${mapAt} does not read (${before}). Mend it first: ${typedCommand(self, ["check", typed(top)])}`);
  const m = map as ProjectMap;
  const fold = (p: string) => p.normalize("NFC").toLowerCase().replace(/\/$/, "");
  const target = flags.has("--rest") ? m.rest : m.folders.find((f) => fold(f.path) === fold(valued["--folder"]));
  const name = flags.has("--rest") ? "the rest" : `"${valued["--folder"]}"`;
  if (target === undefined) fail(`${name} is not on the map's list. Add it first, with "ai": "ask". The list holds: ${m.folders.map((f) => `"${f.path}"`).join(", ") || "nothing"}.`);
  if (target!.ai !== "ask") fail(`The answer for ${name} is "${ANSWER_WORDS[target!.ai]}", and only "${ANSWER_WORDS.ask}" takes an approval. Change the answer in the map first, with the owner of the code.`);
  const was = mapFingerprint(m);
  (target as unknown as Record<string, unknown>).approval = { by: valued["--by"], on: valued["--on"], ...(valued["--until"] !== undefined ? { until: valued["--until"] } : {}) };
  const after = mapProblem(m);
  if (after !== null) fail(`The approval cannot be written: ${after}. The map was left untouched.`);
  writeFileSync(mapAt, JSON.stringify(m, null, 2) + "\n");
  const now = partState(m, flags.has("--rest") ? "" : (target as unknown as { path: string }).path, new Date());
  say(`Written into ${mapAt}: an approval for ${name}, by ${valued["--by"]}, on ${valued["--on"]}${valued["--until"] !== undefined ? `, until ${valued["--until"]}` : ", with no end"}.`);
  say(`Today that part is: ${PART_WORDS[now]}.`);
  say("This command wrote down an approval. It does not know whether it was given: the owner of the code gives it, and you keep their word for it.");
  say(`Fingerprint before: ${was}`);
  say(`Fingerprint now:    ${mapFingerprint(m)}`);
  say(`The settings follow the map as it was when they were written. To bring them in step: ${typedCommand(join(dirname(self), "setup.ts"), [typed(top)])}`);
  process.exit(0);
}

if (command !== "check" || Object.keys(valued).length) fail(USAGE);
const map = readMap();
const bad = mapProblem(map);
if (bad !== null) {
  say(`${mapAt} does not read: ${bad}.`);
  say("A map that does not read closes every folder: the hook refuses every call, and stops every prompt, until it is mended.");
  process.exit(1);
}
const m = map as ProjectMap, at = new Date();
const direction = mapDirection(m, at);
say(`${mapAt}: the map reads.`);
if (basename(mapAt) !== MAP_FILE) say(`NOTE: the hook reads only a map named ${MAP_FILE}. Under this name it is not loaded.`);
say(direction.sentence);
say(m.agreed ? `Agreed by ${m.agreed.by}, on ${m.agreed.on}.` : "Nobody has agreed to this map yet (it holds no \"agreed\"). " + OWNER);
say(`The rest (everything the list does not name): "${ANSWER_WORDS[m.rest.ai]}" Today: ${PART_WORDS[direction.rest]}.`);
for (const [i, f] of m.folders.entries()) {
  // A map that reads holds an approval of this shape or none (src/map.ts, `mapProblem`).
  const state = partState(m, f.path, at), given = f.approval as { by: string; on: string; until?: string } | undefined;
  say(`  ${i + 1}. "${f.path}": "${ANSWER_WORDS[f.ai]}" Today: ${PART_WORDS[state]}.${given ? ` Approved by ${given.by}, on ${given.on}${given.until ? `, until ${given.until}` : ""}.` : ""}${f.contact ? ` Who to ask: ${f.contact}.` : ""}`);
  if (!existsSync(join(top, f.path))) say(`     NOTE: nothing stands at this path today. Check the spelling; the map does not tell capital letters apart, the disk may.`);
}
if (m.secrets?.length) say(`Secret files (${m.secrets.length} name${m.secrets.length === 1 ? "" : "s"}), closed by name wherever they stand, whatever the folder's answer: ${m.secrets.join(", ")}. A name that is not on this list is not closed by it.`);
else say('Secret files: the map holds no "secrets", so no file is closed by its name.');
say(`Never changed by an agent, whatever the map says: ${ALWAYS_KEPT.join(", ")}.`);

// From the disk: what falls under the rest, and the links that cross.
const closed = (s: PartState) => s === "stopped" || s === "waits" || s === "ended";
const named = (name: string) => m.folders.some((f) => `${f.path.replace(/\/$/, "")}/`.toLowerCase().startsWith(`${name}/`.toLowerCase()));
let here: string[] = [];
try {
  here = readdirSync(top, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== ".git" && !ALWAYS_KEPT.some((k) => k.replace(/\/$/, "") === e.name)).map((e) => e.name).sort();
} catch {
  say(`The folder ${top} could not be listed, so what falls under the rest is not shown.`);
}
const underRest = here.filter((name) => !named(name));
say(underRest.length ? `Folders at the top of the project that the map does not name (${underRest.length}). The rest's answer holds for them, today ${PART_WORDS[direction.rest]}:` : "Every folder at the top of the project is named by the map, or holds a folder that is.");
for (const name of underRest.slice(0, 200)) say(`  ${name}/`);
if (underRest.length > 200) say(`  and ${underRest.length - 200} more.`);

const MAX_WALK = 50000;
let walked = 0, cut = false;
const crossing: string[] = [], outside: string[] = [];
const walk = (folder: string): void => {
  let list;
  try {
    list = readdirSync(join(top, folder), { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of list) {
    if (walked++ >= MAX_WALK) return void (cut = true);
    const path = folder === "" ? e.name : `${folder}/${e.name}`;
    if (e.isSymbolicLink()) {
      const from = partState(m, path, at), target = realOf(join(top, path)), realTop = realOf(top);
      if (target === null || realTop === null) outside.push(`${path} (it cannot be followed)`);
      else if (target !== realTop && !target.startsWith(realTop + sep)) outside.push(path);
      else {
        const to = partState(m, relative(realTop, target).split(sep).join("/"), at);
        if (!closed(from) && closed(to)) crossing.push(`${path} stands in a part that is ${PART_WORDS[from]}, and leads into a part that is ${PART_WORDS[to]}`);
        else if (from === "change" && to === "read") crossing.push(`${path} stands in a part that is ${PART_WORDS[from]}, and leads into a part that is ${PART_WORDS[to]}`);
      }
    } else if (e.isDirectory() && !(folder === "" && e.name === ".git")) {
      let isLink = false;
      try {
        isLink = lstatSync(join(top, path)).isSymbolicLink();
      } catch {
        isLink = true;
      }
      if (!isLink) walk(path);
    }
  }
};
walk("");
say(crossing.length ? `Links that lead from an open part into a closed one (${crossing.length}). The hook follows a link before it decides, so a call through one of these is refused:` : "No link leads from an open part of the project into a closed one.");
for (const line of crossing.slice(0, 50)) say(`  ${line}`);
if (crossing.length > 50) say(`  and ${crossing.length - 50} more.`);
if (outside.length) {
  say(`Links that lead out of the project (${outside.length}). The map covers one project: a read through one of these is let through, a change is refused:`);
  for (const line of outside.slice(0, 50)) say(`  ${line}`);
  if (outside.length > 50) say(`  and ${outside.length - 50} more.`);
}
if (cut) say(`The project holds more than ${MAX_WALK} names: the walk for links stopped there, and a link past that point is not listed.`);
say("Not walked: .git. Not shown: what an agent did. This reads the map and the disk as they are now.");
process.exit(0);
