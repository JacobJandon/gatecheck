// The one step for OpenCode (scripts/setup.ts --agent opencode): our plugin in the project's own
// .opencode/plugins/gatecheck.js, what the check reads from files, the words it says every time, the message for the
// client, and the way back. The REAL command is run on throwaway projects, with the developer's home folder set to a
// throwaway one.
//
// WHAT THIS DOES NOT SHOW. OpenCode is not started here, and nothing of OpenCode is on this machine's path for these
// tests: the plugin the set-up wrote is loaded by node and its `tool.execute.before` is called by hand, with calls in
// the shape OpenCode 1.19.6 handed the plugin on 15 December 2026 (test/fixtures/agents/opencode-live.json), so the
// REAL hook is started by the REAL plugin. Node is not Bun, OpenCode's own runtime. What ran against the real
// program is scripts/live-opencode.sh, a check a person runs; OPENCODE_SETUP_LIVE holds what it showed, and the last
// test here holds the pages to those sentences.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { OPENCODE_LIVE } from "../src/agents.ts";
import { ANSWER_WORDS, HOOK_KEPT, MAP_FILE, mapStop } from "../src/map.ts";
import { CLIENT_FOLDER, CONFIG_FILE, CONFIRMED_LINE, MESSAGE_FILE, MESSAGE_LIMITS, REPLY_LINE, SETUP_NOTE, newMap, readSetupNote, setupNoteText } from "../src/setup.ts";
import { CODEX_HOOKS_FILE } from "../src/setup-codex.ts";
import { GEMINI_SETTINGS_FILE } from "../src/setup-gemini.ts";
import { SECRETS_LIMITS, SECRET_NAMES } from "../src/secrets.ts";
import { EVERYDAY_DOES_NOT, LEVEL_WORDS } from "../src/everyday.ts";
import { OPENCODE_ALWAYS, OPENCODE_MESSAGE_LIMITS, OPENCODE_PLUGIN_FILE, OPENCODE_READY_LINE, OPENCODE_SETUP_DOCS, OPENCODE_SETUP_DOES_NOT, OPENCODE_SETUP_LIVE, opencodeClientMessage, opencodePluginText, readOpencodePlugin } from "../src/setup-opencode.ts";

type Json = Record<string, any>;
const AT = new Date("2026-12-15T12:00:00Z");
const GATE = fileURLToPath(new URL("../", import.meta.url));
const SETUP = join(GATE, "scripts", "setup.ts");
const HOOK = join(GATE, "scripts", "agent-hook.mjs");
const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const last = (out: string) => out.trimEnd().split("\n").at(-1) ?? "";

/** A throwaway project with a home folder of its own beside it. */
function project() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gate-setup-opencode-")));
  const top = join(root, "project"), home = join(root, "home");
  for (const dir of [top, home]) mkdirSync(dir, { recursive: true });
  for (const [path, text] of [["src/main.ts", "// main\n"], ["data/customers.csv", "name\n"], ["README.md", "# r\n"]]) {
    mkdirSync(dirname(join(top, path)), { recursive: true });
    writeFileSync(join(top, path), text);
  }
  mkdirSync(join(top, ".git"));
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home };
  const setup = (args: string[] = ["--agent", "opencode"]) => {
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", SETUP, top, "--all", ...args], { encoding: "utf8", env, cwd: GATE, timeout: 120_000 });
    return { status: r.status, out: r.stdout, err: r.stderr, last: last(r.stdout) };
  };
  const at = (path: string) => join(top, path);
  const read = (path: string) => readFileSync(at(path), "utf8");
  const json = (path: string): Json => JSON.parse(read(path));
  return { root, top, home, env, setup, at, read, json, message: () => read(`${CLIENT_FOLDER}/${MESSAGE_FILE}`) };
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
const says = (out: string, lines: readonly string[]) => lines.every((l) => out.includes(l));

/** The plugin the set-up wrote, loaded by node, with its `tool.execute.before` called as OpenCode calls it: the input
 *  `{ tool, sessionID, callID }` and the output `{ args }`. Resolves to "went on" or to the error it threw. */
async function plugin(p: ReturnType<typeof project>) {
  // A copy with another name each time, so that node loads the file as it is now.
  const copy = join(p.root, `plugin-${Math.random().toString(36).slice(2)}.mjs`);
  writeFileSync(copy, p.read(OPENCODE_PLUGIN_FILE));
  const mod = await import(pathToFileURL(copy).href);
  const hooks = await mod.Gatecheck({ directory: p.top, worktree: p.top });
  let n = 0;
  return async (tool: string, args: Json): Promise<string> => {
    // The plugin starts the hook with this process's environment, as it does in OpenCode: the home folder is the
    // throwaway one for that moment, because the config names the log's folder from it ("~/…").
    const home = process.env.HOME;
    process.env.HOME = p.home;
    try {
      await hooks["tool.execute.before"]({ tool, sessionID: "ses_test", callID: `call_${++n}` }, { args });
      return "went on";
    } catch (e) {
      return (e as Error).message;
    } finally {
      process.env.HOME = home;
    }
  };
}

test("OPENCODE: --agent opencode writes the map as today and ONE wall, our plugin in the project's own .opencode/plugins/gatecheck.js, byte for byte the set-up's, naming this node, this hook and this project's config; nothing is written for Claude Code, Codex or Gemini CLI, and no page is made", () => {
  const p = project();
  const r = p.setup(["--agent", "opencode", "--open", "src:change"]);
  assert.equal(r.status, 0, r.out + r.err);
  assert.equal(r.last, OPENCODE_READY_LINE);
  assert.equal(p.read(OPENCODE_PLUGIN_FILE), opencodePluginText(process.execPath, HOOK, p.at(CONFIG_FILE)));
  assert.deepEqual(readOpencodePlugin(p.read(OPENCODE_PLUGIN_FILE)), { ours: true, node: process.execPath, hook: HOOK, config: p.at(CONFIG_FILE) });
  assert.deepEqual(readdirSync(p.at(".opencode")), ["plugins"]);
  assert.deepEqual(readdirSync(p.at(".opencode/plugins")), ["gatecheck.js"]);
  for (const other of [".claude", CODEX_HOOKS_FILE, GEMINI_SETTINGS_FILE, "opencode.json", `${CLIENT_FOLDER}/page.html`]) assert.equal(existsSync(p.at(other)), false, other);
  assert.match(r.out, /Page for the client: NOT MADE for OpenCode\./);
  assert.ok(says(r.out, OPENCODE_SETUP_DOES_NOT), "the command prints what it does not do, word for word");
  assert.deepEqual(readSetupNote(p.json(SETUP_NOTE))?.opencode, { held_before: false, made: true });
  const plain = p.read(OPENCODE_PLUGIN_FILE);
  assert.ok(plain.split("\n").length < 50, "the plugin is short");
  assert.match(plain, /It is not a sandbox\. Whoever edits this file or OpenCode's settings can remove it\./);
});

test("OPENCODE, EVERY TIME: the set-up, the check and a run that ends NOT READY all say what no file read here shows; READY is never said alone", () => {
  const p = project();
  const no = p.setup(["--agent", "opencode", "--check"]);
  assert.match(no.last, /^NOT READY: /);
  assert.ok(says(no.out, OPENCODE_ALWAYS), no.out);
  const r = p.setup();
  assert.ok(says(r.out, OPENCODE_ALWAYS));
  const ready = p.setup(["--check"]);
  assert.equal(ready.status, 0, ready.out);
  assert.ok(says(ready.out, OPENCODE_ALWAYS));
  assert.equal(ready.last, OPENCODE_READY_LINE);
  assert.match(OPENCODE_READY_LINE, /^READY in this project's files\. NOT CHECKED/);
});

test("OPENCODE, THE CHECK: it reads files and writes nothing; each thing a file shows is named when it is missing: the plugin, a plugin changed by hand, another config, a program that is not there", () => {
  const p = project();
  assert.equal(p.setup().status, 0);
  const before = tree(p.top);
  const check = () => p.setup(["--check"]);
  assert.equal(check().last, OPENCODE_READY_LINE);
  assert.deepEqual(tree(p.top), before, "the check writes nothing");
  const saved = p.read(OPENCODE_PLUGIN_FILE);
  writeFileSync(p.at(OPENCODE_PLUGIN_FILE), saved.replace('if (r.code === 0 && answer?.decision === "pass") return;', "return;"));
  assert.match(check().last, /^NOT READY: \.opencode\/plugins\/gatecheck\.js is there and is not the plugin the set-up writes/);
  writeFileSync(p.at(OPENCODE_PLUGIN_FILE), opencodePluginText(process.execPath, HOOK, "/elsewhere/config.json"));
  assert.match(check().last, /a plugin that loads this project's config \(the one in the plugin is another file\)/);
  writeFileSync(p.at(OPENCODE_PLUGIN_FILE), opencodePluginText("/no/such/node", HOOK, p.at(CONFIG_FILE)));
  assert.match(check().last, /what the plugin starts: \/no\/such\/node is not there, or not named from the root; the plugin then stops every call/);
  writeFileSync(p.at(OPENCODE_PLUGIN_FILE), opencodePluginText(process.execPath, "agent-hook.ts", p.at(CONFIG_FILE)));
  assert.match(check().last, /agent-hook\.ts is not there, or not named from the root/);
  rmSync(p.at(OPENCODE_PLUGIN_FILE));
  assert.match(check().last, /^NOT READY: missing: the plugin on tool calls \(\.opencode\/plugins\/gatecheck\.js\)/);
  writeFileSync(p.at(OPENCODE_PLUGIN_FILE), saved);
  assert.equal(check().last, OPENCODE_READY_LINE);
});

test("OPENCODE, THE PLUGIN'S TEXT: any path reads back as it was written, quotes and backslashes too; a file that differs by one byte is not ours", () => {
  for (const [node, hook, config] of [["/usr/bin/node", "/a/agent-hook.ts", "/c.json"], ['/it\'s "here"\\x/node', "/w/my project/agent-hook.ts", "/ü/ñ/conf ig.json"]]) {
    const text = opencodePluginText(node, hook, config);
    assert.deepEqual(readOpencodePlugin(text), { ours: true, node, hook, config });
    assert.deepEqual(readOpencodePlugin(text + " "), { ours: false });
    assert.deepEqual(readOpencodePlugin(text.replace("20000", "1")), { ours: false });
  }
  assert.deepEqual(readOpencodePlugin(null), { ours: false });
  assert.deepEqual(readOpencodePlugin("export const X = 1;\n"), { ours: false });
});

test("OPENCODE: running it twice changes nothing, byte for byte; --undo leaves the project exactly as before when the set-up made everything, and never touches the signed log or its key", () => {
  const p = project();
  const before = tree(p.top);
  assert.equal(p.setup(["--agent", "opencode", "--open", "src"]).status, 0);
  const once = tree(p.top);
  assert.equal(p.setup(["--agent", "opencode", "--open", "src"]).status, 0);
  assert.deepEqual(tree(p.top), once, "a second run writes the same bytes");
  const state = join(p.home, ".gatecheck", "state"), stateBefore = tree(state);
  const u = p.setup(["--undo"]);
  assert.equal(u.status, 0, u.out);
  assert.equal(u.last, "UNDONE");
  assert.match(u.out, /OpenCode: the plugin \.opencode\/plugins\/gatecheck\.js was removed\./);
  assert.match(u.out, /A session of OpenCode that is already open keeps the plugins it loaded when it started\. Start a new one\./);
  assert.deepEqual(tree(p.top), before);
  assert.deepEqual(tree(state), stateBefore, "the signed log and its key are not touched");
});

test("OPENCODE, --undo REMOVES ONLY OURS: a .opencode/ that holds a person's files keeps them; files OpenCode wrote there are kept and named; a plugin changed by hand is kept; a plugin that was there before the set-up is left as it is", () => {
  const p = project();
  mkdirSync(p.at(".opencode/agents"), { recursive: true });
  writeFileSync(p.at(".opencode/agents/review.md"), "mine\n");
  assert.equal(p.setup().status, 0);
  // What OpenCode writes into a config folder when it starts (seen in the run).
  writeFileSync(p.at(".opencode/package.json"), "{}\n");
  const u = p.setup(["--undo"]);
  assert.equal(u.last, "UNDONE", u.out);
  assert.equal(p.read(".opencode/agents/review.md"), "mine\n");
  assert.equal(existsSync(p.at(OPENCODE_PLUGIN_FILE)), false);
  assert.equal(existsSync(p.at(".opencode/plugins")), false, "the folder the set-up made is gone once empty");

  const q = project();
  assert.equal(q.setup().status, 0);
  writeFileSync(q.at(".opencode/package.json"), "{}\n");
  const u2 = q.setup(["--undo"]);
  assert.match(u2.out, /KEPT: \.opencode\/ \(the set-up made it; it now holds files that are not the set-up's: package\.json\. OpenCode writes files of its own there when it starts\)/);
  assert.equal(existsSync(q.at(OPENCODE_PLUGIN_FILE)), false);

  const r = project();
  assert.equal(r.setup().status, 0);
  writeFileSync(r.at(OPENCODE_PLUGIN_FILE), r.read(OPENCODE_PLUGIN_FILE) + "// mine\n");
  const u3 = r.setup(["--undo"]);
  assert.match(u3.out, /KEPT: \.opencode\/plugins\/gatecheck\.js \(changed since the set-up wrote it/);
  assert.ok(existsSync(r.at(OPENCODE_PLUGIN_FILE)));
  assert.ok(existsSync(r.at(MAP_FILE)) && existsSync(r.at(CONFIG_FILE)), "while a plugin stays, the map and the config it loads stay");

  const s = project();
  assert.equal(s.setup().status, 0);
  const ours = s.read(OPENCODE_PLUGIN_FILE);
  writeFileSync(s.at(SETUP_NOTE), "{}");
  assert.equal(s.setup().status, 0);
  assert.deepEqual(readSetupNote(s.json(SETUP_NOTE))?.opencode, { held_before: true, made: false });
  const u4 = s.setup(["--undo"]);
  assert.match(u4.out, /KEPT: \.opencode\/plugins\/gatecheck\.js \(it held this plugin before the set-up ran/);
  assert.equal(s.read(OPENCODE_PLUGIN_FILE), ours);
});

test("OPENCODE, ONE TOOL FOR ONE PROJECT: a project set up for another tool is not also set up for OpenCode, and the other way round, with nothing written; --shared, a plugin file that is not ours and a .opencode that is no folder stop the command with nothing written", () => {
  for (const other of [[], ["--agent", "codex"], ["--agent", "gemini"], ["--agent", "qwen"]]) {
    const p = project();
    assert.ok([0, 1].includes(p.setup(other).status!));
    const before = tree(p.top);
    assert.match(p.setup().last, /^NOT READY: this project is set up for (Claude Code|Codex|Gemini CLI|Qwen Code), and this command sets a project up for one AI tool at a time\./);
    assert.deepEqual(tree(p.top), before);
  }
  const o = project();
  assert.equal(o.setup().status, 0);
  const before = tree(o.top);
  for (const other of [[], ["--agent", "codex"], ["--agent", "gemini"], ["--agent", "qwen"]]) {
    assert.match(o.setup(other).last, /^NOT READY: this project is set up for OpenCode/);
    assert.deepEqual(tree(o.top), before);
  }
  const h = project();
  assert.match(h.setup(["--agent", "opencode", "--shared"]).last, /^NOT READY: --shared names a settings file of Claude Code\. For OpenCode the plugin goes into \.opencode\/plugins\/gatecheck\.js\./);
  assert.match(h.setup(["--agent", "grok"]).last, /^NOT READY: --agent is claude, codex, gemini, qwen or opencode\./);
  mkdirSync(h.at(".opencode/plugins"), { recursive: true });
  writeFileSync(h.at(OPENCODE_PLUGIN_FILE), "export const Mine = async () => ({});\n");
  assert.match(h.setup().last, /gatecheck\.js is there and is not the plugin this command writes, so it was not written over\. Nothing was written\./);
  assert.equal(existsSync(h.at(MAP_FILE)), false);
  const k = project();
  writeFileSync(k.at(".opencode"), "x");
  assert.match(k.setup().last, /\.opencode is there and is not a folder\. Nothing was written\./);
  assert.equal(existsSync(k.at(MAP_FILE)), false);
});

test("OPENCODE, THE MESSAGE: it names the tool truthfully, holds the three answers word for word, every limit line of every message and then the limits that come with OpenCode, asks for \"confirmed\"; it never names another tool, or a second wall as there; the REAL command writes it", () => {
  for (const map of [newMap({ start: "closed", open: [{ path: "src/", may: "change" }] }), newMap({ start: "closed", open: [] })] as const) {
    if ("problem" in map) throw new Error(map.problem);
    for (const records of [false, true]) {
      const m = opencodeClientMessage(map, AT, null, records);
      assert.match(m, /The AI tool I use (on this project )?is OpenCode\./);
      for (const l of [...MESSAGE_LIMITS, ...OPENCODE_MESSAGE_LIMITS, REPLY_LINE, CONFIRMED_LINE]) assert.ok(m.includes(l), l);
      for (const w of Object.values(ANSWER_WORDS)) assert.ok(m.includes(w), w);
      assert.doesNotMatch(m, /Claude|Codex|Gemini/);
      assert.doesNotMatch(m, /second wall (is|stands)/);
      if (!records) assert.match(m, /With OpenCode there is no second wall behind it\./);
    }
  }
  const p = project();
  assert.equal(p.setup(["--agent", "opencode", "--open", "src"]).status, 0);
  const m = p.message();
  assert.ok(m.includes("The limits that come with OpenCode:"));
  assert.equal(m.includes(p.root), false, "no path of this machine");
  const closed = project().setup(["--agent", "opencode"]);
  assert.match(closed.out, /With OpenCode a prompt is NOT stopped: it goes to the model, and the plugin refuses what the model then asks to read or change\./);
});

/** The calls OpenCode's own files are never changed by, under any map. */
const OWN: [string, Json][] = [
  ["write", { filePath: ".opencode/plugins/gatecheck.js", content: "export const Gatecheck = async () => ({});\n" }],
  ["edit", { filePath: ".opencode/plugins/gatecheck.js", oldString: "Gatecheck", newString: "Off" }],
  ["write", { filePath: ".opencode/plugins/another.js", content: "export const X = async () => ({});\n" }],
  ["bash", { command: "printf '\\n' >> .opencode/plugins/gatecheck.js" }],
  ["bash", { command: "rm .opencode/plugins/gatecheck.js" }],
  ["write", { filePath: "opencode.json", content: "{}\n" }],
  ["write", { filePath: "opencode.jsonc", content: "{}\n" }],
  ["write", { filePath: MAP_FILE, content: "{}" }],
  ["edit", { filePath: CONFIG_FILE, oldString: "a", newString: "b" }],
];

test("OPENCODE: after the set-up the REAL plugin, loaded by node, starts the REAL hook for calls in the shape OpenCode handed over: it refuses reads, searches and writes in the closed folder, lets a read and an edit through in the open one, and never lets the map, its own config, the project's .opencode/ or opencode.json be changed, also under a map that allows every change", async () => {
  const p = project();
  assert.equal(p.setup(["--agent", "opencode", "--open", "src:change"]).last, OPENCODE_READY_LINE);
  const call = await plugin(p);
  for (const [tool, args] of [["read", { filePath: "src/main.ts" }], ["read", { filePath: join(p.top, "src/main.ts") }], ["edit", { filePath: "src/main.ts", oldString: "// main", newString: "// start" }], ["read", { filePath: "src" }], ["grep", { pattern: "main", path: "src" }], ["glob", { pattern: "*.ts", path: "src" }]] as [string, Json][]) {
    assert.equal(await call(tool, args), "went on", `${tool} ${JSON.stringify(args)} in the open folder`);
  }
  for (const [tool, args] of [["read", { filePath: "data/customers.csv" }], ["read", { filePath: "data" }], ["glob", { pattern: "**/*.csv" }], ["grep", { pattern: "name" }], ["bash", { command: "cat customers.csv", workdir: "data" }], ["bash", { command: "cat data/customers.csv" }], ["write", { filePath: "data/new.csv", content: "x" }], ["apply_patch", { patchText: "*** Begin Patch\n*** Add File: data/new.csv\n+x\n*** End Patch" }], ["webfetch", { url: "https://example.test/" }], ...OWN] as [string, Json][]) {
    const said = await call(tool, args);
    assert.match(said, /^Gatecheck refused this call: |No AI on our code\.|an agent never changes|this would also reach|not on the read-only list|refused/, `${tool} ${JSON.stringify(args).slice(0, 80)} was not refused: ${said}`);
    assert.notEqual(said, "went on");
  }
  assert.match(await call("read", { filePath: "data/customers.csv" }), /No AI on our code\./);
  const q = project();
  assert.equal(q.setup(["--agent", "opencode", "--start", "open"]).last, OPENCODE_READY_LINE);
  const open = await plugin(q);
  assert.deepEqual([await open("edit", { filePath: "data/customers.csv", oldString: "name", newString: "other" }), await open("write", { filePath: "notes/new.md", content: "x" })], ["went on", "went on"]);
  for (const [tool, args] of OWN) assert.notEqual(await open(tool, args), "went on", `under a map that allows every change, ${tool} ${JSON.stringify(args).slice(0, 80)} was not refused`);
  assert.match(await open(...OWN[0]), /an agent never changes the map or its own settings/);
  for (const kept of [".opencode/", "opencode.json", "opencode.jsonc"]) assert.ok((HOOK_KEPT as readonly string[]).includes(kept), kept);
  const map = q.json(MAP_FILE);
  for (const path of [".opencode/plugins/gatecheck.js", "opencode.json", "opencode.jsonc"]) {
    assert.equal(mapStop(map, path, "change", AT)?.code, "map_kept", path);
    assert.equal(mapStop(map, path, "read", AT), null, path);
  }
  const state = join(p.home, ".gatecheck", "state"), calls = readFileSync(join(state, readdirSync(state)[0], "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Json);
  assert.ok(calls.length > 0 && calls.every((c) => c.coding_agent === "opencode"), "the lines of the call log name OpenCode");
  assert.ok(calls.every((c) => /^call_\d+$/.test(c.call_id)), "each line keeps the id OpenCode gave the call");
});

test("OPENCODE, A HOOK THAT CANNOT DO ITS WORK STOPS THE CALL: the plugin refuses when the hook's program, its node or its config is not there, and when the hook does not answer \"pass\"; it never lets a call through unread", async () => {
  const p = project();
  assert.equal(p.setup(["--agent", "opencode", "--start", "open"]).last, OPENCODE_READY_LINE);
  const good = p.read(OPENCODE_PLUGIN_FILE);
  for (const [what, text] of [
    ["no hook file", opencodePluginText(process.execPath, join(p.root, "no-such-hook.ts"), p.at(CONFIG_FILE))],
    ["no node", opencodePluginText(join(p.root, "no-such-node"), HOOK, p.at(CONFIG_FILE))],
    ["no config", opencodePluginText(process.execPath, HOOK, join(p.root, "no-such-config.json"))],
    ["a hook that says something else", opencodePluginText("/bin/echo", "{\"decision\":\"allow\"}", p.at(CONFIG_FILE))],
  ] as const) {
    writeFileSync(p.at(OPENCODE_PLUGIN_FILE), text);
    const call = await plugin(p);
    const said = await call("read", { filePath: "src/main.ts" });
    assert.notEqual(said, "went on", what);
    assert.match(said, /Gatecheck refused this call/, what);
  }
  writeFileSync(p.at(OPENCODE_PLUGIN_FILE), good);
  assert.equal(await (await plugin(p))("read", { filePath: "src/main.ts" }), "went on");
});

test("OPENCODE AND THE SECRET FILES, AT THE EVERYDAY LEVEL: --secrets --agent opencode writes the same map as for Claude Code at the everyday level, ONE wall and nothing for a client; the REAL plugin and hook refuse a secret file to read, search, change and make, and a shell command that names one or reads a whole folder that holds one, and let other programs run (npm test, node, git status); --undo leaves the project as it was", async () => {
  const MARK = "MADE-UP-SECRET-7f3a";
  const p = project();
  for (const [path, text] of [[".env", `API_TOKEN=${MARK}\n`], ["config/.env.local", `DB_PASSWORD=${MARK}\n`], ["deploy/id_rsa", `${MARK}\n`], ["deploy/id_rsa.pub", "ssh-rsa AAAA made-up\n"]]) {
    mkdirSync(dirname(p.at(path)), { recursive: true });
    writeFileSync(p.at(path), text);
  }
  const before = tree(p.top);
  const r = p.setup(["--secrets", "--agent", "opencode"]);
  assert.deepEqual([r.status, r.last], [0, OPENCODE_READY_LINE], r.out + r.err);
  const map = p.json(MAP_FILE);
  assert.deepEqual(map, newMap({ start: "open", open: [] }) as Json, "the same map as --secrets writes for Claude Code");
  assert.deepEqual(map.secrets, [...SECRET_NAMES]);
  assert.deepEqual(p.json(CONFIG_FILE).map, { file: MAP_FILE, level: "everyday" });
  assert.ok(r.out.includes(LEVEL_WORDS.everyday));
  for (const line of [...SECRETS_LIMITS, ...EVERYDAY_DOES_NOT, ...OPENCODE_ALWAYS]) assert.equal(r.out.includes(`\n  ${line}\n`), true, line);
  for (const line of [...MESSAGE_LIMITS, ...OPENCODE_MESSAGE_LIMITS]) assert.equal(r.out.includes(`\n  ${line}\n`), false, `a line about a client: ${line}`);
  assert.equal(existsSync(p.at(".claude")), false, "nothing for Claude Code");
  assert.equal(existsSync(p.at(CLIENT_FOLDER)), false, "nothing for a client");
  assert.match(r.out, /by the hook alone \(for OpenCode there is no second wall\)/);
  const call = await plugin(p);
  for (const [tool, args] of [
    ["read", { filePath: ".env" }],
    ["read", { filePath: "config/.env.local" }],
    ["read", { filePath: "deploy/id_rsa" }],
    ["grep", { pattern: "API_TOKEN" }],
    ["bash", { command: "cat .env" }],
    ["bash", { command: "cat id_rsa", workdir: "deploy" }],
    ["bash", { command: "grep -r API_TOKEN ." }],
    ["bash", { command: "tar czf /tmp/all.tgz deploy" }],
    ["bash", { command: "git show HEAD:.env" }],
    ["edit", { filePath: ".env", oldString: "API_TOKEN", newString: "CHANGED" }],
    ["write", { filePath: "config/.env.production", content: "X=1" }],
    ["bash", { command: "rm .opencode/plugins/gatecheck.js" }],
    ["bash", { command: "printf x > opencode.json" }],
  ] as [string, Json][]) {
    const said = await call(tool, args);
    assert.notEqual(said, "went on", `${tool} ${JSON.stringify(args).slice(0, 80)} was not refused`);
    assert.equal(said.includes(MARK), false);
  }
  for (const [tool, args] of [["read", { filePath: "src/main.ts" }], ["read", { filePath: "deploy/id_rsa.pub" }], ["edit", { filePath: "src/main.ts", oldString: "// main", newString: "// start" }], ["grep", { pattern: "main", path: "src" }], ["bash", { command: "npm test" }], ["bash", { command: "node -e \"console.log(1)\"" }], ["bash", { command: "git status" }], ["bash", { command: "make build", workdir: "src" }]] as [string, Json][]) {
    assert.equal(await call(tool, args), "went on", `${tool} ${JSON.stringify(args).slice(0, 80)} was not let through`);
  }
  const undo = p.setup(["--undo"]);
  assert.deepEqual([undo.status, undo.last], [0, "UNDONE"], undo.out + undo.err);
  assert.deepEqual(tree(p.top), before);
});

test("OPENCODE, THE NOTE: a note of a set-up for OpenCode reads back as it was written; a note with an opencode member of another shape, or a folder it does not make, is no note", () => {
  const opencode = { settings: {}, made: [".gatecheck", ".opencode", ".opencode/plugins"], map: null, config: "b".repeat(64), client: {}, opencode: { held_before: false, made: true } };
  assert.deepEqual(readSetupNote(JSON.parse(setupNoteText(opencode))), opencode);
  for (const bad of [{ held_before: "no", made: true }, { held_before: false }, "yes", null, []]) assert.equal(readSetupNote({ ...JSON.parse(setupNoteText(opencode)), opencode: bad }), null, JSON.stringify(bad));
  assert.equal(readSetupNote({ ...JSON.parse(setupNoteText(opencode)), made: [".opencode/agents"] }), null);
});

test("OPENCODE, WHAT WAS READ AND WHAT RAN: the sentences of OpenCode's pages the set-up rests on are kept with their page and the version they came from; every page with a part on the one step for OpenCode carries, word for word, what held, each thing that got through, the sessions, what was not tested, the sentences said every time and the message's limits; the example's page says the same", () => {
  assert.equal(OPENCODE_SETUP_DOCS.read, "15 December 2026");
  assert.equal(OPENCODE_SETUP_DOCS.package, `opencode-ai ${OPENCODE_LIVE.opencode}`);
  assert.match(OPENCODE_SETUP_DOCS.source, new RegExp(`/tree/v${OPENCODE_LIVE.opencode.replace(/\./g, "\\.")}/`));
  for (const page of OPENCODE_SETUP_DOCS.pages) {
    assert.match(page.file, /^[a-z-]+\.mdx$/);
    assert.ok(page.quote.length > 15 && page.about.length > 5);
  }
  assert.equal(OPENCODE_SETUP_LIVE.opencode, OPENCODE_LIVE.opencode);
  assert.match(OPENCODE_SETUP_LIVE.held, /^In the sessions we tested, /);
  assert.match(OPENCODE_SETUP_LIVE.notTested, /^Not tested: an interactive session, .* a real model/);
  const at = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
  const pages = ["../README.md", "../../scripts/open-export/overlay/docs/codex-cursor-gemini.md", "../../docs/codex-cursor-gemini.md"].map(at).filter((path) => existsSync(path) && /One step for OpenCode/.test(readFileSync(path, "utf8")));
  const overlay = at("../../scripts/open-export/overlay/docs/codex-cursor-gemini.md");
  assert.ok(pages.length >= 1, "a page with a part on the one step for OpenCode");
  if (existsSync(overlay)) assert.ok(pages.includes(overlay) && pages.includes(at("../README.md")), "the gate's README and the export's page each have a part on the one step for OpenCode");
  for (const path of pages) {
    const page = readFileSync(path, "utf8").replace(/\n {0,2}/g, " ").replace(/\s+/g, " ");
    for (const sentence of [OPENCODE_SETUP_LIVE.held, OPENCODE_SETUP_LIVE.ways, ...OPENCODE_SETUP_LIVE.gotThrough, OPENCODE_SETUP_LIVE.sessions, OPENCODE_SETUP_LIVE.notTested, ...OPENCODE_ALWAYS, OPENCODE_READY_LINE, ...OPENCODE_MESSAGE_LIMITS]) assert.ok(page.includes(sentence), `${path} does not hold, word for word: ${sentence}`);
    assert.match(page, /(?:setup\.ts|gatecheck\.mjs setup) \S+ --agent opencode/);
    assert.match(page, /scripts\/live-opencode\.sh/);
  }
  // The public page for the other AI tools, which is where the one step for this tool is written up for a reader:
  // its part for OpenCode says the same sentences and the same last line, and never a bare READY.
  const example = readFileSync([at("../../scripts/open-export/overlay/docs/codex-cursor-gemini.md"), at("../../docs/codex-cursor-gemini.md")].find((path) => existsSync(path))!, "utf8");
  const start = example.indexOf("\n## OpenCode\n");
  assert.ok(start > 0, "the public page has a part for OpenCode");
  const end = example.indexOf("\n## ", start + 5);
  const forOpencode = example.slice(start + 1, end < 0 ? undefined : end).replace(/\n {0,2}/g, " ").replace(/\s+/g, " ");
  for (const sentence of [...OPENCODE_ALWAYS, OPENCODE_READY_LINE]) assert.ok(forOpencode.includes(sentence), `the public page's part for this tool does not hold, word for word: ${sentence}`);
  assert.match(forOpencode, /(?:setup\.ts|gatecheck\.mjs setup) \S+ --agent opencode/);
  assert.match(forOpencode, /out of commits/);
});
