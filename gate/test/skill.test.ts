// /gatecheck inside Claude Code (skill/gatecheck/): the skill's file, and the one small program it starts.
//
// What is run here: `run.mjs`, the REAL program the skill starts, through a link in a throwaway skills folder, as
// the skill is installed, on throwaway projects with the home folder set to a throwaway one. It starts the REAL
// set-up command. And the skill's own file is read as text.
//
// WHAT THIS DOES NOT SHOW. Claude Code is not started here, so nothing here shows that it loads the skill, that
// typing /gatecheck starts the program, or what it does with what a person types. What was run of that against the
// real program, by hand, on one day, is in skill/gatecheck/README.md.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { MAP_FILE, mapProblem } from "../src/map.ts";
import { SECRET_NAMES } from "../src/secrets.ts";
import { OPEN_SESSION_LINE, SECRETS_SETUP_DOES_NOT, SETUP_DOES_NOT } from "../src/setup.ts";

const GATE = fileURLToPath(new URL("../", import.meta.url));
const SKILL = join(GATE, "skill", "gatecheck");
const skillText = readFileSync(join(SKILL, "SKILL.md"), "utf8");
const runText = readFileSync(join(SKILL, "run.mjs"), "utf8");
const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");

/** A throwaway project and a throwaway home whose skills folder holds the skill as a link, as it is installed. */
function installed(files: [string, string][] = [["src/main.ts", "// main\n"], [".env", "API_TOKEN=made-up\n"]]) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gate-skill-")));
  const top = join(root, "project"), home = join(root, "home");
  mkdirSync(top);
  mkdirSync(join(home, ".claude", "skills"), { recursive: true });
  symlinkSync(SKILL, join(home, ".claude", "skills", "gatecheck"), "dir");
  for (const [path, text] of files) {
    mkdirSync(dirname(join(top, path)), { recursive: true });
    writeFileSync(join(top, path), text);
  }
  const program = join(home, ".claude", "skills", "gatecheck", "run.mjs");
  const run = (args: string[], o: { program?: string } = {}) => {
    const r = spawnSync(process.execPath, [o.program ?? program, ...args], { encoding: "utf8", env: { ...process.env, HOME: home, USERPROFILE: home }, cwd: top, timeout: 150_000 });
    return { status: r.status, out: r.stdout, err: r.stderr, lines: r.stdout.trimEnd().split("\n") };
  };
  return { root, top, home, run };
}
function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (folder: string) => {
    for (const e of readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const at = join(folder, e.name);
      if (e.isDirectory()) (out[`${relative(dir, at)}/`] = "folder"), walk(at);
      else if (e.isSymbolicLink()) out[relative(dir, at)] = "link";
      else out[relative(dir, at)] = sha(readFileSync(at));
    }
  };
  walk(dir);
  return out;
}

test("THE SKILL'S FILE: it is named gatecheck, only a person starts it, it starts ONE command (the program beside it, with the project's folder and what was typed), that one command is all it pre-approves, and it tells the AI to write no map and no setting itself", () => {
  const front = skillText.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(front, "the file starts with its frontmatter");
  const keys = Object.fromEntries(front![1].split("\n").map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()]));
  assert.deepEqual(Object.keys(keys).sort(), ["allowed-tools", "argument-hint", "description", "disable-model-invocation", "name"]);
  assert.equal(keys.name, "gatecheck");
  assert.equal(keys["disable-model-invocation"], "true", "the AI does not start it by itself");
  assert.equal(keys["allowed-tools"], 'Bash(node "${CLAUDE_SKILL_DIR}/run.mjs" *)', "one command is pre-approved, and no tool else");
  assert.match(keys.description, /A person types it\./);
  // One command that runs as the skill loads, and no other.
  const body = skillText.slice(front![0].length);
  const blocks = [...body.matchAll(/^```!\n([\s\S]*?)\n```$/gm)].map((m) => m[1]);
  assert.deepEqual(blocks, ['node "${CLAUDE_SKILL_DIR}/run.mjs" "${CLAUDE_PROJECT_DIR}" $ARGUMENTS']);
  assert.equal(/!`/.test(body), false, "no second command in a line");
  assert.equal(body.split("$ARGUMENTS").length, 3, "what was typed is placed in the command, and shown once to the AI, and nowhere else");
  // What the AI is told: the verdict word for word, a new session, the limits, and no second way to write settings.
  for (const said of ["`READY`", "`NOT READY:`", "`UNDONE`", "`NOT UNDONE:`", "`NOT RUN:`", "Start a new session", "it is not a sandbox", "it reads what the\n   AI asks to do before it runs", "whoever edits the settings can remove it", "a secret file whose name is not on the\n   list is not closed unless the map names it", "Do not run any other command for this.", "Do not write or change `gatecheck-map.json`, `gatecheck-hook-config.json`\nor anything under `.claude/` yourself", "Do not say works, safe or secure"]) assert.equal(body.includes(said), true, said);
});

test("THE PROGRAM WRITES NOTHING ITSELF AND KNOWS NO SECOND WAY TO WRITE SETTINGS: it imports nothing that writes a file, starts one program (the set-up command, two folders up from its real place), and hands it one of four fixed sets of arguments", () => {
  const imports = [...runText.matchAll(/^import \{([^}]+)\} from "([^"]+)";$/gm)].map((m) => [m[2], m[1].split(",").map((n) => n.trim()).sort().join(" ")]);
  assert.deepEqual(imports, [["node:child_process", "spawnSync"], ["node:fs", "existsSync realpathSync statSync"], ["node:path", "dirname join resolve"], ["node:url", "fileURLToPath"]]);
  assert.equal(/writeFile|appendFile|mkdir|rmSync|unlink|rename|copyFile|cpSync|createWriteStream|symlink/.test(runText), false, "it names no call that writes");
  assert.equal(runText.match(/spawnSync\(/g)!.length, 1, "one program is started, once");
  assert.match(runText, /const WORDS = \{ secrets: \["--secrets"\], programs: \["--secrets", "--programs"\], check: \["--check"\], undo: \["--undo"\] \};/);
  assert.match(runText, /spawnSync\(process\.execPath, \["--disable-warning=ExperimentalWarning", setup, project, \.\.\.WORDS\[word\]\], /, "the project's folder and the fixed arguments, and nothing a person typed");
  assert.match(runText, /const setup = resolve\(here, "\.\.", "\.\.", "scripts", "setup\.ts"\);/);
  assert.equal(/shell: true|exec\(|execSync/.test(runText), false, "no shell");
  // The sentence about a session that is already open is the set-up's own, word for word.
  assert.equal(runText.includes(`say(${JSON.stringify(OPEN_SESSION_LINE)});`), true);
  assert.equal((SETUP_DOES_NOT as readonly string[]).includes(OPEN_SESSION_LINE) && (SECRETS_SETUP_DOES_NOT as readonly string[]).includes(OPEN_SESSION_LINE), true);
  assert.match(OPEN_SESSION_LINE, /^Do not count on a session of Claude Code that is already open: start a new one in this folder\. In the sessions we tested /);
});

test("THE REAL PROGRAM, THROUGH THE LINK IT IS INSTALLED BY: secrets sets the project up and ends READY; check reads it back; with no word it checks a project that has a map and sets up one that has none; undo leaves the project as it was, byte for byte; it always exits 0 and says the set-up command's own exit code", () => {
  const p = installed();
  const before = tree(p.top);
  const made = p.run([p.top, "secrets"]);
  assert.equal(made.status, 0, made.out + made.err);
  assert.equal(made.lines[0], "/gatecheck secrets: node gate/scripts/setup.ts <this project> --secrets");
  assert.equal(made.out.includes("\nREADY\nThe set-up command ended with exit code 0.\n"), true, made.out);
  assert.equal(made.lines.at(-1), OPEN_SESSION_LINE);
  const map = JSON.parse(readFileSync(join(p.top, MAP_FILE), "utf8"));
  assert.equal(mapProblem(map), null);
  assert.deepEqual([map.rest, map.folders, map.secrets], [{ ai: "only", may: "change" }, [], [...SECRET_NAMES]]);
  assert.equal(JSON.parse(readFileSync(join(p.top, ".claude", "settings.local.json"), "utf8")).permissions.deny.includes("Read(/**/.env)"), true);
  assert.equal(made.out.includes("made-up"), false, "nothing a secret file holds is printed");
  assert.equal(existsSync(join(p.home, ".gatecheck", "state")), true, "the signed log is under the home folder it was given");
  const once = tree(p.top);

  const check = p.run([p.top, "check"]);
  assert.deepEqual([check.status, check.lines[0], check.lines.at(-2), check.lines.at(-1)], [0, "/gatecheck check: node gate/scripts/setup.ts <this project> --check", "READY", "The set-up command ended with exit code 0."]);
  const bare = p.run([p.top]);
  assert.deepEqual([bare.status, bare.lines[0], bare.lines.at(-2)], [0, "/gatecheck check: node gate/scripts/setup.ts <this project> --check", "READY"], "no word, and a map is there: the check");
  assert.deepEqual(tree(p.top), once, "a check wrote something");

  const undo = p.run([p.top, "undo"]);
  assert.equal(undo.status, 0);
  assert.equal(undo.out.includes("\nUNDONE\nThe set-up command ended with exit code 0.\n"), true, undo.out);
  assert.equal(undo.lines.at(-1), OPEN_SESSION_LINE);
  assert.deepEqual(tree(p.top), before);

  // NOT READY is an answer a person must see: exit 0, with the set-up command's own code in words.
  const nothing = p.run([p.top, "check"]);
  assert.equal(nothing.status, 0);
  assert.match(nothing.lines.at(-2) ?? "", /^NOT READY: /);
  assert.equal(nothing.lines.at(-1), "The set-up command ended with exit code 1.");
  assert.deepEqual(tree(p.top), before);

  const again = p.run([p.top]);
  assert.deepEqual([again.status, again.lines[0]], [0, "/gatecheck secrets: node gate/scripts/setup.ts <this project> --secrets"], "no word, and no map: the set-up");
  assert.equal(again.out.includes("\nREADY\n"), true);
});

test("ANY OTHER WORD STARTS NOTHING: a word that is not on the list, two words, an option of the set-up command, and shell characters each end on NOT RUN with exit 0 and nothing written, in the project and under the home folder; so does a folder that is not there, and a copy of the skill without the repository around it", () => {
  const p = installed();
  const before = tree(p.top), homeBefore = tree(p.home);
  for (const words of [["everything"], ["secrets", "now"], ["--secrets"], ["--undo"], ["--open", "src"], ["secrets;", "touch", "x"], ["$(touch x)"], ["check", "&&", "touch", "x"], ["SECRETS"], [""], ["../.."]]) {
    const r = p.run([p.top, ...words]);
    assert.deepEqual([r.status, r.out], [0, "NOT RUN: /gatecheck takes one word at most: secrets, programs, check or undo. Nothing was started and nothing was written.\n"], words.join(" "));
    assert.deepEqual([tree(p.top), tree(p.home)], [before, homeBefore], words.join(" "));
  }
  for (const args of [[], [join(p.root, "nowhere"), "secrets"], [join(p.top, "src", "main.ts"), "secrets"]]) {
    const r = p.run(args);
    assert.deepEqual([r.status, r.out], [0, "NOT RUN: the project's folder was not handed over, or is not a folder. Nothing was started and nothing was written.\n"]);
  }
  // A copy of the folder alone finds no set-up command, and says how the skill is installed.
  const alone = join(p.root, "alone", "gatecheck");
  cpSync(SKILL, alone, { recursive: true });
  const r = p.run([p.top, "secrets"], { program: join(alone, "run.mjs") });
  assert.equal(r.status, 0);
  assert.match(r.out, /^NOT RUN: the set-up command is not where this skill looks for it \(.+\)\. Install the skill as a link to the folder gate\/skill\/gatecheck of a copy of the repository\. Nothing was started and nothing was written\.\n$/);
  assert.deepEqual([tree(p.top), tree(p.home)], [before, homeBefore]);
});

test("THE SKILL'S PAGE SAYS WHAT WAS READ, WHAT WAS RUN AND WHAT WAS NOT: the pages of Claude Code's documentation with the day, the version of Claude Code the sessions ran on, the four limits, and that nothing is published", () => {
  const page = readFileSync(join(SKILL, "README.md"), "utf8");
  for (const said of ["https://code.claude.com/docs/en/skills", "15 December 2026", "Claude Code 2.1.346", "print mode", "a stand-in for the model", "## What was not run", "An interactive session", "It is not a sandbox.", "Whoever edits the settings can remove it.", "A secret file whose name is not on the list is not closed unless the map names it.", "It is not published anywhere", OPEN_SESSION_LINE]) assert.equal(page.includes(said), true, said);
  assert.match(page, /mkdir -p ~\/\.claude\/skills && ln -s "\$PWD\/gate\/skill\/gatecheck" ~\/\.claude\/skills\/gatecheck/);
  assert.equal(/marketplace\.json|claude plugin install|npm publish/.test(page), false, "no publishing step and no marketplace entry");
  const example = readFileSync(join(GATE, "examples", "folder-map", "README.md"), "utf8");
  assert.match(example, /^### Inside Claude Code: `\/gatecheck`$/m);
  assert.equal(example.includes('mkdir -p ~/.claude/skills && ln -s "$PWD/gate/skill/gatecheck" ~/.claude/skills/gatecheck'), true);
});
