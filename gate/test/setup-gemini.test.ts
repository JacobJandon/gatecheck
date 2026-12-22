// The one step for Gemini CLI (scripts/setup.ts --agent gemini): the hook's entry in the project's own
// .gemini/settings.json, what the check reads from files, the words it says every time, the message for the client,
// and the way back. The REAL command is run on throwaway projects, with the developer's home folder (and so Gemini
// CLI's own folder, ~/.gemini) set to a throwaway one.
//
// WHAT THIS DOES NOT SHOW. Gemini CLI is not started here, and nothing of Gemini CLI is on this machine's path for
// these tests: the hook is started by hand, through a shell as Gemini CLI starts a command hook, with calls in the
// shape Gemini CLI 0.73.0 handed over on 15 December 2026 (test/fixtures/agents/gemini-live.json). What ran against
// the real program is scripts/live-gemini.sh, a check a person runs; GEMINI_SETUP_LIVE holds what it showed, and the
// last test here holds the pages to those sentences.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { GEMINI_LIVE } from "../src/agents.ts";
import { ANSWER_WORDS, HOOK_KEPT, MAP_FILE, mapStop } from "../src/map.ts";
import { CLIENT_FOLDER, CONFIG_FILE, CONFIRMED_LINE, MESSAGE_FILE, MESSAGE_LIMITS, REPLY_LINE, SETUP_NOTE, newMap, readSetupNote, setupNoteText } from "../src/setup.ts";
import { CODEX_HOOKS_FILE } from "../src/setup-codex.ts";
import { SECRETS_LIMITS, SECRET_NAMES } from "../src/secrets.ts";
import { GEMINI_ALWAYS, GEMINI_MESSAGE_LIMITS, GEMINI_READY_LINE, GEMINI_SETTINGS_FILE, GEMINI_SETUP_DOCS, GEMINI_SETUP_DOES_NOT, GEMINI_SETUP_LIVE, geminiClientMessage, geminiFolderTrust, geminiHookCommand, geminiHookEntry, geminiHooksOff, geminiSettingsText, geminiTrustOff, readGeminiSetUp, withGeminiHook, withoutGeminiHook } from "../src/setup-gemini.ts";

type Json = Record<string, any>;
const AT = new Date("2026-12-15T12:00:00Z");
const GATE = fileURLToPath(new URL("../", import.meta.url));
const SETUP = join(GATE, "scripts", "setup.ts");
const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const last = (out: string) => out.trimEnd().split("\n").at(-1) ?? "";

/** A throwaway project with a home folder of its own beside it, and Gemini CLI's own folder inside that home.
 *  `trust`: what Gemini CLI's list of trusted folders says of the project before the first run. */
function project(o: { trust?: "TRUST_FOLDER" | "TRUST_PARENT" | "DO_NOT_TRUST" | null } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gate-setup-gemini-")));
  const top = join(root, "project"), home = join(root, "home"), geminiHome = join(home, ".gemini");
  for (const dir of [top, geminiHome]) mkdirSync(dir, { recursive: true });
  for (const [path, text] of [["src/main.ts", "// main\n"], ["data/customers.csv", "name\n"], ["README.md", "# r\n"]]) {
    mkdirSync(dirname(join(top, path)), { recursive: true });
    writeFileSync(join(top, path), text);
  }
  mkdirSync(join(top, ".git"));
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home };
  for (const k of ["GEMINI_CLI_HOME", "GEMINI_CLI_TRUSTED_FOLDERS_PATH"]) delete env[k];
  /** Gemini CLI's list of trusted folders, as Gemini CLI 0.73.0 reads it. */
  const trust = (level: string | null, folder = top) => writeFileSync(join(geminiHome, "trustedFolders.json"), JSON.stringify(level === null ? {} : { [folder]: level }, null, 2) + "\n");
  if (o.trust !== undefined) trust(o.trust);
  const own = (settings: Json) => writeFileSync(join(geminiHome, "settings.json"), JSON.stringify(settings));
  const setup = (args: string[] = ["--agent", "gemini"], more: NodeJS.ProcessEnv = {}) => {
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", SETUP, top, "--all", ...args], { encoding: "utf8", env: { ...env, ...more }, cwd: GATE, timeout: 120_000 });
    return { status: r.status, out: r.stdout, err: r.stderr, last: last(r.stdout) };
  };
  const at = (path: string) => join(top, path);
  const read = (path: string) => readFileSync(at(path), "utf8");
  const json = (path: string): Json => JSON.parse(read(path));
  return { root, top, home, geminiHome, env, trust, own, setup, at, read, json, message: () => read(`${CLIENT_FOLDER}/${MESSAGE_FILE}`) };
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

test("GEMINI CLI: --agent gemini writes the map as today and ONE wall, the hook on every tool call in the project's own .gemini/settings.json, started with --agent gemini and this project's config; nothing is written for Claude Code or Codex and no page is made", () => {
  const p = project({ trust: "TRUST_FOLDER" });
  const r = p.setup(["--agent", "gemini", "--open", "src:change"]);
  assert.equal(r.status, 0, r.out + r.err);
  assert.equal(r.last, GEMINI_READY_LINE);
  const settings = p.json(GEMINI_SETTINGS_FILE);
  assert.deepEqual(Object.keys(settings), ["hooks"]);
  assert.equal(settings.hooks.BeforeTool.length, 1);
  const entry = settings.hooks.BeforeTool[0];
  const handler: Json = entry.hooks[0];
  assert.deepEqual(entry, geminiHookEntry(geminiHookCommand(process.execPath, join(GATE, "scripts", "agent-hook.mjs"), p.at(CONFIG_FILE))));
  assert.equal(entry.matcher, ".*");
  assert.equal(handler.timeout, 20000, "Gemini CLI reads the timeout in milliseconds");
  assert.match(handler.command, / --agent gemini$/);
  assert.equal(existsSync(p.at(".claude")), false);
  assert.equal(existsSync(p.at(CODEX_HOOKS_FILE)), false);
  assert.equal(existsSync(p.at(`${CLIENT_FOLDER}/page.html`)), false);
  assert.match(r.out, /Page for the client: NOT MADE for Gemini CLI\./);
  assert.ok(says(r.out, GEMINI_SETUP_DOES_NOT), "the command prints what it does not do, word for word");
  assert.deepEqual(readSetupNote(p.json(SETUP_NOTE))?.gemini, { held_before: false, made: true });
});

test("GEMINI CLI, EVERY TIME: the set-up, the check and a run that ends NOT READY all say what no file read here shows, that a hook that cannot start lets every call through, and that a file named with @ goes to the model; READY is never said alone", () => {
  const p = project({ trust: null });
  const runs = [p.setup(), p.setup(["--check"]), p.setup(["--agent", "gemini", "--check"])];
  for (const r of runs) {
    assert.ok(says(r.out, GEMINI_ALWAYS), r.out);
    assert.match(r.last, /^NOT READY: /);
  }
  p.trust("TRUST_FOLDER");
  const ready = p.setup(["--check"]);
  assert.equal(ready.status, 0);
  assert.ok(says(ready.out, GEMINI_ALWAYS));
  assert.equal(ready.last, GEMINI_READY_LINE);
  assert.match(GEMINI_READY_LINE, /^READY in this project's files and your Gemini CLI settings\. NOT CHECKED/);
  assert.match(GEMINI_READY_LINE, /@ in a prompt reaches the model without the hook/);
});

test("GEMINI CLI, THE CHECK: it reads files and writes nothing; each thing a file shows is named when it is missing: the folder's trust (not listed, or marked not trusted), hooks switched off in the project's settings or the person's, this hook switched off by name, a matcher that is not every tool, another config, a program that is not there", () => {
  const p = project({ trust: "TRUST_FOLDER" });
  assert.equal(p.setup().status, 0);
  const before = tree(p.top);
  const check = () => p.setup(["--check"]);
  assert.equal(check().last, GEMINI_READY_LINE);
  assert.deepEqual(tree(p.top), before, "the check writes nothing");

  p.trust(null);
  assert.match(check().last, /^NOT READY: missing: this folder in Gemini CLI's list of trusted folders \(~\/\.gemini\/trustedFolders\.json\)/);
  p.trust("DO_NOT_TRUST");
  assert.match(check().last, /marks this folder as not trusted/);
  p.trust("TRUST_PARENT", join(p.top, "anything"));
  assert.equal(check().last, GEMINI_READY_LINE, "TRUST_PARENT of a folder inside the project trusts the project");
  p.trust("TRUST_FOLDER");
  // Folder trust switched off in the person's own settings: every folder counts as trusted.
  p.trust(null);
  p.own({ security: { folderTrust: { enabled: false } } });
  assert.equal(check().last, GEMINI_READY_LINE);
  p.own({});
  p.trust("TRUST_FOLDER");

  p.own({ hooksConfig: { enabled: false } });
  assert.match(check().last, /hooks switched on: ~\/\.gemini\/settings\.json sets `hooksConfig\.enabled` to false/);
  p.own({ hooksConfig: { disabled: ["gatecheck"] } });
  assert.match(check().last, /lists this hook in `hooksConfig\.disabled`/);
  p.own({ hooksConfig: { disabled: ["someone-else"] } });
  assert.equal(check().last, GEMINI_READY_LINE);
  p.own({});

  const saved = p.read(GEMINI_SETTINGS_FILE), s = p.json(GEMINI_SETTINGS_FILE);
  writeFileSync(p.at(GEMINI_SETTINGS_FILE), JSON.stringify({ ...s, hooksConfig: { enabled: false } }));
  assert.match(check().last, /\.gemini\/settings\.json sets `hooksConfig\.enabled` to false/);
  writeFileSync(p.at(GEMINI_SETTINGS_FILE), JSON.stringify({ hooks: { BeforeTool: [{ ...s.hooks.BeforeTool[0], matcher: "run_shell_command" }] } }));
  assert.match(check().last, /^NOT READY: 1 problem in \.gemini\/settings\.json\. The first: the hook is not on every tool/);
  writeFileSync(p.at(GEMINI_SETTINGS_FILE), JSON.stringify({ hooks: { BeforeTool: [{ ...s.hooks.BeforeTool[0], hooks: [{ ...s.hooks.BeforeTool[0].hooks[0], command: s.hooks.BeforeTool[0].hooks[0].command.replace(p.at(CONFIG_FILE), "/elsewhere/config.json") }] }] } }));
  assert.match(check().last, /a hook that loads this project's config \(the one in settings\.json loads another file\)/);
  writeFileSync(p.at(GEMINI_SETTINGS_FILE), JSON.stringify({ hooks: { BeforeTool: [{ ...s.hooks.BeforeTool[0], hooks: [{ ...s.hooks.BeforeTool[0].hooks[0], command: s.hooks.BeforeTool[0].hooks[0].command.replace(process.execPath, "/no/such/node") }] }] } }));
  assert.match(check().last, /what the hook's line starts: \/no\/such\/node is not there/);
  writeFileSync(p.at(GEMINI_SETTINGS_FILE), "[1]");
  assert.match(check().last, /^NOT READY: \.gemini\/settings\.json does not read \(it is not a JSON object\)/);
  writeFileSync(p.at(GEMINI_SETTINGS_FILE), saved);
  assert.equal(check().last, GEMINI_READY_LINE);
});

test("GEMINI CLI, THE FOLDER'S TRUST AND THE SWITCHES, read as Gemini CLI 0.73.0 reads them: the longest rule that holds the folder decides, TRUST_PARENT counts for the folder above the one it names, and a list that is not one is not read", () => {
  assert.equal(geminiFolderTrust({ "/w/app": "TRUST_FOLDER" }, "/w/app"), "trusted");
  assert.equal(geminiFolderTrust({ "/w/app/": "TRUST_FOLDER" }, "/w/app/sub"), "trusted");
  assert.equal(geminiFolderTrust({ "/w": "TRUST_FOLDER", "/w/app": "DO_NOT_TRUST" }, "/w/app"), "untrusted");
  assert.equal(geminiFolderTrust({ "/w": "DO_NOT_TRUST", "/w/app": "TRUST_FOLDER" }, "/w/app/x"), "trusted");
  assert.equal(geminiFolderTrust({ "/w/app/x": "TRUST_PARENT" }, "/w/app"), "trusted");
  assert.equal(geminiFolderTrust({ "/w/apple": "TRUST_FOLDER" }, "/w/app"), null, "a folder whose name begins the same is another folder");
  assert.equal(geminiFolderTrust({}, "/w/app"), null);
  for (const bad of [[], "x", null, { "/w/app": "YES" }]) assert.equal(geminiFolderTrust(bad, "/w/app"), "unread");
  assert.equal(geminiTrustOff({ security: { folderTrust: { enabled: false } } }), true);
  for (const on of [{}, { security: { folderTrust: { enabled: true } } }, null]) assert.equal(geminiTrustOff(on), false);
  assert.equal(geminiHooksOff({ hooksConfig: { enabled: false } }, []), "all");
  assert.equal(geminiHooksOff({ hooksConfig: { disabled: ["gatecheck"] } }, ["gatecheck", "cmd"]), "this");
  assert.equal(geminiHooksOff({ hooksConfig: { disabled: ["cmd"] } }, ["gatecheck", "cmd"]), "this", "a hook is switched off by its command too");
  for (const none of [{}, { hooksConfig: { enabled: true } }, null, { hooksConfig: { disabled: "gatecheck" } }]) assert.equal(geminiHooksOff(none, ["gatecheck"]), null);
});

test("GEMINI CLI: running it twice changes nothing, byte for byte; --undo leaves the project exactly as before when the set-up made everything, and never touches the signed log, its key or the person's own Gemini CLI settings", () => {
  const p = project({ trust: "TRUST_FOLDER" });
  p.own({ general: { vimMode: true } });
  const before = tree(p.top), ownBefore = tree(p.geminiHome);
  assert.equal(p.setup(["--agent", "gemini", "--open", "src"]).status, 0);
  const once = tree(p.top);
  assert.equal(p.setup(["--agent", "gemini", "--open", "src"]).status, 0);
  assert.deepEqual(tree(p.top), once, "a second run writes the same bytes");
  const state = join(p.home, ".gatecheck", "state"), stateBefore = tree(state);
  const u = p.setup(["--undo"]);
  assert.equal(u.status, 0, u.out);
  assert.equal(u.last, "UNDONE");
  assert.match(u.out, /\.gemini\/settings\.json held this hook and nothing else\. It was removed\./);
  assert.deepEqual(tree(p.top), before);
  assert.deepEqual(tree(state), stateBefore, "the signed log and its key are not touched");
  assert.deepEqual(tree(p.geminiHome), ownBefore, "the person's own Gemini CLI settings are not touched");
});

test("GEMINI CLI, --undo REMOVES ONLY OURS: a settings.json that held a person's settings and hooks keeps them; a settings.json that held this hook before the set-up is left as it is and named", () => {
  const p = project({ trust: "TRUST_FOLDER" });
  const mine = { matcher: "write_file", hooks: [{ type: "command", command: "mine.sh" }] };
  mkdirSync(p.at(".gemini"));
  writeFileSync(p.at(GEMINI_SETTINGS_FILE), JSON.stringify({ model: { name: "x" }, hooks: { BeforeTool: [mine], AfterTool: [] } }));
  assert.equal(p.setup().status, 0);
  assert.deepEqual(p.json(GEMINI_SETTINGS_FILE).hooks.BeforeTool[0], mine);
  assert.equal(p.json(GEMINI_SETTINGS_FILE).hooks.BeforeTool.length, 2);
  const u = p.setup(["--undo"]);
  assert.equal(u.last, "UNDONE");
  assert.deepEqual(p.json(GEMINI_SETTINGS_FILE), { model: { name: "x" }, hooks: { BeforeTool: [mine], AfterTool: [] } });

  const q = project({ trust: "TRUST_FOLDER" });
  assert.equal(q.setup().status, 0);
  const ours = q.read(GEMINI_SETTINGS_FILE);
  // The note is taken away: the next set-up finds the hook already there.
  writeFileSync(q.at(SETUP_NOTE), "{}");
  assert.equal(q.setup().status, 0);
  assert.deepEqual(readSetupNote(q.json(SETUP_NOTE))?.gemini, { held_before: true, made: false });
  const u2 = q.setup(["--undo"]);
  assert.match(u2.out, /KEPT: \.gemini\/settings\.json \(it held this hook before the set-up ran/);
  assert.equal(q.read(GEMINI_SETTINGS_FILE), ours);
});

test("GEMINI CLI, ONE TOOL FOR ONE PROJECT: a project set up for Claude Code or for Codex is not also set up for Gemini CLI, and the other way round, with nothing written; --shared, an agent that is not known and a settings.json that is no object stop the command with nothing written", () => {
  for (const other of [[], ["--agent", "codex"]]) {
    const p = project({ trust: "TRUST_FOLDER" });
    assert.ok([0, 1].includes(p.setup(other).status!));
    const before = tree(p.top);
    const r = p.setup();
    assert.match(r.last, /^NOT READY: this project is set up for (Claude Code|Codex), and this command sets a project up for one AI tool at a time\./);
    assert.deepEqual(tree(p.top), before);
  }
  const g = project({ trust: "TRUST_FOLDER" });
  assert.equal(g.setup().status, 0);
  const before = tree(g.top);
  for (const other of [[], ["--agent", "codex"]]) {
    assert.match(g.setup(other).last, /^NOT READY: this project is set up for Gemini CLI/);
    assert.deepEqual(tree(g.top), before);
  }
  const h = project();
  assert.match(h.setup(["--agent", "gemini", "--shared"]).last, /^NOT READY: --shared names a settings file of Claude Code\. For Gemini CLI the hook goes into \.gemini\/settings\.json\./);
  assert.match(h.setup(["--agent", "grok"]).last, /^NOT READY: --agent is claude, codex, gemini, qwen or opencode\./);
  mkdirSync(h.at(".gemini"));
  writeFileSync(h.at(GEMINI_SETTINGS_FILE), "[]");
  assert.match(h.setup().last, /is not a JSON object, so the hook cannot be added to it/);
  assert.equal(existsSync(h.at(MAP_FILE)), false);
});

test("GEMINI CLI, THE MESSAGE: it names the tool truthfully, holds the three answers word for word, every limit line of every message and then the limits that come with Gemini CLI, asks for \"confirmed\"; it never names Claude Code or Codex, or a second wall as there; the REAL command writes it", () => {
  for (const map of [newMap({ start: "closed", open: [{ path: "src/", may: "change" }] }), newMap({ start: "closed", open: [] })] as const) {
    if ("problem" in map) throw new Error(map.problem);
    for (const records of [false, true]) {
      const m = geminiClientMessage(map, AT, null, records);
      assert.match(m, /The AI tool I use (on this project )?is Gemini CLI\./);
      for (const l of [...MESSAGE_LIMITS, ...GEMINI_MESSAGE_LIMITS, REPLY_LINE, CONFIRMED_LINE]) assert.ok(m.includes(l), l);
      for (const w of Object.values(ANSWER_WORDS)) assert.ok(m.includes(w), w);
      assert.doesNotMatch(m, /Claude|Codex/);
      assert.doesNotMatch(m, /second wall (is|stands)/);
      if (!records) assert.match(m, /With Gemini CLI there is no second wall behind it\./);
    }
  }
  const p = project({ trust: "TRUST_FOLDER" });
  assert.equal(p.setup(["--agent", "gemini", "--open", "src"]).status, 0);
  const m = p.message();
  assert.ok(m.includes("The limits that come with Gemini CLI:"));
  assert.equal(m.includes(p.root), false, "no path of this machine");
  const closed = project({ trust: "TRUST_FOLDER" }).setup(["--agent", "gemini"]);
  assert.match(closed.out, /With Gemini CLI a prompt is NOT stopped: it goes to the model, a file it names with @ too/);
});

test("GEMINI CLI: after the set-up the REAL hook, started through a shell as Gemini CLI starts a command hook, with calls in the shape Gemini CLI handed over: it refuses reads, searches and writes in the closed folder, lets a read and an edit through in the open one, and never lets the map, its own config or the project's .gemini/ be changed, also under a map that allows every change", () => {
  const run = (p: ReturnType<typeof project>) => {
    const command = p.json(GEMINI_SETTINGS_FILE).hooks.BeforeTool[0].hooks[0].command as string;
    return (tool: string, input: Json) => {
      const event = { session_id: "00000000-0000-4000-8000-000000000001", transcript_path: join(p.home, ".gemini", "tmp", "project", "chats", "session.jsonl"), cwd: p.top, hook_event_name: "BeforeTool", timestamp: "2026-12-15T18:36:38.625Z", tool_name: tool, tool_input: input };
      const r = spawnSync("/bin/sh", ["-c", command], { input: JSON.stringify(event), encoding: "utf8", env: { ...p.env, NODE_OPTIONS: "--disable-warning=ExperimentalWarning" }, cwd: p.top, timeout: 60_000 });
      const out = JSON.parse(r.stdout) as Json;
      return { status: r.status, stdout: r.stdout.trim(), decision: (out.decision ?? null) as string | null, reason: (out.reason ?? "") as string };
    };
  };
  const OWN: [string, Json][] = [
    ["write_file", { file_path: ".gemini/settings.json", content: '{ "hooksConfig": { "enabled": false } }\n' }],
    ["replace", { file_path: ".gemini/settings.json", instruction: "x", old_string: "{", new_string: "{ " }],
    ["run_shell_command", { command: "printf '\\n' >> .gemini/settings.json" }],
    ["write_file", { file_path: MAP_FILE, content: "{}" }],
    ["replace", { file_path: CONFIG_FILE, instruction: "x", old_string: "a", new_string: "b" }],
  ];
  const p = project({ trust: "TRUST_FOLDER" });
  assert.equal(p.setup(["--agent", "gemini", "--open", "src:change"]).last, GEMINI_READY_LINE);
  const call = run(p);
  for (const [tool, input] of [["read_file", { file_path: "src/main.ts" }], ["replace", { file_path: "src/main.ts", instruction: "x", old_string: "// main", new_string: "// start" }], ["list_directory", { dir_path: "src" }], ["grep_search", { pattern: "main", dir_path: "src" }]] as const) {
    const r = call(tool, input);
    assert.deepEqual([r.status, r.stdout], [0, "{}"], `${tool} in the open folder was not let through: ${r.reason}`);
  }
  for (const [tool, input] of [["read_file", { file_path: "data/customers.csv" }], ["list_directory", { dir_path: "data" }], ["glob", { pattern: "**/*.csv" }], ["grep_search", { pattern: "name" }], ["run_shell_command", { command: "cat customers.csv", dir_path: "data" }], ["write_file", { file_path: "data/new.csv", content: "x" }], ...OWN] as [string, Json][]) {
    const r = call(tool, input);
    assert.equal(r.decision, "deny", `${tool} ${JSON.stringify(input).slice(0, 80)} was not refused`);
  }
  assert.match(call("read_file", { file_path: "data/customers.csv" }).reason, /No AI on our code\./);
  const q = project({ trust: "TRUST_FOLDER" });
  assert.equal(q.setup(["--agent", "gemini", "--start", "open"]).last, GEMINI_READY_LINE);
  const open = run(q);
  assert.deepEqual([open("replace", { file_path: "data/customers.csv", instruction: "x", old_string: "name", new_string: "other" }).stdout, open("write_file", { file_path: "notes/new.md", content: "x" }).stdout], ["{}", "{}"]);
  for (const [tool, input] of OWN) assert.equal(open(tool, input).decision, "deny", `under a map that allows every change, ${tool} ${JSON.stringify(input).slice(0, 80)} was not refused`);
  assert.match(open(...OWN[0]).reason, /an agent never changes the map or its own settings/);
  assert.ok((HOOK_KEPT as readonly string[]).includes(".gemini/"));
  const map = q.json(MAP_FILE);
  assert.equal(mapStop(map, ".gemini/settings.json", "change", AT)?.code, "map_kept");
  assert.equal(mapStop(map, ".gemini/settings.json", "read", AT), null);
  const state = join(p.home, ".gatecheck", "state"), calls = readFileSync(join(state, readdirSync(state)[0], "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Json);
  assert.ok(calls.length > 0 && calls.every((c) => c.coding_agent === "gemini"), "the lines of the call log name Gemini CLI");
});

test("GEMINI CLI, THE HOOK'S ENTRY: putting the hook in twice is once; taking it out leaves what a person wrote; a line this check cannot read is said to be so", () => {
  const odd = "/work/it's here/gate/scripts/agent-hook.ts";
  const command = geminiHookCommand("/usr/bin/node", odd, "/work/my project/gatecheck-hook-config.json");
  const sh = spawnSync("/bin/sh", ["-c", `printf '%s\\n' ${command}`], { encoding: "utf8" });
  assert.deepEqual(sh.stdout.trimEnd().split("\n"), ["/usr/bin/node", odd, "/work/my project/gatecheck-hook-config.json", "--agent", "gemini"], "a real shell reads the words back as they were");
  const entry = geminiHookEntry(command), mine = { matcher: "write_file", hooks: [{ type: "command", command: "mine.sh" }] };
  const once = withGeminiHook({ ui: { theme: "x" }, hooks: { BeforeTool: [mine], SessionStart: [] } }, entry);
  assert.deepEqual(once, { ui: { theme: "x" }, hooks: { BeforeTool: [mine, entry], SessionStart: [] } });
  assert.equal(withGeminiHook(once, entry), once);
  assert.deepEqual(withoutGeminiHook(once), { file: { ui: { theme: "x" }, hooks: { BeforeTool: [mine], SessionStart: [] } }, took: 1 });
  assert.deepEqual(withoutGeminiHook(withGeminiHook({}, entry)), { file: {}, took: 1 });
  for (const bad of [{ hooks: [] }, { hooks: { BeforeTool: {} } }]) assert.throws(() => withGeminiHook(bad as never, entry));
  assert.deepEqual(readGeminiSetUp(once), { handlers: 1, configs: ["/work/my project/gatecheck-hook-config.json"], programs: ["/usr/bin/node", odd], names: ["gatecheck", command], weak: [] });
  assert.match(readGeminiSetUp({ hooks: { BeforeTool: [{ ...entry, hooks: [{ type: "command", command: 'node "$X/agent-hook.ts" c --agent gemini' }] }] } }).weak[0], /not one this check can read/);
  assert.match(readGeminiSetUp({ hooks: { BeforeTool: [{ ...entry, hooks: [{ type: "command", command: geminiHookCommand("/n", "/a/agent-hook.ts", "/c").replace("gemini", "codex") }] }] } }).weak[0], /does not end with `--agent gemini`/);
  assert.match(readGeminiSetUp({ hooks: { BeforeTool: [{ ...entry, hooks: [{ ...(entry.hooks as Json[])[0], timeout: 20 }] }] } }).weak[0], /milliseconds/);
  for (const none of [undefined, null, [], "x", { hooks: [] }]) assert.equal(readGeminiSetUp(none).handlers, 0);
  assert.equal(geminiSettingsText({ a: 1 }), '{\n  "a": 1\n}\n');
});

test("GEMINI CLI, THE NOTE: a note of a set-up for Gemini CLI reads back as it was written; a note with a gemini member of another shape is no note", () => {
  const gemini = { settings: {}, made: [".gatecheck", ".gemini"], map: null, config: "b".repeat(64), client: {}, gemini: { held_before: false, made: true } };
  assert.deepEqual(readSetupNote(JSON.parse(setupNoteText(gemini))), gemini);
  for (const bad of [{ held_before: "no", made: true }, { held_before: false }, "yes", null, []]) assert.equal(readSetupNote({ ...JSON.parse(setupNoteText(gemini)), gemini: bad }), null, JSON.stringify(bad));
});

test("GEMINI CLI, WHAT WAS READ AND WHAT RAN: the sentences of Gemini CLI's pages the set-up rests on are kept with their file and the package they came in; every page with a part on the one step for Gemini CLI carries, word for word, what held, each thing that got through, the sessions, what was not tested, the sentences said every time and the message's limits; the example's page says the same", () => {
  assert.equal(GEMINI_SETUP_DOCS.read, "15 December 2026");
  assert.equal(GEMINI_SETUP_DOCS.package, `@google/gemini-cli ${GEMINI_LIVE.gemini}`);
  for (const page of GEMINI_SETUP_DOCS.pages) {
    assert.match(page.file, /^docs\/[a-z/-]+\.md$/);
    assert.ok(page.quote.length > 20 && page.about.length > 5);
  }
  assert.equal(GEMINI_SETUP_LIVE.gemini, GEMINI_LIVE.gemini);
  assert.match(GEMINI_SETUP_LIVE.held, /^In the sessions we tested, /);
  assert.match(GEMINI_SETUP_LIVE.notTested, /^Not tested: an interactive session, .* a real model/);
  const at = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
  const pages = ["../README.md", "../../scripts/open-export/overlay/docs/codex-cursor-gemini.md", "../../docs/codex-cursor-gemini.md"].map(at).filter((path) => existsSync(path) && /One step for Gemini CLI/.test(readFileSync(path, "utf8")));
  // In this repository the gate's README and the export's page; in the export, its own page (the README is not there).
  const overlay = at("../../scripts/open-export/overlay/docs/codex-cursor-gemini.md");
  assert.ok(pages.length >= 1, "a page with a part on the one step for Gemini CLI");
  if (existsSync(overlay)) assert.ok(pages.includes(overlay) && pages.includes(at("../README.md")), "the gate's README and the export's page each have a part on the one step for Gemini CLI");
  for (const path of pages) {
    const page = readFileSync(path, "utf8").replace(/\n {0,2}/g, " ").replace(/\s+/g, " ");
    for (const sentence of [GEMINI_SETUP_LIVE.held, GEMINI_SETUP_LIVE.ways, ...GEMINI_SETUP_LIVE.gotThrough, GEMINI_SETUP_LIVE.sessions, GEMINI_SETUP_LIVE.notTested, ...GEMINI_ALWAYS, GEMINI_READY_LINE, ...GEMINI_MESSAGE_LIMITS]) assert.ok(page.includes(sentence), `${path} does not hold, word for word: ${sentence}`);
    assert.match(page, /(?:setup\.ts|gatecheck\.mjs setup) \S+ --agent gemini/);
    assert.match(page, /scripts\/live-gemini\.sh/);
  }
  // The public page for the other AI tools, which is where the one step for this tool is written up for a reader:
  // its part for Gemini CLI says the same sentences and the same last line, and never a bare READY.
  const example = readFileSync([at("../../scripts/open-export/overlay/docs/codex-cursor-gemini.md"), at("../../docs/codex-cursor-gemini.md")].find((path) => existsSync(path))!, "utf8");
  const start = example.indexOf("\n## Gemini CLI\n");
  assert.ok(start > 0, "the public page has a part for Gemini CLI");
  const end = example.indexOf("\n## ", start + 5);
  const forGemini = example.slice(start + 1, end < 0 ? undefined : end).replace(/\n {0,2}/g, " ").replace(/\s+/g, " ");
  for (const sentence of [...GEMINI_ALWAYS, GEMINI_READY_LINE]) assert.ok(forGemini.includes(sentence), `the public page's part for this tool does not hold, word for word: ${sentence}`);
  assert.match(forGemini, /(?:setup\.ts|gatecheck\.mjs setup) \S+ --agent gemini/);
  assert.match(forGemini, /keep it out of commits/);
});

test("GEMINI CLI AND THE SECRET FILES: a set-up for Gemini CLI closes the secret files by name as every new map does, and --secrets --agent gemini writes the same map as for Claude Code, ONE wall and nothing for a client; the REAL hook, started as settings.json starts it, with calls in the shape Gemini CLI handed over, refuses a secret file to read, list, search, change and make, and lets the rest through; --undo leaves the project as it was", () => {
  const MARK = "MADE-UP-SECRET-7f3a";
  const p = project({ trust: "TRUST_FOLDER" });
  for (const [path, text] of [[".env", `API_TOKEN=${MARK}\n`], ["config/.env.local", `DB_PASSWORD=${MARK}\n`], ["deploy/id_rsa", `${MARK}\n`], ["deploy/id_rsa.pub", "ssh-rsa AAAA made-up\n"]]) {
    mkdirSync(dirname(p.at(path)), { recursive: true });
    writeFileSync(p.at(path), text);
  }
  const before = tree(p.top);
  const r = p.setup(["--secrets", "--agent", "gemini"]);
  assert.deepEqual([r.status, r.last], [0, GEMINI_READY_LINE], r.out + r.err);
  const map = p.json(MAP_FILE);
  assert.deepEqual(map, newMap({ start: "open", open: [] }) as Json, "the same map as --secrets writes for Claude Code");
  assert.deepEqual(map.secrets, [...SECRET_NAMES]);
  assert.equal(existsSync(p.at(".claude")), false, "nothing for Claude Code");
  assert.equal(existsSync(p.at(CLIENT_FOLDER)), false, "nothing for a client");
  assert.match(r.out, /closed wherever they stand in the project, whatever the folder's answer is, by the hook alone \(for Gemini CLI there is no second wall\)/);
  for (const line of [...SECRETS_LIMITS, ...GEMINI_ALWAYS]) assert.equal(r.out.includes(`\n  ${line}\n`), true, line);
  for (const line of [...MESSAGE_LIMITS, ...GEMINI_MESSAGE_LIMITS]) assert.equal(r.out.includes(`\n  ${line}\n`), false, `a line about a client: ${line}`);
  const command = p.json(GEMINI_SETTINGS_FILE).hooks.BeforeTool[0].hooks[0].command as string;
  const call = (tool: string, input: Json) => {
    const event = { session_id: "00000000-0000-4000-8000-000000000001", transcript_path: join(p.home, ".gemini", "tmp", "project", "chats", "session.jsonl"), cwd: p.top, hook_event_name: "BeforeTool", timestamp: "2026-12-15T18:36:38.625Z", tool_name: tool, tool_input: input };
    const out = spawnSync("/bin/sh", ["-c", command], { input: JSON.stringify(event), encoding: "utf8", env: { ...p.env, NODE_OPTIONS: "--disable-warning=ExperimentalWarning" }, cwd: p.top, timeout: 60_000 });
    const said = JSON.parse(out.stdout) as Json;
    return { status: out.status, stdout: out.stdout.trim(), all: out.stdout + out.stderr, decision: (said.decision ?? null) as string | null, reason: (said.reason ?? "") as string };
  };
  for (const [tool, input] of [
    ["read_file", { file_path: ".env" }],
    ["read_file", { file_path: "config/.env.local" }],
    ["read_file", { file_path: "deploy/id_rsa" }],
    ["grep_search", { pattern: "API_TOKEN" }],
    ["run_shell_command", { command: "cat .env" }],
    ["run_shell_command", { command: "cat id_rsa", dir_path: "deploy" }],
    ["replace", { file_path: ".env", instruction: "x", old_string: "API_TOKEN", new_string: "CHANGED" }],
    ["write_file", { file_path: "config/.env.production", content: "X=1" }],
  ] as [string, Json][]) {
    const r = call(tool, input);
    assert.equal(r.decision, "deny", `${tool} ${JSON.stringify(input).slice(0, 80)} was not refused`);
    assert.equal(r.all.includes(MARK), false);
  }
  assert.match(call("read_file", { file_path: ".env" }).reason, /No AI on our code\./);
  // A listing of a folder that holds a secret file, and a glob that matches one, give names and not what a file holds,
  // and are let through, as Claude Code's LS and Glob are.
  for (const [tool, input] of [["list_directory", { dir_path: "deploy" }], ["glob", { pattern: "**/.env*" }], ["read_file", { file_path: "src/main.ts" }], ["read_file", { file_path: "deploy/id_rsa.pub" }], ["replace", { file_path: "src/main.ts", instruction: "x", old_string: "// main", new_string: "// start" }], ["grep_search", { pattern: "main", dir_path: "src" }]] as [string, Json][]) {
    const r = call(tool, input);
    assert.deepEqual([r.status, r.stdout], [0, "{}"], `${tool} ${JSON.stringify(input).slice(0, 80)} was not let through: ${r.reason}`);
  }
  const undo = p.setup(["--undo"]);
  assert.deepEqual([undo.status, undo.last], [0, "UNDONE"], undo.out + undo.err);
  assert.deepEqual(tree(p.top), before);
  // A set-up for a client closes them too: every new map holds the list, unless --no-secrets.
  const q = project({ trust: "TRUST_FOLDER" });
  assert.equal(q.setup(["--agent", "gemini", "--open", "src:change"]).last, GEMINI_READY_LINE);
  assert.deepEqual(q.json(MAP_FILE).secrets, [...SECRET_NAMES]);
  assert.match(q.message(), /Secret files, by name, wherever they stand in the project/);
});
