// What /gatecheck runs, in a session of Claude Code: ONE of the set-up command's own runs, and nothing else.
//   node run.mjs <project folder> [secrets | programs | check | undo]
// The skill beside this file (SKILL.md) starts it when a person types /gatecheck. It writes no settings itself and
// knows no second way to write them: it starts gate/scripts/setup.ts, the same command a person runs in a terminal,
// with one fixed set of arguments for each word, and prints what that command printed.
//   secrets   setup.ts <project> --secrets    a map that closes the secret files and nothing else, and both walls
//   programs  setup.ts <project> --secrets --programs    the same, and Claude Code's own sandbox switched on beside them
//   check     setup.ts <project> --check      reads, writes nothing, ends on READY or NOT READY
//   undo      setup.ts <project> --undo       takes out what the set-up wrote and nobody changed since
//   (no word) check when the project holds a map (gatecheck-map.json), secrets when it holds none
// Any other word starts nothing. The word is compared with this list: nothing a person types is handed to the
// set-up command. What a person types after /gatecheck is put into this file's own command line by Claude Code, as
// typed; what Claude Code did with a line that held ";", "&&" or "$(...)" is in README.md beside this file.
// IT ALWAYS EXITS 0, and says the set-up command's own exit code in its last line: Claude Code drops a skill whose
// command fails, and NOT READY is an answer a person must see.
// WHERE THE SET-UP COMMAND IS. Two folders up from this file's real place, in scripts/: this file stands in
// gate/skill/gatecheck/ of a copy of the repository, and the skill is installed as a link to that folder. A copy of
// this folder alone, without the repository around it, finds no command and says so.
// It is plain JavaScript, so that a Node too old for the set-up command (which needs 22.18) can say so in words.
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WORDS = { secrets: ["--secrets"], programs: ["--secrets", "--programs"], check: ["--check"], undo: ["--undo"] };
const say = (line = "") => console.log(line);
/** Nothing was started: why, in plain words. Exit 0, so that the words reach the person. */
const nothing = (why) => {
  say(`NOT RUN: ${why} Nothing was started and nothing was written.`);
  process.exit(0);
};

const [projectArg, ...words] = process.argv.slice(2);
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 18)) nothing(`the set-up command needs Node 22.18 or newer, and this is Node ${process.versions.node}.`);
if (!projectArg || !existsSync(projectArg) || !statSync(projectArg).isDirectory()) nothing("the project's folder was not handed over, or is not a folder.");
if (words.length > 1 || (words.length === 1 && !Object.hasOwn(WORDS, words[0]))) nothing("/gatecheck takes one word at most: secrets, programs, check or undo.");

const here = dirname(realpathSync(fileURLToPath(import.meta.url)));
const setup = resolve(here, "..", "..", "scripts", "setup.ts");
if (!existsSync(setup)) nothing(`the set-up command is not where this skill looks for it (${setup}). Install the skill as a link to the folder gate/skill/gatecheck of a copy of the repository.`);

const project = resolve(projectArg);
const word = words[0] ?? (existsSync(join(project, "gatecheck-map.json")) ? "check" : "secrets");
say(`/gatecheck ${word}: node gate/scripts/setup.ts <this project> ${WORDS[word].join(" ")}`);
const run = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", setup, project, ...WORDS[word]], { encoding: "utf8", timeout: 110_000 });
process.stdout.write(run.stdout ?? "");
if (run.stderr) process.stdout.write(run.stderr);
say(run.status === null ? "The set-up command did not finish (it was stopped after 110 seconds, or could not be started)." : `The set-up command ended with exit code ${run.status}.`);
// The sentence is OPEN_SESSION_LINE of gate/src/setup.ts, word for word (a test holds the two together).
if (word !== "check" && run.status === 0) say("Do not count on a session of Claude Code that is already open: start a new one in this folder. In the sessions we tested (Claude Code 2.1.346, print mode, 15 December 2026), a call right after the set-up was not stopped in the open session and one six seconds later was; after an undo, a call right after it was still stopped and one six seconds later was not.");
process.exit(0);
