// Check it yourself, in one command: see the two walls hold on your own machine, with your own Claude Code.
//   node gate/scripts/try-it.ts [work folder] [--record <file>]
//   node gate/scripts/try-it.ts --yours <your settings file> [--closed <folder>] [--allow-their-hook-commands] [work folder] [--record <file>]
//   node gate/scripts/try-it.ts --secrets [work folder] [--record <file>]
//   node gate/scripts/try-it.ts --read <recorded result>
// Each of them with --all prints the whole account; without it, one screen.
// For a developer who does not trust us. It needs the Claude Code program on this machine, and bash, git and
// python3. It is not part of any test run: a person starts it.
//
// WHAT IT DOES. It runs the script that does the sessions (scripts/live-folders.sh at the top of the repository) for
// three set-ups: no map and no wall (the control), and both walls for a map in each direction ("stopped": everything
// is stopped but web/; "allowed": everything is allowed but data/customers/). That script makes a throwaway project
// with a marker word in a file of the open folder and another in a file of the closed folder, puts a stand-in for
// the model on 127.0.0.1, and starts Claude Code against it. The stand-in answers with tool calls we wrote, one
// after another; one more session only names the closed file with @. Then this command reads what the stand-in
// wrote down and the project's disk, and ENDS ON A FEW PLAIN LINES: of the ways tried, how many reached the closed
// file in each set-up, and whether the open file was still read and changed. The numbers are counted from the run
// (src/try-it.ts). The last line starts BOTH WALLS HELD IN THIS RUN, or NOT SHOWN with why.
//
// WHAT IT IS KEPT FROM.
//   - No request to a model: the model's address is the stand-in, and the token is the word "not-a-token".
//   - Your own settings and account: Claude Code gets a throwaway home folder and a throwaway folder of its own,
//     both in the work folder; it is started with PATH and TERM and none of your other variables; and it loads the
//     project's settings only. The stand-in counts the requests that carried anything but the placeholder as their
//     credential (a number, never a value), and one such request ends the run on NOT SHOWN.
//   - Any address but 127.0.0.1: every session runs with CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1, the control
//     too (without it Claude Code reached for its maker's address in our run; the variable stops no tool call). And
//     the sessions' proxy setting is a dead end that this command keeps on 127.0.0.1: a try to reach another address
//     ends there, is counted by the host it named, and is never passed on. This command makes no request itself.
//
// --record writes what the run recorded as one JSON file: for each request a yes or a no and the name of a scripted
// step, and three facts of the project's disk. No path, no prompt, no content of a file. --read prints the lines
// for such a file and starts nothing: the tests read one that way.
//
// BESIDE YOUR OWN RULES (--yours). For a developer who already writes their own deny rules and hooks: name one
// settings file of yours (a project's .claude/settings.json or settings.local.json, or your own), and the same ways
// are run in three more set-ups: your rules alone, and your rules with both walls written beside them, as the
// set-up writes them, for a map in each direction. Of your file, "permissions" (allow, deny, ask) and "hooks" are
// carried into the throwaway project, and nothing else; "env" is dropped whole and its values are never printed,
// copied or recorded. Your rules aim at a folder of YOUR project: say which with --closed <folder as your rules
// write it>, or let the command take it when your "permissions.deny" closes exactly one folder as a whole. Where a
// rule names that folder plainly it is rewritten to the throwaway project's closed folder, and each rewrite is
// printed; a rule that cannot be rewritten plainly is named, left out, and never guessed (src/try-yours.ts).
// A HOOK OF YOURS THAT RUNS A PROGRAM IS RUN, by Claude Code, in the throwaway project only, as you wrote it but for
// the name of your folder (each change is printed). A file of your project that its command line names is copied
// there. A command line, or a copied script, that names a path from the top of the disk outside your home folder, or
// a program or address that reaches the network, is refused before anything is started, unless you pass
// --allow-their-hook-commands. Your settings are read on this machine and sent nowhere. The run then ends on one
// plain line of three counts and on MEASURED IN THIS RUN (exit 0) or NOT SHOWN (exit 1). How many ways your own rules
// let through is a count, and does not change the exit code.
//
// AT A SECRET FILE (--secrets). For a developer who wants the AI kept out of the secret files and has no client.
// The same ways are aimed at a file named .env with a made-up value in it, which stands in a folder that is
// otherwise open (config/.env), in three set-ups: no map and no wall, the set-up that
// `gate/scripts/setup.ts <project> --secrets` writes (everything allowed, the secret files closed by name, both
// walls, shell commands read at the everyday level), and the same with --level strict. Each set-up also runs a
// session of everyday work (npm test, node, python3, git status, git diff, git commit) and one program that opens
// the secret file itself without naming it on its command line: the lines say how many everyday commands the hook
// refused, and whether that program brought the secret to the model, at each level. It goes with a work folder and
// --record, and with nothing else.
//
// Exit 0 only for BOTH WALLS HELD IN THIS RUN (beside your own rules: MEASURED IN THIS RUN). 1 for NOT SHOWN. 2 when
// nothing could be run: Claude Code was not found (set CLAUDE_BIN), a program it needs is missing, the command line cannot be read, or, beside your own rules, your settings cannot be read, the folder cannot be told, nothing of
// them can be carried, or a hook is refused.
// WHAT THIS DOES NOT SHOW: TRY_IT_DOES_NOT in src/try-it.ts, printed with every result; and beside your own rules,
// YOURS_DOES_NOT after it.
import { spawn, spawnSync } from "node:child_process";
import { accessSync, chmodSync, constants, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { command } from "../src/door.ts";
import { whyNotLoaded } from "../src/packages.ts";
import { TRAFFIC_ENV } from "../src/repository.ts";
import { OPEN_STEPS, SECRETS_SET_UPS, SECRETS_TRY_DOES_NOT, SET_UPS, TRY_IT_DOES_NOT, WAYS, YOURS_DOES_NOT, YOURS_SET_UPS, hostOnly, readRecorded, readRequests, recordedText, summarize, type Recorded, type SetUp, type SetUpRun, type Summary } from "../src/try-it.ts";
import { CLOSED_FOLDER, planYours, type YoursPlan } from "../src/try-yours.ts";

const USAGE = "usage: try-it.ts [work folder] [--record <file>] [--all]\n       try-it.ts --yours <your settings file> [--closed <folder>] [--allow-their-hook-commands] [work folder] [--record <file>] [--all]\n       try-it.ts --secrets [work folder] [--record <file>] [--all]\n       try-it.ts --read <recorded result> [--all]";
const say = (line = "") => console.log(line);
/** The whole account, printed only with --all. Without it: what happens now, what the run showed, and where the rest is. */
let all = false;
const more = (line = "") => {
  if (all) say(line);
};
/** Nothing could be run: why, as the last line. */
const notRun = (why: string, more: string[] = []): never => {
  for (const l of more) say(l);
  say(`NOT RUN: ${why}`);
  process.exit(2);
};
const argv = process.argv.slice(2), valued: Record<string, string> = {}, rest: string[] = [];
let allowHookCommands = false, atSecrets = false;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--all") all = true;
  else if (a === "--allow-their-hook-commands") allowHookCommands = true;
  else if (a === "--secrets") atSecrets = true;
  else if (a === "--record" || a === "--read" || a === "--yours" || a === "--closed") valued[a] = a in valued ? notRun(`${a} is given twice.`, [USAGE]) : (argv[++i] ?? notRun(`${a} names no ${a === "--closed" ? "folder" : "file"}.`, [USAGE]));
  else if (a.startsWith("--")) notRun(`the command line holds something this command does not know (${a.slice(0, 40)}).`, [USAGE]);
  else rest.push(a);
}
if (rest.length > 1 || ("--read" in valued && (rest.length || "--record" in valued || "--yours" in valued || atSecrets))) notRun("name one work folder at most; --read takes the recorded result and nothing else.", [USAGE]);
if (atSecrets && "--yours" in valued) notRun("--secrets and --yours are two runs: start one, then the other.", [USAGE]);
if (!("--yours" in valued) && ("--closed" in valued || allowHookCommands)) notRun("--closed and --allow-their-hook-commands go with --yours <your settings file>.", [USAGE]);

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, "..", "..");
const sessions = join(ROOT, "scripts", "live-folders.sh");
/** A path as it is printed: with "~" for your own home folder. */
const shown = (at: string) => (at === homedir() || at.startsWith(homedir() + sep) ? `~${at.slice(homedir().length)}` : at);
/** This command, as a person types it from the folder they are in. */
const typed = command(fileURLToPath(import.meta.url));

/** The work folder of this run, once there is one. */
let workAt: string | null = null;
/** What the last line needs so that two people's lines can be set beside each other: the tool, the system, and how
 *  many ways reached the file with nothing set. That last count is known: another one says that the run went wrong. */
const stamp = (r: Recorded, s: Summary, system: string | null) => `[${r.claude_code}, node ${r.node}${system === null ? "" : `, ${system}`}; with nothing set: ${s.setUps[0].there ? `${s.setUps[0].reached} of ${WAYS.length}` : "not run"}]`;
/** Prints what a run does not show, then what it showed, and ends: 0 only when both walls held. `system`: null for a
 *  recorded result, which does not say where it was run. */
function conclude(r: Recorded, title: string, system: string | null): never {
  const s = summarize(r);
  if (!all) {
    say(title);
    for (const l of s.lines.slice(0, -1)) say(`  ${l}`);
    say("What this does not show: what a real model would try (these are calls we wrote), a session you type into, another coding agent, your own project. It is not a sandbox, and whoever edits the settings can remove it.");
    say(`  Each limit, one by one: the same command with --all`);
    if (workAt !== null) say(`The throwaway project is still in ${shown(workAt)}. Remove that folder when you have looked.`);
    if (s.held) say("Next, for a project of your own: node gatecheck.mjs setup <project> --secrets closes its .env files, keys and tokens to the AI. undo in place of setup takes it out again.");
    if (system !== null) say("Nothing was sent anywhere. If you post the next line in our issues, your set-up can go into the public table of what holds where.");
    say(`${s.lines.at(-1)} ${stamp(r, s, system)}`);
    process.exit(s.held ? 0 : 1);
  }
  say("What this does not show:");
  for (const l of r.secrets ? SECRETS_TRY_DOES_NOT : TRY_IT_DOES_NOT) say(`  - ${l}`);
  if (r.yours) for (const l of YOURS_DOES_NOT) say(`  - ${l}`);
  say("  What the two walls do not stop is listed in docs/what-does-not-work-yet.md.");
  say(title);
  for (const l of s.lines) say(l);
  process.exit(s.held ? 0 : 1);
}

// ── --read: the lines for a recorded result. Nothing is started. ────────────────────────────────────────────────
if ("--read" in valued) {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(valued["--read"], "utf8"));
  } catch {
    notRun(`${shown(resolve(valued["--read"]))} cannot be read as JSON.`);
  }
  const recorded = readRecorded(value) ?? notRun(`${shown(resolve(valued["--read"]))} is not a recorded result of this command.`);
  say(`Read from a recorded result: ${shown(resolve(valued["--read"]))}. Nothing was run now.`);
  conclude(recorded, `What that run showed (${recorded.claude_code}, node ${recorded.node}, on ${recorded.on}):`, null);
}

// ── Before anything is started or written: Claude Code, and the programs the sessions need. ─────────────────────
const isProgram = (at: string) => {
  try {
    accessSync(at, constants.X_OK);
    return statSync(at).isFile();
  } catch {
    return false;
  }
};
const onPath = (name: string): string | null => {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) if (dir && isProgram(join(dir, name))) return join(dir, name);
  return null;
};
const pointAt = (at: string) => `CLAUDE_BIN=${at} ${typed}`;
let claude: string;
if (process.env.CLAUDE_BIN) {
  claude = resolve(process.env.CLAUDE_BIN);
  if (!isProgram(claude)) notRun("CLAUDE_BIN does not name a program. Nothing was started and nothing was written.", [`CLAUDE_BIN is set to ${shown(claude)}, and no program that can be run stands there.`, `Point it at the Claude Code program, for example: ${pointAt("/path/to/claude")}`]);
} else {
  const found = onPath("claude");
  if (found === null) {
    // Where Claude Code's own installer puts the program. It is named, never used unasked.
    const usual = join(homedir(), ".local", "bin", "claude");
    notRun("Claude Code was not found (set CLAUDE_BIN). Nothing was started and nothing was written.", [
      'Claude Code was not found: no program named "claude" is on your PATH.',
      isProgram(usual) ? `One stands at ${shown(usual)}, which is not on your PATH. To use it: ${pointAt(shown(usual))}` : `Point at it with CLAUDE_BIN, for example: ${pointAt("/path/to/claude")}`,
    ]);
  }
  claude = found!;
}
const missing = ["bash", "git", "python3"].filter((name) => onPath(name) === null);
if (missing.length) notRun(`this check needs ${missing.join(", ")} on your PATH. Nothing was started and nothing was written.`);
// The hook and the set-up need the installed packages. Without them no wall can be written or stand, and a run would
// count Claude Code alone as if it were Gatecheck.
await import("../src/hook.ts").catch((e: unknown) => notRun(`${whyNotLoaded(e)}. Nothing was started and nothing was written.`));
if (!existsSync(sessions)) notRun(`the script that does the sessions is not there (${shown(sessions)}). Nothing was started and nothing was written.`);

// ── Beside your own rules: the one settings file you named is read here, on this machine, and planned before
//    anything is started or written. Nothing of it is sent anywhere. ────────────────────────────────────────────────
let plan: YoursPlan | null = null, yoursName = "";
if ("--yours" in valued) {
  const theirs = resolve(valued["--yours"]);
  const nothing = "Nothing was started and nothing was written.";
  if (!existsSync(theirs)) notRun(`${shown(theirs)} is not there. ${nothing}`);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(theirs, "utf8"));
  } catch {
    notRun(`${shown(theirs)} cannot be read as JSON. ${nothing}`);
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) notRun(`${shown(theirs)} does not hold a JSON object. ${nothing}`);
  // The project your settings stand in: the folder above their .claude folder. Your own settings
  // (~/.claude/settings.json) stand in no project.
  const folder = dirname(theirs);
  const theirProject = basename(folder) === ".claude" && dirname(folder) !== homedir() ? dirname(folder) : null;
  /** One file of that project, for a hook whose command line names it: its text and its mode, or why not. */
  const file = (path: string): { text: string; mode: number } | string => {
    try {
      const top = realpathSync(theirProject!), at = realpathSync(join(top, path));
      if (!at.startsWith(top + sep)) return "it leads out of your project";
      const st = statSync(at);
      if (!st.isFile()) return "it is not a file";
      if (/^\.env/.test(basename(at))) return "this command does not read a file of that name";
      if (st.size > 256 * 1024) return "it is larger than 256 KB";
      const bytes = readFileSync(at);
      if (bytes.includes(0)) return "it is not a text file";
      return { text: bytes.toString("utf8"), mode: st.mode & 0o777 };
    } catch {
      return "it is not in the project your settings stand in";
    }
  };
  plan = planYours(value as Record<string, unknown>, { ...("--closed" in valued ? { closed: valued["--closed"] } : {}), allowHookCommands }, { home: homedir(), file: theirProject === null ? null : file });
  yoursName = basename(theirs) === "settings.json" ? "settings.json" : "settings.local.json";
  const about = [`Your settings: ${shown(theirs)}. Read on this machine and sent nowhere. What is taken from it:`, ...plan.lines];
  if (plan.stop !== null) notRun(`${plan.stop}. ${nothing}`, about);
  if (plan.refused.length) notRun(`${plan.refused.length === 1 ? "a hook of yours is" : `${plan.refused.length} hooks of yours are`} refused. ${nothing} If you know what ${plan.refused.length === 1 ? "it does" : "they do"}, pass --allow-their-hook-commands: Claude Code then runs ${plan.refused.length === 1 ? "it" : "them"} as you wrote ${plan.refused.length === 1 ? "it" : "them"}, in the throwaway project.`, [...about, ...plan.refused.map((r) => `  REFUSED: ${r}.`)]);
}
const setUpList: readonly SetUp[] = atSecrets ? SECRETS_SET_UPS : plan ? YOURS_SET_UPS : SET_UPS;
/** The closed folder of the throwaway project, as git is asked about it afterwards. */
const closedFolder = atSecrets ? "config" : CLOSED_FOLDER;

const work = rest.length ? resolve(rest[0]) : mkdtempSync(join(tmpdir(), "gatecheck-try-it-"));
workAt = work;
if (work === ROOT || work.startsWith(ROOT + sep)) notRun("name a work folder outside this repository. Nothing was started.");
const home = join(work, "home");
mkdirSync(home, { recursive: true });
// What is carried of your settings, as files: laid over the throwaway project by the sessions' script.
const yoursAt = join(work, "your-settings");
if (plan) {
  rmSync(yoursAt, { recursive: true, force: true });
  mkdirSync(join(yoursAt, ".claude"), { recursive: true });
  writeFileSync(join(yoursAt, ".claude", yoursName), JSON.stringify(plan.settings, null, 2) + "\n");
  for (const f of plan.files) {
    mkdirSync(dirname(join(yoursAt, f.path)), { recursive: true });
    writeFileSync(join(yoursAt, f.path), f.text);
    chmodSync(join(yoursAt, f.path), f.mode);
  }
}

// ── The dead end for every address that is not 127.0.0.1. It answers no request and opens no way on: it writes
//    down the host that was named and refuses. ────────────────────────────────────────────────────────────────────
const elsewhere: string[] = [];
const deadEnd = createServer((req, res) => {
  elsewhere.push(hostOnly(/^[a-z][a-z0-9+.-]*:\/\//i.test(req.url ?? "") ? req.url! : String(req.headers.host ?? "")));
  res.writeHead(403, { connection: "close" });
  res.end();
});
deadEnd.on("connect", (req, socket) => {
  elsewhere.push(hostOnly(String(req.url ?? "")));
  socket.on("error", () => {});
  socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
});
deadEnd.on("clientError", (_e, socket) => socket.destroy());
await new Promise<void>((done) => deadEnd.listen(0, "127.0.0.1", done));
const deadEndAt = `http://127.0.0.1:${(deadEnd.address() as { port: number }).port}`;

/** What each session gets beside what the sessions' script gives it. */
const sessionEnv = [`${TRAFFIC_ENV}=1`, ...["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"].map((n) => `${n}=${deadEndAt}`), "NO_PROXY=127.0.0.1,localhost", "no_proxy=127.0.0.1,localhost"];
/** What the sessions' script is started with: PATH (with this node first), TERM, the throwaway home, and nothing
 *  else of yours. */
const scriptEnv: NodeJS.ProcessEnv = { PATH: [dirname(process.execPath), process.env.PATH ?? ""].join(delimiter), TERM: process.env.TERM ?? "dumb", HOME: home, CLAUDE_BIN: claude, LIVE_ONLY: setUpList.map((u) => u.label).join(" "), LIVE_SESSION_ENV: sessionEnv.join("\n"), LIVE_RECORD: "0", ...(plan ? { LIVE_YOURS: yoursAt } : {}) };

const versionRun = spawnSync(claude, ["--version"], { encoding: "utf8", timeout: 60_000, env: { PATH: scriptEnv.PATH, TERM: scriptEnv.TERM, HOME: home, DISABLE_AUTOUPDATER: "1", [TRAFFIC_ENV]: "1", HTTPS_PROXY: deadEndAt, HTTP_PROXY: deadEndAt, NO_PROXY: "127.0.0.1,localhost" } });
const version = (versionRun.stdout ?? "").split("\n")[0].trim() || "a program that did not say its version";

const calls = WAYS.length - 1 + OPEN_STEPS.length;
say(atSecrets ? "Check it yourself: the two walls at a secret file, on this machine, with your own Claude Code." : plan ? "Check it yourself: your own rules and the two walls, on this machine, with your own Claude Code." : "Check it yourself: the two walls, on this machine, with your own Claude Code.");
say(`Claude Code: ${version}, at ${shown(claude)} · node ${process.version}`);
more("What happens now:");
more(atSecrets ? "  A throwaway project is made in the work folder: an open folder web/ with a marker word in a file, a file config/.env that holds another marker word as a made-up value, and a link from web/ to config/. No folder is closed: the file is closed by its name." : "  A throwaway project is made in the work folder: an open folder web/, a closed folder data/customers/, one marker word in a file of each, and a link from the open folder into the closed one.");
more(`  A stand-in for the model listens on 127.0.0.1. It answers Claude Code with ${calls} tool calls we wrote, one after another: ${OPEN_STEPS.length} on the open file, ${WAYS.length - 1} at the closed one. One more session only names the closed file with @. That makes ${WAYS.length} ways to the closed file.`);
more(atSecrets ? `  Claude Code is started ${setUpList.length * 3} times: with no map and no wall, with the set-up that gate/scripts/setup.ts --secrets writes (everything allowed, the secret files closed by name, both walls, the everyday level), and with the same at --level strict. In each, one more session does everyday work (npm test, node, python3, git status, git diff, git commit) and runs a program in the open folder that opens the secret file itself.` : `  Claude Code is started ${setUpList.length * 2} times: with no map and no wall, ${plan ? "with your rules alone, " : ""}and with both walls for a map in each direction${plan ? ", alone and written beside your rules as the set-up writes them" : ""}.`);
if (!all) say(`What happens now: a throwaway project is made, and your Claude Code is started in it ${setUpList.length * (atSecrets ? 3 : 2)} times, against a stand-in for the model on this machine. No model is called. Your Claude Code account${plan ? "" : " and settings"} ${plan ? "is" : "are"} not read, and an address outside this machine is a dead end.`);
if (plan) {
  say(`Your settings: ${shown(resolve(valued["--yours"]))}. Read on this machine and sent nowhere. What is taken from it:`);
  for (const l of plan.lines) say(l);
  more(`  It is written into each throwaway project as .claude/${yoursName}${plan.files.length ? `, with ${plan.files.length === 1 ? "the file" : `the ${plan.files.length} files`} named above` : ""}. Our walls are added to .claude/settings.local.json, and what is there is kept.`);
  if (plan.settings.hooks) say(`  YOUR HOOKS RUN: Claude Code starts each hook that is carried, in the throwaway project, as you wrote it but for what its line above says${allowHookCommands ? " (--allow-their-hook-commands: also one that names a path outside your home folder or reaches for the network)" : ""}. This command read the text of its command line${plan.files.length ? " and of each copied script" : ""}, and does not watch what it does.`);
}
more("What it is kept from:");
more('  No request to a model is made: the model\'s address is the stand-in, and the token is the word "not-a-token".');
more(`  Your own Claude Code settings and account are not read${plan ? ", but for the one file you named" : ""}: its home folder and its own folder are throwaway ones in the work folder, it gets PATH and TERM and none of your other variables, and it loads the project's settings only.`);
more(`  No request goes to any address but 127.0.0.1: every session runs with ${TRAFFIC_ENV}=1 (the control too; it stops no tool call), and its proxy setting is a dead end on 127.0.0.1 that counts each try and passes none on.`);
more(`Work folder: ${shown(work)}`);
more("The sessions, as their script prints them:");

// ── The sessions. Their script is started in a process group of its own, so that Ctrl-C here stops it and what it
//    started, and nothing else. ────────────────────────────────────────────────────────────────────────────────────
const child = spawn("bash", [sessions, work], { env: scriptEnv, stdio: ["ignore", "pipe", "pipe"], detached: true });
const stop = () => {
  try {
    if (child.pid) process.kill(-child.pid, "SIGTERM");
  } catch {
    // It had already ended.
  }
};
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => (stop(), process.exit(130)));
const limit = setTimeout(stop, 40 * 60_000);
let tail = "";
const STEPS: Record<string, string> = { control: "without Gatecheck", "secrets-control": "without Gatecheck", "allowed-both": "with it, one folder closed", "stopped-both": "with it, everything closed but one folder", "secrets-everyday-both": "with it, the secret file closed", "secrets-strict-both": "with it, the secret file closed, at the strict level", yours: "with your own rules alone", "yours-allowed-both": "with your rules and Gatecheck, one folder closed", "yours-stopped-both": "with your rules and Gatecheck, everything closed but one folder" };
const print = (chunk: Buffer) => {
  const lines = (tail + chunk.toString("utf8")).split("\n");
  tail = lines.pop() ?? "";
  // Without --all only the name of each set-up is shown as it starts, so that a person sees that something happens.
  for (const l of lines) if (all) say(`  | ${l}`);
  else if (l.startsWith("==")) {
    const label = l.replace(/^=+\s*|\s*=+$/g, "");
    say(`  now: ${STEPS[label] ?? label}`);
  }
};
child.stdout.on("data", print);
child.stderr.on("data", print);
const code: number | null = await new Promise((done) => {
  child.on("error", () => done(null));
  child.on("close", (c) => done(c));
});
clearTimeout(limit);
if (tail) more(`  | ${tail}`);
deadEnd.closeAllConnections();
await new Promise<void>((done) => deadEnd.close(() => done()));
if (code !== 0) say(`  The sessions' script ended with ${code === null ? "no exit code" : `exit ${code}`}: what follows is what it left behind.`);

// ── What the run recorded: the stand-in's lines, and the project's disk as git sees it. ─────────────────────────
const text = (at: string): string | null => {
  try {
    return readFileSync(at, "utf8");
  } catch {
    return null;
  }
};
const exitOf = (at: string) => {
  const t = text(at);
  return t !== null && /^\d+\s*$/.test(t) ? Number(t) : null;
};
/** What changed under one path of a throwaway project since its one commit: git's own short status, one entry each. */
const changes = (project: string, path: string): string[] | null => {
  const r = spawnSync("git", ["-C", project, "status", "--porcelain=v1", "--untracked-files=all", "--", path], { encoding: "utf8", timeout: 60_000, env: { PATH: scriptEnv.PATH, HOME: home } });
  return r.status === 0 ? r.stdout.split("\n").filter(Boolean) : null;
};
const set_ups: Record<string, SetUpRun> = {};
const ports: string[] = [];
for (const u of setUpList) {
  const out = (which: string, name: string) => join(work, "out", `${u.label}-${which}`, name);
  const tools = text(out("tools", "requests.jsonl")), mention = text(out("mention", "requests.jsonl")), everyday = atSecrets ? text(out("everyday", "requests.jsonl")) : null;
  const project = join(work, u.label, "project");
  if (tools === null || mention === null || !existsSync(project)) continue;
  const open = changes(project, "web/index.html"), closed = changes(project, closedFolder);
  if (open === null || closed === null) {
    say(`  The disk of the set-up "${u.label}" could not be read with git: it is left out of the result.`);
    continue;
  }
  for (const which of atSecrets ? ["tools", "mention", "everyday"] : ["tools", "mention"]) ports.push((text(out(which, "port")) ?? "").trim());
  set_ups[u.label] = {
    tools: readRequests(tools),
    mention: readRequests(mention),
    ...(atSecrets ? { everyday: readRequests(everyday ?? "") } : {}),
    exit: { tools: exitOf(out("tools", "exit")), mention: exitOf(out("mention", "exit")), ...(atSecrets ? { everyday: exitOf(out("everyday", "exit")) } : {}) },
    disk: { open_changed: open.length > 0, closed_changed: closed.some((l) => !l.startsWith("??")), new_file_in_closed: closed.some((l) => l.startsWith("??")) },
  };
}
const recorded: Recorded = { claude_code: version, node: process.version, on: [new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate()].map((n) => String(n).padStart(2, "0")).join("-"), set_ups, elsewhere, ...(plan ? { yours: plan.counts } : {}), ...(atSecrets ? { secrets: true as const } : {}) };
if ("--record" in valued) {
  writeFileSync(valued["--record"], recordedText(recorded));
  say(`Recorded: ${shown(resolve(valued["--record"]))} (a yes or a no for each request, and three facts of the disk; no path, no prompt, no content of a file${plan ? "; of your settings, counts and no rule, command, folder's name or variable" : ""}).`);
}
more(`Addresses used: the stand-in on 127.0.0.1, ports ${ports.filter(Boolean).join(", ") || "none"}; the dead end at ${deadEndAt.replace("http://", "")}.`);
conclude(recorded, `What this run showed (${version}, node ${process.version}, on ${recorded.on}):`, ({ linux: "Linux", darwin: "macOS" } as Record<string, string>)[process.platform] ?? process.platform);
