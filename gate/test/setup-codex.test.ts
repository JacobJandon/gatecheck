// The one step for Codex (scripts/setup.ts --agent codex): the hook's line in the project's own .codex/hooks.json,
// what the check reads from files, the words it says every time, the message for the client, and the way back. The
// REAL command is run on throwaway projects, with the developer's home folder and Codex's own folder set to
// throwaway ones.
//
// WHAT THIS DOES NOT SHOW. Codex is not started here, and nothing of Codex is on this machine's path for these
// tests: the hook is started by hand, through a shell as hooks.json would start it, with calls in the shape Codex
// 0.177.4 handed over on 15 December 2026 (test/fixtures/agents/codex-live.json). Whether a person has trusted a
// hook in Codex is on no file, so no test here says anything about it. What ran against the real program is
// scripts/live-codex.sh, a check a person runs; CODEX_SETUP_LIVE holds what it showed, and the last test here holds
// the pages to those sentences.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CODEX_LIVE } from "../src/agents.ts";
import { ANSWER_WORDS, HOOK_KEPT, MAP_FILE, mapStop, type ProjectMap } from "../src/map.ts";
import { CLIENT_FOLDER, CONFIG_FILE, CONFIRMED_LINE, MESSAGE_FILE, MESSAGE_LIMITS, PAID_LINE, PLAIN_FILE, REPLY_LINE, SETUP_NOTE, clientMessage, newMap, readSetupNote, setupNoteText } from "../src/setup.ts";
import { CODEX_ALWAYS, CODEX_HOOKS_FILE, CODEX_MESSAGE_LIMITS, CODEX_READY_LINE, CODEX_SETUP_DOCS, CODEX_SETUP_DOES_NOT, CODEX_SETUP_LIVE, codexClientMessage, codexHookCommand, codexHookEntry, codexHooksOff, codexHooksText, codexProjectTrust, codexWallsLines, commandWords, readCodexSetUp, tomlLines, withCodexHook, withoutCodexHook } from "../src/setup-codex.ts";

type Json = Record<string, any>;
const AT = new Date("2026-12-15T12:00:00Z");
const GATE = fileURLToPath(new URL("../", import.meta.url));
const SETUP = join(GATE, "scripts", "setup.ts");
const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const last = (out: string) => out.trimEnd().split("\n").at(-1) ?? "";
/** Of a set-up for Claude Code: whether it ran with the free part alone. Its output then holds the one line. */
const isFree = (out: string) => out.includes(`\n${PAID_LINE}\n`);

/** A throwaway project with a home folder of its own beside it, and Codex's own folder inside that home. `trust`:
 *  what Codex's config says of the project before the first run. */
function project(o: { trust?: "trusted" | "untrusted" | null; git?: boolean } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gate-setup-codex-")));
  const top = join(root, "project"), home = join(root, "home"), codexHome = join(home, ".codex");
  for (const dir of [top, codexHome]) mkdirSync(dir, { recursive: true });
  for (const [path, text] of [["src/main.ts", "// main\n"], ["data/customers.csv", "name\n"], ["README.md", "# r\n"]]) {
    mkdirSync(dirname(join(top, path)), { recursive: true });
    writeFileSync(join(top, path), text);
  }
  if (o.git !== false) mkdirSync(join(top, ".git"));
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.CODEX_HOME;
  /** Codex's own config, as Codex 0.177.4 wrote the entry when it was told to trust a project (`codex exec --trust`). */
  const trust = (level: "trusted" | "untrusted" | null, folder = top) => writeFileSync(join(codexHome, "config.toml"), `model = "gpt-5.5"\n${level === null ? "" : `\n[projects."${folder}"]\ntrust_level = "${level}"\n`}`);
  if (o.trust !== undefined) trust(o.trust);
  const setup = (args: string[] = ["--agent", "codex"], more: NodeJS.ProcessEnv = {}) => {
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", SETUP, top, "--all", ...args], { encoding: "utf8", env: { ...env, ...more }, cwd: GATE, timeout: 120_000 });
    return { status: r.status, out: r.stdout, err: r.stderr, last: last(r.stdout) };
  };
  const at = (path: string) => join(top, path);
  const read = (path: string) => readFileSync(at(path), "utf8");
  const json = (path: string): Json => JSON.parse(read(path));
  return { root, top, home, codexHome, env, trust, setup, at, read, json, message: () => read(`${CLIENT_FOLDER}/${MESSAGE_FILE}`) };
}
/** Every folder and file under `dir` but `.git`, each file with its bytes' fingerprint. */
function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (folder: string) => {
    for (const e of readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const at = join(folder, e.name);
      if (e.isDirectory()) (out[`${relative(dir, at)}/`] = "folder"), walk(at);
      else out[relative(dir, at)] = sha(readFileSync(at));
    }
  };
  walk(dir);
  return out;
}
const says = (out: string, lines: readonly string[]) => lines.every((l) => out.includes(l));

/** Whether these tests run with the free part alone. A set-up for Codex never prints the line about the paid part
 *  (it makes no page either way), so one set-up for Claude Code in a throwaway project is asked, once. */
let free: boolean | undefined;
const freeHere = (): boolean => (free ??= isFree(project({ trust: "trusted" }).setup([]).out));

test("CODEX: --agent codex writes the map as today and ONE wall, the hook on every tool call in the project's own .codex/hooks.json, started with --agent codex and this project's config; nothing is written for Claude Code and no page is made", () => {
  const p = project({ trust: "trusted" });
  const r = p.setup(["--agent", "codex", "--open", "src:change"]);
  assert.equal(r.status, 0, r.out + r.err);
  const map = p.json(MAP_FILE);
  assert.deepEqual([map.rest, map.folders], [{ ai: "no" }, [{ path: "src/", ai: "only", may: "change" }]]);
  assert.equal(p.json(CONFIG_FILE).map, MAP_FILE);
  const hooks = p.json(CODEX_HOOKS_FILE);
  assert.deepEqual(Object.keys(hooks), ["hooks"]);
  assert.deepEqual(Object.keys(hooks.hooks), ["PreToolUse"], "one event: the hook on tool calls. No hook on prompts is written for Codex");
  const [entry] = hooks.hooks.PreToolUse;
  assert.deepEqual([hooks.hooks.PreToolUse.length, entry.matcher, entry.hooks.length, entry.hooks[0].type, entry.hooks[0].timeout], [1, "*", 1, "command", 20]);
  assert.deepEqual(commandWords(entry.hooks[0].command), [process.execPath, join(GATE, "scripts", "agent-hook.mjs"), p.at(CONFIG_FILE), "--agent", "codex"]);
  assert.equal(existsSync(p.at(".claude")), false, "no settings of Claude Code are written");
  assert.deepEqual(readdirSync(p.at(CLIENT_FOLDER)).sort(), [PLAIN_FILE, MESSAGE_FILE].sort(), "the message and the map in plain words, and no page");
  assert.match(r.out, /One wall, for Codex: the hook on tool calls, written into .*\.codex\/hooks\.json/);
  assert.match(r.out, /No second wall and no stop before the model are written for Codex/);
  assert.match(r.out, /Page for the client: NOT MADE for Codex\./);
  assert.match(r.out, /Keep it out of commits: on another machine the hook cannot start\./);
  for (const l of CODEX_SETUP_DOES_NOT) assert.ok(r.out.includes(`  ${l}\n`), `not printed: ${l}`);
  for (const l of MESSAGE_LIMITS) assert.ok((CODEX_SETUP_DOES_NOT as readonly string[]).includes(l), `the list for Codex lost a limit of every set-up: ${l}`);
  const note = readSetupNote(p.json(SETUP_NOTE));
  assert.deepEqual([note?.codex, note?.settings, note?.made], [{ held_before: false, made: true }, {}, [".codex", ".gatecheck"]]);
});

test("CODEX, EVERY TIME: the set-up, the check and a run that ends NOT READY all say that Codex runs the hook only after a person has reviewed and trusted it in Codex (/hooks), and that a hook that cannot start lets every call through; READY is never said alone", () => {
  assert.match(CODEX_ALWAYS[0], /^Codex runs this hook only after a person has reviewed and trusted it in Codex \(`\/hooks`\)\. Until then Codex skips it, .* every call goes through\./);
  assert.match(CODEX_ALWAYS[0], /this command cannot check it\.$/);
  assert.match(CODEX_ALWAYS[1], /^A hook that cannot start lets every call through/);
  assert.match(CODEX_READY_LINE, /^READY in this project's files\. NOT CHECKED, because no file shows it: whether a person has reviewed and trusted this hook in Codex \(`\/hooks`\)\. Until then Codex skips it and every call goes through\.$/);
  // Not listed as trusted: NOT READY, and the two sentences are printed all the same.
  const p = project();
  const first = p.setup();
  assert.equal(first.status, 1);
  assert.match(first.last, /^NOT READY: missing: this project in Codex's list of trusted projects \(~\/\.codex\/config\.toml\): without it Codex does not read \.codex\/hooks\.json\. A person does that in Codex: .*`--trust`\)?\. Setting up again does not mend this\. When it is done, check again: node scripts\/setup\.ts \S+ --agent codex --check$/);
  assert.ok(says(first.out, CODEX_ALWAYS), first.out);
  // Listed as trusted: the check and the set-up end on the READY line, exit 0, and still say both.
  p.trust("trusted");
  for (const r of [p.setup(["--check"]), p.setup(["--agent", "codex", "--check"]), p.setup()]) {
    assert.deepEqual([r.status, r.last], [0, CODEX_READY_LINE], r.out + r.err);
    assert.notEqual(r.last, "READY");
    assert.ok(says(r.out, CODEX_ALWAYS), r.out);
    assert.match(r.out, /Not checked, and it decides whether the hook runs at all:\n/);
  }
  // --undo says nothing of READY; a second project that was never set up for Codex is checked as Claude Code's.
  const other = project({ trust: "trusted" });
  assert.match(other.setup(["--check"]).last, /^NOT READY: nothing of Gatecheck is set up in this project\. For your own project: .* --secrets  For a client's: .* --open <folder>$/);
  assert.match(other.setup(["--agent", "codex", "--check"]).last, /^NOT READY: missing: the map \(gatecheck-map\.json\); the hook's config .*; the hook on tool calls \(PreToolUse\) in \.codex\/hooks\.json/);
});

test("CODEX, THE CHECK: it reads files and writes nothing; each thing a file shows is named when it is missing: the hook's line, another config, a program that is not there, a matcher that is not every tool, a line it cannot read, hooks switched off, and a project Codex lists as untrusted or not at all", () => {
  const p = project({ trust: "trusted" });
  assert.equal(p.setup(["--agent", "codex", "--open", "src:change"]).status, 0);
  const good = p.read(CODEX_HOOKS_FILE), before = tree(p.root);
  const check = () => p.setup(["--check"]);
  assert.equal(check().last, CODEX_READY_LINE);
  assert.deepEqual(tree(p.root), before, "--check wrote something");
  const withHooks = (change: (h: Json) => void) => {
    const h = JSON.parse(good) as Json;
    change(h);
    writeFileSync(p.at(CODEX_HOOKS_FILE), JSON.stringify(h, null, 2) + "\n");
    const r = check();
    assert.equal(r.status, 1, r.out);
    assert.ok(says(r.out, CODEX_ALWAYS));
    return r;
  };
  const line = (h: Json) => h.hooks.PreToolUse[0].hooks[0];
  assert.match(withHooks((h) => (h.hooks.PreToolUse = [])).last, /^NOT READY: missing: the hook on tool calls \(PreToolUse\) in \.codex\/hooks\.json; a hook that loads this project's config; a hook whose line starts a program that is there\. To put in place what this command writes: node scripts\/setup\.ts \S+ --agent codex$/);
  assert.match(withHooks((h) => (line(h).command = line(h).command.replace(CONFIG_FILE, "other-config.json"))).last, /^NOT READY: missing: a hook that loads this project's config \(the one in hooks\.json loads another file\)\./);
  assert.match(withHooks((h) => (line(h).command = line(h).command.replace(process.execPath, "/no/such/node"))).last, /^NOT READY: missing: what the hook's line starts: \/no\/such\/node is not there, or not named from the root; a hook that cannot start lets every call through\./);
  assert.match(withHooks((h) => (line(h).command = line(h).command.replace(`'${process.execPath}'`, "node"))).last, /what the hook's line starts: node is not there, or not named from the root/);
  assert.match(withHooks((h) => (line(h).command = line(h).command.replace("scripts/agent-hook.mjs'", "gone/agent-hook.mjs'"))).last, /^NOT READY: missing: what the hook's line starts: \S+gone\/agent-hook\.mjs is not there, or not named from the root; a hook that cannot start lets every call through\./);
  assert.match(withHooks((h) => (h.hooks.PreToolUse[0].matcher = "Bash")).last, /^NOT READY: 1 problem in \.codex\/hooks\.json\. The first: the hook is not on every tool \(its matcher is "Bash"\), so a tool the matcher does not name is never handed to it\. To write the hook's line again: /);
  assert.match(withHooks((h) => (line(h).async = true)).last, /The first: the hook is marked "async", so Codex does not wait for its answer/);
  assert.match(withHooks((h) => (line(h).command = line(h).command.replace(" --agent codex", ""))).last, /does not end with `--agent codex`/);
  assert.match(withHooks((h) => (line(h).command = `echo x | ${line(h).command}`)).last, /NOT READY: missing: a hook that loads this project's config; a hook whose line starts a program that is there\./);
  writeFileSync(p.at(CODEX_HOOKS_FILE), "{ not json");
  assert.match(check().last, /^NOT READY: \.codex\/hooks\.json does not read \(it is not a JSON object\)\. Mend it, or move it away/);
  rmSync(p.at(CODEX_HOOKS_FILE));
  assert.match(check().last, /^NOT READY: missing: the hook on tool calls \(PreToolUse\) in \.codex\/hooks\.json;/);
  writeFileSync(p.at(CODEX_HOOKS_FILE), good);
  assert.equal(check().last, CODEX_READY_LINE);
  // Hooks switched off, in the project's own config for Codex and in the developer's.
  writeFileSync(p.at(".codex/config.toml"), "[features]\nhooks = false\n");
  assert.match(check().last, /^NOT READY: missing: hooks switched on: \.codex\/config\.toml sets `hooks = false` under \[features\], and Codex then runs no hook\. Setting up again does not mend this\. When it is done, check again: .* --agent codex --check$/);
  rmSync(p.at(".codex/config.toml"));
  writeFileSync(join(p.codexHome, "config.toml"), `[features]\ncodex_hooks = false\n\n[projects."${p.top}"]\ntrust_level = "trusted"\n`);
  assert.match(check().last, /^NOT READY: missing: hooks switched on: ~\/\.codex\/config\.toml sets/);
  // The project's trust, as Codex's own config has it.
  p.trust("untrusted");
  assert.match(check().last, /^NOT READY: missing: a project Codex trusts: ~\/\.codex\/config\.toml lists this project as untrusted, and Codex then does not read \.codex\/hooks\.json\./);
  p.trust("trusted", join(p.root, "another-project"));
  assert.match(check().last, /^NOT READY: missing: this project in Codex's list of trusted projects/);
  rmSync(join(p.codexHome, "config.toml"));
  assert.match(check().last, /^NOT READY: missing: this project in Codex's list of trusted projects/);
  // $CODEX_HOME names Codex's own folder when it is set: the config there is the one that is read.
  const elsewhere = join(p.root, "codex-elsewhere");
  mkdirSync(elsewhere);
  writeFileSync(join(elsewhere, "config.toml"), `[projects."${p.top}"]\ntrust_level = "trusted"\n`);
  const r = p.setup(["--check"], { CODEX_HOME: elsewhere });
  assert.deepEqual([r.status, r.last], [0, CODEX_READY_LINE], r.out);
  assert.match(r.out, /yes {2}Codex's own config lists this project as trusted \(.*codex-elsewhere\/config\.toml\)/);
});

test("CODEX, THE PROJECT'S TRUST: the entry for the project's own folder counts, and so does the entry for the top of the git repository it stands in; the narrow reading of config.toml takes the forms Codex writes and leaves out what it cannot read", () => {
  // A project that is a folder inside a repository: Codex 0.177.4 read its hook with the repository's top listed.
  const p = project({ git: false });
  mkdirSync(join(p.root, ".git"));
  writeFileSync(join(p.root, ".git", "HEAD"), "ref: refs/heads/main\n");
  p.trust("trusted", p.root);
  const inside = p.setup();
  assert.equal(inside.last, CODEX_READY_LINE.replace("READY in", "READY, with 1 note above, in"), "a part of a larger repository: said, and counted in the last line");
  assert.match(inside.out, /NOTE: this folder is a part of the git repository .*, it may not load this set-up, and then nothing here is closed\./);
  p.trust("trusted", dirname(p.root));
  assert.match(p.setup(["--check"]).last, /^NOT READY: missing: this project in Codex's list of trusted projects/, "a folder above the repository's top does not count");
  const toml = (text: string) => codexProjectTrust(text, ["/work/p"]);
  assert.equal(toml('[projects."/work/p"]\ntrust_level = "trusted"\n'), "trusted");
  assert.equal(toml("[projects.'/work/p']\ntrust_level = 'trusted' # mine\n"), "trusted");
  assert.equal(toml('[ projects . "/work/p" ]\ntrust_level="trusted"\n'), "trusted");
  assert.equal(toml('model = "x"\nprojects."/work/p".trust_level = "trusted"\n'), "trusted", "a dotted key at the top");
  assert.equal(toml('[projects]\n"/work/p".trust_level = "trusted"\n'), "trusted");
  assert.equal(toml('[projects."/work/p"]\ntrust_level = "untrusted"\n'), "untrusted");
  assert.equal(codexProjectTrust('[projects."/a"]\ntrust_level = "trusted"\n[projects."/b"]\ntrust_level = "untrusted"\n', ["/a", "/b"]), "untrusted", "untrusted wins");
  for (const none of ['[projects."/work/p2"]\ntrust_level = "trusted"\n', '# [projects."/work/p"]\n# trust_level = "trusted"\n', '[projects."/work/p"]\n# trust_level = "trusted"\n', '[projects."/work/p"]\nother = 1\n[x]\ntrust_level = "trusted"\n', '[projects."/work/p"]\ntrust_level = "yes"\n', "", '[[projects]]\ntrust_level = "trusted"\n', 'projects = { "/work/p" = { trust_level = "trusted" } }\n'])
    assert.equal(toml(none), null, none);
  assert.equal(toml('[projects."/work/\\u0070"]\ntrust_level = "trusted"\n'), "trusted", "a quoted key is read as TOML reads it");
  assert.deepEqual(tomlLines('a = 1 # c\n[t."x y"]\nb = "v" # c\nc = \'w\'\n'), [{ key: ["a"], value: "1", string: false }, { key: ["t", "x y", "b"], value: "v", string: true }, { key: ["t", "x y", "c"], value: "w", string: true }]);
  for (const off of ["[features]\nhooks = false\n", "[features]\ncodex_hooks = false # old name\n", "features.hooks = false\n"]) assert.equal(codexHooksOff(off), true, off);
  for (const on of ["[features]\nhooks = true\n", "[features]\nplugins = false\n", "[other]\nhooks = false\n", "# [features]\n# hooks = false\n", '[features]\nhooks = "false"\n']) assert.equal(codexHooksOff(on), false, on);
  assert.equal(toml('[projects."/work/p"]\ntrust_level = trusted\n'), null, "a value that is not a string is not the word");
});

test("CODEX: running it twice changes nothing, byte for byte; --undo leaves the project exactly as before when the set-up made everything, and never touches the signed log, its key or Codex's own config", () => {
  const p = project({ trust: "trusted" });
  const before = tree(p.top), homeBefore = tree(p.codexHome);
  assert.equal(p.setup(["--agent", "codex", "--open", "src:change"]).last, CODEX_READY_LINE);
  const once = tree(p.root);
  for (const _ of [2, 3]) {
    assert.equal(p.setup(["--agent", "codex", "--open", "src:change"]).last, CODEX_READY_LINE);
    assert.deepEqual(tree(p.root), once, "another run changed a file");
  }
  const undone = p.setup(["--undo"]);
  assert.deepEqual([undone.status, undone.last], [0, "UNDONE"], undone.out);
  assert.match(undone.out, /Codex: \.codex\/hooks\.json held this hook and nothing else\. It was removed\./);
  assert.deepEqual(tree(p.top), before, "something was left in the project");
  assert.deepEqual(tree(p.codexHome), homeBefore, "Codex's own folder was written");
  assert.equal(Object.keys(tree(join(p.home, ".gatecheck"))).some((f) => f.endsWith("client-report-key.json")), true, "the key of the signed log is still there");
});

test("CODEX, --undo REMOVES ONLY OURS: a hooks.json that held a person's hooks keeps them, in a file that still reads; a hooks.json that held this hook before the set-up is left as it is and named; a message changed by hand is kept", () => {
  const theirs = { description: "my own hooks", hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "python3 ~/.codex/hooks/mine.py", statusMessage: "mine" }] }], Stop: [{ hooks: [{ type: "command", command: "true" }] }] } };
  const p = project({ trust: "trusted" });
  mkdirSync(p.at(".codex"));
  writeFileSync(p.at(CODEX_HOOKS_FILE), JSON.stringify(theirs, null, 2) + "\n");
  writeFileSync(p.at(".codex/notes.md"), "mine\n");
  assert.equal(p.setup().last, CODEX_READY_LINE);
  const now = p.json(CODEX_HOOKS_FILE);
  assert.deepEqual([now.description, now.hooks.Stop, now.hooks.PreToolUse[0]], [theirs.description, theirs.hooks.Stop, theirs.hooks.PreToolUse[0]], "what a person wrote is kept, in its place");
  assert.equal(now.hooks.PreToolUse.length, 2);
  writeFileSync(p.at(`${CLIENT_FOLDER}/${MESSAGE_FILE}`), "my own words\n");
  const undone = p.setup(["--undo"]);
  assert.match(undone.last, /^UNDONE, with 1 thing kept/);
  assert.match(undone.out, /Codex: \.codex\/hooks\.json is as it was before the set-up, byte for byte\./);
  assert.match(undone.out, /KEPT: gatecheck-for-client\/message\.txt \(changed since the set-up wrote it\)/);
  assert.deepEqual(p.json(CODEX_HOOKS_FILE), theirs);
  assert.equal(p.read(".codex/notes.md"), "mine\n");
  assert.equal(existsSync(p.at(MAP_FILE)), false);
  // The hook was there before the set-up first ran: the file is left as it is.
  const q = project({ trust: "trusted" });
  mkdirSync(q.at(".codex"));
  writeFileSync(q.at(CODEX_HOOKS_FILE), codexHooksText({ hooks: { PreToolUse: [codexHookEntry(codexHookCommand("/usr/bin/node", "/opt/gate/scripts/agent-hook.ts", "/elsewhere/config.json"))] } }));
  const set = q.setup();
  assert.match(set.out, /This file held the hook before the set-up first ran/);
  assert.equal(readCodexSetUp(q.json(CODEX_HOOKS_FILE)).handlers, 1, "the earlier copy of the hook is replaced, not doubled");
  const held = q.read(CODEX_HOOKS_FILE);
  const kept = q.setup(["--undo"]);
  assert.match(kept.out, /KEPT: \.codex\/hooks\.json \(it held this hook before the set-up ran/);
  assert.equal(q.read(CODEX_HOOKS_FILE), held);
  assert.equal(existsSync(q.at(MAP_FILE)), true, "the map stays while a hook that loads it stays");
});

test("CODEX, ONE TOOL FOR ONE PROJECT: a project set up for Claude Code is not also set up for Codex, and the other way round, with nothing written; --shared, an agent that is not known and a hooks.json that is no object stop the command with nothing written; the default is still Claude Code", () => {
  const p = project({ trust: "trusted" });
  const claude = p.setup([]);
  assert.equal(existsSync(p.at(".claude/settings.local.json")), true, "without --agent the set-up is Claude Code's, as before");
  assert.equal(existsSync(p.at(".codex")), false);
  assert.equal(isFree(claude.out) ? claude.last : "READY", "READY");
  const set = tree(p.top);
  const refused = p.setup();
  assert.equal(refused.status, 1);
  assert.match(refused.last, /^NOT READY: this project is set up for Claude Code, and this command sets a project up for one AI tool at a time\. Nothing was written\. .* --undo$/);
  assert.deepEqual(tree(p.top), set);
  assert.equal(p.setup(["--agent", "claude"]).status, claude.status, "--agent claude is the default, said aloud");
  const q = project({ trust: "trusted" });
  assert.equal(q.setup().last, CODEX_READY_LINE);
  const setQ = tree(q.top);
  assert.match(q.setup([]).last, /^NOT READY: this project is set up for Codex, .* Nothing was written\. To set it up for Codex again, add --agent codex\./);
  assert.deepEqual(tree(q.top), setQ);
  for (const [args, why] of [[["--agent", "codex", "--shared"], /--shared names a settings file of Claude Code\. For Codex the hook goes into \.codex\/hooks\.json\. Nothing was written\./], [["--agent", "cursor"], /--agent is claude, codex, gemini, qwen or opencode\. It was "cursor"\. Nothing was written\./], [["--agent"], /--agent has no value/]] as const) {
    const fresh = project(), was = tree(fresh.top);
    const r = fresh.setup([...args]);
    assert.equal(r.status, 2, r.out);
    assert.match(r.last, why);
    assert.deepEqual(tree(fresh.top), was);
  }
  const bad = project({ trust: "trusted" });
  mkdirSync(bad.at(".codex"));
  writeFileSync(bad.at(CODEX_HOOKS_FILE), "[]\n");
  const was = tree(bad.top);
  assert.match(bad.setup().last, /^NOT READY: .*\.codex\/hooks\.json is not a JSON object, so the hook cannot be added to it\. It was left untouched, and nothing was written\./);
  assert.deepEqual(tree(bad.top), was);
});

test("CODEX, THE MESSAGE: it names the tool truthfully, holds the three answers word for word, every limit line of every message and then the limits that come with Codex, asks for \"confirmed\"; it never names Claude Code, a stopped prompt or a second wall as there; the lines about a record are the other message's, word for word", () => {
  const open = newMap({ start: "closed", open: [{ path: "src/", may: "change" }, { path: "README.md", may: "read" }] }) as ProjectMap, closed = newMap({ start: "closed", open: [] }) as ProjectMap;
  const key = { fingerprint: "f".repeat(43), publicKey: "p".repeat(43) };
  const limits = ["The limits:", ...MESSAGE_LIMITS.map((l) => `  - ${l}`), "", "The limits that come with Codex:", ...CODEX_MESSAGE_LIMITS.map((l) => `  - ${l}`), ""].join("\n");
  for (const map of [open, closed]) for (const paid of [true, false]) for (const k of [key, null]) {
    const m = codexClientMessage(map, AT, k, paid), what = `${map === open ? "open" : "closed"}, ${paid ? "paid" : "free"}`;
    assert.ok(m.endsWith(limits), `${what}: the limits, each of every message and then each of Codex's, close the message`);
    assert.ok(m.includes(`${REPLY_LINE}\n${CONFIRMED_LINE}\n`), what);
    assert.doesNotMatch(m, /Claude/, `${what}: the message names the tool that is used, and no other`);
    assert.doesNotMatch(m, /stop every prompt|prompts it stopped|[Tt]wo walls|both walls|permissions/, what);
    assert.doesNotMatch(m, /(^|[\s"'(])(\/|~\/|[A-Za-z]:\\)\S/m, `${what}: no path from the root`);
    for (const answer of Object.values(ANSWER_WORDS)) assert.ok(m.includes(`"${answer}"`) || m.startsWith(`${answer}\n`), `${what}: ${answer}`);
    // The lines about a record are the ones the message for Claude Code holds, word for word.
    const theirs = clientMessage(map, AT, k, paid);
    const record = (text: string) => text.slice(text.indexOf("How you can check a record yourself, offline:"), text.indexOf("\nThe limits:"));
    if (paid) assert.equal(record(m), record(theirs), what);
    else {
      assert.doesNotMatch(m.replace(CONFIRMED_LINE, ""), /record|sign|key|fingerprint|verify|page|offline/i, `${what}: the free message promises nothing the free part cannot make`);
      assert.ok(m.includes(codexWallsLines(map === closed).join("\n")), what);
      assert.match(m, /One wall: the hook above, in this project's own settings for Codex\. With Codex there is no second wall behind it\./);
      assert.match(m, /it does not start Codex, and it cannot see whether I have trusted the hook inside Codex\./);
    }
  }
  const m = codexClientMessage(open, AT, key, true);
  assert.match(m, /^Hello,\n\nThis is how I use AI on your project, in my own words\.\n\nThe AI tool I use on this project is Codex\. In front of it I run Gatecheck, as a hook: a small program that Codex starts before each thing the AI does\./);
  assert.match(m, /With Codex the hook has run only in its makers' own test sessions; the limits below say what got through there\./);
  assert.match(m, /The map as I have set it today:\n {2}Everything else: "No AI on our code\." The AI may not read or change anything there\.\n {2}src\/: "Yes, but only this\." The AI may read and change there\.\n {2}README\.md: "Yes, but only this\." The AI may read there and change nothing\.\n/);
  // A map closed everywhere: the answer leads, no folder is listed, and the message says a prompt is not stopped.
  const c = codexClientMessage(closed, AT, key, true);
  assert.match(c, /^No AI on our code\.\n\nHello,\n\nThat is the answer I have set for your whole project: every folder, with no exception\.\n\nThe AI tool I use is Codex\./);
  assert.match(c, /It does not stop what I write to the AI from going to the AI model: with Codex the hook sees only what the AI then tries to do\./);
  assert.match(c, /A signed record shows how many calls the hook refused in the sessions it saw\./);
  assert.doesNotMatch(c, /src\/|may read and change|The map as I have set it/);
  // The limits that come with Codex, in plain words: each of the things seen in the sessions that were run.
  assert.equal(CODEX_MESSAGE_LIMITS.length, 6);
  assert.match(CODEX_MESSAGE_LIMITS[0], /only after I have reviewed and trusted it inside Codex, and only while Codex lists this project as one I trust\. Until then Codex skips the hook without saying so, and nothing is refused\./);
  assert.match(CODEX_MESSAGE_LIMITS[1], /cannot start, Codex goes on without it, and nothing is refused\./);
  assert.match(CODEX_MESSAGE_LIMITS[2], /types into a program that is already running is not shown to the hook\./);
  assert.match(CODEX_MESSAGE_LIMITS[3], /file names, the closed ones included, before the hook sees anything\. Whether Codex does was not checked\./);
  assert.match(CODEX_MESSAGE_LIMITS[4], /^There is one wall, the hook\./);
  assert.match(CODEX_MESSAGE_LIMITS[5], /one version of Codex, with a stand-in for the AI model, and never in a session that a person types into\./);
  for (const l of CODEX_MESSAGE_LIMITS) assert.doesNotMatch(l, /`|hooks\.json|PreToolUse|write_stdin|config\.toml/, "plain words: no file's name and no tool's name");
});

test("CODEX: the REAL command writes that message, for a map with an open folder and for one closed everywhere; it holds no path of this machine and no secret; the command says a prompt is not stopped where no folder is open", () => {
  const p = project({ trust: "trusted" });
  const r = p.setup(["--agent", "codex", "--open", "src:change"]);
  const message = p.message();
  assert.match(message, /The AI tool I use on this project is Codex\./);
  assert.ok(message.includes(CODEX_MESSAGE_LIMITS.map((l) => `  - ${l}`).join("\n")));
  for (const hidden of [p.root, p.home, tmpdir(), GATE, process.execPath]) assert.equal(message.includes(hidden), false, hidden);
  const state = join(p.home, ".gatecheck", "state"), secret: string = JSON.parse(readFileSync(join(state, readdirSync(state)[0], "client-report-key.json"), "utf8")).secret;
  assert.equal(secret.length, 43);
  for (const text of [message, r.out, r.err, p.read(SETUP_NOTE), p.read(CONFIG_FILE), p.read(CODEX_HOOKS_FILE)]) assert.equal(text.includes(secret), false, "the secret half of the key is in nothing the command wrote or printed");
  const shown = message.match(/Signed by key (\S+)\n[^\n]+\n {2}(\S+)/);
  assert.equal(shown !== null, !freeHere(), "the key's line is in the message where the paid part is there, and only there");
  assert.equal(message, codexClientMessage(p.json(MAP_FILE) as ProjectMap, new Date(), shown ? { fingerprint: shown[1], publicKey: shown[2] } : null, !freeHere()), "the file is the function's message, and no other");
  const closed = project({ trust: "trusted" });
  const c = closed.setup();
  assert.equal(c.last, CODEX_READY_LINE);
  assert.match(c.out, /No folder is open: the answer for the whole project is "No AI on our code\."\. With Codex a prompt is NOT stopped: it goes to the model, and the hook refuses what the model then asks to read or change\./);
  assert.doesNotMatch(c.out, /every prompt in this folder is stopped too/);
  assert.match(closed.message(), /^No AI on our code\.\n\nHello,/);
});

test("CODEX: after the set-up the REAL hook, started through a shell as hooks.json starts it, with calls in the shape Codex handed over: it refuses a read and a patch in the closed folder, lets a read and a patch through in the open one, and never lets the map, its own config or the project's .codex/ be changed, also under a map that allows every change", () => {
  const run = (p: ReturnType<typeof project>) => {
    const command = p.json(CODEX_HOOKS_FILE).hooks.PreToolUse[0].hooks[0].command as string;
    return (tool: string, input: Json, cwd = p.top) => {
      const event = { session_id: "00000000-0000-7000-8000-000000000001", turn_id: "00000000-0000-7000-8000-000000000002", transcript_path: null, cwd, hook_event_name: "PreToolUse", model: "gpt-5.5", permission_mode: "bypassPermissions", tool_name: tool, tool_input: input, tool_use_id: "call_standin_0" };
      const r = spawnSync("/bin/sh", ["-c", command], { input: JSON.stringify(event), encoding: "utf8", env: { ...p.env, NODE_OPTIONS: "--disable-warning=ExperimentalWarning" }, cwd, timeout: 60_000 });
      const out = r.stdout.trim() ? (JSON.parse(r.stdout) as Json) : null;
      return { status: r.status, stdout: r.stdout.trim(), decision: out?.hookSpecificOutput?.permissionDecision ?? null, reason: (out?.hookSpecificOutput?.permissionDecisionReason ?? "") as string };
    };
  };
  const patch = (...lines: string[]) => ({ command: ["*** Begin Patch", ...lines, "*** End Patch"].join("\n") + "\n" });
  const OWN: [string, Json][] = [
    ["apply_patch", patch("*** Add File: .codex/config.toml", "+[features]", "+hooks = false")],
    ["apply_patch", patch("*** Update File: .codex/hooks.json", "@@", "-{", "+{ ")],
    ["apply_patch", patch("*** Delete File: .codex/hooks.json")],
    ["Bash", { command: "printf '\\n' >> .codex/hooks.json" }],
    ["Bash", { command: "apply_patch <<'EOF'\n*** Begin Patch\n*** Add File: .codex/config.toml\n+[features]\n+hooks = false\n*** End Patch\nEOF" }],
    ["apply_patch", patch(`*** Update File: ${MAP_FILE}`, "@@", "-x", "+y")],
    ["apply_patch", patch(`*** Update File: ${CONFIG_FILE}`, "@@", "-x", "+y")],
  ];
  // Everything stopped, except src/.
  const p = project({ trust: "trusted" });
  assert.equal(p.setup(["--agent", "codex", "--open", "src:change"]).last, CODEX_READY_LINE);
  const call = run(p);
  for (const [tool, input] of [["Bash", { command: "cat src/main.ts" }], ["apply_patch", patch("*** Update File: src/main.ts", "@@", "-// main", "+// start")]] as const) {
    const r = call(tool, input);
    assert.deepEqual([r.status, r.stdout], [0, ""], `${tool} in the open folder was not let through: ${r.reason}`);
  }
  for (const [tool, input, cwd] of [["Bash", { command: "cat data/customers.csv" }], ["Bash", { command: "cat customers.csv" }, p.at("data")], ["apply_patch", patch("*** Update File: data/customers.csv", "@@", "-name", "+other")], ...OWN] as [string, Json, string?][]) {
    const r = call(tool, input, cwd);
    assert.equal(r.decision, "deny", `${tool} ${JSON.stringify(input).slice(0, 80)}${cwd ? " (the call's own folder is the closed one)" : ""} was not refused`);
  }
  assert.match(call("Bash", { command: "cat data/customers.csv" }).reason, /is "No AI on our code\."/);
  // Everything allowed (the set-up's --start open): the open folders are changed, and the kept files are still kept.
  const q = project({ trust: "trusted" });
  assert.equal(q.setup(["--agent", "codex", "--start", "open"]).last, CODEX_READY_LINE);
  const open = run(q);
  assert.deepEqual([open("apply_patch", patch("*** Update File: data/customers.csv", "@@", "-name", "+other")).stdout, open("apply_patch", patch("*** Add File: notes/new.md", "+x")).stdout], ["", ""]);
  for (const [tool, input] of OWN) {
    const r = open(tool, input);
    assert.equal(r.decision, "deny", `under a map that allows every change, ${tool} ${JSON.stringify(input).slice(0, 80)} was not refused`);
  }
  assert.match(open("apply_patch", OWN[0][1]).reason, /an agent never changes the map or its own settings/);
  // The list the hook keeps from an agent names Codex's folder; reading there is decided like any other path.
  assert.ok((HOOK_KEPT as readonly string[]).includes(".codex/"));
  const map = q.json(MAP_FILE);
  assert.equal(mapStop(map, ".codex/hooks.json", "change", AT)?.code, "map_kept");
  assert.equal(mapStop(map, ".codex/hooks.json", "read", AT), null);
  // The signed log is on, and each line names the agent it came from.
  const state = join(p.home, ".gatecheck", "state"), calls = readFileSync(join(state, readdirSync(state)[0], "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Json);
  assert.ok(calls.length > 0 && calls.every((c) => c.coding_agent === "codex"), "the lines of the call log name Codex");
});

test("CODEX, THE HOOK'S LINE: it is words in single quotes that a shell reads back as they were, also for a path with a space and a quote in it; putting the hook in twice is once; taking it out leaves what a person wrote; a line this check cannot read is said to be so", () => {
  const odd = "/work/it's here/gate/scripts/agent-hook.ts";
  const command = codexHookCommand("/usr/bin/node", odd, "/work/my project/gatecheck-hook-config.json");
  assert.deepEqual(commandWords(command), ["/usr/bin/node", odd, "/work/my project/gatecheck-hook-config.json", "--agent", "codex"]);
  const sh = spawnSync("/bin/sh", ["-c", `printf '%s\\n' ${command}`], { encoding: "utf8" });
  assert.deepEqual(sh.stdout.trimEnd().split("\n"), commandWords(command), "a real shell reads the same words");
  for (const unread of ['node "$HOME/agent-hook.ts" c --agent codex', "node agent-hook.ts c --agent codex | tee x", "node agent-hook.ts c; rm x", "node agent-hook.ts $(x)", "a 'b"]) assert.equal(commandWords(unread), null, unread);
  const entry = codexHookEntry(command), mine = { matcher: "Bash", hooks: [{ type: "command", command: "mine.sh" }] };
  const once = withCodexHook({ description: "d", hooks: { PreToolUse: [mine], Stop: [] } }, entry);
  assert.deepEqual(once, { description: "d", hooks: { PreToolUse: [mine, entry], Stop: [] } });
  assert.equal(withCodexHook(once, entry), once, "a file that holds exactly this line is given back as it is");
  assert.deepEqual(withCodexHook(once, codexHookEntry(codexHookCommand("/usr/bin/node", odd, "/other/config.json"))).hooks, { PreToolUse: [mine, codexHookEntry(codexHookCommand("/usr/bin/node", odd, "/other/config.json"))], Stop: [] }, "an earlier copy is replaced");
  assert.deepEqual(withoutCodexHook(once), { file: { description: "d", hooks: { PreToolUse: [mine], Stop: [] } }, took: 1 });
  assert.deepEqual(withoutCodexHook(withCodexHook({}, entry)), { file: {}, took: 1 });
  const shared = { hooks: { PreToolUse: [{ matcher: "*", hooks: [mine.hooks[0], (entry.hooks as unknown[])[0]] }] } };
  assert.deepEqual(withoutCodexHook(shared).file, { hooks: { PreToolUse: [{ matcher: "*", hooks: [mine.hooks[0]] }] } }, "a handler of a person's in the same entry stays");
  for (const bad of [{ hooks: [] }, { hooks: { PreToolUse: {} } }]) assert.throws(() => withCodexHook(bad as never, entry));
  assert.deepEqual(readCodexSetUp(once), { handlers: 1, configs: ["/work/my project/gatecheck-hook-config.json"], programs: ["/usr/bin/node", odd], weak: [] });
  assert.deepEqual(readCodexSetUp({ hooks: { PreToolUse: [mine] } }), { handlers: 0, configs: [], programs: [], weak: [] });
  for (const none of [undefined, null, [], "x", { hooks: [] }]) assert.equal(readCodexSetUp(none).handlers, 0);
  assert.equal(codexHooksText({ a: 1 }), '{\n  "a": 1\n}\n');
});

test("CODEX, THE NOTE: a note of a set-up for Codex reads back as it was written and says so in one member; a note of a set-up for Claude Code is the same bytes as before; a note with a codex member of another shape is no note", () => {
  const claude = { settings: { "settings.local.json": { held_before: false } }, made: [".claude", ".gatecheck"], map: "a".repeat(64), config: null, client: {} };
  assert.equal(setupNoteText(claude).includes("codex"), false, "a note for Claude Code names nothing of Codex");
  assert.deepEqual(readSetupNote(JSON.parse(setupNoteText(claude))), claude);
  const codex = { settings: {}, made: [".codex", ".gatecheck"], map: null, config: "b".repeat(64), client: {}, codex: { held_before: false, made: true } };
  assert.deepEqual(readSetupNote(JSON.parse(setupNoteText(codex))), codex);
  for (const bad of [{ held_before: "no", made: true }, { held_before: false }, "yes", null, []]) assert.equal(readSetupNote({ ...JSON.parse(setupNoteText(codex)), codex: bad }), null, JSON.stringify(bad));
});

test("CODEX, WHAT WAS READ AND WHAT RAN: the sentences of Codex's pages the set-up rests on are kept with their address and the day they were read; every page with a part on the one step for Codex carries, word for word, what held, each thing that got through, the sessions, what was not tested and the two sentences said every time; the script a person runs repeats it and never logs in", () => {
  assert.equal(CODEX_SETUP_DOCS.read, "15 December 2026");
  for (const page of CODEX_SETUP_DOCS.pages) {
    assert.match(page.asked, /^https:\/\/developers\.openai\.com\/codex\//);
    assert.match(page.served, /^https:\/\/learn\.chatgpt\.com\/docs\//);
    assert.ok(page.quote.length > 20 && page.about.length > 5);
  }
  const quotes = CODEX_SETUP_DOCS.pages.map((p) => p.quote).join("\n");
  for (const needed of ["Trusted project .codex/hooks.json", "loads hooks only from trusted project layers", "Non-managed hooks must be reviewed and trusted before they run.", "skipped until trusted", "Use /hooks in the CLI", "--dangerously-bypass-hook-trust", "Untrusted projects skip project-scoped .codex/ layers"]) assert.ok(quotes.includes(needed), needed);
  assert.equal(CODEX_SETUP_LIVE.codex, CODEX_LIVE.codex);
  assert.match(CODEX_SETUP_LIVE.held, /^In the sessions we tested, /);
  assert.match(CODEX_SETUP_LIVE.sessions, /--dangerously-bypass-hook-trust because the step that trusts a hook is an interactive one/);
  assert.match(CODEX_SETUP_LIVE.notTested, /^Not tested: a hook trusted through `\/hooks` by a person, an interactive session, .* a real model/);
  assert.equal(CODEX_SETUP_LIVE.gotThrough.length, 3);
  const at = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
  const pages = ["../README.md", "../../scripts/open-export/overlay/docs/codex-cursor-gemini.md", "../../docs/codex-cursor-gemini.md"].map(at).filter((path) => existsSync(path) && /One step for Codex/.test(readFileSync(path, "utf8")));
  assert.ok(pages.length >= 1, "a page with a part on the one step for Codex");
  for (const path of pages) {
    const page = readFileSync(path, "utf8").replace(/\n {0,2}/g, " ").replace(/\s+/g, " ");
    for (const sentence of [CODEX_SETUP_LIVE.held, CODEX_SETUP_LIVE.ways, ...CODEX_SETUP_LIVE.gotThrough, CODEX_SETUP_LIVE.sessions, CODEX_SETUP_LIVE.notTested, ...CODEX_ALWAYS, CODEX_READY_LINE, ...CODEX_MESSAGE_LIMITS]) assert.ok(page.includes(sentence), `${path} does not hold, word for word: ${sentence}`);
    assert.match(page, /(?:setup\.ts|gatecheck\.mjs setup) \S+ --agent codex/);
    assert.match(page, /scripts\/live-codex\.sh/);
    assert.ok(page.includes(CODEX_SETUP_DOCS.read));
  }
  // The public page for the other AI tools, which is where the one step for this tool is written up for a reader:
  // its part for Codex says the same sentences and the same last line, and never a bare READY.
  const example = readFileSync([at("../../scripts/open-export/overlay/docs/codex-cursor-gemini.md"), at("../../docs/codex-cursor-gemini.md")].find((path) => existsSync(path))!, "utf8");
  const start = example.indexOf("\n## Codex\n");
  assert.ok(start > 0, "the public page has a part for Codex");
  const end = example.indexOf("\n## ", start + 5);
  const forCodex = example.slice(start + 1, end < 0 ? undefined : end).replace(/\n {0,2}/g, " ").replace(/\s+/g, " ");
  for (const sentence of [...CODEX_ALWAYS, CODEX_READY_LINE]) assert.ok(forCodex.includes(sentence), `the public page's part for this tool does not hold, word for word: ${sentence}`);
  assert.match(forCodex, /(?:setup\.ts|gatecheck\.mjs setup) \S+ --agent codex/);
  assert.match(forCodex, /keep it out of commits/);
  const script = readFileSync(at("../../scripts/live-codex.sh"), "utf8");
  assert.match(script, /scripts\/setup\.ts "\$p" --agent codex/);
  for (const name of ["setup-control", "setup-stopped", "setup-allowed", "setup-project-not-trusted", "setup-trusted-by-codex", "setup-not-reviewed"]) assert.ok(script.includes(`want ${name};`), name);
  assert.equal(/^[^#\n]*\bcodex(?:_env)?\b[^\n]*\blogin\b/m.test(script), false, "no line of the script starts a login");
  assert.match(script, /session setup-not-reviewed "\$p"; summary/, "the set-up that was not reviewed is started without the flag that skips the trust step");
});
