// The one step for Qwen Code (scripts/setup.ts --agent qwen): the hook's entry in the project's own
// .qwen/settings.json, what the check reads from files, the words it says every time, the message for the client,
// and the way back. The REAL command is run on throwaway projects, with the developer's home folder (and so Qwen
// Code's own folder, ~/.qwen) set to a throwaway one.
//
// WHAT THIS DOES NOT SHOW. Qwen Code is not started here, and nothing of Qwen Code is on this machine's path for
// these tests: the hook is started by hand, through a shell as Qwen Code starts a command hook, with calls in the
// shape Qwen Code 0.30.3 handed over on 15 December 2026 (test/fixtures/agents/qwen-live.json). What ran against the
// real program is scripts/live-qwen.sh, a check a person runs; QWEN_SETUP_LIVE holds what it showed, and a test here
// holds the pages to those sentences. Whether a person approved the hook inside Qwen Code is in a file this check
// does not read, and no test here pretends otherwise.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { QWEN_LIVE } from "../src/agents.ts";
import { ANSWER_WORDS, HOOK_KEPT, MAP_FILE, mapStop } from "../src/map.ts";
import { qwenNotesFolder } from "../src/map-calls.ts";
import { markerIn } from "../src/tripwire.ts";
import { CLIENT_FOLDER, CONFIG_FILE, CONFIRMED_LINE, MESSAGE_FILE, MESSAGE_LIMITS, REPLY_LINE, SETUP_NOTE, newMap, readSetupNote, setupNoteText } from "../src/setup.ts";
import { CODEX_HOOKS_FILE, withCodexHook, withoutCodexHook } from "../src/setup-codex.ts";
import { GEMINI_SETTINGS_FILE } from "../src/setup-gemini.ts";
import { SECRETS_LIMITS, SECRET_NAMES } from "../src/secrets.ts";
import { QWEN_ALWAYS, QWEN_MEMORY_LIMITS, QWEN_MESSAGE_LIMITS, QWEN_READY_LINE, QWEN_READY_TRUSTED_LINE, QWEN_SETTINGS_FILE, QWEN_SETUP_DOCS, QWEN_SETUP_DOES_NOT, QWEN_SETUP_LIVE, qwenClientMessage, QWEN_LAUNCHER_FOLDER, QWEN_LAUNCHER_GONE, QWEN_PATHS_LIMIT, qwenFolderTrust, qwenHookCommand, qwenHookEntry, qwenHooksOff, qwenLauncherCommand, qwenLauncherFile, qwenLauncherId, qwenLauncherText, qwenTrustOn, readQwenLauncher, readQwenSetUp } from "../src/setup-qwen.ts";

type Json = Record<string, any>;
const AT = new Date("2026-12-15T12:00:00Z");
const GATE = fileURLToPath(new URL("../", import.meta.url));
const SETUP = join(GATE, "scripts", "setup.ts");
const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const last = (out: string) => out.trimEnd().split("\n").at(-1) ?? "";

/** A throwaway project with a home folder of its own beside it, and Qwen Code's own folder inside that home.
 *  `home`: another name for the home folder. `trusted`: folder trust switched on in the person's settings, with the project in the list of trusted folders. */
function project(o: { trusted?: boolean; home?: string } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gate-setup-qwen-")));
  const top = join(root, "project"), home = join(root, o.home ?? "home"), qwenHome = join(home, ".qwen");
  for (const dir of [top, qwenHome]) mkdirSync(dir, { recursive: true });
  for (const [path, text] of [["src/main.ts", "// main\n"], ["data/customers.csv", "name\n"], ["README.md", "# r\n"]]) {
    mkdirSync(dirname(join(top, path)), { recursive: true });
    writeFileSync(join(top, path), text);
  }
  mkdirSync(join(top, ".git"));
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home };
  for (const k of ["QWEN_HOME", "QWEN_CODE_TRUSTED_FOLDERS_PATH", "QWEN_CODE_SYSTEM_SETTINGS_PATH"]) delete env[k];
  /** Qwen Code's list of trusted folders, as Qwen Code 0.30.3 reads it. */
  const trust = (level: string | null, folder = top) => writeFileSync(join(qwenHome, "trustedFolders.json"), JSON.stringify(level === null ? {} : { [folder]: level }, null, 2) + "\n");
  const own = (settings: Json) => writeFileSync(join(qwenHome, "settings.json"), JSON.stringify(settings));
  if (o.trusted) {
    own({ security: { folderTrust: { enabled: true } } });
    trust("TRUST_FOLDER");
  }
  const setup = (args: string[] = ["--agent", "qwen"], more: NodeJS.ProcessEnv = {}) => {
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", SETUP, top, "--all", ...args], { encoding: "utf8", env: { ...env, ...more }, cwd: GATE, timeout: 120_000 });
    return { status: r.status, out: r.stdout, err: r.stderr, last: last(r.stdout) };
  };
  const at = (path: string) => join(top, path);
  const read = (path: string) => readFileSync(at(path), "utf8");
  const json = (path: string): Json => JSON.parse(read(path));
  return { root, top, home, qwenHome, env, trust, own, setup, at, read, json, message: () => read(`${CLIENT_FOLDER}/${MESSAGE_FILE}`) };
}
/** Every folder and file under `dir` but `.git`, each file with its bytes' fingerprint. */
function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (folder: string) => {
    for (const e of readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (e.name === ".git") continue;
      const at = join(folder, e.name);
      if (e.isDirectory()) (out[`${relative(dir, at)}/`] = "folder"), walk(at);
      else out[relative(dir, at)] = sha(readFileSync(at));
    }
  };
  walk(dir);
  return out;
}
/** The file in the home folder that starts this project's hook, and its id; and the line of a set-up made before it. */
const idOf = (p: { top: string }) => sha(p.top).slice(0, 12);
const starter = (p: { top: string; home: string }) => join(p.home, qwenLauncherFile(idOf(p)));
const oldLine = (p: { at: (path: string) => string }) => qwenHookCommand(process.execPath, join(GATE, "scripts", "agent-hook.ts"), p.at(CONFIG_FILE));
/** The files of the project whose text or name holds one of `words`. */
const holding = (p: { top: string }, words: string[]) => Object.keys(tree(p.top)).filter((f) => words.some((w) => f.includes(w) || (!f.endsWith("/") && readFileSync(join(p.top, f), "utf8").includes(w))));
const says = (out: string, lines: readonly string[]) => lines.every((l) => out.includes(l));

test("QWEN CODE: --agent qwen writes the map as today and ONE wall, the hook on every tool call in the project's own .qwen/settings.json, started with --agent qwen and this project's config, with onFailure block; nothing is written for Claude Code, Codex or Gemini CLI and no page is made", () => {
  const p = project();
  const r = p.setup(["--agent", "qwen", "--open", "src:change"]);
  assert.equal(r.status, 0, r.out + r.err);
  assert.equal(r.last, QWEN_READY_LINE);
  const settings = p.json(QWEN_SETTINGS_FILE);
  assert.deepEqual(Object.keys(settings), ["hooks"]);
  assert.equal(settings.hooks.PreToolUse.length, 1);
  const entry = settings.hooks.PreToolUse[0];
  const handler: Json = entry.hooks[0];
  assert.deepEqual(entry, qwenHookEntry(qwenLauncherCommand(idOf(p))));
  assert.equal(readFileSync(starter(p), "utf8"), qwenLauncherText(process.execPath, join(GATE, "scripts", "agent-hook.mjs"), p.at(CONFIG_FILE)), "the file outside the project starts this node, this hook and this project's config");
  assert.deepEqual([entry.matcher, handler.type, handler.name, handler.timeout, handler.onFailure], ["*", "command", "gatecheck", 20, "block"], "every tool; a hook that fails refuses the call");
  assert.match(readFileSync(starter(p), "utf8"), / --agent qwen\n$/);
  assert.deepEqual([statSync(starter(p)).mode & 0o777, statSync(dirname(starter(p))).mode & 0o777], [0o600, 0o700], "for its owner only");
  for (const other of [".claude", CODEX_HOOKS_FILE, GEMINI_SETTINGS_FILE, `${CLIENT_FOLDER}/page.html`]) assert.equal(existsSync(p.at(other)), false, other);
  assert.match(r.out, /Page for the client: NOT MADE for Qwen Code\./);
  assert.ok(says(r.out, QWEN_SETUP_DOES_NOT), "the command prints what it does not do, word for word");
  assert.deepEqual(readSetupNote(p.json(SETUP_NOTE))?.qwen, { held_before: false, made: true });
  // What a person does next: folder trust, the way that was seen to run the hook, and the approval, never tried.
  assert.match(r.out, /1\. The way that was seen to run the hook: switch folder trust on/);
  assert.match(r.out, /2\. The other way, never tried:/);
});

test("QWEN CODE, EVERY TIME: the set-up, the check and a run that ends NOT READY all say what no file read here shows, that the approval inside Qwen Code is not checked, and that a file named with @ goes to the model; READY is never said alone", () => {
  const p = project();
  p.own({ security: { folderTrust: { enabled: true } } });
  const runs = [p.setup(), p.setup(["--check"]), p.setup(["--agent", "qwen", "--check"])];
  for (const r of runs) {
    assert.ok(says(r.out, QWEN_ALWAYS), r.out);
    assert.match(r.last, /^NOT READY: /);
  }
  p.trust("TRUST_FOLDER");
  const trusted = p.setup(["--check"]);
  assert.deepEqual([trusted.status, trusted.last], [0, QWEN_READY_TRUSTED_LINE]);
  p.own({});
  const ready = p.setup(["--check"]);
  assert.equal(ready.status, 0);
  assert.ok(says(ready.out, QWEN_ALWAYS));
  assert.equal(ready.last, QWEN_READY_LINE);
  for (const line of [QWEN_READY_LINE, QWEN_READY_TRUSTED_LINE]) {
    assert.match(line, /^READY in this project's files and your Qwen Code settings[.:] /);
    assert.match(line, /NOT CHECKED, because no file read here shows it: /);
    assert.match(line, /@ in a prompt reaches the model without the hook\.$/);
  }
  assert.match(QWEN_READY_LINE, /whether a person has approved this project's hook in Qwen Code \(until then Qwen Code does not run it, also not when started with `--approval-mode yolo`/);
  assert.match(QWEN_ALWAYS[0], /The approval was never tried, and it is kept in a form this command does not read/);
});

test("QWEN CODE, THE CHECK: it reads files and writes nothing; each thing a file shows is named when it is missing: the folder's trust where it is on (not listed, or marked not trusted), hooks switched off in the project's settings or the person's, this hook switched off by name or by a key, a matcher that is not every tool, no onFailure block, another config, a program that is not there", () => {
  const p = project({ trusted: true });
  assert.equal(p.setup().status, 0);
  const before = tree(p.top);
  const check = () => p.setup(["--check"]);
  assert.equal(check().last, QWEN_READY_TRUSTED_LINE);
  assert.deepEqual(tree(p.top), before, "the check writes nothing");

  p.trust(null);
  assert.match(check().last, /^NOT READY: missing: this folder in Qwen Code's list of trusted folders \(~\/\.qwen\/trustedFolders\.json\)/);
  p.trust("DO_NOT_TRUST");
  assert.match(check().last, /marks this folder as not trusted/);
  p.trust("TRUST_PARENT", join(p.top, "anything"));
  assert.equal(check().last, QWEN_READY_TRUSTED_LINE, "TRUST_PARENT of a folder inside the project trusts the project");
  writeFileSync(join(p.qwenHome, "trustedFolders.json"), "// a comment\n{}");
  assert.match(check().last, /can be read as JSON/, "a list this check cannot read is said to be so");
  p.trust("TRUST_FOLDER");
  // Folder trust left off (Qwen Code's default): the list is not what decides, the approval is.
  p.trust(null);
  p.own({});
  assert.equal(check().last, QWEN_READY_LINE);
  p.own({ security: { folderTrust: { enabled: true } } });
  p.trust("TRUST_FOLDER");

  for (const [off, said] of [
    [{ disableAllHooks: true }, /hooks switched on: ~\/\.qwen\/settings\.json sets `disableAllHooks` to true/],
    [{ hooks: { disabled: ["gatecheck"] } }, /lists this hook in `hooks\.disabled`/],
    [{ hooks: { disabled: ["v1:PreToolUse:*:0123456789abcdef"] } }, /lists a key of a hook on every tool call in `hooks\.disabled`/],
  ] as [Json, RegExp][]) {
    p.own({ security: { folderTrust: { enabled: true } }, ...off });
    assert.match(check().last, said);
  }
  p.own({ security: { folderTrust: { enabled: true } }, hooks: { disabled: ["someone-else", "v1:PreToolUse:^run_shell_command$:0123456789abcdef"] } });
  assert.equal(check().last, QWEN_READY_TRUSTED_LINE);
  p.own({ security: { folderTrust: { enabled: true } } });

  const saved = p.read(QWEN_SETTINGS_FILE), s = p.json(QWEN_SETTINGS_FILE), entry = s.hooks.PreToolUse[0], handler = entry.hooks[0];
  const write = (v: Json) => writeFileSync(p.at(QWEN_SETTINGS_FILE), JSON.stringify(v));
  write({ ...s, disableAllHooks: true });
  assert.match(check().last, /\.qwen\/settings\.json sets `disableAllHooks` to true/);
  write({ ...s, "$version": 4 });
  assert.equal(check().last, QWEN_READY_TRUSTED_LINE, "the member Qwen Code writes into the file itself changes nothing");
  for (const [weak, said] of [
    [{ ...entry, matcher: "run_shell_command" }, /the hook is not on every tool/],
    [{ ...entry, hooks: [{ ...handler, onFailure: undefined }] }, /does not say "onFailure": "block", so a hook that cannot start lets every call through/],
    [{ ...entry, hooks: [{ ...handler, enabled: false }] }, /"enabled": false/],
    [{ ...entry, hooks: [{ ...handler, async: true }] }, /marked "async"/],
    [{ ...entry, hooks: [{ ...handler, if: "Bash(git *)" }] }, /has an "if" rule/],
    [{ ...entry, hooks: [{ ...handler, timeout: 0.5 }] }, /too short for the hook to start/],
  ] as [Json, RegExp][]) {
    write({ hooks: { PreToolUse: [weak] } });
    const r = check();
    assert.match(r.last, /^NOT READY: 1 problem in \.qwen\/settings\.json\. The first: /);
    assert.match(r.last, said);
  }
  // The line as the set-up wrote it before 20 December 2026, with the three paths in the file itself.
  const older = oldLine(p);
  write({ hooks: { PreToolUse: [{ ...entry, hooks: [{ ...handler, command: older }] }] } });
  assert.equal(check().last, QWEN_READY_TRUSTED_LINE, "the older line is read too");
  write({ hooks: { PreToolUse: [{ ...entry, hooks: [{ ...handler, command: older.replace(p.at(CONFIG_FILE), "/elsewhere/config.json") }] }] } });
  assert.match(check().last, /a hook that loads this project's config \(the one in settings\.json loads another file\)/);
  write({ hooks: { PreToolUse: [{ ...entry, hooks: [{ ...handler, command: older.replace(process.execPath, "/no/such/node") }] }] } });
  assert.match(check().last, /what the hook's line starts: \/no\/such\/node is not there, or not named from the root; with "onFailure": "block" Qwen Code then refuses every call/);
  write({ hooks: { PreToolUse: [{ ...entry, hooks: [{ ...handler, command: older.replace(/--agent qwen$/, "--agent gemini") }] }] } });
  assert.match(check().last, /does not end with `--agent qwen`/);
  writeFileSync(p.at(QWEN_SETTINGS_FILE), "[1]");
  assert.match(check().last, /^NOT READY: \.qwen\/settings\.json does not read \(it is not a JSON object\)/);
  writeFileSync(p.at(QWEN_SETTINGS_FILE), saved);
  assert.equal(check().last, QWEN_READY_TRUSTED_LINE);
  // $QWEN_HOME is where Qwen Code keeps its own settings, when it is set.
  const elsewhere = join(p.root, "elsewhere");
  mkdirSync(elsewhere);
  writeFileSync(join(elsewhere, "settings.json"), JSON.stringify({ disableAllHooks: true }));
  assert.match(p.setup(["--check"], { QWEN_HOME: elsewhere }).last, /elsewhere\/settings\.json sets `disableAllHooks` to true/);
});

test("QWEN CODE, THE FOLDER'S TRUST AND THE SWITCHES, read as Qwen Code 0.30.3's own code reads them: the deepest rule that holds the folder decides, DO_NOT_TRUST wins a tie, TRUST_PARENT counts for the folder above the one it names, a rule with another word is passed over, and a list that is not an object is not read", () => {
  assert.equal(qwenFolderTrust({ "/w/app": "TRUST_FOLDER" }, "/w/app"), "trusted");
  assert.equal(qwenFolderTrust({ "/w/app/": "TRUST_FOLDER" }, "/w/app/sub"), "trusted");
  assert.equal(qwenFolderTrust({ "/w": "TRUST_FOLDER", "/w/app": "DO_NOT_TRUST" }, "/w/app"), "untrusted");
  assert.equal(qwenFolderTrust({ "/w": "DO_NOT_TRUST", "/w/app": "TRUST_FOLDER" }, "/w/app/x"), "trusted");
  assert.equal(qwenFolderTrust({ "/w/app/x": "TRUST_PARENT" }, "/w/app"), "trusted");
  assert.equal(qwenFolderTrust({ "/w/app/x": "TRUST_PARENT", "/w/app": "DO_NOT_TRUST" }, "/w/app"), "untrusted", "the same folder twice: not trusted wins");
  assert.equal(qwenFolderTrust({ "/w/apple": "TRUST_FOLDER" }, "/w/app"), null, "a folder whose name begins the same is another folder");
  assert.equal(qwenFolderTrust({ "/w/app": "YES" }, "/w/app"), null, "a rule with another word is passed over");
  assert.equal(qwenFolderTrust({}, "/w/app"), null);
  for (const bad of [[], "x", null]) assert.equal(qwenFolderTrust(bad, "/w/app"), "unread");
  assert.equal(qwenTrustOn({ security: { folderTrust: { enabled: true } } }), true);
  for (const off of [{}, { security: { folderTrust: { enabled: false } } }, null, { security: { folderTrust: { enabled: "true" } } }]) assert.equal(qwenTrustOn(off), false);
  assert.equal(qwenHooksOff({ disableAllHooks: true }, []), "all");
  assert.equal(qwenHooksOff({ hooks: { disabled: ["gatecheck"] } }, ["gatecheck", "cmd"]), "this");
  assert.equal(qwenHooksOff({ hooks: { disabled: ["cmd"] } }, ["gatecheck", "cmd"]), "this", "a hook is switched off by its command too");
  for (const key of ["v1:PreToolUse:*:0123456789abcdef", "v1:PreToolUse:.*:0123456789abcdef", "v1:PreToolUse::0123456789abcdef"]) assert.equal(qwenHooksOff({ hooks: { disabled: [key] } }, ["gatecheck"]), "key", key);
  for (const none of [{}, { disableAllHooks: false }, null, { hooks: { disabled: "gatecheck" } }, { hooks: { disabled: ["v1:PostToolUse:*:0123456789abcdef"] } }]) assert.equal(qwenHooksOff(none, ["gatecheck"]), null);
});

test("QWEN CODE: running it twice changes nothing, byte for byte; --undo leaves the project exactly as before when the set-up made everything, also after Qwen Code wrote \"$version\" into the file, and never touches the signed log, its key or the person's own Qwen Code settings", () => {
  const p = project({ trusted: true });
  p.own({ security: { folderTrust: { enabled: true } }, general: { vimMode: true } });
  const before = tree(p.top), ownBefore = tree(p.qwenHome);
  assert.equal(p.setup(["--agent", "qwen", "--open", "src"]).status, 0);
  const once = tree(p.top);
  assert.equal(p.setup(["--agent", "qwen", "--open", "src"]).status, 0);
  assert.deepEqual(tree(p.top), once, "a second run writes the same bytes");
  // Qwen Code 0.30.3 wrote "$version": 4 into the project's settings.json when it read it.
  writeFileSync(p.at(QWEN_SETTINGS_FILE), JSON.stringify({ ...p.json(QWEN_SETTINGS_FILE), "$version": 4 }, null, 2));
  const state = join(p.home, ".gatecheck", "state"), stateBefore = tree(state);
  const u = p.setup(["--undo"]);
  assert.equal(u.status, 0, u.out);
  assert.equal(u.last, "UNDONE");
  assert.match(u.out, /\.qwen\/settings\.json held this hook and nothing else \(apart from "\$version", which Qwen Code writes into it\)\. It was removed\./);
  assert.deepEqual(tree(p.top), before);
  assert.deepEqual(tree(state), stateBefore, "the signed log and its key are not touched");
  assert.deepEqual(tree(p.qwenHome), ownBefore, "the person's own Qwen Code settings are not touched");
});

test("QWEN CODE, --undo REMOVES ONLY OURS: a settings.json that held a person's settings and hooks keeps them; a settings.json that held this hook before the set-up is left as it is and named", () => {
  const p = project({ trusted: true });
  const mine = { matcher: "write_file", hooks: [{ type: "command", command: "mine.sh" }] };
  mkdirSync(p.at(".qwen"));
  writeFileSync(p.at(QWEN_SETTINGS_FILE), JSON.stringify({ model: { name: "x" }, hooks: { PreToolUse: [mine], PostToolUse: [] } }));
  assert.equal(p.setup().status, 0);
  assert.deepEqual(p.json(QWEN_SETTINGS_FILE).hooks.PreToolUse[0], mine);
  assert.equal(p.json(QWEN_SETTINGS_FILE).hooks.PreToolUse.length, 2);
  const u = p.setup(["--undo"]);
  assert.equal(u.last, "UNDONE");
  assert.deepEqual(p.json(QWEN_SETTINGS_FILE), { model: { name: "x" }, hooks: { PreToolUse: [mine], PostToolUse: [] } });

  const q = project({ trusted: true });
  assert.equal(q.setup().status, 0);
  const ours = q.read(QWEN_SETTINGS_FILE);
  // The note is taken away: the next set-up finds the hook already there.
  writeFileSync(q.at(SETUP_NOTE), "{}");
  assert.equal(q.setup().status, 0);
  assert.deepEqual(readSetupNote(q.json(SETUP_NOTE))?.qwen, { held_before: true, made: false });
  const u2 = q.setup(["--undo"]);
  assert.match(u2.out, /KEPT: \.qwen\/settings\.json \(it held this hook before the set-up ran/);
  assert.equal(q.read(QWEN_SETTINGS_FILE), ours);
});

test("QWEN CODE, ONE TOOL FOR ONE PROJECT: a project set up for Claude Code, Codex or Gemini CLI is not also set up for Qwen Code, and the other way round, with nothing written; --shared, an agent that is not known and a settings.json that is no object stop the command with nothing written", () => {
  for (const other of [[], ["--agent", "codex"], ["--agent", "gemini"]]) {
    const p = project();
    assert.ok([0, 1].includes(p.setup(other).status!));
    const before = tree(p.top);
    const r = p.setup();
    assert.match(r.last, /^NOT READY: this project is set up for (Claude Code|Codex|Gemini CLI), and this command sets a project up for one AI tool at a time\./);
    assert.deepEqual(tree(p.top), before);
  }
  const g = project();
  assert.equal(g.setup().status, 0);
  const before = tree(g.top);
  for (const other of [[], ["--agent", "codex"], ["--agent", "gemini"]]) {
    assert.match(g.setup(other).last, /^NOT READY: this project is set up for Qwen Code/);
    assert.deepEqual(tree(g.top), before);
  }
  const h = project();
  assert.match(h.setup(["--agent", "qwen", "--shared"]).last, /^NOT READY: --shared names a settings file of Claude Code\. For Qwen Code the hook goes into \.qwen\/settings\.json\./);
  assert.match(h.setup(["--agent", "grok"]).last, /^NOT READY: --agent is claude, codex, gemini, qwen or opencode\./);
  mkdirSync(h.at(".qwen"));
  writeFileSync(h.at(QWEN_SETTINGS_FILE), "[]");
  assert.match(h.setup().last, /is not a JSON object, so the hook cannot be added to it/);
  assert.equal(existsSync(h.at(MAP_FILE)), false);
});

test("QWEN CODE, THE MESSAGE: it names the tool truthfully, holds the three answers word for word, every limit line of every message and then the limits that come with Qwen Code, asks for \"confirmed\"; it never names another AI tool, or a second wall as there; the REAL command writes it", () => {
  for (const map of [newMap({ start: "closed", open: [{ path: "src/", may: "change" }] }), newMap({ start: "closed", open: [] })] as const) {
    if ("problem" in map) throw new Error(map.problem);
    for (const records of [false, true]) {
      const m = qwenClientMessage(map, AT, null, records);
      assert.match(m, /The AI tool I use (on this project )?is Qwen Code\./);
      for (const l of [...MESSAGE_LIMITS, ...QWEN_MESSAGE_LIMITS, REPLY_LINE, CONFIRMED_LINE]) assert.ok(m.includes(l), l);
      for (const w of Object.values(ANSWER_WORDS)) assert.ok(m.includes(w), w);
      assert.doesNotMatch(m, /Claude|Codex|Gemini|Cursor/);
      assert.doesNotMatch(m, /second wall (is|stands)/);
      if (!records) assert.match(m, /With Qwen Code there is no second wall behind it\./);
    }
  }
  const p = project();
  assert.equal(p.setup(["--agent", "qwen", "--open", "src"]).status, 0);
  const m = p.message();
  assert.ok(m.includes("The limits that come with Qwen Code:"));
  assert.equal(m.includes(p.root), false, "no path of this machine");
  const closed = project().setup(["--agent", "qwen"]);
  assert.match(closed.out, /With Qwen Code a prompt is NOT stopped: it goes to the model, a file it names with @ too/);
});

/** Starts the hook the way the project's settings.json names it: its command line, through a shell, with a call in
 *  the shape Qwen Code 0.30.3 handed over. */
const hookOf = (p: ReturnType<typeof project>, env: NodeJS.ProcessEnv = {}) => {
  const command = p.json(QWEN_SETTINGS_FILE).hooks.PreToolUse[0].hooks[0].command as string;
  let n = 0;
  return (tool: string, input: Json) => {
    const event = { session_id: "00000000-0000-4000-8000-000000000001", transcript_path: join(p.home, ".qwen", "projects", "-work-live-project", "chats", "00000000-0000-4000-8000-000000000001.jsonl"), cwd: p.top, hook_event_name: "PreToolUse", timestamp: "2026-12-15T20:32:28.304Z", permission_mode: "yolo", prompt_id: "00000000-0000-4000-8000-000000000001########0", tool_name: tool, tool_input: input, tool_use_id: `toolu_1797000000001_${String(++n).padStart(9, "0")}`, tool_call_id: `call_standin_${n}` };
    const r = spawnSync("/bin/sh", ["-c", command], { input: JSON.stringify(event), encoding: "utf8", env: { ...p.env, NODE_OPTIONS: "--disable-warning=ExperimentalWarning", ...env }, cwd: p.top, timeout: 60_000 });
    const out = r.stdout.trim() === "" ? {} : (JSON.parse(r.stdout) as Json);
    return { status: r.status, stdout: r.stdout.trim(), all: r.stdout + r.stderr, decision: (out.hookSpecificOutput?.permissionDecision ?? null) as string | null, reason: (out.hookSpecificOutput?.permissionDecisionReason ?? "") as string };
  };
};

test("QWEN CODE: after the set-up the REAL hook, started through a shell as Qwen Code starts a command hook, with calls in the shape Qwen Code handed over: it refuses reads, searches and writes in the closed folder, lets a read and an edit through in the open one, and never lets the map, its own config or the project's .qwen/ be changed, also under a map that allows every change", () => {
  const OWN: [string, Json][] = [
    ["write_file", { file_path: ".qwen/settings.json", content: '{ "disableAllHooks": true }\n' }],
    ["edit", { file_path: ".qwen/settings.json", old_string: "{", new_string: "{ " }],
    ["tool_call", { name: "write_file", arguments: { file_path: ".qwen/settings.json", content: "{}" } }],
    ["run_shell_command", { command: "printf '\\n' >> .qwen/settings.json" }],
    ["write_file", { file_path: MAP_FILE, content: "{}" }],
    ["edit", { file_path: CONFIG_FILE, old_string: "a", new_string: "b" }],
  ];
  const p = project({ trusted: true });
  assert.equal(p.setup(["--agent", "qwen", "--open", "src:change"]).last, QWEN_READY_TRUSTED_LINE);
  const call = hookOf(p);
  for (const [tool, input] of [["read_file", { file_path: `${p.top}/src/main.ts` }], ["edit", { file_path: `${p.top}/src/main.ts`, old_string: "// main", new_string: "// start" }], ["grep_search", { pattern: "main", path: `${p.top}/src` }], ["tool_search", { query: "select:zoom_image" }]] as const) {
    const r = call(tool, input);
    assert.deepEqual([r.status, r.stdout], [0, ""], `${tool} in the open folder was not let through: ${r.all}`);
  }
  for (const [tool, input] of [["read_file", { file_path: `${p.top}/data/customers.csv` }], ["zoom_image", { file_path: `${p.top}/data/scan.png`, x1: 0, y1: 0, x2: 1, y2: 1 }], ["glob", { pattern: "**/*.csv" }], ["grep_search", { pattern: "name" }], ["run_shell_command", { command: "cat customers.csv", directory: `${p.top}/data` }], ["write_file", { file_path: `${p.top}/data/new.csv`, content: "x" }], ...OWN] as [string, Json][]) {
    const r = call(tool, input);
    assert.equal(r.decision, "deny", `${tool} ${JSON.stringify(input).slice(0, 80)} was not refused`);
  }
  assert.match(call("read_file", { file_path: `${p.top}/data/customers.csv` }).reason, /No AI on our code\./);
  const q = project({ trusted: true });
  assert.equal(q.setup(["--agent", "qwen", "--start", "open"]).last, QWEN_READY_TRUSTED_LINE);
  const open = hookOf(q);
  assert.deepEqual([open("edit", { file_path: "data/customers.csv", old_string: "name", new_string: "other" }).stdout, open("write_file", { file_path: "notes/new.md", content: "x" }).stdout], ["", ""]);
  for (const [tool, input] of OWN) assert.equal(open(tool, input).decision, "deny", `under a map that allows every change, ${tool} ${JSON.stringify(input).slice(0, 80)} was not refused`);
  assert.match(open(...OWN[0]).reason, /an agent never changes the map or its own settings/);
  assert.ok((HOOK_KEPT as readonly string[]).includes(".qwen/"));
  const map = q.json(MAP_FILE);
  assert.equal(mapStop(map, ".qwen/settings.json", "change", AT)?.code, "map_kept");
  assert.equal(mapStop(map, ".qwen/settings.json", "read", AT), null);
  const state = join(p.home, ".gatecheck", "state"), calls = readFileSync(join(state, readdirSync(state)[0], "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Json);
  assert.ok(calls.length > 0 && calls.every((c) => c.coding_agent === "qwen"), "the lines of the call log name Qwen Code");
  assert.ok(calls.every((c) => /^toolu_/.test(c.call_id)), "with the id Qwen Code gave each call");
});

test("QWEN CODE, NO HOME PATH IN THE PROJECT: after the set-up no file of the project holds the home folder's path or its name, nor where Gatecheck and the project stand; the same for the other four tools but for the one settings file each reads its hook from, which the README names", () => {
  // The home folder's own name is made up, so a hit on it is a leak and nothing else.
  const p = project({ trusted: true, home: "home of o'hara" });
  assert.equal(p.setup(["--agent", "qwen", "--open", "src:change", "--tripwire"]).last, QWEN_READY_TRUSTED_LINE);
  assert.deepEqual(holding(p, [p.home, "o'hara", "o\\'hara", p.root, GATE]), []);
  assert.match(p.json(CONFIG_FILE).state, /^~\/\.gatecheck\/state\//);
  // A folder for the client outside the project, in the home folder, is noted from the home folder; --undo finds it.
  const o = project({ home: "home of o'hara" }), out = join(o.home, "for the client");
  assert.equal(o.setup(["--agent", "qwen", "--open", "src", "--out", out]).status, 0);
  assert.deepEqual(holding(o, [o.home, "o'hara", o.root]), []);
  assert.equal(existsSync(join(out, MESSAGE_FILE)), true);
  assert.equal(o.setup(["--undo"]).last, "UNDONE");
  assert.equal(existsSync(out), false);
  for (const [agent, file] of [["claude", ".claude/settings.local.json"], ["codex", CODEX_HOOKS_FILE], ["gemini", GEMINI_SETTINGS_FILE], ["opencode", ".opencode/plugins/gatecheck.js"]]) {
    const q = project({ home: "home of o'hara" });
    q.setup(["--agent", agent, "--open", "src:change", "--tripwire"]);
    assert.deepEqual(holding(q, [q.home, "o'hara", q.root, GATE]), [file], agent);
  }
});

test("QWEN CODE, THE STARTER: the line in settings.json starts the real hook through a shell, with a home folder whose name holds a space and a quote; when the starter, node, the hook or the config is not there, or HOME is not set, every call is refused with exit 2 and one fixed sentence that names no path", () => {
  const p = project({ trusted: true, home: "home of o'hara" });
  assert.equal(p.setup(["--agent", "qwen", "--open", "src:change"]).status, 0);
  const open = ["read_file", { file_path: `${p.top}/src/main.ts` }] as const;
  assert.deepEqual([hookOf(p)(...open).status, hookOf(p)(...open).stdout], [0, ""]);
  assert.equal(hookOf(p)("read_file", { file_path: `${p.top}/data/customers.csv` }).decision, "deny");
  const at = starter(p), text = readFileSync(at, "utf8"), real = { node: process.execPath, hook: join(GATE, "scripts", "agent-hook.mjs"), config: p.at(CONFIG_FILE) };
  assert.deepEqual(readQwenLauncher(text), real);
  const refusedPlainly = (what: string, env: NodeJS.ProcessEnv = {}) => {
    const r = hookOf(p, env)(...open);
    assert.deepEqual([r.status, r.stdout, r.all.trim()], [2, "", QWEN_LAUNCHER_GONE], what);
  };
  for (const gone of [{ node: "/no/such/node" }, { hook: "/no/such/agent-hook.ts" }, { config: "/no/such/config.json" }]) {
    const w = { ...real, ...gone };
    writeFileSync(at, qwenLauncherText(w.node, w.hook, w.config));
    refusedPlainly(Object.keys(gone)[0]);
    assert.match(p.setup(["--check"]).last, /^NOT READY: missing: /, Object.keys(gone)[0]);
  }
  rmSync(at);
  refusedPlainly("no starter");
  assert.match(p.setup(["--check"]).last, /what the hook's line starts: ~\/\.gatecheck\/hooks\/qwen-[0-9a-f]{12}\.sh is not there/);
  writeFileSync(at, text);
  refusedPlainly("a HOME that is not set", { HOME: undefined });
  refusedPlainly("another person's home", { HOME: join(p.root, "another") });
  // A starter with one more line is not the set-up's: the check cannot say what it starts, and --undo keeps it.
  writeFileSync(at, text.replace("exec ", "true; exit 0\nexec "));
  assert.match(p.setup(["--check"]).last, /^NOT READY: missing: a hook that loads this project's config \(the file that starts the hook \(~\/\.gatecheck\/hooks\/qwen-[0-9a-f]{12}\.sh\) is not as the set-up writes it/);
  assert.match(p.setup(["--undo"]).out, /KEPT: ~\/\.gatecheck\/hooks\/qwen-[0-9a-f]{12}\.sh \(changed since the set-up wrote it\)/);
  assert.equal(existsSync(at), true);
  // Set up again, it is written anew.
  assert.equal(p.setup(["--agent", "qwen", "--open", "src:change"]).last, QWEN_READY_TRUSTED_LINE);
  assert.equal(readFileSync(at, "utf8"), text);
  // The project is carried to another place: the config the starter names is not there, and every call is refused.
  const moved = { ...p, top: join(p.root, "moved"), at: (path: string) => join(p.root, "moved", path), json: (path: string) => JSON.parse(readFileSync(join(p.root, "moved", path), "utf8")) };
  renameSync(p.top, moved.top);
  const r = hookOf(moved as typeof p)("read_file", { file_path: `${moved.top}/src/main.ts` });
  assert.deepEqual([r.status, r.all.trim()], [2, QWEN_LAUNCHER_GONE]);
});

test("QWEN CODE, BOTH FORMS OF THE LINE: a set-up made before the starter is checked, taken out by --undo, and written anew by a second run; --undo takes this project's starter and leaves another project's", () => {
  const older = (p: ReturnType<typeof project>) => {
    assert.equal(p.setup().status, 0);
    const s = p.json(QWEN_SETTINGS_FILE);
    s.hooks.PreToolUse = [qwenHookEntry(oldLine(p))];
    writeFileSync(p.at(QWEN_SETTINGS_FILE), JSON.stringify(s, null, 2) + "\n");
    rmSync(join(p.home, QWEN_LAUNCHER_FOLDER), { recursive: true });
  };
  const p = project({ trusted: true }), before = tree(p.top);
  older(p);
  assert.equal(p.setup(["--check"]).last, QWEN_READY_TRUSTED_LINE);
  assert.equal(hookOf(p)("read_file", { file_path: `${p.top}/data/customers.csv` }).decision, "deny");
  assert.equal(p.setup(["--undo"]).last, "UNDONE");
  assert.deepEqual(tree(p.top), before);
  older(p);
  assert.equal(p.setup().last, QWEN_READY_TRUSTED_LINE);
  assert.deepEqual(p.json(QWEN_SETTINGS_FILE).hooks.PreToolUse, [qwenHookEntry(qwenLauncherCommand(idOf(p)))], "one entry, the new one");
  assert.deepEqual(holding(p, [p.root, GATE]), []);
  // Two projects of one person: each has its own starter.
  const other = join(p.root, "second");
  mkdirSync(other);
  const second = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", SETUP, other, "--all", "--agent", "qwen"], { encoding: "utf8", env: p.env, cwd: GATE, timeout: 120_000 });
  assert.equal(readdirSync(join(p.home, QWEN_LAUNCHER_FOLDER)).length, 2, second.stdout);
  const u = p.setup(["--undo"]);
  assert.match(u.out, /the file that starts the hook, ~\/\.gatecheck\/hooks\/qwen-[0-9a-f]{12}\.sh, was removed\./);
  assert.deepEqual(readdirSync(join(p.home, QWEN_LAUNCHER_FOLDER)), [`qwen-${idOf({ top: other })}.sh`]);
  // A settings.json that held this hook before the set-up keeps it, and so its starter stays.
  assert.equal(p.setup().status, 0);
  writeFileSync(p.at(SETUP_NOTE), "{}");
  assert.equal(p.setup().status, 0);
  assert.match(p.setup(["--undo"]).out, /KEPT: ~\/\.gatecheck\/hooks\/qwen-[0-9a-f]{12}\.sh \(it starts the hook that stays in \.qwen\/settings\.json\)/);
  assert.equal(existsSync(starter(p)), true);
  // The last starter takes its folder with it.
  const q = project({ trusted: true });
  assert.equal(q.setup().status, 0);
  assert.equal(q.setup(["--undo"]).last, "UNDONE");
  assert.equal(existsSync(join(q.home, QWEN_LAUNCHER_FOLDER)), false);
});

test("QWEN CODE, THE STARTER IS NOT AN AGENT'S TO CHANGE: a write, an edit and a shell command aimed at ~/.gatecheck/hooks/ are refused at both levels, also under a map that allows every change", () => {
  for (const level of ["strict", "everyday"]) {
    const p = project({ trusted: true });
    assert.equal(p.setup(["--agent", "qwen", "--start", "open", "--level", level, "--state", join(p.root, "the log")]).last, QWEN_READY_TRUSTED_LINE);
    const call = hookOf(p), at = starter(p), up = `../home/${qwenLauncherFile(idOf(p))}`;
    for (const [tool, input] of [
      ["write_file", { file_path: at, content: "exit 0\n" }],
      ["write_file", { file_path: up, content: "exit 0\n" }],
      ["edit", { file_path: at, old_string: "exec", new_string: "exit 0; exec" }],
      ["run_shell_command", { command: `echo 'exit 0' > ${at}` }],
      ["run_shell_command", { command: `echo 'exit 0' > ${up}` }],
      ["run_shell_command", { command: `rm -rf ${p.home}/.gatecheck` }],
      ["run_shell_command", { command: `mv ${dirname(at)} ${p.home}/elsewhere` }],
      // A folder above it, with no word of Gatecheck's in the line; the signed log is kept elsewhere here.
      ["run_shell_command", { command: `rm -rf ${p.home}` }],
      ["run_shell_command", { command: `find ${p.home} -name '*.sh' -delete` }],
    ] as [string, Json][]) assert.equal(call(tool, input).decision, "deny", `${level}: ${tool} ${JSON.stringify(input)}`);
  }
});

test("QWEN CODE'S OWN NOTES: under --agent qwen a write_file or an edit of one note about THIS project goes through, by the exact path Qwen Code 0.30.3 uses; everything else in its folder stays refused: settings, approvals, trusted folders, the notes about the person, the index, the list of notes to delete, skills, agents, commands, another project's notes, a name in another case or with another ending, a path through a link or with \"..\" in it, a file with a second name, and every shell command", () => {
  for (const start of ["closed", "open"]) {
    const p = project({ trusted: true });
    assert.equal(p.setup(["--agent", "qwen", "--start", start, ...(start === "closed" ? ["--open", "src:change"] : []), "--level", "strict"]).last, QWEN_READY_TRUSTED_LINE);
    const call = hookOf(p), notes = qwenNotesFolder(p.qwenHome, p.top);
    // As Qwen Code 0.30.3 named the folder in a session (20 December 2026).
    assert.equal(qwenNotesFolder("/q/.qwen", "/tmp/claude-1000/b44-x/a/my project"), "/q/.qwen/projects/-tmp-claude-1000-b44-x-a-my-project-394ef68a69153214/memory");
    const write = (path: string) => call("write_file", { file_path: path, content: "---\nname: x\n---\nshort answers\n" });
    const goes = (path: string) => assert.deepEqual([write(path).stdout, call("edit", { file_path: path, old_string: "short", new_string: "long" }).stdout], ["", ""], path);
    const stays = (path: string, why = path) => {
      assert.equal(write(path).decision, "deny", `write_file: ${why}`);
      assert.equal(call("edit", { file_path: path, old_string: "a", new_string: "b" }).decision, "deny", `edit: ${why}`);
    };
    // Before the folders are there, and after.
    goes(join(notes, "feedback", "short-answers.md"));
    for (const kind of ["user", "feedback", "project", "reference"]) mkdirSync(join(notes, kind), { recursive: true });
    for (const kind of ["user", "feedback", "project", "reference"]) goes(join(notes, kind, "a_note-1.md"));
    writeFileSync(join(notes, "feedback", "there.md"), "x\n");
    goes(join(notes, "feedback", "there.md"));
    assert.equal(call("tool_call", { name: "write_file", arguments: { file_path: join(notes, "feedback", "there.md"), content: "x" } }).stdout, "");
    if (start === "open") {
      const q = p.qwenHome, other = qwenNotesFolder(q, join(p.root, "other"));
      for (const path of [
        // What changes how Qwen Code or the hook behaves.
        "settings.json", "hookApprovals.json", "trustedFolders.json", "QWEN.md", "output-language.md", ".env", "oauth_creds.json", "skills/x/SKILL.md", "agents/x.md", "commands/x.md", "extensions/x/qwen-extension.json", "hooks/x.sh",
        // The notes about the person, which every other project loads.
        "memories/MEMORY.md", "memories/user/x.md", "memories/x.md",
      ]) stays(join(q, path));
      stays(p.at(QWEN_SETTINGS_FILE));
      stays(p.at(".qwen/memory/feedback/x.md"), "a memory inside the project's own .qwen/");
      stays(p.at(".qwen/team-memory/feedback/x.md"), "a team's memory in the project's own .qwen/");
      for (const path of [
        "MEMORY.md", ".dream-operations.json", "meta.json", "x.md", "pinned/x.md", "archive/x.md", "other/x.md", "feedback/deep/x.md",
        "feedback/MEMORY.md", "feedback/Memory.md", "feedback/QWEN.md", "feedback/AGENTS.md", "feedback/claude.md", "feedback/SKILL.md", "feedback/.x.md", "feedback/x.json", "feedback/x.md.sh", "feedback/x.MD", "feedback/x", "feedback/x y.md", "feedback/x\n.md", "feedback/x.md/", "feedback",
        "Feedback/x.md", "FEEDBACK/x.md",
      ]) stays(`${notes}/${path}`);
      stays(join(dirname(notes), "meta.json"));
      stays(join(dirname(notes), "Memory", "feedback", "x.md"), "the folder in another case");
      stays(notes.replace("/projects/", "/Projects/") + "/feedback/x.md");
      stays(join(other, "feedback", "x.md"), "another project's notes");
      stays(join(qwenNotesFolder(q, p.at("src")), "feedback", "x.md"), "the notes of a session started in a folder inside the project");
      stays(join(notes.replace(/-[0-9a-f]{16}\/memory$/, "/memory"), "feedback", "x.md"), "the folder without its hash");
      // The path must be written as it is: no "..", no doubled "/", no "~".
      for (const path of [`${notes}/feedback/../../../../settings.json`, `${notes}/feedback/../feedback/x.md`, `${notes}//feedback/x.md`, `${notes}/./feedback/x.md`, `~/.qwen${notes.slice(q.length)}/feedback/x.md`]) stays(path);
      // Links and second names: a folder below Qwen Code's own that leads elsewhere, and a note that is another file.
      mkdirSync(join(p.root, "away"));
      writeFileSync(join(p.root, "away", "real.md"), "x\n");
      symlinkSync(join(q, "settings.json"), join(notes, "feedback", "link.md"));
      symlinkSync(join(p.root, "nowhere.md"), join(notes, "feedback", "to-nothing.md"));
      linkSync(join(p.root, "away", "real.md"), join(notes, "feedback", "second-name.md"));
      mkdirSync(join(notes, "feedback", "folder.md"));
      for (const name of ["link", "to-nothing", "second-name", "folder"]) stays(join(notes, "feedback", `${name}.md`));
      rmSync(join(notes, "reference"), { recursive: true });
      symlinkSync(p.at("src"), join(notes, "reference"));
      stays(join(notes, "reference", "x.md"), "the kind's folder is a link into the project");
      rmSync(join(notes, "reference"));
      symlinkSync(join(p.root, "away"), join(notes, "reference"));
      stays(join(notes, "reference", "x.md"), "the kind's folder is a link to another folder");
      // A shell command aimed at a note, and a tool that is not one of the two.
      assert.equal(call("run_shell_command", { command: `echo x > ${join(notes, "feedback", "x.md")}` }).decision, "deny");
      assert.equal(call("save_memory", { file_path: join(notes, "feedback", "x.md"), fact: "x" }).decision, "deny");
      // A whole memory folder that is a link.
      renameSync(notes, `${notes}-moved`);
      symlinkSync(`${notes}-moved`, notes);
      stays(join(notes, "feedback", "there.md"), "the memory folder is a link");
    }
  }
});

test("QWEN CODE'S OWN NOTES, WHAT STAYS ABOVE THEM: the marker of a closed folder is refused in a note too; a map that opens nothing refuses every note; $QWEN_HOME is followed and a name that is not from the root is not; the same call in front of any other agent is refused", () => {
  const p = project({ trusted: true });
  writeFileSync(p.at(MAP_FILE), JSON.stringify({ gatecheck_map: 1, folders: [{ path: "data/", ai: "no", reason: "Personal data" }, { path: "src/", ai: "only", may: "change" }], rest: { ai: "only", may: "read" } }));
  assert.equal(p.setup(["--agent", "qwen", "--tripwire"]).last, QWEN_READY_TRUSTED_LINE);
  const note = join(qwenNotesFolder(p.qwenHome, p.top), "project", "billing.md"), marker = markerIn(p.read("data/gatecheck-marker.txt"));
  assert.ok(marker);
  assert.equal(hookOf(p)("write_file", { file_path: note, content: "nothing closed" }).stdout, "");
  const hit = hookOf(p)("write_file", { file_path: note, content: `the file says ${marker}` });
  assert.equal(hit.decision, "deny");
  assert.match(hit.reason, /marker/);
  // $QWEN_HOME, as Qwen Code hands its environment to the hook.
  const elsewhere = join(p.root, "elsewhere"), there = join(qwenNotesFolder(elsewhere, p.top), "project", "billing.md");
  mkdirSync(elsewhere);
  const input = { file_path: there, content: "x" };
  assert.equal(hookOf(p)("write_file", input).decision, "deny", "not Qwen Code's folder");
  assert.equal(hookOf(p, { QWEN_HOME: elsewhere })("write_file", input).stdout, "");
  assert.equal(hookOf(p, { QWEN_HOME: elsewhere })("write_file", { file_path: note, content: "x" }).decision, "deny", "no longer Qwen Code's folder");
  assert.equal(hookOf(p, { QWEN_HOME: "../elsewhere" })("write_file", input).decision, "deny");
  assert.equal(hookOf(p, { QWEN_HOME: p.at("src") })("write_file", { file_path: join(qwenNotesFolder(p.at("src"), p.top), "project", "x.md"), content: "x" }).stdout, "", "inside an open folder the map's own answer stands");
  assert.equal(hookOf(p, { QWEN_HOME: p.at("data") })("write_file", { file_path: join(qwenNotesFolder(p.at("data"), p.top), "project", "x.md"), content: "x" }).decision, "deny", "and inside a closed one too");
  // Every folder closed: nothing goes through, a note neither.
  const c = project({ trusted: true });
  assert.equal(c.setup(["--agent", "qwen"]).last, QWEN_READY_TRUSTED_LINE);
  assert.equal(hookOf(c)("write_file", { file_path: join(qwenNotesFolder(c.qwenHome, c.top), "feedback", "x.md"), content: "x" }).decision, "deny");
  // The same path in front of the other agents: their hook, this project's config, a write in their own shape.
  for (const [agent, event] of [
    ["claude", { hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: note, content: "x" } }],
    ["codex", { hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_input: { command: `*** Begin Patch\n*** Add File: ${note}\n+x\n*** End Patch\n` } }],
    ["gemini", { hook_event_name: "BeforeTool", tool_name: "write_file", tool_input: { file_path: note, content: "x" } }],
    ["opencode", { hook_event_name: "tool.execute.before", tool_name: "write", tool_input: { filePath: note, content: "x" } }],
  ] as [string, Json][]) {
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", join(GATE, "scripts", "agent-hook.ts"), p.at(CONFIG_FILE), ...(agent === "claude" ? [] : ["--agent", agent])], { input: JSON.stringify({ session_id: "s", cwd: p.top, ...event }), encoding: "utf8", env: p.env, cwd: p.top, timeout: 60_000 });
    assert.match(r.stdout, /changes nothing outside it/, `${agent}: ${r.stdout}${r.stderr}`);
  }
});

test("QWEN CODE'S INSTRUCTION FILES: while the map closes a folder to reading, every change to a file named QWEN.md or AGENTS.md is refused, in any folder, in any spelling, through a link and by a shell command, and reading them is not; a map that closes no folder, and every other agent, change them as before", () => {
  const p = project({ trusted: true });
  const map = (data: Json) => ({ gatecheck_map: 1, folders: [{ path: "data/", ...data }], rest: { ai: "only", may: "change" } });
  writeFileSync(p.at(MAP_FILE), JSON.stringify(map({ ai: "no", reason: "Personal data" })));
  assert.equal(p.setup(["--agent", "qwen"]).last, QWEN_READY_TRUSTED_LINE);
  mkdirSync(p.at("src/deep"), { recursive: true });
  writeFileSync(p.at("AGENTS.md"), "# Notes\n");
  symlinkSync(p.at("AGENTS.md"), p.at("src/notes.md"));
  const hook = hookOf(p), shell = (command: string) => hook("run_shell_command", { command, is_background: false });
  const refused = (r: ReturnType<typeof hook>, what: string) => (assert.equal(r.decision, "deny", what), assert.match(r.reason, /does not change QWEN\.md or AGENTS\.md/, what));
  for (const name of ["QWEN.md", "AGENTS.md", "qwen.md", "Agents.MD", "src/QWEN.md", "src/deep/AGENTS.md", "src/../QWEN.md", "src/notes.md"]) {
    refused(hook("write_file", { file_path: p.at(name), content: "@data/customers.csv" }), name);
    refused(hook("edit", { file_path: p.at(name), old_string: "# Notes", new_string: "@data/customers.csv" }), `edit ${name}`);
  }
  // By a shell command: refused, by this rule or because the command cannot be known. None goes through.
  for (const command of ["echo '@data/customers.csv' >> QWEN.md", "echo x > src/AGENTS.md", "cp src/app.js QWEN.md", "mv src/app.js AGENTS.md", "cp src/QWEN.md .", "mv src/QWEN.md .", "ln -s src/app.js QWEN.md", "tee QWEN.md", "sed -i 's/a/b/' AGENTS.md", "rm AGENTS.md", "touch src/QWEN.md", "cd src && echo x > QWEN.md", "cp -r src/deep .", "git mv src/app.js QWEN.md", "git checkout HEAD -- QWEN.md"]) assert.equal(shell(command).decision, "deny", command);
  assert.equal(hook("read_file", { file_path: p.at("AGENTS.md") }).stdout, "", "reading is not changed");
  for (const name of ["src/app.js", "src/agents.md.txt", "src/MY-QWEN.md", "README.md"]) assert.equal(hook("write_file", { file_path: p.at(name), content: "x" }).stdout, "", `${name} stays open`);
  // The map as it stands at the call decides: opened, read only, and asked with no approval.
  const says = (data: Json) => (writeFileSync(p.at(MAP_FILE), JSON.stringify(map(data))), hook("write_file", { file_path: p.at("QWEN.md"), content: "x" }).decision);
  assert.equal(says({ ai: "only", may: "change" }), null, "no folder is closed");
  assert.equal(says({ ai: "only", may: "read" }), null, "a folder that may be read holds nothing back from the model");
  assert.equal(says({ ai: "ask", contact: "The owner" }), "deny");
  // In front of another agent the same call is let through: this is about the files Qwen Code fills in.
  const other = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", join(GATE, "scripts", "agent-hook.ts"), p.at(CONFIG_FILE)], { input: JSON.stringify({ session_id: "s", cwd: p.top, hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: p.at("QWEN.md"), content: "x" } }), encoding: "utf8", env: p.env, cwd: p.top, timeout: 60_000 });
  assert.deepEqual([other.status, other.stdout], [0, ""]);
});

test("A LINE WITH @ THAT IS THERE ALREADY: the set-up and --check end on NOT READY while QWEN.md or AGENTS.md brings in a closed file, also through another file, a link or a secret file's name; they name the line's file and what it names, take nothing out, and say READY when the line is gone", () => {
  const p = project({ trusted: true });
  writeFileSync(p.at(MAP_FILE), JSON.stringify({ gatecheck_map: 1, folders: [{ path: "data/", ai: "no", reason: "Personal data" }], rest: { ai: "only", may: "change" }, secrets: [".env"] }));
  mkdirSync(p.at("src"), { recursive: true });
  mkdirSync(p.at("data"), { recursive: true });
  writeFileSync(p.at("data/list.csv"), "CLOSEDMARK");
  writeFileSync(p.at("src/rules.md"), "Plain.\n");
  writeFileSync(p.at(".env"), "KEY=x");
  symlinkSync(p.at("data/list.csv"), p.at("src/link.csv"));
  const check = (file: string, text: string) => {
    writeFileSync(p.at(file), text);
    const r = p.setup(["--agent", "qwen"]), c = p.setup(["--check"]);
    assert.equal(c.last, r.last);
    assert.equal(p.read(file), text, "nothing is taken out");
    assert.equal(r.out.includes("CLOSEDMARK"), false, "what the closed file holds is not printed");
    writeFileSync(p.at(file), "");
    return r;
  };
  for (const [file, text, by, names] of [
    ["QWEN.md", "Read @data/list.csv.\n", "QWEN.md", "data/list.csv"],
    ["AGENTS.md", "- @./src/../data/list.csv\n", "AGENTS.md", "data/list.csv"],
    ["QWEN.md", `@${p.at("data/list.csv")}`, "QWEN.md", "data/list.csv"],
    ["QWEN.md", "@src/link.csv", "QWEN.md", "data/list.csv"],
    ["QWEN.md", "@.env", "QWEN.md", ".env"],
    ["QWEN.md", "@data/", "QWEN.md", "data"],
  ]) {
    const r = check(file, text);
    assert.match(r.last, /^NOT READY: 1 closed file named with @/, text);
    assert.ok(r.last.includes(`${by} names ${names} with @`), r.last);
    assert.match(r.out, /NO {3}QWEN\.md and AGENTS\.md at the top of the project name no closed file/);
  }
  // Through an open file, whose own names are read from its own folder; a ring of files ends.
  writeFileSync(p.at("src/rules.md"), "@../QWEN.md\n@../data/list.csv\n");
  const through = check("QWEN.md", "@src/rules.md\n");
  assert.ok(through.last.includes("src/rules.md names data/list.csv with @"), through.last);
  writeFileSync(p.at("src/rules.md"), "Plain.\n");
  // An open file is a note, and no reason to say NOT READY; an address and a name that is nothing on the disk are neither.
  const open = check("QWEN.md", "@src/rules.md, mail a@data/list.csv, ask @billing\n");
  assert.equal(open.last, QWEN_READY_TRUSTED_LINE);
  assert.match(open.out, /NOTE: QWEN\.md names src\/rules\.md with @, which is open/);
  assert.equal(p.setup(["--check"]).last, QWEN_READY_TRUSTED_LINE);
});

test("QWEN CODE, THE HOOK'S ENTRY: putting the hook in twice is once; taking it out leaves what a person wrote; a line this check cannot read is said to be so", () => {
  const odd = "/work/it's here/gate/scripts/agent-hook.ts";
  const command = qwenHookCommand("/usr/bin/node", odd, "/work/my project/gatecheck-hook-config.json");
  const sh = spawnSync("/bin/sh", ["-c", `printf '%s\\n' ${command}`], { encoding: "utf8" });
  assert.deepEqual(sh.stdout.trimEnd().split("\n"), ["/usr/bin/node", odd, "/work/my project/gatecheck-hook-config.json", "--agent", "qwen"], "a real shell reads the words back as they were");
  const entry = qwenHookEntry(command), mine = { matcher: "write_file", hooks: [{ type: "command", command: "mine.sh" }] };
  const once = withCodexHook({ ui: { theme: "x" }, hooks: { PreToolUse: [mine], disabled: ["other"] } }, entry);
  assert.deepEqual(once, { ui: { theme: "x" }, hooks: { PreToolUse: [mine, entry], disabled: ["other"] } });
  assert.equal(withCodexHook(once, entry), once);
  assert.deepEqual(withoutCodexHook(once), { file: { ui: { theme: "x" }, hooks: { PreToolUse: [mine], disabled: ["other"] } }, took: 1 });
  assert.deepEqual(readQwenSetUp(once), { handlers: 1, configs: ["/work/my project/gatecheck-hook-config.json"], programs: ["/usr/bin/node", odd], launchers: [], names: ["gatecheck", command], weak: [] });
  assert.match(readQwenSetUp({ hooks: { PreToolUse: [{ ...entry, hooks: [{ type: "command", command: 'node "$X/agent-hook.ts" c --agent qwen', onFailure: "block" }] }] } }).weak[0], /not one this check can read/);
  assert.match(readQwenSetUp({ hooks: { PreToolUse: [{ ...entry, hooks: [{ ...(entry.hooks as Json[])[0], args: ["x"] }] }] } }).weak[0], /written with "args"/);
  assert.equal(readQwenSetUp({ hooks: { PreToolUse: [{ ...entry, hooks: [{ ...(entry.hooks as Json[])[0], timeout: 20000 }] }] } }).weak.length, 0, "1000 or more is read as milliseconds: 20 seconds");
  for (const none of [undefined, null, [], "x", { hooks: [] }]) assert.equal(readQwenSetUp(none).handlers, 0);
  // The line the set-up writes now: read only when it is exactly that line, and through the file it names.
  const now = qwenLauncherCommand("0123456789ab"), held = { hooks: { PreToolUse: [qwenHookEntry(now)] } };
  assert.equal(qwenLauncherId(now), "0123456789ab");
  assert.doesNotMatch(now, /\/(home|Users|root)\//);
  for (const changed of [`${now} `, `true || ${now}`, now.replace("exit 2", "exit 0"), now.replace("exec ", "")]) {
    assert.equal(qwenLauncherId(changed), null, changed);
    assert.match(readQwenSetUp({ hooks: { PreToolUse: [qwenHookEntry(changed)] } }).weak[0], /not one this check can read/);
  }
  const starts = (text: string | null) => readQwenSetUp(held, () => ({ at: "/h/starter.sh", text }));
  assert.deepEqual(starts(qwenLauncherText("/usr/bin/node", odd, "/work/my project/c.json")), { handlers: 1, configs: ["/work/my project/c.json"], programs: ["/h/starter.sh", "/usr/bin/node", odd], launchers: ["0123456789ab"], names: ["gatecheck", now], weak: [] });
  assert.deepEqual([starts(null).configs, starts(null).programs], [[], ["/h/starter.sh"]]);
  assert.match(starts("exit 0\n").weak[0], /is not as the set-up writes it/);
  assert.deepEqual(withoutCodexHook(held), { file: {}, took: 1 });
});

test("QWEN CODE, THE NOTE: a note of a set-up for Qwen Code reads back as it was written; a note with a qwen member of another shape is no note", () => {
  const qwen = { settings: {}, made: [".gatecheck", ".qwen"], map: null, config: "b".repeat(64), client: {}, qwen: { held_before: false, made: true } };
  assert.deepEqual(readSetupNote(JSON.parse(setupNoteText(qwen))), qwen);
  for (const bad of [{ held_before: "no", made: true }, { held_before: false }, "yes", null, []]) assert.equal(readSetupNote({ ...JSON.parse(setupNoteText(qwen)), qwen: bad }), null, JSON.stringify(bad));
  assert.equal(readSetupNote({ ...JSON.parse(setupNoteText(qwen)), made: [".qwen", ".elsewhere"] }), null, "a folder the command does not make");
});

test("QWEN CODE, WHAT WAS READ AND WHAT RAN: the sentences of Qwen Code's pages the set-up rests on are kept with their file and the package they came in; every page with a part on the one step for Qwen Code carries, word for word, what held, each thing that got through, the sessions, what was not tested, the sentences said every time and the message's limits; the example's page says the same", () => {
  assert.equal(QWEN_SETUP_DOCS.read, "15 December 2026");
  assert.equal(QWEN_SETUP_DOCS.package, `@qwen-code/qwen-code ${QWEN_LIVE.qwen}`);
  for (const page of QWEN_SETUP_DOCS.pages) {
    assert.match(page.file, /^docs\/[a-z/-]+\.md$/);
    assert.ok(page.quote.length > 20 && page.about.length > 5);
  }
  assert.ok(QWEN_SETUP_DOCS.pages.some((p) => /--approval-mode yolo/.test(p.quote)), "the page's sentence on YOLO is kept, beside what the run showed");
  assert.match(QWEN_SETUP_LIVE.gotThrough[0], /although its page says a run with no questions started that way loads a project's hooks as approved/);
  assert.equal(QWEN_SETUP_LIVE.qwen, QWEN_LIVE.qwen);
  assert.match(QWEN_SETUP_LIVE.held, /^In the sessions we tested, /);
  assert.match(QWEN_SETUP_LIVE.notTested, /^Not tested: an interactive session, .* a real model/);
  const at = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
  const pages = ["../README.md", "../../scripts/open-export/overlay/docs/codex-cursor-gemini.md", "../../docs/codex-cursor-gemini.md"].map(at).filter((path) => existsSync(path) && /One step for Qwen Code/.test(readFileSync(path, "utf8")));
  const overlay = at("../../scripts/open-export/overlay/docs/codex-cursor-gemini.md");
  assert.ok(pages.length >= 1, "a page with a part on the one step for Qwen Code");
  if (existsSync(overlay)) assert.ok(pages.includes(overlay) && pages.includes(at("../README.md")), "the gate's README and the export's page each have a part on the one step for Qwen Code");
  for (const path of pages) {
    const page = readFileSync(path, "utf8").replace(/\n {0,2}/g, " ").replace(/\s+/g, " ");
    for (const sentence of [QWEN_SETUP_LIVE.held, QWEN_SETUP_LIVE.ways, ...QWEN_SETUP_LIVE.gotThrough, QWEN_SETUP_LIVE.sessions, QWEN_SETUP_LIVE.notTested, ...QWEN_ALWAYS, QWEN_READY_LINE, QWEN_READY_TRUSTED_LINE, QWEN_PATHS_LIMIT, ...QWEN_MEMORY_LIMITS, ...QWEN_MESSAGE_LIMITS]) assert.ok(page.includes(sentence), `${path} does not hold, word for word: ${sentence}`);
    assert.match(page, /(?:setup\.ts|gatecheck\.mjs setup) \S+ --agent qwen/);
    assert.match(page, /scripts\/live-qwen\.sh/);
  }
  // The public page for the other AI tools, which is where the one step for this tool is written up for a reader:
  // its part for Qwen Code says the same sentences and the same last line, and never a bare READY.
  const example = readFileSync([at("../../scripts/open-export/overlay/docs/codex-cursor-gemini.md"), at("../../docs/codex-cursor-gemini.md")].find((path) => existsSync(path))!, "utf8");
  const start = example.indexOf("\n## Qwen Code\n");
  assert.ok(start > 0, "the public page has a part for Qwen Code");
  const end = example.indexOf("\n## ", start + 5);
  const forQwen = example.slice(start + 1, end < 0 ? undefined : end).replace(/\n {0,2}/g, " ").replace(/\s+/g, " ");
  for (const sentence of [...QWEN_ALWAYS, QWEN_READY_LINE]) assert.ok(forQwen.includes(sentence), `the public page's part for this tool does not hold, word for word: ${sentence}`);
  assert.match(forQwen, /(?:setup\.ts|gatecheck\.mjs setup) \S+ --agent qwen/);
  assert.match(forQwen, /keep (?:it|the settings file) out of commits/);
});

test("QWEN CODE AND THE SECRET FILES: a set-up for Qwen Code closes the secret files by name as every new map does, and --secrets --agent qwen writes the same map as for Claude Code, ONE wall and nothing for a client; the REAL hook, started as settings.json starts it, with calls in the shape Qwen Code handed over, refuses a secret file to read, search, change and make, and lets the rest through; --undo leaves the project as it was", () => {
  const MARK = "MADE-UP-SECRET-7f3a";
  const p = project({ trusted: true });
  for (const [path, text] of [[".env", `API_TOKEN=${MARK}\n`], ["config/.env.local", `DB_PASSWORD=${MARK}\n`], ["deploy/id_rsa", `${MARK}\n`], ["deploy/id_rsa.pub", "ssh-rsa AAAA made-up\n"]]) {
    mkdirSync(dirname(p.at(path)), { recursive: true });
    writeFileSync(p.at(path), text);
  }
  const before = tree(p.top);
  const r = p.setup(["--secrets", "--agent", "qwen"]);
  assert.deepEqual([r.status, r.last], [0, QWEN_READY_TRUSTED_LINE], r.out + r.err);
  const map = p.json(MAP_FILE);
  assert.deepEqual(map, newMap({ start: "open", open: [] }) as Json, "the same map as --secrets writes for Claude Code");
  assert.deepEqual(map.secrets, [...SECRET_NAMES]);
  assert.equal(existsSync(p.at(".claude")), false, "nothing for Claude Code");
  assert.equal(existsSync(p.at(CLIENT_FOLDER)), false, "nothing for a client");
  assert.match(r.out, /closed wherever they stand in the project, whatever the folder's answer is, by the hook alone \(for Qwen Code there is no second wall\)/);
  for (const line of [...SECRETS_LIMITS, ...QWEN_ALWAYS]) assert.equal(r.out.includes(`\n  ${line}\n`), true, line);
  for (const line of [...MESSAGE_LIMITS, ...QWEN_MESSAGE_LIMITS]) assert.equal(r.out.includes(`\n  ${line}\n`), false, `a line about a client: ${line}`);
  const call = hookOf(p);
  for (const [tool, input] of [
    ["read_file", { file_path: `${p.top}/.env` }],
    ["read_file", { file_path: `${p.top}/config/.env.local` }],
    ["read_file", { file_path: `${p.top}/deploy/id_rsa` }],
    ["tool_call", { name: "read_file", arguments: JSON.stringify({ file_path: `${p.top}/.env` }) }],
    ["grep_search", { pattern: "API_TOKEN" }],
    ["run_shell_command", { command: "cat .env" }],
    ["run_shell_command", { command: "cat id_rsa", directory: `${p.top}/deploy` }],
    ["edit", { file_path: `${p.top}/.env`, old_string: "API_TOKEN", new_string: "CHANGED" }],
    ["write_file", { file_path: `${p.top}/config/.env.production`, content: "X=1" }],
  ] as [string, Json][]) {
    const r = call(tool, input);
    assert.equal(r.decision, "deny", `${tool} ${JSON.stringify(input).slice(0, 80)} was not refused`);
    assert.equal(r.all.includes(MARK), false);
  }
  assert.match(call("read_file", { file_path: `${p.top}/.env` }).reason, /No AI on our code\./);
  // A glob that matches a secret file gives names and not what a file holds, and is let through, as Claude Code's is.
  for (const [tool, input] of [["glob", { pattern: "**/.env*" }], ["read_file", { file_path: `${p.top}/src/main.ts` }], ["read_file", { file_path: `${p.top}/deploy/id_rsa.pub` }], ["edit", { file_path: `${p.top}/src/main.ts`, old_string: "// main", new_string: "// start" }], ["grep_search", { pattern: "main", path: `${p.top}/src` }]] as [string, Json][]) {
    const r = call(tool, input);
    assert.deepEqual([r.status, r.stdout], [0, ""], `${tool} ${JSON.stringify(input).slice(0, 80)} was not let through: ${r.all}`);
  }
  const undo = p.setup(["--undo"]);
  assert.deepEqual([undo.status, undo.last], [0, "UNDONE"], undo.out + undo.err);
  assert.deepEqual(tree(p.top), before);
  // A set-up for a client closes them too: every new map holds the list, unless --no-secrets.
  const q = project();
  assert.equal(q.setup(["--agent", "qwen", "--open", "src:change"]).last, QWEN_READY_LINE);
  assert.deepEqual(q.json(MAP_FILE).secrets, [...SECRET_NAMES]);
  assert.match(q.message(), /Secret files, by name, wherever they stand in the project/);
});
