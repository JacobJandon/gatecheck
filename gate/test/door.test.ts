// The front door (gatecheck.mjs at the top of the repository), and what the set-up says on one screen.
// Each test starts the real command in a throwaway project, with a throwaway home.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const roots: string[] = [];
after(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));
function project() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gate-door-")));
  roots.push(root);
  const top = join(root, "shop"), home = join(root, "home");
  for (const d of ["src", "data/customers"]) mkdirSync(join(top, d), { recursive: true });
  mkdirSync(home);
  writeFileSync(join(top, "src/a.js"), "a\n");
  writeFileSync(join(top, "data/customers/c.csv"), "c\n");
  const door = (...args: string[]) => {
    const r = spawnSync(process.execPath, ["gatecheck.mjs", ...args], { encoding: "utf8", cwd: ROOT, env: { ...process.env, HOME: home }, timeout: 120_000 });
    return { status: r.status, out: r.stdout, err: r.stderr, last: r.stdout.trimEnd().split("\n").at(-1) ?? "" };
  };
  const json = (name: string) => JSON.parse(readFileSync(join(top, name), "utf8"));
  return { root, top, door, json };
}
const MAP = "gatecheck-map.json", CONFIG = "gatecheck-hook-config.json";

test("THE FRONT DOOR: no word prints the words, exit 0; an unknown word starts nothing, exit 2; each word starts its own command, and Node's notice about TypeScript is not printed", () => {
  const p = project();
  const help = p.door();
  assert.equal(help.status, 0);
  for (const w of ["try", "setup", "check", "undo", "map", "record"]) assert.match(help.out, new RegExp(`^  node gatecheck\\.mjs ${w}\\b`, "m"));
  const wrong = p.door("instal", p.top);
  assert.deepEqual([wrong.status, wrong.out], [2, ""]);
  assert.match(wrong.err, /"instal" is not one of the words above\. Nothing was started\./);
  assert.equal(p.door("toString").status, 2, "a word of the language is not a word of ours");
  assert.match(p.door("map", "check", p.top).err, /gatecheck-map\.json is not there\. Start one with: node gatecheck\.mjs map new /);
  const set = p.door("setup", p.top, "--secrets");
  assert.deepEqual([set.status, set.last, set.err], [0, "READY", ""]);
  assert.deepEqual([p.door("check", p.top).last, p.door("undo", p.top).last], ["READY", "UNDONE"]);
});

test("A COPY WITHOUT ITS PACKAGES: `record` says what to run and checks nothing, exit 2, with none of Node's own error", () => {
  const p = project(), copy = join(p.root, "copy");
  cpSync(join(ROOT, "gatecheck.mjs"), join(copy, "gatecheck.mjs"));
  for (const dir of ["scripts", "src"]) cpSync(join(ROOT, "gate", dir), join(copy, "gate", dir), { recursive: true });
  const r = spawnSync(process.execPath, [join(copy, "gatecheck.mjs"), "record", "x.json"], { encoding: "utf8", env: { ...process.env, HOME: join(p.root, "home") } });
  assert.deepEqual([r.status, r.stdout], [2, ""]);
  assert.match(r.stderr, /^"record" needs packages that are not installed here\. Run once, in .*: npm ci\nNothing was checked\.\n$/);
});

test("EVERY COMMAND THE SET-UP PRINTS CAN BE PASTED, in the words of the front door: reading back, taking out and adding a command", () => {
  const p = project();
  const set = p.door("setup", p.top, "--open", "src");
  const printed = [...set.out.matchAll(/node (?:gatecheck\.mjs|\S*scripts\/)[^\n]*/g)].map((m) => m[0]);
  assert.equal(printed.length, 3, set.out);
  for (const c of printed) assert.match(c, /^node gatecheck\.mjs (setup|check|undo) /);
  for (const c of printed) {
    const r = spawnSync("/bin/sh", ["-c", c], { encoding: "utf8", cwd: ROOT, env: { ...process.env, HOME: join(p.root, "home") }, timeout: 120_000 });
    assert.equal(r.status, 0, `${c}\n${r.stdout}${r.stderr}`);
  }
});

test("ONE SCREEN: without --all the set-up says the answers, what was written, that it is not a sandbox and the commands that go with it, in under 35 lines and 330 words; --all still holds every limit", () => {
  for (const args of [["--secrets"], ["--open", "src:change"], ["--start", "open", "--close", "data/customers"]]) {
    const p = project(), r = p.door("setup", p.top, ...args);
    assert.deepEqual([r.status, r.last], [0, "READY"], r.out + r.err);
    assert.equal(r.out.split("\n").length < 35 && r.out.split(/\s+/).length < 330, true, `${r.out.split("\n").length} lines, ${r.out.split(/\s+/).length} words`);
    for (const said of ["It is not a sandbox. Whoever edits the settings can remove it.", "Nobody outside the makers has used it.", "can reach the model when a session starts", "the same command with --all"]) assert.equal(r.out.includes(said), true, said);
    const whole = p.door("setup", p.top, ...args, "--all");
    assert.equal(whole.out.includes("What this does not do:") && whole.out.length > r.out.length, true);
  }
});

test("--close: a new map needs to be told what holds for the rest; on a map that is there it adds one folder and changes nothing else; it never opens anything", () => {
  const p = project();
  const alone = p.door("setup", p.top, "--close", "data/customers");
  assert.equal(alone.status, 2);
  assert.match(alone.last, /^NOT READY: --close names what is closed, and nothing says what holds for the rest\. .*Nothing was written\.$/);
  assert.equal(existsSync(join(p.top, MAP)), false);
  assert.match(p.door("setup", p.top, "--start", "open", "--close", "data/costumers").last, /nothing stands there in the project\. Check the spelling\. Nothing was written\.$/);
  assert.equal(p.door("setup", p.top, "--start", "open", "--close", "data/customers").last, "READY");
  const first = p.json(MAP);
  assert.deepEqual(first.folders, [{ path: "data/customers/", ai: "no" }]);
  assert.equal(p.door("setup", p.top, "--close", "src:ask").last, "READY");
  assert.deepEqual(p.json(MAP), { ...first, folders: [...first.folders, { path: "src/", ai: "ask", contact: "The owner of the code" }] });
  assert.equal(p.json(".claude/settings.local.json").permissions.deny.some((r: string) => r.includes("src/")), true, "the second wall follows");
  // "Ask us first." does not take the place of "No AI on our code."
  assert.equal(p.door("setup", p.top, "--close", "data/customers:ask").last, "READY");
  assert.equal(p.json(MAP).folders[0].ai, "no");
  // The map is still the set-up's own: undo takes it out.
  assert.equal(p.door("undo", p.top).last, "UNDONE");
  assert.equal(existsSync(join(p.top, MAP)), false);
});

test("--close over an open folder, and around one: the answer of the folder itself is replaced, and a folder inside that stays open is said", () => {
  const p = project();
  mkdirSync(join(p.top, "data/public"));
  assert.equal(p.door("setup", p.top, "--open", "src:change", "--open", "data/public").last, "READY");
  const r = p.door("setup", p.top, "--close", "src");
  assert.deepEqual(p.json(MAP).folders.find((f: { path: string }) => f.path === "src/"), { path: "src/", ai: "no" });
  assert.equal(r.last, "READY");
  const q = project();
  mkdirSync(join(q.top, "data/public"));
  const around = q.door("setup", q.top, "--start", "open", "--open", "data/public", "--close", "data");
  assert.match(around.out, /NOTE: "data\/public\/" stands inside "data\/" and stays open: the map gives it an answer of its own\./);
  assert.equal(around.last, "READY, with 1 note above");
});

test("--run: an exact command line goes on the config's list, once, whether the config is new or there; the screen says that it runs whatever it does inside; at the everyday level it is refused", () => {
  const p = project();
  assert.equal(p.door("setup", p.top, "--open", "src", "--run", "npm test").last, "READY");
  assert.deepEqual(p.json(CONFIG).map, { file: MAP, commands: ["npm test"] });
  const again = p.door("setup", p.top, "--run", "npm test", "--run", "npm run build");
  assert.deepEqual(p.json(CONFIG).map.commands, ["npm test", "npm run build"]);
  assert.match(again.out, /Listed, and they run whatever they do inside: `npm test`, `npm run build`/);
  assert.equal(p.door("undo", p.top).last, "UNDONE");
  assert.equal(existsSync(join(p.top, CONFIG)), false);
  const q = project();
  assert.equal(q.door("setup", q.top, "--open", "src").last, "READY");
  assert.equal(q.door("setup", q.top, "--run", "npm test").last, "READY", "a config whose map is one word becomes an object");
  assert.deepEqual(q.json(CONFIG).map, { file: MAP, commands: ["npm test"] });
  for (const bad of [" npm test", "a\nb", ""]) assert.equal(q.door("setup", q.top, "--run", bad).status, 2, JSON.stringify(bad));
  assert.deepEqual(q.json(CONFIG).map.commands, ["npm test"], "a line that cannot be on the list is refused before anything is written");
  assert.equal(q.door("setup", q.top, "--secrets", "--run", "npm test").status, 2);
});

test("A FOLDER IN THE MAP THAT IS NOT ON THE DISK is said by the set-up, by the check and in the client's plain words, and READY is not said alone", () => {
  const p = project();
  assert.equal(p.door("setup", p.top, "--start", "open", "--close", "data/customers").last, "READY");
  const map = p.json(MAP);
  map.folders[0].path = "data/costumers/";
  writeFileSync(join(p.top, MAP), JSON.stringify(map));
  const set = p.door("setup", p.top), check = p.door("check", p.top);
  for (const r of [set, check]) {
    assert.deepEqual([r.status, r.last], [0, "READY, with 1 note above"], r.out);
    assert.match(r.out, /^  NOTE: "data\/costumers\/" is in the map, and nothing stands there today\. Check the spelling: a name with a mistake in it closes nothing\.$/m);
  }
  assert.match(readFileSync(join(p.top, "gatecheck-for-client/map-in-plain-words.txt"), "utf8"), /data\/costumers\/: .* Nothing stands at this path today: check its spelling\./);
});

test("A FOLDER INSIDE A LARGER REPOSITORY is said, and what to keep out of git", () => {
  const p = project();
  spawnSync("git", ["-C", p.root, "init", "-q"]);
  const r = p.door("setup", p.top, "--open", "src");
  assert.equal(r.last, "READY, with 1 note above");
  assert.match(r.out, /NOTE: this folder is a part of the git repository .* Start it here: started in .*, it may not load this set-up, and then nothing here is closed\./);
  assert.match(r.out, /In git: gatecheck-map\.json may be committed\. The others name folders of this machine: the set-up keeps them out, in \.git\/info\/exclude\./);
});
