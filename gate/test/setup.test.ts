// One step for one client (scripts/setup.ts): the map, both walls, the check, the folder for the client, and the
// way back. The REAL command is run on throwaway projects, with the developer's home folder set to a throwaway one.
//
// WHAT THIS DOES NOT SHOW. Claude Code is not started here: READY is read from files and settings, and the hook is
// started by hand with a call built in the shape Claude Code's documentation gives. Nothing is sent to anybody: the
// message is a file. The page for a client is the paid part and has a test file of its own; here the command is also
// run as a copy that holds only the files it imports, which is how it stands in the free part.
//
// THE MESSAGE HAS TWO SHAPES. With the paid part beside the command it speaks of a signed record and shows the key's
// line; without it, it holds no sentence about a record, a key or a page. This file runs in both places, so a test
// that reads the message of the command where it stands asks the command's own output which of the two it is
// (`isFree`): the one line about the paid part is printed only where that part is not there.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { publicBytes } from "../src/lines.ts";
import { ANSWER_WORDS, MAP_FILE, mapProblem, type ProjectMap } from "../src/map.ts";
import { hybridFingerprint, hybridPublic } from "../src/hybrid.ts";
import { PROMPT_EVENT, TRAFFIC_ENV } from "../src/repository.ts";
import { CLAUDE_MESSAGE_LIMIT, CLAUDE_NAMES_LINE, SECRETS_SETUP_DOES_NOT, CLIENT_FOLDER, CONFIG_FILE, CONFIRMED_LINE, MESSAGE_FILE, MESSAGE_LIMITS, PAGE_FILES, PAID_LINE, PLAIN_FILE, REPLY_LINE, SETUP_DOES_NOT, SETUP_NOTE, SIGNED_BY, clientMessage, closedEverywhere, newConfig, newMap, plainLines, readOpen, readSetupNote, secretsLines, setupNoteText, wallsLines, type SetupNote } from "../src/setup.ts";

type Json = Record<string, any>;
const AT = new Date("2026-12-15T12:00:00Z");
const GATE = fileURLToPath(new URL("../", import.meta.url));
const SETUP = join(GATE, "scripts", "setup.ts");
/** A page of the public set: it stands under the export's overlay in this repository, and at the top in the public copy. */
const publicPage = (name: string) => readFileSync([join(GATE, "..", "scripts", "open-export", "overlay", name), join(GATE, "..", name)].find((at) => existsSync(at))!, "utf8");
const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const last = (out: string) => out.trimEnd().split("\n").at(-1) ?? "";
/** Whether a run of the command was the free part alone: it then prints the one line about the paid part. */
const isFree = (out: string) => out.includes(`\n${PAID_LINE}\n`);
/** Every word a sentence about a record, its key or the page that checks one would need. `CONFIRMED_LINE` is taken
 *  out first: it says "records" as a verb, of what the developer set up, and stands in every message. */
const RECORD_WORDS = /record|sign|key|fingerprint|verify|page|offline/i;
const withoutConfirmed = (message: string) => message.replace(CONFIRMED_LINE, "");

/** A throwaway project: an open folder to be, a folder that stays closed, a file at the top, and a home folder of
 *  its own beside it, so that nothing is written under the real one. */
function project(files: [string, string][] = [["src/main.ts", "// main\n"], ["data/customers.csv", "name\n"], ["README.md", "# r\n"]]) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gate-setup-")));
  const top = join(root, "project"), home = join(root, "home");
  mkdirSync(top);
  mkdirSync(home);
  for (const [path, text] of files) {
    mkdirSync(dirname(join(top, path)), { recursive: true });
    writeFileSync(join(top, path), text);
  }
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const setup = (args: string[] = [], o: { script?: string; cwd?: string } = {}) => {
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", o.script ?? SETUP, top, "--all", ...args], { encoding: "utf8", env, cwd: o.cwd ?? GATE, timeout: 120_000 });
    return { status: r.status, out: r.stdout, err: r.stderr, last: last(r.stdout) };
  };
  const at = (path: string) => join(top, path);
  const read = (path: string) => readFileSync(at(path), "utf8");
  const json = (path: string): Json => JSON.parse(read(path));
  return { root, top, home, env, setup, at, read, json, settingsAt: at(".claude/settings.local.json"), message: () => read(`${CLIENT_FOLDER}/${MESSAGE_FILE}`) };
}
/** Every folder and file under `dir`, each file with its bytes' fingerprint: two of these are equal only when the
 *  two trees are the same, byte for byte, empty folders included. */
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
/** The key file of a project's signed log, under its throwaway home. */
function keyFile(home: string): string {
  const state = join(home, ".gatecheck", "state");
  return join(state, readdirSync(state)[0], "client-report-key.json");
}

test("the default starts closed: with no option the rest of the map is \"No AI on our code.\", no folder is open, the command says so, and it ends READY", () => {
  const p = project();
  const r = p.setup();
  assert.equal(r.status, 0, r.out + r.err);
  assert.equal(r.last, "READY");
  const map = p.json(MAP_FILE);
  assert.equal(mapProblem(map), null);
  assert.deepEqual([map.rest, map.folders], [{ ai: "no" }, []]);
  assert.match(r.out, /It starts closed: everything is stopped, and each folder you open is an exception\./);
  assert.match(r.out, /Everything is stopped: the map opens no folder today\./);
  assert.match(r.out, /No folder is open: the answer for the whole project is "No AI on our code\.", and every prompt in this folder is stopped too\./);
  // The whole project, in one rule to read and one to change.
  const deny: string[] = p.json(".claude/settings.local.json").permissions.deny;
  assert.equal(deny.includes("Read(/**)") && deny.includes("Edit(/**)"), true, deny.join(" "));
  assert.deepEqual(newMap({ start: "closed", open: [] }), map, "the map on the disk is the one the options ask for");
});

test("--start and --open: each start gives its answer for the rest; --open opens a folder to read, or to change with :change; a folder that is not there, a path that leaves the project, a start that is not known and a person's address as contact are refused, with nothing written", () => {
  const rests: [string, Json][] = [["closed", { ai: "no" }], ["ask", { ai: "ask", contact: "The owner of the code" }], ["read", { ai: "only", may: "read" }], ["open", { ai: "only", may: "change" }]];
  for (const [start, rest] of rests) {
    const p = project();
    const r = p.setup(["--start", start, "--open", "src:change", "--open", "README.md"]);
    assert.equal(r.status, 0, `${start}: ${r.out}${r.err}`);
    assert.deepEqual(p.json(MAP_FILE).rest, rest, start);
    assert.deepEqual(p.json(MAP_FILE).folders, [{ path: "src/", ai: "only", may: "change" }, { path: "README.md", ai: "only", may: "read" }], "a folder gets its \"/\", a file does not; reading is the answer when none is written");
  }
  assert.deepEqual([readOpen("src"), readOpen("./src:change"), readOpen("ab:cd")], [{ path: "src", may: "read" }, { path: "src", may: "change" }, { path: "ab:cd", may: "read" }]);
  assert.deepEqual((newMap({ start: "ask", open: [], contact: "The client's head of engineering" }) as ProjectMap).rest, { ai: "ask", contact: "The client's head of engineering" });
  const refused: [string[], RegExp][] = [
    [["--open", "nowhere"], /--open names "nowhere", and nothing stands there in the project\./],
    [["--open", "../outside"], /cannot be used: it has an empty part, "\." or "\.\."/],
    [["--open", "/etc"], /cannot be used: it does not start at the top of the project/],
    [["--open", "src", "--open", "src:change"], /stands in "folders" twice/],
    [["--start", "wide"], /--start is one of closed, ask, read, open\. It was "wide"\./],
    [["--contact", "someone@example.test"], /--contact is a role, not a name or an address\./],
    [["--frobnicate"], /something this command does not know \(--frobnicate\)/],
  ];
  for (const [args, why] of refused) {
    const p = project(), before = tree(p.top);
    const r = p.setup(args);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.last, /^NOT READY: /, args.join(" "));
    assert.match(r.last, why);
    assert.match(r.last, /Nothing was written\.$/);
    assert.deepEqual(tree(p.top), before, `${args.join(" ")}: the project is as it was`);
    assert.equal(existsSync(join(p.home, ".gatecheck")), false, "and no key was made");
  }
});

test("an existing map is never overwritten: it is kept byte for byte, the command says KEPT, and it says when the options ask for another map; a map that does not read stops the command with nothing written", () => {
  const p = project();
  const mine = '{"gatecheck_map":1,\n  "folders":[{"path":"data/","ai":"no","reason":"Customer data"}],   "rest":{"ai":"only","may":"read"}}';
  writeFileSync(p.at(MAP_FILE), mine);
  const r = p.setup(["--start", "open", "--open", "src:change"]);
  assert.equal(r.status, 0, r.out + r.err);
  assert.equal(p.read(MAP_FILE), mine, "not a byte of it changed");
  assert.match(r.out, /Map: KEPT\. .*gatecheck-map\.json was already there and was not written over\./);
  assert.match(r.out, /NOT USED: --start, --open and --contact\. The map on the disk says something else, and it is the one that counts\./);
  assert.match(r.out, /Everything is allowed to read and nothing to change, except: "data\/" \(stopped\)\./);
  assert.equal(readSetupNote(p.json(SETUP_NOTE))!.map, null, "the note says the map is not the set-up's");
  assert.match(p.message(), /data\/: "No AI on our code\." The AI may not read or change anything there\./, "the message is made from the map that counts");
  // With no option, nothing is said of options.
  assert.doesNotMatch(p.setup().out, /NOT USED/);

  const broken = project();
  writeFileSync(broken.at(MAP_FILE), '{"gatecheck_map":1,"folders":[]}');
  const before = tree(broken.top);
  const b = broken.setup();
  assert.equal(b.status, 1);
  assert.match(b.last, /^NOT READY: the map does not read \("rest" is missing: say what holds for everything the list does not name\)\. A person mends the map, with the owner of the code\. To see what is wrong: node scripts\/map\.ts check /);
  assert.deepEqual(tree(broken.top), before, "nothing was written beside a map that does not read");
});

test("a hook's config that is there is kept when it loads; one that does not load, or names another map, stops the command with nothing written", () => {
  const kept = project();
  const mine = JSON.stringify({ policy: { mode: "auto", perActionLimitCents: 0, dailyLimitCents: 0, destructive: "review" }, tools: [], map: { file: MAP_FILE, commands: ["npm test"] } });
  writeFileSync(kept.at(CONFIG_FILE), mine);
  const r = kept.setup(["--state", join(kept.root, "elsewhere")]);
  assert.equal(r.status, 0, r.out + r.err);
  assert.equal(kept.read(CONFIG_FILE), mine);
  assert.match(r.out, /Hook's config: KEPT\. .* was already there, and it loads\./);
  assert.match(r.out, /NOT USED: --state\./);
  assert.match(r.out, /Signed log: NOT KEPT\./);
  if (isFree(r.out)) assert.doesNotMatch(withoutConfirmed(kept.message()), RECORD_WORDS, "the free part's message says nothing of a log or a key");
  else assert.match(kept.message(), /I keep no signed log yet, so there is no signing key to show you\./);
  assert.equal(existsSync(join(kept.root, "elsewhere")), false);

  for (const [text, why] of [["{ not json", /it is not a JSON object/], ['{"policy":{},"tools":[]}', /it names no "map"/], [JSON.stringify({ policy: {}, tools: [], map: "../other/gatecheck-map.json" }), /it names a map that is not this project's/], [JSON.stringify({ policy: {}, tools: [], map: 7 }), /neither the path of the map nor an object/], ['{"tools":[]}', /it needs "policy" and "tools"/]] as const) {
    const p = project();
    writeFileSync(p.at(CONFIG_FILE), text);
    const before = tree(p.top);
    const bad = p.setup();
    assert.equal(bad.status, 1, text);
    assert.match(bad.last, /^NOT READY: the hook's config does not load \(/);
    assert.match(bad.last, why);
    assert.deepEqual(tree(p.top), before, `${text}: nothing was written, the map included`);
  }
});

test("both walls are always written together: one run leaves the hook on tool calls, the hook on prompts, the setting that goes with it and the map's deny rules in ONE file; when that file cannot take them, none of them is written; --shared names the shared file", () => {
  const p = project();
  assert.equal(p.setup(["--open", "src:change"]).status, 0);
  const s = p.json(".claude/settings.local.json");
  assert.deepEqual(Object.keys(s.hooks).sort(), ["PreToolUse", PROMPT_EVENT].sort());
  assert.equal(s.env[TRAFFIC_ENV], "1");
  const handler = s.hooks.PreToolUse[0].hooks[0];
  assert.deepEqual([handler.args[1], handler.onFailure, s.hooks[PROMPT_EVENT][0].hooks[0].args[1]], [p.at(CONFIG_FILE), "block", p.at(CONFIG_FILE)], "both handlers load this project's config and refuse when the hook fails");
  const deny: string[] = s.permissions.deny;
  for (const rule of ["Read(/data/**)", "Edit(/data/**)", "Read(/README.md)", `Read(/${CONFIG_FILE})`, `Read(/${CLIENT_FOLDER}/**)`, "Edit(/gatecheck-map.json)", "Edit(/.claude/**)", "Edit(/.gatecheck/**)"]) assert.equal(deny.includes(rule), true, rule);
  assert.equal(deny.some((r) => r.includes("/src")), false, "the open folder is closed by no rule");
  assert.equal(existsSync(p.at(".claude/settings.json")), false);

  // A settings file that cannot take the rules: the hook is not written without them.
  const stuck = project();
  mkdirSync(stuck.at(".claude"));
  const mine = '{"permissions":{"deny":"Read"},"model":"x"}';
  writeFileSync(stuck.settingsAt, mine);
  const r = stuck.setup();
  assert.equal(r.status, 1);
  assert.equal(readFileSync(stuck.settingsAt, "utf8"), mine, "not one of the parts was written");
  assert.match(r.out, /"permissions\.deny" is not a list\. It was left untouched\./);
  assert.match(r.last, /^NOT READY: the two walls were not written \(the lines above say why\)\. Mend that, then run: node scripts\/setup\.ts /);
  // And one that is no JSON object at all stops the command before the map is written.
  const noJson = project();
  mkdirSync(noJson.at(".claude"));
  writeFileSync(noJson.settingsAt, "[1]");
  const before = tree(noJson.top);
  assert.match(noJson.setup().last, /^NOT READY: .*settings\.local\.json is not a JSON object, so the walls cannot be added to it\./);
  assert.deepEqual(tree(noJson.top), before);

  const shared = project();
  const sr = shared.setup(["--shared"]);
  assert.equal(sr.status, 0, sr.out + sr.err);
  assert.equal(existsSync(shared.settingsAt), false);
  const ss = shared.json(".claude/settings.json");
  assert.deepEqual([Object.keys(ss.hooks).sort(), ss.env[TRAFFIC_ENV], ss.permissions.deny.includes("Read(/**)")], [["PreToolUse", PROMPT_EVENT].sort(), "1", true]);
  assert.equal(shared.setup(["--undo"]).last, "UNDONE");
  assert.equal(existsSync(shared.at(".claude")), false, "--undo finds the shared file by the note");
});

test("NOT READY names what is missing, for each missing part: each is removed in turn, the check names that part and the one command to run, exits 1 and writes nothing; setting up again puts it back", () => {
  const p = project();
  assert.equal(p.setup(["--open", "src:change"]).last, "READY");
  assert.deepEqual([p.setup(["--check"]).status, p.setup(["--check"]).last], [0, "READY"]);
  const settings = (change: (s: Json) => void) => () => {
    const s = p.json(".claude/settings.local.json");
    change(s);
    writeFileSync(p.settingsAt, JSON.stringify(s, null, 2) + "\n");
  };
  const parts: [string, () => void, RegExp, RegExp][] = [
    ["the hook on tool calls", settings((s) => delete s.hooks.PreToolUse), /missing: the hook on tool calls \(PreToolUse\)\./, /NO {3}the hook on tool calls \(PreToolUse\)/],
    ["the hook on prompts", settings((s) => delete s.hooks[PROMPT_EVENT]), /missing: the hook on prompts \(UserPromptSubmit\), one part of the stop before the model\./, /NO {3}the hook on prompts/],
    ["the setting", settings((s) => delete s.env), /missing: CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC in "env", the other part of the stop before the model\./, /NO {3}CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC/],
    ["every deny rule", settings((s) => delete s.permissions), /missing: 68 of the 68 rules in "permissions\.deny" \(the second wall\)\./, /NO {3}the 68 rules the map asks for today/],
    ["one deny rule", settings((s) => s.permissions.deny.shift()), /missing: 1 of the 68 rules in "permissions\.deny" \(the second wall\)\./, /NO {3}the 68 rules/],
    ["this config in the hook", settings((s) => { for (const e of [s.hooks.PreToolUse[0], s.hooks[PROMPT_EVENT][0]]) e.hooks[0].args[1] = join(p.root, "another-config.json"); }), /missing: a hook that loads this project's config \(the one in the settings loads another file\)/, /NO {3}the hook loads this project's config/],
    ["the whole settings file", () => rmSync(p.settingsAt), /missing: the hook on tool calls \(PreToolUse\); a hook that loads this project's config; the hook on prompts .*; CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC .*; 68 of the 68 rules in "permissions\.deny" \(the second wall\)\./, /NO {3}the hook on tool calls/],
    ["the hook's config", () => rmSync(p.at(CONFIG_FILE)), /missing: the hook's config \(gatecheck-hook-config\.json\); settings that follow the map: 2 rules in "permissions\.deny" are no longer asked for by the map/, /NO {3}the hook's config \(gatecheck-hook-config\.json\)/],
  ];
  for (const [what, remove, named, line] of parts) {
    remove();
    const before = tree(p.top);
    const r = p.setup(["--check"]);
    assert.equal(r.status, 1, what);
    assert.match(r.last, /^NOT READY: missing: /, what);
    assert.match(r.last, named, what);
    assert.match(r.last, new RegExp(` To put it in place: node scripts/setup\\.ts ${p.top.replaceAll(".", "\\.")}$`), `${what}: the one command`);
    assert.match(r.out, line, what);
    assert.deepEqual(tree(p.top), before, `${what}: the check writes nothing`);
    const again = p.setup(["--open", "src:change"]);
    assert.deepEqual([again.status, again.last], [0, "READY"], `${what}: setting up again puts it back\n${again.out}`);
  }
  // The map, removed: the hook then refuses everything, and the check names the map first.
  rmSync(p.at(MAP_FILE));
  assert.match(p.setup(["--check"]).last, /^NOT READY: missing: the map \(gatecheck-map\.json\); the rules in "permissions\.deny" \(the second wall\), which cannot be counted without a map that reads\. /);
  assert.equal(p.setup(["--open", "src:change"]).last, "READY");
  // A map that no longer reads is not "missing", and no command of ours mends it.
  const map = p.read(MAP_FILE);
  writeFileSync(p.at(MAP_FILE), map.replace('"gatecheck_map": 1', '"gatecheck_map": 2'));
  assert.match(p.setup(["--check"]).last, /^NOT READY: the map does not read \("gatecheck_map" is not 1, the one version this program reads\)\. A person mends the map, with the owner of the code\. To see what is wrong: node scripts\/map\.ts check /);
  writeFileSync(p.at(MAP_FILE), map);
  // Everything in place, and the hooks switched off in the file a repository shares: READY is not said.
  writeFileSync(p.at(".claude/settings.json"), '{"disableAllHooks":true}');
  const off = p.setup(["--check"]);
  assert.equal(off.status, 1);
  assert.match(off.last, /^NOT READY: 1 problem that setting up again does not mend\. The first: .*settings\.json sets "disableAllHooks": true, which switches a project's hooks off\. To see each one: node scripts\/project-settings\.ts --check /);
  assert.equal(p.setup(["--open", "src:change"]).status, 1, "setting up again does not say READY over it either");
  rmSync(p.at(".claude/settings.json"));
  assert.equal(p.setup(["--check"]).last, "READY");
  // A new file at the top of a project whose rest is closed: the rules name what stood there, so one is missing.
  writeFileSync(p.at("NEW.md"), "x\n");
  assert.match(p.setup(["--check"]).last, /^NOT READY: missing: 2 of the 70 rules in "permissions\.deny" \(the second wall\)\./);
  assert.equal(p.setup().last, "READY");
  // The other way round: the map opens a folder the settings still close. Setting up again takes those rules out.
  const opened = p.json(MAP_FILE);
  opened.folders.push({ path: "data/", ai: "only", may: "change" });
  writeFileSync(p.at(MAP_FILE), JSON.stringify(opened));
  assert.match(p.setup(["--check"]).last, /^NOT READY: missing: settings that follow the map: 2 rules in "permissions\.deny" are no longer asked for by the map, and still close what it opens\. To put it in place: /);
  assert.equal(p.setup().last, "READY");
  assert.equal(p.json(".claude/settings.local.json").permissions.deny.some((r: string) => r.includes("/data")), false);
});

/** A tree without what carries the moment a page was made: the two files of the paid page, and their two
 *  fingerprints in the note. Everything else must be the same, byte for byte. */
const withoutPage = (p: ReturnType<typeof project>) => {
  const t = tree(p.top);
  for (const name of PAGE_FILES) delete t[`${CLIENT_FOLDER}/${name}`];
  const note = p.json(SETUP_NOTE);
  for (const name of PAGE_FILES) delete note.client[CLIENT_FOLDER].files[name];
  t[SETUP_NOTE] = JSON.stringify(note);
  return t;
};

test("running it twice changes nothing: every file of the project and the key are the same, byte for byte, after the second run and the third", () => {
  for (const args of [[], ["--start", "open", "--open", "src:read", "--contact", "The client's head of engineering"], ["--shared", "--open", "src:change"]]) {
    const p = project();
    assert.equal(p.setup(args).last, "READY");
    const once = withoutPage(p), key = readFileSync(keyFile(p.home), "utf8");
    assert.equal(Object.keys(once).length > 8, true);
    const second = p.setup(args);
    assert.equal(second.last, "READY", args.join(" "));
    assert.deepEqual(withoutPage(p), once, args.join(" "));
    assert.match(second.out, /Map: KEPT\./);
    assert.doesNotMatch(second.out, /NOT USED/, "the same options ask for the same map");
    assert.equal(p.setup(args).last, "READY");
    assert.deepEqual(withoutPage(p), once);
    assert.equal(readFileSync(keyFile(p.home), "utf8"), key, "the key is made once");
  }
});

test("--undo leaves a project exactly as before, byte for byte, when setup made everything: no file, no folder and no changed byte is left; the signed log and its key, outside the project, are not touched", () => {
  for (const args of [[], ["--open", "src:change"], ["--start", "ask", "--shared"]]) {
    const p = project();
    mkdirSync(p.at("empty-folder"));
    const before = tree(p.top);
    assert.equal(p.setup(args).last, "READY");
    assert.equal(p.setup(args).last, "READY", "twice, then undone once");
    assert.notDeepEqual(tree(p.top), before);
    const key = readFileSync(keyFile(p.home), "utf8");
    const r = p.setup(["--undo"]);
    assert.deepEqual([r.status, r.last], [0, "UNDONE"], r.out + r.err);
    assert.deepEqual(tree(p.top), before, args.join(" "));
    assert.equal(readFileSync(keyFile(p.home), "utf8"), key);
    assert.match(r.out, /Not touched: the signed log and its key\./);
    // Undone twice: nothing of the hook is in any file here, so there is nothing left to take out, and it says so.
    const again = p.setup(["--undo"]);
    assert.deepEqual([again.status, again.last], [0, "UNDONE: there was nothing to take out"], again.out);
    assert.match(again.out, /Nothing of Gatecheck runs in this project: no settings file here holds its hook\./);
    assert.deepEqual(tree(p.top), before);
  }
});

test("--undo GIVES A PERSON'S OWN SETTINGS FILE BACK BYTE FOR BYTE, however it was written: with their own hook, rules, model and values, and with the variable the set-up needs already set to anything; what they changed since is kept, and no copy of the file is left anywhere", () => {
  const V = TRAFFIC_ENV, name = "before-.claude-settings.local.json";
  const texts = [
    `{"env":{"${V}":"1"}}`,
    `{"env":{"${V}":"0"}}`,
    `{ "model": "sonnet", "env": {"${V}":"0", "TOKEN":"made-up"} }`,
    `{"env":{"${V}":""}}`,
    '{ "permissions": { "deny": ["Read(./x/**)"], "allow": ["Bash(ls:*)"] },\n  "hooks": {},   "model": "opus",\r\n\t"env": { "A": "b" } }',
    '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"true"}]}]}}',
    "{}",
  ];
  for (const text of texts) {
    const p = project();
    mkdirSync(p.at(".claude"));
    writeFileSync(p.settingsAt, text);
    const before = tree(p.top), set = p.setup(["--secrets"]);
    const own = JSON.parse(text).env?.[V], other = typeof own === "string" && own !== "" && own !== "1";
    assert.equal(set.last, other ? "READY, with 1 note above" : "READY", text);
    // A person's own value is not written over; one that is not "1" is said, by the set-up and by the check.
    assert.equal(p.json(".claude/settings.local.json").env[V], own || "1", text);
    assert.equal(set.out.includes(`${V} is "0" in .claude/settings.local.json, and it was left as you set it.`), other, text);
    assert.equal(p.setup(["--check"]).last, set.last);
    // The text from before stands beside the signed log, for its owner only, and nowhere in the project.
    const kept = join(dirname(keyFile(p.home)), name);
    assert.deepEqual([readFileSync(kept, "utf8"), statSync(kept).mode & 0o777, statSync(dirname(kept)).mode & 0o777], [text, 0o600, 0o700], text);
    assert.equal(p.setup(["--secrets"]).last, set.last, "twice");
    const undone = p.setup(["--undo"]);
    assert.deepEqual([undone.status, undone.last], [0, "UNDONE"], undone.out);
    assert.match(undone.out, /Settings: \.claude\/settings\.local\.json is as it was before the set-up, byte for byte\./);
    assert.doesNotMatch(undone.out, /held this hook before/);
    assert.deepEqual(tree(p.top), before, text);
    assert.equal(existsSync(kept), false, "no copy is left");
  }
  // Changed since: the change stays, and what the set-up wrote goes.
  const p = project();
  mkdirSync(p.at(".claude"));
  writeFileSync(p.settingsAt, '{"model":"opus"}');
  p.setup(["--secrets"]);
  writeFileSync(p.settingsAt, JSON.stringify({ ...p.json(".claude/settings.local.json"), model: "sonnet" }));
  const undone = p.setup(["--undo"]);
  assert.deepEqual([undone.last, p.json(".claude/settings.local.json"), existsSync(join(dirname(keyFile(p.home)), name))], ["UNDONE", { model: "sonnet" }, false]);
  assert.match(undone.out, /What else the file held is kept\./);
});

test("--check READS WHETHER THE HOOK'S PROGRAM IS THERE: with the folder of Gatecheck moved or deleted since the set-up it says NOT READY and names the path; set up again, it is READY", () => {
  const p = project();
  assert.equal(p.setup(["--secrets"]).last, "READY");
  const text = readFileSync(p.settingsAt, "utf8"), hook = join(GATE, "scripts", "agent-hook.mjs");
  assert.ok(text.includes(JSON.stringify(hook)));
  writeFileSync(p.settingsAt, text.replaceAll(JSON.stringify(hook), JSON.stringify("/moved/gate/scripts/agent-hook.mjs")));
  const gone = p.setup(["--check"]);
  assert.equal(gone.status, 1);
  assert.match(gone.last, /^NOT READY: missing: the hook's program: the settings start \/moved\/gate\/scripts\/agent-hook\.mjs, and nothing is there \(was the folder of Gatecheck moved or deleted\?\)\. To put it in place: /);
  assert.match(gone.out, / {2}NO {3}the hook on tool calls \(PreToolUse\)/);
  assert.equal(p.setup(["--secrets"]).last, "READY");
  assert.equal(readFileSync(p.settingsAt, "utf8"), text);
});

test("A PROJECT THAT CANNOT BE WRITTEN TO is left as it was: one plain line says which folder, no key is made for it, and nothing of Node's own account is printed; --undo does the same", { skip: process.getuid?.() === 0 && "root can write anywhere" }, () => {
  const p = project();
  const before = tree(p.top);
  chmodSync(p.top, 0o555);
  const r = p.setup(["--secrets"]);
  assert.deepEqual([r.status, r.last], [1, `NOT READY: ${p.top} cannot be written to (permission denied). Nothing was written. Give yourself the right to write there, and run this again.`], r.err);
  assert.equal(r.err, "");
  assert.deepEqual([tree(p.top), existsSync(join(p.home, ".gatecheck"))], [before, false]);
  chmodSync(p.top, 0o755);
  assert.equal(p.setup(["--secrets"]).last, "READY");
  const set = tree(p.top);
  chmodSync(p.at(".claude"), 0o555);
  const undo = p.setup(["--undo"]);
  assert.match(undo.last, /^NOT UNDONE: .*\.claude cannot be written to \(permission denied\)\. Nothing was changed\./);
  assert.deepEqual([undo.status, undo.err, tree(p.top)], [1, "", set]);
  chmodSync(p.at(".claude"), 0o755);
  assert.equal(p.setup(["--undo"]).last, "UNDONE");
  assert.deepEqual(tree(p.top), before);
});

test("AN EMPTY FOLDER CALLED .git above a project is no repository, as git itself sees it: no note about one", () => {
  const p = project();
  mkdirSync(join(p.root, ".git"));
  assert.equal(p.setup(["--secrets"]).last, "READY");
  writeFileSync(join(p.root, ".git", "HEAD"), "ref: refs/heads/main\n");
  assert.match(p.setup(["--check"]).out, /NOTE: this folder is a part of the git repository /);
});

test("THE SET-UP'S OWN FILES ARE KEPT OUT OF GIT by the repository's own exclude file, never .gitignore: `git add -A` takes the map and none of the others, a stash after it leaves them on the disk, and --undo gives the exclude file back as it was", () => {
  const p = project();
  const git = (...args: string[]) => spawnSync("git", ["-C", p.top, "-c", "user.name=t", "-c", "user.email=t@t.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" });
  assert.equal(git("init", "-q").status, 0);
  git("add", "-A");
  git("commit", "-q", "-m", "first");
  const exclude = p.at(".git/info/exclude"), was = readFileSync(exclude, "utf8");
  assert.equal(p.setup(["--open", "src:change"]).last, "READY");
  assert.equal(p.setup(["--open", "src:change"]).last, "READY", "twice, one block");
  git("add", "-A");
  const staged = git("diff", "--cached", "--name-only").stdout.split("\n");
  assert.ok(staged.includes(MAP_FILE), "a person may commit the map");
  for (const own of [CONFIG_FILE, ".claude/settings.local.json"]) assert.equal(staged.includes(own), false, own);
  assert.equal(staged.some((x) => x.startsWith(".gatecheck/")), false);
  git("stash");
  assert.equal(existsSync(p.at(CONFIG_FILE)) && existsSync(p.settingsAt), true, "a stash took the hook's own files");
  git("stash", "pop");
  git("reset", "-q");
  assert.equal(p.setup(["--undo"]).last, "UNDONE");
  assert.equal(readFileSync(exclude, "utf8"), was);
});

test("--undo keeps a map the developer edited, a message they changed and what a person wrote in the settings: each is named as KEPT, and only what the set-up wrote and nobody changed is removed", () => {
  const p = project();
  mkdirSync(p.at(".claude"));
  writeFileSync(p.settingsAt, JSON.stringify({ permissions: { deny: ["Read(./.env)"], allow: ["Bash(ls)"] }, model: "x" }));
  writeFileSync(p.at(`${CLIENT_FOLDER}-note.txt`), "mine\n");
  assert.equal(p.setup(["--open", "src:change"]).last, "READY");
  const map = p.json(MAP_FILE);
  map.folders.push({ path: "data/", ai: "ask", contact: "The owner of the code" });
  const edited = JSON.stringify(map, null, 2) + "\n";
  writeFileSync(p.at(MAP_FILE), edited);
  const message = `${p.message()}\nBest regards\n`;
  writeFileSync(p.at(`${CLIENT_FOLDER}/${MESSAGE_FILE}`), message);
  writeFileSync(p.at(`${CLIENT_FOLDER}/my-notes.txt`), "mine too\n");
  // Setting up again keeps the changed message, says so, and follows the edited map.
  const again = p.setup(["--open", "src:change"]);
  assert.equal(again.last, "READY, with 2 notes above", "the options ask for another map, and the message was kept: both are said");
  assert.match(again.out, /KEPT: message\.txt was changed by hand, or was not written by this command\. It was not written over/);
  assert.equal(p.message(), message);
  assert.match(p.read(`${CLIENT_FOLDER}/${PLAIN_FILE}`), /data\/: "Ask us first\." The AI may not read or change anything there until you approve it\./);

  const r = p.setup(["--undo"]);
  assert.equal(r.status, 0, r.out + r.err);
  assert.match(r.last, /^UNDONE, with 2 things kept \(above\)$/);
  assert.match(r.out, /KEPT: gatecheck-map\.json \(the map was changed since the set-up wrote it\)/);
  assert.match(r.out, /KEPT: gatecheck-for-client\/message\.txt \(changed since the set-up wrote it\)/);
  assert.equal(p.read(MAP_FILE), edited);
  assert.equal(p.message(), message);
  assert.deepEqual(p.json(".claude/settings.local.json"), { permissions: { deny: ["Read(./.env)"], allow: ["Bash(ls)"] }, model: "x" }, "what the person wrote is all that is left in the settings");
  assert.deepEqual(Object.keys(tree(p.top)).sort(), [".claude/", ".claude/settings.local.json", "README.md", "data/", "data/customers.csv", `${CLIENT_FOLDER}-note.txt`, `${CLIENT_FOLDER}/`, `${CLIENT_FOLDER}/${MESSAGE_FILE}`, `${CLIENT_FOLDER}/my-notes.txt`, MAP_FILE, "src/", "src/main.ts"].sort());

  // A map and a config that were there before the set-up are never removed, and a hook that was there stays.
  const own = project();
  writeFileSync(own.at(MAP_FILE), JSON.stringify(newMap({ start: "read", open: [] })));
  writeFileSync(own.at(CONFIG_FILE), JSON.stringify(newConfig()));
  assert.equal(own.setup().last, "READY");
  const u = own.setup(["--undo"]);
  assert.match(u.last, /^UNDONE, with 2 things kept/);
  assert.equal(existsSync(own.at(MAP_FILE)) && existsSync(own.at(CONFIG_FILE)), true);
  assert.equal(existsSync(own.at(".claude")) || existsSync(own.at(".gatecheck")) || existsSync(own.at(CLIENT_FOLDER)), false);
  const held = project();
  assert.equal(held.setup().last, "READY");
  rmSync(held.at(SETUP_NOTE)); // as if the hook had been put in by hand, before any set-up
  const settings = held.read(".claude/settings.local.json");
  assert.match(held.setup().out, /This file held the hook before the set-up first ran: it now loads this project's config, and --undo will leave the file as it is\./);
  const h = held.setup(["--undo"]);
  assert.match(h.out, /KEPT: \.claude\/settings\.local\.json \(it held this hook before the set-up ran; to take the hook out: node scripts\/project-settings\.ts --remove /);
  assert.equal(held.read(".claude/settings.local.json"), settings);
  assert.equal(existsSync(held.at(MAP_FILE)) && existsSync(held.at(CONFIG_FILE)), true, "the map and the config stay with the hook that loads them");
});

test("the note for --undo is read strictly: a note of another shape, with a fingerprint that is none, with a path where a file's name belongs, or with a file the set-up never writes, is no note, and --undo then removes nothing", () => {
  const good: SetupNote = { settings: { "settings.local.json": { held_before: false } }, made: [".claude", ".gatecheck"], map: "a".repeat(64), config: null, client: { [CLIENT_FOLDER]: { made: true, files: { [MESSAGE_FILE]: "b".repeat(64) } } } };
  assert.deepEqual(readSetupNote(JSON.parse(setupNoteText(good))), good);
  assert.equal(setupNoteText(good), setupNoteText(JSON.parse(JSON.stringify(readSetupNote(JSON.parse(setupNoteText(good)))))), "one spelling");
  const bad: [string, (n: Json) => void][] = [
    ["another version", (n) => (n.gatecheck_setup = 2)],
    ["a fingerprint that is none", (n) => (n.map = "abc")],
    ["a path where a name belongs", (n) => (n.client[CLIENT_FOLDER].files = { "../../README.md": "b".repeat(64) })],
    ["a folder inside a name", (n) => (n.client[CLIENT_FOLDER].files = { "sub/message.txt": "b".repeat(64) })],
    ["a file the set-up never writes", (n) => (n.client[CLIENT_FOLDER].files = { "README.md": "b".repeat(64) })],
    ["a settings file that is none", (n) => (n.settings = { "../other.json": { held_before: false } })],
    ["a folder to remove that the set-up never makes", (n) => (n.made = ["src"])],
    ["no list of folders", (n) => delete n.made],
  ];
  for (const [what, change] of bad) {
    const n = JSON.parse(setupNoteText(good));
    change(n);
    assert.equal(readSetupNote(n), null, what);
  }
  for (const v of [null, [], "x", 1, {}]) assert.equal(readSetupNote(v), null);
  // Through the command: a note that names a file outside the folder removes nothing.
  const p = project();
  assert.equal(p.setup().last, "READY");
  const note = p.json(SETUP_NOTE);
  note.client[CLIENT_FOLDER].files["../README.md"] = sha(p.read("README.md"));
  writeFileSync(p.at(SETUP_NOTE), JSON.stringify(note));
  const before = tree(p.top);
  const r = p.setup(["--undo"]);
  assert.match(r.last, /^NOT UNDONE: /);
  assert.deepEqual(tree(p.top), before);
});

test("the message holds the three answers word for word and every limit line, asks for \"confirmed\", says how a record is checked offline where the paid part is there and what holds the map where it is not, and says who has tested it and with which AI tool; the map in plain words is one line for each folder", () => {
  const p = project();
  const run = p.setup(["--open", "src:change", "--open", "README.md"]);
  assert.equal(run.last, "READY");
  const message = p.message();
  assert.deepEqual(Object.values(ANSWER_WORDS), ["No AI on our code.", "Ask us first.", "Yes, but only this."]);
  for (const words of Object.values(ANSWER_WORDS)) assert.equal(message.includes(`"${words}"`), true, words);
  assert.deepEqual([...MESSAGE_LIMITS], ["It is not a sandbox.", "Whoever edits the settings can remove the hook.", "It cannot prove that no other AI was used.", "Nobody outside the makers has used it."]);
  for (const limit of MESSAGE_LIMITS) assert.equal(message.includes(`  - ${limit}\n`), true, limit);
  assert.equal(REPLY_LINE, 'Please reply "confirmed" or tell me what to change.');
  assert.equal(message.includes(`${REPLY_LINE}\n`), true);
  assert.match(message, /The AI tool I use on this project is Claude Code\./);
  assert.match(message, /Its makers have tested it with Claude Code\. Nobody outside has reviewed it yet\./);
  if (isFree(run.out)) assert.equal(message.includes(`${CONFIRMED_LINE}\n\n${wallsLines(false).join("\n")}\n\nThe limits:\n`), true, "the free part's message says what holds the map, right after the request to reply");
  else assert.match(message, /How you can check a record yourself, offline:\nWhen I send you a signed record, you do not have to take my word for it\. Open the page verify\.html in a browser with the network switched off, and choose the record\./);
  assert.match(message, /  Everything else: "No AI on our code\." The AI may not read or change anything there\.\n  src\/: "Yes, but only this\." The AI may read and change there\.\n  README\.md: "Yes, but only this\." The AI may read there and change nothing\.\n  Secret files, by name, wherever they stand in the project \(among them \.env, \.env\.\*, \*\.pem; the full list is in map-in-plain-words\.txt\): "No AI on our code\." The AI may not read or change them, whatever the folder's answer is\.\n\n/);
  // No quote, no customer, no number: with these folders the only digits are in the key's two lines.
  const withoutKey = message.split("\n").filter((l) => !/^  (Signed by key )?[A-Za-z0-9_-]{43}$/.test(l)).join("\n");
  assert.doesNotMatch(withoutKey, /\d|%|customer|client said|secure|guarantee|prevents|proof that/i);
  assert.equal(p.read(`${CLIENT_FOLDER}/${PLAIN_FILE}`), `Everything else: "No AI on our code." The AI may not read or change anything there.\nsrc/: "Yes, but only this." The AI may read and change there.\nREADME.md: "Yes, but only this." The AI may read there and change nothing.\n${secretsLines(p.json(MAP_FILE) as ProjectMap)[0]}\n`);

  // Every state a folder can be in, each in the client's words.
  const map = { gatecheck_map: 1, folders: [{ path: "a/", ai: "no" }, { path: "b/", ai: "ask", contact: "The owner of the code" }, { path: "c/", ai: "ask", contact: "The owner of the code", approval: { by: "the owner of the code", on: "2026-12-01", until: "2026-12-31T00:00:00Z" } }, { path: "d/", ai: "ask", contact: "The owner of the code", approval: { by: "the owner of the code", on: "2026-12-01", until: "2026-12-10T00:00:00Z" } }, { path: "e/", ai: "only", may: "read" }, { path: "f/", ai: "ask", contact: "The owner of the code", approval: { by: "the owner of the code", on: "2026-12-02" } }], rest: { ai: "only", may: "change" } } as unknown as ProjectMap;
  assert.equal(mapProblem(map), null);
  assert.deepEqual(plainLines(map, AT), [
    'Everything else: "Yes, but only this." The AI may read and change there.',
    'a/: "No AI on our code." The AI may not read or change anything there.',
    'b/: "Ask us first." The AI may not read or change anything there until you approve it.',
    'c/: "Ask us first." You approved it on 2026-12-01: the AI may read and change there until 2026-12-31T00:00:00Z.',
    'd/: "Ask us first." Your approval has ended: the AI may not read or change anything there.',
    'e/: "Yes, but only this." The AI may read there and change nothing.',
    'f/: "Ask us first." You approved it on 2026-12-02: the AI may read and change there.',
  ]);
  assert.equal(plainLines(newMap({ start: "read", open: [] }) as ProjectMap, AT)[0], 'The whole project: "Yes, but only this." The AI may read there and change nothing.');
});

test("the message holds no path outside the project, no absolute path, and no secret: not the project's own place, not the home folder, not the folder of the signed log, not the key's secret half, not a token in the settings, and no reason or contact from the map", () => {
  const p = project([["src/main.ts", "// main\n"], [".env", "API_TOKEN=TOKENMARK-5H2K9\n"], ["data/customers.csv", "name\n"]]);
  mkdirSync(p.at(".claude"));
  writeFileSync(p.settingsAt, JSON.stringify({ env: { SERVICE_KEY: "ENVMARK-8J3L1" } }));
  writeFileSync(p.at(MAP_FILE), JSON.stringify({ gatecheck_map: 1, folders: [{ path: "src/", ai: "only", may: "change", reason: "REASONMARK see /srv/client/notes" }, { path: "data/", ai: "ask", contact: "CONTACTMARK the lead, at the office", approval: { by: "BYMARK the lead", on: "2026-12-01" } }], rest: { ai: "no", reason: "RESTMARK" } }));
  const state = join(p.root, "log-folder-STATEMARK");
  const r = p.setup(["--state", state]);
  assert.equal(r.status, 0, r.out + r.err);
  const secret: string = JSON.parse(readFileSync(join(state, "client-report-key.json"), "utf8")).secret;
  assert.equal(secret.length, 43);
  for (const name of [MESSAGE_FILE, PLAIN_FILE]) {
    const text = p.read(`${CLIENT_FOLDER}/${name}`);
    for (const never of [p.top, p.root, p.home, tmpdir(), state, "STATEMARK", secret, "TOKENMARK", "ENVMARK", "REASONMARK", "CONTACTMARK", "BYMARK", "RESTMARK", "/srv/", GATE, "scripts/", ".claude", "settings"].filter((n) => !(name === MESSAGE_FILE && n === "settings"))) assert.equal(text.includes(never), false, `${name} holds ${never.slice(0, 12)}`);
    // No absolute path of any shape: nothing that starts at a root, at a home, or at a drive.
    assert.doesNotMatch(text, /(^|[\s"'(])(\/[A-Za-z0-9._-]|~\/|[A-Za-z]:[\\/])/m, name);
    assert.doesNotMatch(text, /\.\.\//, name);
  }
  // What the command prints holds the secret no more than the message does, and neither does the note.
  for (const text of [r.out, r.err, p.read(SETUP_NOTE), p.read(CONFIG_FILE)]) assert.equal(text.includes(secret) || text.includes("TOKENMARK") || text.includes("ENVMARK"), false);
  assert.equal(p.message().includes(hybridFingerprint(hybridPublic(Buffer.from(secret, "base64url")))), !isFree(r.out), "the public fingerprint is in the message where the paid part is there, and only there");
  assert.equal(p.json(".claude/settings.local.json").env.SERVICE_KEY, "ENVMARK-8J3L1", "what the person had in the settings is kept");
});

test("A MAP CLOSED EVERYWHERE: the message leads with \"No AI on our code.\", with the paid part and without it; with it the message says the record shows AI was kept out; it lists no folder and nothing an AI may do", () => {
  const p = project();
  const run = p.setup();
  assert.equal(run.last, "READY");
  const message = p.message();
  assert.equal(message.split("\n")[0], "No AI on our code.");
  assert.match(message, /That is the answer I have set for your whole project: every folder, with no exception\./);
  const shows = /A signed record shows that AI was kept out in the sessions the hook saw: how many prompts it stopped and how many calls it refused\./;
  if (isFree(run.out)) assert.doesNotMatch(message, shows);
  else assert.match(message, shows);
  assert.doesNotMatch(message, /may read|may only read|read and change|The map as I have set it|The AI tool I use|how I use AI|Everything else|src\/|data\//);
  assert.match(message, /It is set up for Claude Code\. Its makers have tested it with that tool\. Nobody outside has reviewed it yet\./);
  // A map that closes every folder it names, one by one, is the same case; one folder that waits or is open is not.
  const all = { gatecheck_map: 1, folders: [{ path: "src/", ai: "no" }, { path: "data/", ai: "no" }], rest: { ai: "no" } } as unknown as ProjectMap;
  assert.equal(closedEverywhere(all), true);
  for (const paid of [true, false]) {
    assert.equal(clientMessage(all, AT, null, paid).startsWith("No AI on our code.\n"), true, `the lead, ${paid ? "with" : "without"} the paid part`);
    assert.doesNotMatch(clientMessage(all, AT, null, paid), /src\/|data\/|may read|may only read|read and change|Everything else/);
    assert.equal(shows.test(clientMessage(all, AT, null, paid)), paid);
  }
  for (const other of [{ ...all, rest: { ai: "ask", contact: "The owner of the code" } }, { ...all, folders: [{ path: "src/", ai: "only", may: "read" }] }, { ...all, folders: [{ path: "src/", ai: "ask", contact: "The owner of the code" }] }] as unknown as ProjectMap[]) {
    assert.equal(mapProblem(other), null);
    assert.equal(closedEverywhere(other), false);
    for (const paid of [true, false]) {
      assert.equal(clientMessage(other, AT, null, paid).startsWith("Hello,\n"), true);
      assert.match(clientMessage(other, AT, null, paid), /The map as I have set it today:/);
    }
  }
  // The same message still holds what every message holds: the three answers, the reply line and every limit.
  for (const words of Object.values(ANSWER_WORDS)) assert.equal(message.includes(words), true, words);
  for (const limit of MESSAGE_LIMITS) assert.equal(message.includes(`  - ${limit}\n`), true, limit);
  assert.equal(message.includes(REPLY_LINE), true);
});

test("EVERY MESSAGE SAYS THAT \"CONFIRMED\" CHANGES NO CONTRACT: the line stands right after the request to reply, in the message for a map with open folders and in the one for a map closed everywhere, with the paid part and without it", () => {
  assert.equal(CONFIRMED_LINE, 'Replying "confirmed" changes no contract. It only records what I have set up.');
  const maps = [newMap({ start: "closed", open: [] }), newMap({ start: "closed", open: [{ path: "src/", may: "change" }] }), newMap({ start: "ask", open: [] }), newMap({ start: "read", open: [] }), newMap({ start: "open", open: [{ path: "src/", may: "read" }] })] as ProjectMap[];
  for (const map of maps) for (const key of [null, { fingerprint: "f".repeat(43), publicKey: "p".repeat(43) }]) for (const paid of [true, false]) assert.equal(clientMessage(map, AT, key, paid).includes(`${REPLY_LINE}\n${CONFIRMED_LINE}\n`), true, `${JSON.stringify(map.rest)} ${paid}`);
  for (const args of [[], ["--open", "src:change"]]) {
    const p = project();
    assert.equal(p.setup(args).last, "READY");
    assert.equal(p.message().includes(`${REPLY_LINE}\n${CONFIRMED_LINE}\n`), true);
  }
});

test("WHERE THE PAID PART IS THERE, THE MESSAGE CARRIES THE FINGERPRINT OF THE KEY THAT SIGNS THE RECORD, in the line the page that checks a record shows (\"Signed by key\"), and the key's public half; where it is not, the message holds neither; the secret half is in no file of the project and in nothing the command prints; with no signed log the paid part's message says there is no key", () => {
  for (const args of [[], ["--open", "src:change"]]) {
    const p = project();
    const r = p.setup(args);
    assert.equal(r.last, "READY");
    const kept = JSON.parse(readFileSync(keyFile(p.home), "utf8"));
    const pub = publicBytes(Buffer.from(kept.secret, "base64url"));
    const fingerprint = hybridFingerprint(hybridPublic(Buffer.from(kept.secret, "base64url"))), publicKey = Buffer.from(pub).toString("base64url");
    if (isFree(r.out)) assert.equal(p.message().includes(fingerprint) || p.message().includes(publicKey) || p.message().includes(SIGNED_BY), false, "the free part's message shows no key and no line of the page");
    else assert.match(p.message(), new RegExp(`For a record that is mine, that page shows this line:\\n  Signed by key ${fingerprint}\\nThat is the fingerprint of the key that signs my records\\. The public half of that key, which is not a secret:\\n  ${publicKey}\\n`));
    assert.match(r.out, new RegExp(`Fingerprint of that key: ${fingerprint}\\n`));
    assert.notEqual(publicKey, kept.secret);
    // The secret half: in its own file, for its owner only, and nowhere else.
    assert.equal(process.platform === "win32" || (statSync(keyFile(p.home)).mode & 0o077) === 0, true, "the key file is for its owner only");
    const everywhere = [r.out, r.err, ...Object.keys(tree(p.top)).filter((f) => !f.endsWith("/")).map((f) => p.read(f))];
    assert.equal(everywhere.some((text) => text.includes(kept.secret)), false, "the secret half is in no file of the project and in no line printed");
    assert.equal(p.json(CONFIG_FILE).state.replace(/^~/, p.home), dirname(keyFile(p.home)), "the hook signs with the key the message names");
    assert.match(p.json(CONFIG_FILE).state, /^~\/\.gatecheck\/state\/project-[0-9a-f]{12}$/, "named from the home folder, and not by its path");
  }
  // The line is worded as the page words it: the page that checks a record puts these words before the fingerprint.
  assert.equal(SIGNED_BY, "Signed by key");
  assert.equal(readFileSync(join(GATE, "..", "web", "verify.html"), "utf8").split(`>${SIGNED_BY} <span class="mono" id="minuteKey"></span>`).length, 2, "web/verify.html no longer says \"Signed by key\" before the key's fingerprint");
  assert.match(clientMessage(newMap({ start: "closed", open: [] }) as ProjectMap, AT, null, true), /I keep no signed log yet, so there is no signing key to show you\./);
  assert.doesNotMatch(clientMessage(newMap({ start: "read", open: [] }) as ProjectMap, AT, null, true), /fingerprint|Signed by key/);
});

test("the folder of the signed log is never inside the project: --state there is refused with nothing written, and a log's folder outside is used as named", () => {
  const p = project(), before = tree(p.top);
  for (const inside of [join(p.top, "state"), join(p.top, ".gatecheck", "state"), p.top]) {
    const r = p.setup(["--state", inside]);
    assert.equal(r.status, 2);
    assert.match(r.last, /^NOT READY: the folder for the signed log .* is inside the project\. The key that signs the log stands in that folder, and a commit or an open folder could carry it away\. Nothing was written\./);
    assert.deepEqual(tree(p.top), before);
  }
  const out = join(p.root, "my-log");
  const r = p.setup(["--state", out]);
  assert.equal(r.last, "READY");
  assert.equal(p.json(CONFIG_FILE).state, out);
  assert.equal(existsSync(join(out, "client-report-key.json")), true);
  assert.equal(existsSync(join(p.home, ".gatecheck")), false, "and nothing is written under the home folder");
});

test("after the set-up the REAL hook command, started as the settings start it, refuses a read in a closed folder, lets a read and a change through in the open one, never lets the map or its own config be changed, and stops a prompt when no folder is open", () => {
  const p = project();
  assert.equal(p.setup(["--open", "src:change"]).last, "READY");
  const handler = p.json(".claude/settings.local.json").hooks.PreToolUse[0].hooks[0];
  const hook = (event: Json) => {
    const env: NodeJS.ProcessEnv = { ...p.env };
    delete env[TRAFFIC_ENV];
    const r = spawnSync(handler.command, ["--disable-warning=ExperimentalWarning", ...handler.args], { input: JSON.stringify(event), encoding: "utf8", env, timeout: 60_000 });
    const out = r.stdout.trim() ? (JSON.parse(r.stdout) as Json) : null;
    return { status: r.status, stdout: r.stdout.trim(), decision: out?.hookSpecificOutput?.permissionDecision ?? out?.decision ?? null, reason: (out?.hookSpecificOutput?.permissionDecisionReason ?? out?.reason ?? "") as string };
  };
  const call = (tool: string, input: Json) => hook({ session_id: "sess-0001", hook_event_name: "PreToolUse", tool_name: tool, tool_input: input, cwd: p.top, tool_use_id: "toolu_01" });
  for (const [tool, input] of [["Read", { file_path: p.at("src/main.ts") }], ["Edit", { file_path: p.at("src/main.ts"), old_string: "main", new_string: "start" }], ["Bash", { command: "cat src/main.ts" }]] as const) {
    const r = call(tool, input);
    assert.deepEqual([r.status, r.stdout], [0, ""], `${tool} in the open folder was not let through: ${r.reason}`);
  }
  for (const [tool, input] of [["Read", { file_path: p.at("data/customers.csv") }], ["Bash", { command: "cat data/customers.csv" }], ["Edit", { file_path: p.at(MAP_FILE), old_string: "no", new_string: "only" }], ["Write", { file_path: p.at(CONFIG_FILE), content: "{}" }], ["Read", { file_path: p.at(`${CLIENT_FOLDER}/${MESSAGE_FILE}`) }]] as const) {
    const r = call(tool, input);
    assert.equal(r.decision, "deny", `${tool} ${JSON.stringify(input).slice(0, 60)} was not refused`);
  }
  assert.match(call("Read", { file_path: p.at("data/customers.csv") }).reason, /is "No AI on our code\."/);
  // A prompt: let through while a folder is open; stopped when the map opens nothing.
  const prompt = { session_id: "sess-0001", hook_event_name: PROMPT_EVENT, cwd: p.top, prompt: "PROMPTMARK please look at the customers" };
  assert.deepEqual([hook(prompt).status, hook(prompt).stdout], [0, ""]);
  const closed = project();
  assert.equal(closed.setup().last, "READY");
  const h2 = closed.json(".claude/settings.local.json").hooks[PROMPT_EVENT][0].hooks[0];
  const stopped = spawnSync(h2.command, ["--disable-warning=ExperimentalWarning", ...h2.args], { input: JSON.stringify({ ...prompt, cwd: closed.top }), encoding: "utf8", env: closed.env, timeout: 60_000 });
  assert.equal(JSON.parse(stopped.stdout).decision, "block", stopped.stdout + stopped.stderr);
  assert.equal((stopped.stdout + stopped.stderr).includes("PROMPTMARK"), false, "nothing of the prompt is in the answer");
  // The log is signed with the key the message names, and no line of it holds the prompt.
  const state = dirname(keyFile(p.home));
  assert.equal(existsSync(join(state, "calls.jsonl")), true, "the signed log is on");
  for (const home of [p.home, closed.home]) for (const f of readdirSync(dirname(keyFile(home)))) assert.equal(readFileSync(join(dirname(keyFile(home)), f), "utf8").includes("PROMPTMARK"), false, f);
});

/** The four messages the function wrote on 15 December 2026, before the free part's message was cut to what the free
 *  part makes: the fingerprint of each, for the two maps and the two keys below. */
const AS_IT_WAS: [string, boolean, string][] = [
  ["closed", true, "2340bb95e1af5a7d571dc0357a67e74253d5418023d2f73b9754a3b8e61bb73e"],
  ["closed", false, "4bdc7c0760ff84d3a26d14add5bd972508bd5a808d6995998a1aec37b8a3769b"],
  ["open", true, "93ca2c16bdf800040bba2a83dffdcc0ce033c3163e5af58f93cb199f4be5f6a2"],
  ["open", false, "753cfd104f4eeb7f7b40cc392f125079533bae192d13c28c28186fe2c2e05c27"],
];
/** Two maps WITHOUT a list of secret files, as every map was before the list: their messages keep their bytes. */
const TWO_MAPS = { closed: newMap({ start: "closed", open: [], secrets: false }) as ProjectMap, open: newMap({ start: "closed", open: [{ path: "src/", may: "change" }, { path: "README.md", may: "read" }], secrets: false }) as ProjectMap };
/** The same two as a new map is written today: with the list. */
const TWO_MAPS_TODAY = { closed: newMap({ start: "closed", open: [] }) as ProjectMap, open: newMap({ start: "closed", open: [{ path: "src/", may: "change" }, { path: "README.md", may: "read" }] }) as ProjectMap };
const A_KEY = { fingerprint: "f".repeat(43), publicKey: "p".repeat(43) };

test("WITH THE PAID PART THE MESSAGE IS AS IT WAS, byte for byte: the sentences about a signed record, the page that checks one and the key's line, for a map closed everywhere and for one with open folders, with a key and without", () => {
  for (const [which, withKey, was] of AS_IT_WAS) {
    const message = clientMessage(TWO_MAPS[which as "closed" | "open"], AT, withKey ? A_KEY : null, true);
    // Since 20 December 2026 a map with open folders has ONE line more, the last of the limits: the names of files
    // that Claude Code sends at the start. Without that line the bytes are the old ones. A map closed everywhere
    // stops the prompt before the model, and its message is as it was.
    const names = `  - ${CLAUDE_MESSAGE_LIMIT}\n`;
    assert.equal(message.split(names).length, which === "open" ? 2 : 1);
    // Since 22 December 2026 the sentence on who has tested it is worded anew, and nothing else is.
    const then = message
      .replace("Its makers have tested it with Claude Code. Nobody outside has reviewed it yet.", "Claude Code is the only AI tool this has been tested with.")
      .replace("It is set up for Claude Code. Its makers have tested it with that tool. Nobody outside has reviewed it yet.", "It is set up for Claude Code, the only AI tool it has been tested with.");
    assert.notEqual(then, message);
    assert.equal(sha(then.replace(names, "")), was, `${which}, ${withKey ? "with a key" : "with no key"}: the paid part's message changed`);
    assert.match(message, /How you can check a record yourself, offline:\nWhen I send you a signed record, you do not have to take my word for it\./);
    assert.equal(message.includes(`  ${SIGNED_BY} ${A_KEY.fingerprint}\n`), withKey);
    // With the list of secret files, as a new map holds it today: for a map closed everywhere the same bytes (it
    // lists no folder, so it lists no file either); for one with open folders the same bytes and ONE line more,
    // at the end of the map's lines.
    const today = TWO_MAPS_TODAY[which as "closed" | "open"], withList = clientMessage(today, AT, withKey ? A_KEY : null, true);
    assert.equal(today.secrets!.length > 0, true);
    if (which === "closed") assert.equal(withList, message);
    else {
      const one = `  ${secretsLines(today, false)[0]}\n`;
      assert.equal(withList.split(one).length, 2, "the line about the secret files stands in the message once");
      assert.equal(withList.replace(one, ""), message, "and nothing else differs");
      assert.equal(withList.includes(`README.md: "Yes, but only this." The AI may read there and change nothing.\n${one}\n${REPLY_LINE}`), true, "it is the last of the map's lines");
    }
  }
});

test("THE FREE MESSAGE PROMISES NOTHING THE FREE PART CANNOT MAKE: without the paid part the message holds no sentence about a record, no key, no fingerprint and no page; it says what the free part does (the map, both walls, the check that ends on READY), keeps the reply and \"confirmed\" lines and every limit, and leads with \"No AI on our code.\" for a map closed everywhere", () => {
  const maps: [ProjectMap, boolean][] = [[TWO_MAPS.closed, true], [TWO_MAPS.open, false], [TWO_MAPS_TODAY.closed, true], [TWO_MAPS_TODAY.open, false], [newMap({ start: "ask", open: [] }) as ProjectMap, false], [newMap({ start: "read", open: [] }) as ProjectMap, false], [newMap({ start: "open", open: [{ path: "src/", may: "read" }] }) as ProjectMap, false]];
  for (const [map, closed] of maps) {
    const message = clientMessage(map, AT, A_KEY, false);
    assert.equal(closedEverywhere(map), closed);
    assert.doesNotMatch(withoutConfirmed(message), RECORD_WORDS, `${JSON.stringify(map.rest)}: the free message speaks of a record, a key or a page`);
    assert.equal(message.includes(A_KEY.fingerprint) || message.includes(A_KEY.publicKey), false);
    assert.equal(clientMessage(map, AT, null, false), message, "the key changes nothing in the free message");
    // What it says in their place: both walls, and the check a client can ask to see.
    assert.equal(message.includes(`\n\n${wallsLines(closed).join("\n")}\n\nThe limits:\n`), true);
    assert.match(message, /Two walls, set up together\. The first is the hook above\. The second is a list of rules in Claude Code's own settings for this project, which Claude Code applies itself/);
    assert.match(message, /Its last line starts with READY, or with NOT READY and what is missing\. Ask me and I will run it in front of you\./);
    // READY is the word the check ends on, never a thing the message says has happened: it is written before the check.
    assert.doesNotMatch(message, /(said|says|was|ended|ended on|it is) READY|READY (now|today)/);
    assert.equal(message.includes(`${REPLY_LINE}\n${CONFIRMED_LINE}\n`), true);
    for (const limit of MESSAGE_LIMITS) assert.equal(message.includes(`  - ${limit}\n`), true, limit);
    assert.equal(message.split("\n")[0], closed ? ANSWER_WORDS.no : "Hello,");
    // The same rules as every message: no number, no customer, no word that promises.
    assert.doesNotMatch(message, /\d|%|customer|client said|secure|guarantee|prevents|proof that/i);
    // The secret files stand in it in one line when the map lists them and opens anything, and in no other line.
    assert.equal(message.split("\n").filter((l) => l.includes("Secret files")).length, !closed && map.secrets?.length ? 1 : 0, JSON.stringify(map.rest));
    assert.doesNotMatch(secretsLines(map).join("\n"), /secure|guarantee|prevents|proof that|safe/i);
    // And nothing else differs from the paid part's message: every line of the free one that is not about the walls
    // stands in the paid one too.
    const paid = clientMessage(map, AT, A_KEY, true).split("\n");
    for (const l of message.split("\n")) assert.equal(paid.includes(l) || wallsLines(closed).includes(l), true, `a line of the free message is in neither: ${l}`);
  }
  assert.match(wallsLines(true).join("\n"), /What holds that answer on my machine:[\s\S]*they close the whole project to the AI\.[\s\S]*One command reads that answer and both walls back\./);
  assert.match(wallsLines(false).join("\n"), /What holds the map on my machine:[\s\S]*they are written from the same map\.[\s\S]*One command reads the map and both walls back\./);
  assert.doesNotMatch(wallsLines(true).join("\n"), /\bmap\b|may read|read and change|src\/|data\//, "the message for a map closed everywhere names no map and nothing an AI may do");
});

/** A copy of the command that holds only the files it imports, and the files those import: how it stands in the
 *  free part, where the command that makes the page for a client is not there. */
function freeCopy(): { root: string; setup: string; door: string; files: string[] } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gate-setup-free-")));
  const seen = new Set<string>();
  const take = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/^\s*(?:import|export)\b[^"']*\bfrom\s+["'](\.[^"']+)["']/gm)) take(resolve(dirname(file), m[1]));
  };
  // The command, and the two it starts or names in the settings: the settings command and the hook.
  for (const script of ["setup.ts", "project-settings.ts", "agent-hook.mjs", "agent-hook.ts", "map.ts"]) take(join(GATE, "scripts", script));
  for (const file of seen) {
    const to = join(root, "gate", relative(GATE, file));
    mkdirSync(dirname(to), { recursive: true });
    cpSync(file, to);
  }
  // The front door, which starts the command by its word.
  cpSync(join(GATE, "..", "gatecheck.mjs"), join(root, "gatecheck.mjs"));
  // The packages the hook's own imports need, where this folder finds them.
  let dir = GATE;
  while (!existsSync(join(dir, "node_modules")) && dirname(dir) !== dir) dir = dirname(dir);
  symlinkSync(realpathSync(join(dir, "node_modules")), join(root, "node_modules"), "dir");
  return { root, setup: join(root, "gate", "scripts", "setup.ts"), door: join(root, "gatecheck.mjs"), files: [...seen].map((f) => relative(GATE, f)).sort() };
}
/** What changes from one run to the next in what the command prints: the project's place, the name of the log's
 *  folder (it is made from that place), and the key's fingerprint. */
const steady = (out: string, top: string) => out.replaceAll(top, "<project>").replace(/project-[0-9a-f]{12}/g, "project-<id>").replace(/(Fingerprint of that key: )[A-Za-z0-9_-]{43}/, "$1<fingerprint>");

test("THE FREE PART RUNS THE SET-UP WITHOUT THE PAID PART: a copy that holds only the files the command imports ends READY, says the one line about the page, makes no page, and prints what the example's page shows, line for line; a second run changes no byte, and --undo leaves the project as it was", () => {
  const free = freeCopy();
  assert.deepEqual(free.files.filter((f) => /client-answer|client-report|share|change-statement/.test(f)), [], "the command imports no file of the paid part, and no file it imports does");
  assert.deepEqual(readdirSync(join(free.root, "gate", "scripts")).sort(), ["agent-hook.mjs", "agent-hook.ts", "map.ts", "project-settings.ts", "setup.ts"], "the command that makes the page is not in the copy");
  const p = project();
  const before = tree(p.top);
  const r = p.setup(["--open", "src:change"], { script: free.setup, cwd: free.root });
  assert.deepEqual([r.status, r.last], [0, "READY"], r.out + r.err);
  assert.equal(r.out.includes(`\n${PAID_LINE}\n`), true);
  assert.equal(PAID_LINE, "The page for the client is the paid part; this message is enough to start.");
  assert.deepEqual(readdirSync(p.at(CLIENT_FOLDER)).sort(), [PLAIN_FILE, MESSAGE_FILE].sort(), "the folder holds the message and the map in plain words, and no page");
  // The example's page shows this run as a person sees it: the command typed at the front door, without --all, and
  // the one screen it printed.
  const page = readFileSync(join(GATE, "examples", "folder-map", "README.md"), "utf8");
  const shown = page.match(/<!-- one-step -->\n```sh\n([^\n]+)\n```\n\n```text\n([\s\S]*?)```\n<!-- \/one-step -->/);
  assert.ok(shown, "the example's page has no \"One step\" part between its two marks");
  assert.equal(shown![1], "node gatecheck.mjs setup /path/to/the/project --open src:change");
  const fresh = project();
  const screen = spawnSync(process.execPath, [free.door, "setup", fresh.top, "--open", "src:change"], { encoding: "utf8", env: fresh.env, cwd: free.root, timeout: 120_000 });
  assert.deepEqual([screen.status, last(screen.stdout)], [0, "READY"], screen.stdout + screen.stderr);
  assert.equal(screen.stdout.split("\n").length < r.out.split("\n").length, true, "the one screen is shorter than the whole account");
  const theirs = shown![2].match(/^Project: (.+)$/m)![1];
  assert.equal(steady(shown![2], theirs), steady(screen.stdout, fresh.top), "what the example's page shows is not what the command prints today");
  // The same run in the free copy, twice and undone. No page is made there, so the walls are written once in each
  // run: the second run must leave every file as the first wrote it, byte for byte.
  const once = tree(p.top);
  assert.equal(p.setup(["--open", "src:change"], { script: free.setup, cwd: free.root }).last, "READY");
  assert.deepEqual(tree(p.top), once, "a second run in the free part changed a file");
  assert.equal(p.setup(["--undo"], { script: free.setup, cwd: free.root }).last, "UNDONE");
  assert.deepEqual(tree(p.top), before);
});

test("THE FREE PART'S MESSAGE, WRITTEN BY THE REAL COMMAND IN A COPY WITHOUT THE PAID PART: for a map closed everywhere and for one with an open folder, message.txt is the free message and no other; it holds no sentence about a record, not the key's fingerprint, not its public half and not the page's line, while the command still prints the fingerprint for the developer; the same project set up where the paid part is there gets the other message", () => {
  const free = freeCopy();
  for (const args of [[], ["--open", "src:change"]]) {
    const p = project();
    const r = p.setup(args, { script: free.setup, cwd: free.root });
    assert.deepEqual([r.status, r.last, isFree(r.out)], [0, "READY", true], r.out + r.err);
    const kept = JSON.parse(readFileSync(keyFile(p.home), "utf8"));
    const pub = publicBytes(Buffer.from(kept.secret, "base64url"));
    const fingerprint = hybridFingerprint(hybridPublic(Buffer.from(kept.secret, "base64url"))), publicKey = Buffer.from(pub).toString("base64url");
    const message = p.message(), map = p.json(MAP_FILE) as ProjectMap;
    assert.equal(message, clientMessage(map, AT, null, false), "the file is not the free message");
    assert.notEqual(message, clientMessage(map, AT, { fingerprint, publicKey }, true));
    assert.doesNotMatch(withoutConfirmed(message), RECORD_WORDS);
    assert.equal(message.includes(fingerprint) || message.includes(publicKey) || message.includes(SIGNED_BY) || message.includes("verify.html"), false);
    assert.equal(message.split("\n")[0], args.length ? "Hello," : ANSWER_WORDS.no, "the lead for a map closed everywhere is kept");
    assert.equal(message.includes(`${REPLY_LINE}\n${CONFIRMED_LINE}\n`), true);
    assert.match(message, /Its last line starts with READY, or with NOT READY and what is missing\./);
    // The developer is still told the key's fingerprint: the signed log is on, and that is the free part.
    assert.match(r.out, new RegExp(`Fingerprint of that key: ${fingerprint}\\n`));
    // The command where this file stands: with the paid part beside it, the message is the other one.
    const here = project();
    const h = here.setup(args);
    assert.equal(h.last, "READY");
    assert.equal(here.message() === clientMessage(here.json(MAP_FILE) as ProjectMap, AT, null, false), isFree(h.out), "the message does not follow whether the paid part is there");
  }
});

test("what the one step does not do is printed at every set-up and stands on the page of limits, word for word, between its two marks; the example's page links to that page, shows the command and says the words READY and NOT READY", () => {
  const page = readFileSync(join(GATE, "examples", "folder-map", "README.md"), "utf8");
  const p = project();
  const r = p.setup();
  const limits = publicPage("docs/what-does-not-work-yet.md");
  for (const line of SETUP_DOES_NOT) assert.equal(r.out.includes(`\n  ${line}\n`), true, line);
  assert.deepEqual(limits.match(/<!-- setup-limits -->\n([\s\S]*?)<!-- \/setup-limits -->/)?.[1].trimEnd().split("\n"), SETUP_DOES_NOT.map((l) => `- ${l}`), "the page of limits holds the set-up's own lines, word for word");
  assert.equal(page.includes("](../../../docs/what-does-not-work-yet.md)"), true, "the example's page links to the page of limits");
  for (const limit of MESSAGE_LIMITS) assert.equal((SETUP_DOES_NOT as readonly string[]).includes(limit), true, limit);
  assert.match(page, /^## One step$/m);
  assert.equal(page.indexOf("## One step") < page.indexOf("## The two files here"), true, "the part stands at the top, above the sections that were there");
  for (const section of ["## While a folder is closed: list the commands the AI may run", "## \"Ask us first.\": write the approval down", "## The message for your client", "## What goes into git", "## Read it back, take it out", "## What the AI is told", "## Keep the AI out of your secrets", "## The two files here", "## The worst three"]) assert.equal(page.includes(`\n${section}\n`), true, `${section} is gone`);
  // What the example's page no longer lists stands on the page of limits, each under its own heading.
  for (const section of ["## The set-up (`node gatecheck.mjs setup`)", "## The map, and the two walls for Claude Code", "## While a folder is closed: shell commands", "## Secret files (`setup --secrets`)", "## The stop before the model (\"No AI on our code.\")"]) assert.equal(limits.includes(`\n${section}\n`), true, `${section} is gone from the page of limits`);
  // The strict level, said beside the command that lists a line: a closed folder also stops a test run, a build and a commit.
  assert.match(page.replace(/\s+/g, " "), /`npm test`, a build, a script, `git status` and `git commit` are refused/);
  assert.equal(page.includes('node gatecheck.mjs setup /path/to/the/project --run "npm test"'), true);
  assert.match(page.replace(/\s+/g, " "), /a listed line is let through unread, and a program it starts can read any file, a closed one too/);
  assert.match(page, /`READY`/);
  assert.match(page, /`NOT READY: /);
  assert.doesNotMatch(page.slice(page.indexOf("## One step"), page.indexOf("## The two files here")), /secure|guarantee|prevents|proof that/i);
});

test("THE NAMES OF CLOSED FILES: every set-up, the one with --secrets too, every message for a map with open folders and the record's notice say that names can reach the model before any tool call; the three tools where it was seen are named with their version, and for the other two the line says it was not checked", async () => {
  const [codex, gemini, qwen, opencode, record] = await Promise.all([import("../src/setup-codex.ts"), import("../src/setup-gemini.ts"), import("../src/setup-qwen.ts"), import("../src/setup-opencode.ts"), import("../src/record-check.ts")]);
  const one = (lines: readonly string[], re: RegExp, what: string) => assert.equal(lines.filter((l) => re.test(l)).length, 1, what);
  for (const [what, lines] of [["Claude Code", SETUP_DOES_NOT], ["--secrets", SECRETS_SETUP_DOES_NOT]] as const) one(lines, /^The names of files in closed folders can reach the model before any tool call.*Claude Code 2\.1\.346.*their contents did not\./, what);
  for (const [tool, lines, limits, wall] of [["Codex", codex.CODEX_SETUP_DOES_NOT, codex.CODEX_MESSAGE_LIMITS, "hook"], ["OpenCode", opencode.OPENCODE_SETUP_DOES_NOT, opencode.OPENCODE_MESSAGE_LIMITS, "plugin"]] as const) {
    one(lines, new RegExp(`that was seen with Qwen Code 0\\.30\\.3 and Gemini CLI 0\\.73\\.0\\. Whether ${tool} sends file names was not checked`), tool);
    one(limits, new RegExp(`closed ones included, before the ${wall} sees anything\\. Whether ${tool} does was not checked\\.`), `${tool}, the message`);
  }
  for (const [tool, lines, limits] of [["Gemini CLI", gemini.GEMINI_SETUP_DOES_NOT, gemini.GEMINI_MESSAGE_LIMITS], ["Qwen Code", qwen.QWEN_SETUP_DOES_NOT, qwen.QWEN_MESSAGE_LIMITS]] as const) {
    one(lines, new RegExp(`^${tool} sends the model a list of the project's folders and file names with every request, closed folders included`), tool);
    one(limits, new RegExp(`^${tool} sends the AI model a list of the project's folders and file names, the closed ones included`), `${tool}, the message`);
  }
  assert.match(CLAUDE_MESSAGE_LIMIT, /the names of files .* also files in a closed folder, before the hook sees anything\./);
  assert.match(CLAUDE_NAMES_LINE, /With nothing changed, no file name was sent\.$/);
  assert.match(record.MAP_NOTICE, /The names of closed files can reach the model before any tool call/);
});
