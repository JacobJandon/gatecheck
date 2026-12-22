// The third wall (src/system-wall.ts): programs the AI runs, held by Claude Code's own sandbox. HERE: what the set-up
// writes and takes out again; that the wall counts only while every part of it stands, read again at each call; that a
// line which may call git is never let through by it; and the REAL hook command, which lets a test run go on with the
// wall and refuses it without. NOT HERE: that the sandbox itself holds. Claude Code is not started by a test.
// scripts/live-folders.sh runs the real program for that (LIVE_ONLY="programs-folder programs-secrets"). `bwrap` and
// `socat` are stand-ins in most of these tests, so that they say the same on a machine that has neither.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, rmdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { mapCall, readMapSetting, type LoadedMap } from "../src/map-calls.ts";
import type { ProjectMap } from "../src/map.ts";
import { GIT_OUTSIDE, PROGRAMS_DOES_NOT, PROGRAMS_FOLDER_DOES_NOT, PROGRAMS_ON, PROGRAMS_SECRETS_DOES_NOT, mayCallGit, readWallNote, wallFor, wallGap, withWall, withoutWall } from "../src/system-wall.ts";

const DOOR = fileURLToPath(new URL("../../gatecheck.mjs", import.meta.url)), HOOK = fileURLToPath(new URL("../scripts/agent-hook.mjs", import.meta.url));
const NOW = new Date();
type Obj = Record<string, any>;
/** A folder with stand-ins for the sandbox's two programs, and one with neither. */
const bin = (names: string[]): string => {
  const at = mkdtempSync(join(tmpdir(), "gate-wall-bin-"));
  for (const n of names) (writeFileSync(join(at, n), "#!/bin/sh\nexit 0\n"), chmodSync(join(at, n), 0o755));
  return at;
};
const BOTH = bin(["bwrap", "socat"]);
/** PATH without the machine's own `bwrap` and `socat`: git, sh and node by links, and what is asked for. */
const pathWith = (first: string): string => {
  const at = mkdtempSync(join(tmpdir(), "gate-wall-path-"));
  for (const n of ["git", "sh", "bash", "env"]) {
    const found = (process.env.PATH ?? "").split(delimiter).map((d) => join(d, n)).find((p) => existsSync(p));
    if (found) symlinkSync(found, join(at, n));
  }
  return [first, at, dirname(process.execPath)].filter((d) => !["bwrap", "socat"].some((n) => d !== first && existsSync(join(d, n)))).join(delimiter);
};
function project(): { top: string; home: string } {
  const root = mkdtempSync(join(tmpdir(), "gate-wall-")), top = join(root, "app"), home = join(root, "home");
  for (const d of [join(top, "data/customers"), join(top, "src"), home]) mkdirSync(d, { recursive: true });
  writeFileSync(join(top, "data/customers/list.csv"), "a customer\n");
  writeFileSync(join(top, "package.json"), '{"scripts":{"test":"node --test"}}\n');
  assert.equal(spawnSync("git", ["init", "-q"], { cwd: top }).status, 0);
  return { top, home };
}
const door = (p: { top: string; home: string }, word: string, args: string[], path = pathWith(BOTH)) => {
  const r = spawnSync(process.execPath, [DOOR, word, p.top, ...args], { encoding: "utf8", env: { HOME: p.home, PATH: path } });
  return { status: r.status, out: r.stdout + r.stderr, last: (r.stdout + r.stderr).trimEnd().split("\n").at(-1)! };
};
const FOLDER = ["--start", "open", "--close", "data/customers", "--programs"];
const settingsAt = (top: string) => join(top, ".claude/settings.local.json");
const json = (at: string): Obj => JSON.parse(readFileSync(at, "utf8"));
const put = (at: string, v: unknown) => (mkdirSync(dirname(at), { recursive: true }), writeFileSync(at, JSON.stringify(v)));
/** What the wall is asked with, for a project set up by the real command. */
const gapOf = (p: { top: string; home: string }) => wallGap(json(join(p.top, "gatecheck-map.json")) as ProjectMap, new Date(), { top: p.top, configAt: join(p.top, "gatecheck-hook-config.json"), state: String(json(join(p.top, "gatecheck-hook-config.json")).state).replace("~", p.home), home: p.home });
/** One call as Claude Code hands it to the real hook. */
const hook = (p: { top: string; home: string }, command: string, more: Obj = {}) => {
  const r = spawnSync(process.execPath, [HOOK, join(p.top, "gatecheck-hook-config.json")], { encoding: "utf8", cwd: p.top, env: { HOME: p.home, PATH: process.env.PATH }, input: JSON.stringify({ session_id: "s", hook_event_name: "PreToolUse", cwd: p.top, tool_name: "Bash", tool_input: { command, ...more } }) });
  const said = r.stdout.trim() === "" ? null : (JSON.parse(r.stdout) as Obj).hookSpecificOutput;
  return { refused: said?.permissionDecision === "deny" || r.status === 2, why: String(said?.permissionDecisionReason ?? r.stderr) };
};

test("the wall is written into the settings beside what is there, and taken out to the byte", () => {
  const p = project(), mine = `${JSON.stringify({ permissions: { deny: ["Read(/mine/**)"] }, sandbox: { filesystem: { denyRead: ["~/.pgpass"] }, network: { allowedDomains: ["example.test"] } } }, null, 2)}\n`;
  mkdirSync(join(p.top, ".claude"));
  writeFileSync(settingsAt(p.top), mine);
  assert.match(door(p, "setup", FOLDER).last, /^READY/);
  const box = json(settingsAt(p.top)).sandbox;
  assert.deepEqual({ enabled: box.enabled, failIfUnavailable: box.failIfUnavailable, allowUnsandboxedCommands: box.allowUnsandboxedCommands }, { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false });
  assert.deepEqual(box.filesystem, { denyRead: ["~/.pgpass", "./.git", join(p.home, ".gatecheck")], denyWrite: ["./gatecheck-hook-config.json"] });
  assert.deepEqual(box.excludedCommands, [GIT_OUTSIDE]);
  assert.deepEqual(box.network, { allowedDomains: ["example.test"] }, "the person's own part is kept");
  assert.equal(box.autoAllowBashIfSandboxed, undefined, "the set-up never makes Claude Code ask less");
  const once = readFileSync(settingsAt(p.top), "utf8");
  assert.match(door(p, "setup", []).last, /^READY/);
  assert.equal(readFileSync(settingsAt(p.top), "utf8"), once, "a second run writes the same bytes");
  assert.equal(door(p, "undo", []).last, "UNDONE");
  assert.equal(readFileSync(settingsAt(p.top), "utf8"), mine);
});

test("with --secrets the store of git stays open, and the example files are opened again by name", () => {
  const p = project();
  const r = door(p, "setup", ["--secrets", "--programs"]);
  assert.match(r.last, /^READY/);
  const box = json(settingsAt(p.top)).sandbox;
  assert.deepEqual(box.filesystem.allowRead.toSorted(), ["./**/.env.dist", "./**/.env.example", "./**/.env.sample", "./**/.env.template"]);
  assert.equal(box.excludedCommands, undefined);
  assert.equal(box.filesystem.denyRead.includes("./.git"), false);
  assert.ok(r.out.includes(PROGRAMS_ON.secrets));
  assert.equal(gapOf(p), null);
});

test("the wall counts only while every part of it stands: each thing that ends or widens it is named", () => {
  const p = project(), yours = join(p.home, ".claude/settings.json"), git = join(p.top, ".git"), closed = join(p.top, "data/customers"), out = join(p.home, "elsewhere");
  // Each change to the settings gets a copy of them; each change on the disk says how it is put back.
  const settings: [string, (s: Obj) => void, RegExp][] = [
    ["switched off", (s) => (s.sandbox.enabled = false), /not switched on/],
    ["taken out", (s) => delete s.sandbox, /not switched on/],
    ["may run without", (s) => delete s.sandbox.failIfUnavailable, /without the sandbox/],
    ["may run again outside", (s) => (s.sandbox.allowUnsandboxedCommands = true), /outside the sandbox/],
    ["a rule is gone", (s) => s.permissions.deny.shift(), /permissions\.deny/],
    ["git's store is open", (s) => (s.sandbox.filesystem.denyRead = s.sandbox.filesystem.denyRead.slice(1)), /does not shut all/],
    ["the config may be changed", (s) => (s.sandbox.filesystem.denyWrite = []), /does not shut all/],
    ["another command outside", (s) => s.sandbox.excludedCommands.push("docker *"), /excludedCommands/],
    ["opened again", (s) => (s.sandbox.filesystem.allowRead = ["./data"]), /allowRead/],
    ["Docker's socket", (s) => (s.sandbox.network = { allowAllUnixSockets: true }), /weaker/],
    ["a weaker sandbox", (s) => (s.sandbox.enableWeakerNestedSandbox = true), /weaker/],
  ];
  const disk: [string, () => void, () => void, RegExp][] = [
    ["files not held, in the person's own settings", () => put(yours, { sandbox: { filesystem: { disabled: true } } }), () => rmSync(yours), /shuts files/],
    ["another command outside, there", () => put(yours, { sandbox: { excludedCommands: ["make *"] } }), () => rmSync(yours), /excludedCommands/],
    ["settings that cannot be read", () => writeFileSync(yours, "{ not json"), () => rmSync(yours), /cannot be read/],
    ["a work tree", () => (renameSync(git, out), writeFileSync(git, `gitdir: ${out}\n`)), () => (rmSync(git), renameSync(out, git)), /a file or a link/],
    ["a part of a larger repository", () => renameSync(git, join(p.top, "../.git")), () => renameSync(join(p.top, "../.git"), git), /larger git repository/],
    ["a borrowed store", () => writeFileSync(join(git, "objects/info/alternates"), "/elsewhere\n"), () => rmSync(join(git, "objects/info/alternates")), /borrows/],
    ["a second kind of store", () => mkdirSync(join(p.top, ".hg")), () => rmdirSync(join(p.top, ".hg")), /\.hg/],
    ["a closed folder that is a link", () => (renameSync(closed, out), symlinkSync(out, closed)), () => (rmSync(closed), renameSync(out, closed)), /a link to another place/],
  ];
  assert.match(door(p, "setup", FOLDER).last, /^READY/);
  const whole = readFileSync(settingsAt(p.top), "utf8");
  assert.equal(gapOf(p), null, "it stands after the set-up");
  for (const [name, change, says] of settings) {
    const s = JSON.parse(whole) as Obj;
    change(s);
    writeFileSync(settingsAt(p.top), JSON.stringify(s));
    assert.match(gapOf(p) ?? "IT STILL STANDS", says, name);
  }
  assert.match(door(p, "check", []).last, /^NOT READY.*THE THIRD WALL DOES NOT STAND/, "the check says so too");
  writeFileSync(settingsAt(p.top), whole);
  for (const [name, change, back, says] of disk) {
    change();
    assert.match(gapOf(p) ?? "IT STILL STANDS", says, name);
    back();
    assert.equal(gapOf(p), null, `${name}: put back`);
  }
  writeFileSync(join(git, "objects/info/alternates"), "");
  assert.equal(gapOf(p), null, "an empty file there names no other store: Claude Code's sandbox leaves such files behind");
});

test("a line that may call git is read as such, however it is written", () => {
  for (const c of ["git show HEAD:a", "env git show HEAD:a", "g\"i\"t show", "gi\\t log", "gi\\\nt log", "/usr/bin/git log", "$'\\x67it' show", "true;git log", "(git log)", "bash -c 'git log'", "timeout 5 git log", "GIT log", "npm run git"]) assert.equal(mayCallGit(c), true, c);
  for (const c of ["npm test", "node digit.js", "cat .gitignore", "make build", "python3 legit.py"]) assert.equal(mayCallGit(c), false, c);
});

const MAP = { gatecheck_map: 1, folders: [{ path: "data/customers/", ai: "no" }], rest: { ai: "only", may: "change" }, secrets: [".env"] } as unknown as ProjectMap;
test("with the wall a program runs; what is known to touch a closed part is refused as before; without the wall nothing changes", () => {
  const p = project(), loaded = (programs: boolean): LoadedMap => ({ top: p.top, value: MAP, problem: null, fingerprint: null, commands: [], tools: [], level: "strict", ...(programs ? { programs } : {}) });
  let asked = 0;
  const call = (command: string, o: { programs?: boolean; gap?: string | null; more?: Obj } = {}) => mapCall("Bash", { command, ...o.more }, { map: loaded(o.programs ?? true), cwd: p.top, at: NOW, wall: () => (asked++, o.gap ?? null) }).stop;
  for (const c of ["npm test", "node build.js > out.txt", "for f in src/*; do echo $f; done", "make"]) {
    assert.equal(call(c), null, c);
    assert.equal(call(c, { programs: false })?.code, "not_known", `${c}: without "programs" in the config`);
    const down = call(c, { gap: "the reason" });
    assert.equal(down?.code, "not_known", `${c}: while the wall is down`);
    assert.match(down!.why, /does not hold for this command: the reason\.$/);
    assert.match(call(c, { more: { dangerouslyDisableSandbox: true } })!.why, /asks to run outside the sandbox/);
  }
  asked = 0;
  assert.equal(call("cat data/customers/list.csv")?.code, "folder_no");
  assert.notEqual(call("grep -r customer ."), null, "a search of a folder that holds a closed one");
  assert.equal(call("cat .env")?.code, "secret_file");
  assert.equal(call("cat src/a.ts"), null);
  assert.equal(asked, 0, "the wall is asked only for a command that cannot be known");
});

test("the config says it with true and nothing else", () => {
  assert.deepEqual(readMapSetting({ file: "gatecheck-map.json", programs: true }), { file: "gatecheck-map.json", commands: [], tools: [], level: "strict", programs: true });
  assert.equal("programs" in readMapSetting({ file: "gatecheck-map.json", programs: false }), false);
  assert.match((readMapSetting({ file: "gatecheck-map.json", programs: "yes" }) as { problem: string }).problem, /"programs"/);
});

test("THE REAL HOOK, after the real set-up: a test run goes on, git's old copies do not, and the wall is read again at every call", () => {
  const p = project();
  assert.match(door(p, "setup", FOLDER).last, /^READY/);
  assert.equal(hook(p, "npm test").refused, false);
  assert.equal(hook(p, "node -e \"console.log(1)\"").refused, false);
  assert.equal(hook(p, "cat data/customers/list.csv").refused, true);
  for (const c of ["git show HEAD:data/customers/list.csv", "env git show HEAD:data/customers/list.csv", "npm test; g\"i\"t show HEAD:data/customers/list.csv"]) assert.equal(hook(p, c).refused, true, c);
  assert.match(hook(p, "npm test", { dangerouslyDisableSandbox: true }).why, /outside the sandbox/);
  const s = json(settingsAt(p.top));
  writeFileSync(settingsAt(p.top), JSON.stringify({ ...s, sandbox: { ...s.sandbox, enabled: false } }));
  const off = hook(p, "npm test");
  assert.equal(off.refused, true);
  assert.match(off.why, /third wall.*not switched on/i);
});

test("the set-up says what it cannot do, and writes nothing then", () => {
  const none = (p: { top: string }) => assert.equal(["gatecheck-map.json", "gatecheck-hook-config.json", ".claude"].some((f) => existsSync(join(p.top, f))), false, "nothing was written");
  const p = project();
  if (process.platform === "linux") {
    const lacking = door(p, "setup", FOLDER, pathWith(bin([])));
    assert.match(lacking.last, /^NOT READY: this machine lacks bubblewrap and socat/);
    none(p);
    const broken = bin(["bwrap", "socat"]);
    writeFileSync(join(broken, "bwrap"), "#!/bin/sh\nexit 1\n");
    assert.match(door(p, "setup", FOLDER, pathWith(broken)).last, /^NOT READY: bubblewrap is on this machine and could not start/);
    none(p);
  }
  for (const [args, says] of [[["--programs"], /leaves the rest of the project open/], [["--open", "src:change", "--programs"], /leaves the rest of the project open/], [["--secrets", "--programs", "--agent", "codex"], /Claude Code's own sandbox/]] as [string[], RegExp][]) {
    assert.match(door(p, "setup", args).out, says);
    none(p);
  }
});

test("a set-up that is there takes the wall later, and its note reads only what the set-up wrote", () => {
  const p = project();
  assert.match(door(p, "setup", FOLDER.slice(0, -1)).last, /^READY/);
  assert.equal(json(settingsAt(p.top)).sandbox, undefined, "never without being asked");
  assert.equal(hook(p, "npm test").refused, true);
  assert.match(door(p, "setup", ["--programs"]).last, /^READY/);
  assert.equal(hook(p, "npm test").refused, false);
  assert.equal(readWallNote({ was: {}, added: 1 }), undefined);
  assert.deepEqual(readWallNote({ was: { enabled: "x", other: 1 }, added: { denyRead: ["a", 1], other: ["b"] } }), { was: { enabled: null }, added: { denyRead: ["a"] } });
});

test("what a person changed since is theirs", () => {
  const wall = wallFor(MAP, NOW, { top: "/p", configAt: "/p/c.json", state: "/elsewhere/state", home: "/h", rules: [] });
  assert.deepEqual(wall.denyRead, ["./.git", "/h/.gatecheck", "/elsewhere/state"]);
  const { settings, note } = withWall({ sandbox: { enabled: false } }, wall);
  const changed = { ...settings, sandbox: { ...(settings.sandbox as Obj), failIfUnavailable: false, excludedCommands: ["git *", "docker *"] } };
  assert.deepEqual(withoutWall(changed, note), { sandbox: { enabled: false, failIfUnavailable: false, excludedCommands: ["docker *"] } });
  assert.throws(() => withWall({ sandbox: [] }, wall), /not an object/);
});

test("its limits are said word for word by the set-up and on the page of limits", () => {
  const p = project(), out = door(p, "setup", [...FOLDER, "--all"]).out, q = project(), secrets = door(q, "setup", ["--secrets", "--programs", "--all"]).out;
  for (const l of [PROGRAMS_ON.folder, ...PROGRAMS_FOLDER_DOES_NOT, ...PROGRAMS_DOES_NOT]) assert.ok(out.includes(l), l);
  for (const l of [PROGRAMS_ON.secrets, ...PROGRAMS_SECRETS_DOES_NOT, ...PROGRAMS_DOES_NOT]) assert.ok(secrets.includes(l), l);
  const page = ["../../scripts/open-export/overlay/docs/what-does-not-work-yet.md", "../../docs/what-does-not-work-yet.md"].map((f) => fileURLToPath(new URL(f, import.meta.url))).find((f) => existsSync(f) && readFileSync(f, "utf8").includes("third wall"));
  assert.ok(page, "the page of limits names the third wall");
  const flat = readFileSync(page!, "utf8").replace(/\s+/g, " ");
  for (const l of [...PROGRAMS_FOLDER_DOES_NOT, ...PROGRAMS_SECRETS_DOES_NOT, ...PROGRAMS_DOES_NOT]) assert.ok(flat.includes(l), l);
});
