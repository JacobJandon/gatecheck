// The second wall for a map of folders: the `permissions.deny` rules scripts/project-settings.ts writes into a
// project's settings for Claude Code, taken out again, and checked against the map.
//
// WHAT THIS DOES NOT SHOW. Claude Code is not started here. That it applies a rule written this way is what its
// documentation says (DENY_DOCS, with the day it was read) and what scripts/live-folders.sh ran against the real
// program. These tests show that the rules written are the ones the map asks for, in both directions of a map,
// that nothing a person wrote is touched, and that the check says when settings and map no longer agree.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { MAP_FILE, mapProblem, type ProjectMap } from "../src/map.ts";
import { DENY_DOCS, DENY_DOCS_READ_ON, DENY_LIMITS, MAX_DENY_RULES, denyFindings, mapDenyRules, withDeny, withoutDeny, type Lister } from "../src/project-settings.ts";
import { PROMPT_EVENT, TRAFFIC_ENV } from "../src/repository.ts";

type Json = Record<string, any>;
const example = JSON.parse(readFileSync(new URL("../examples/replay/claude-code-config.json", import.meta.url), "utf8"));
const AT = new Date("2026-12-15T12:00:00Z");
const KEPT = ["Edit(/gatecheck-map.json)", "Edit(/gatecheck-keys.json)", "Edit(/.claude/**)", "Edit(/.gatecheck/**)"];
/** Where the rest of the project is closed, the map file and the agent's own settings are closed to read with it. */
const KEPT_READ = ["Read(/gatecheck-map.json)", "Read(/gatecheck-keys.json)", "Read(/.claude/**)", "Read(/.gatecheck/**)"];
/** A disk made of a list: "a/b/" is a folder, "a/c.txt" a file. */
const disk = (paths: string[]): Lister => (folder) => {
  const here = new Map<string, boolean>();
  let found = folder === "";
  for (const p of paths) {
    const parts = p.replace(/\/$/, "").split("/"), base = folder === "" ? [] : folder.split("/");
    if (parts.length < base.length || base.some((b, i) => parts[i] !== b)) continue;
    if (parts.length === base.length) {
      found ||= p.endsWith("/");
      continue;
    }
    found = true;
    here.set(parts[base.length], parts.length > base.length + 1 || p.endsWith("/") || here.get(parts[base.length]) === true);
  }
  return found ? [...here.entries()].map(([name, isFolder]) => ({ name, folder: isFolder })) : null;
};
const rules = (map: unknown, paths: string[] = [], at = AT) => {
  assert.equal(mapProblem(map), null);
  return mapDenyRules(map as ProjectMap, at, disk(paths));
};
const ALLOWED = { gatecheck_map: 1, folders: [{ path: "data/customers/", ai: "no" }, { path: "payments/", ai: "ask", contact: "The owner of the code" }, { path: "docs/", ai: "only", may: "read" }], rest: { ai: "only", may: "change" } };
const STOPPED = { gatecheck_map: 1, folders: [{ path: "web/", ai: "only", may: "change" }, { path: "docs/", ai: "only", may: "read" }], rest: { ai: "no" } };

test("allowed unless stopped: each folder the map closes gets a rule to read and a rule to change, a folder open to read gets the rule to change, and nothing is written for what the map leaves open", () => {
  const got = rules(ALLOWED, ["src/apply.ts", "data/customers/list.csv", "payments/pay.ts", "docs/readme.md"]);
  assert.deepEqual(got, { deny: ["Read(/data/customers/**)", "Read(/payments/**)", "Edit(/data/customers/**)", "Edit(/payments/**)", "Edit(/docs/**)", ...KEPT], fromDisk: false, notSaid: [] });
  assert.equal(got.deny.some((r) => r.includes("/src") || r === "Read(/docs/**)" || r === "Read(/**)"), false, "an open folder is closed by no rule");
});

test("stopped unless allowed: a deny rule cannot be opened again, so the top is closed name by name as it stands today, and the open folders are left out", () => {
  const got = rules(STOPPED, ["web/index.html", "docs/readme.md", "src/apply.ts", "data/customers/list.csv", "README.md", ".git/"]);
  assert.deepEqual(got.deny, ["Read(/src/**)", "Read(/data/**)", "Read(/README.md)", "Read(/.git/**)", ...KEPT_READ, "Edit(/docs/**)", "Edit(/src/**)", "Edit(/data/**)", "Edit(/README.md)", "Edit(/.git/**)", ...KEPT]);
  assert.equal(got.fromDisk, true, "the rules depend on what stands in the project today");
  assert.equal(got.deny.some((r) => r.startsWith("Read(/web") || r.startsWith("Edit(/web") || r.startsWith("Read(/docs")), false, "what the map opens is not closed by the settings");
  // Nothing open at all: the whole project, in one rule each.
  assert.deepEqual(rules({ gatecheck_map: 1, folders: [], rest: { ai: "no" } }).deny, ["Read(/**)", "Edit(/**)", ...KEPT]);
  assert.deepEqual(rules({ gatecheck_map: 1, folders: [], rest: { ai: "only", may: "read" } }).deny, ["Edit(/**)", ...KEPT]);
  assert.deepEqual(rules({ gatecheck_map: 1, folders: [], rest: { ai: "only", may: "change" } }).deny, KEPT, "a map that closes nothing still keeps the map and the settings from an agent");
});

test("a closed folder that holds an open one is closed name by name; a closed folder inside an open one inside a closed one is closed as a whole", () => {
  const map = { gatecheck_map: 1, folders: [{ path: "src/secret/", ai: "no" }, { path: "src/secret/public/", ai: "only", may: "change" }, { path: "src/secret/public/keys/", ai: "no" }], rest: { ai: "only", may: "change" } };
  const got = rules(map, ["src/apply.ts", "src/secret/public/index.html", "src/secret/public/keys/k.pem", "src/secret/private/a.ts", "src/secret/note.txt"]);
  assert.deepEqual(got.deny, ["Read(/src/secret/private/**)", "Read(/src/secret/note.txt)", "Read(/src/secret/public/keys/**)", "Edit(/src/secret/private/**)", "Edit(/src/secret/note.txt)", "Edit(/src/secret/public/keys/**)", ...KEPT]);
  assert.equal(got.fromDisk, true);
});

test("an approval that counts today opens a folder that asks; one that has ended closes it again", () => {
  const map = (approval?: object) => ({ gatecheck_map: 1, folders: [{ path: "payments/", ai: "ask", contact: "The owner of the code", ...(approval ? { approval } : {}) }], rest: { ai: "only", may: "change" } });
  assert.deepEqual(rules(map()).deny, ["Read(/payments/**)", "Edit(/payments/**)", ...KEPT]);
  assert.deepEqual(rules(map({ by: "the owner of the code", on: "2026-12-01", until: "2026-12-31T00:00:00Z" })).deny, KEPT);
  assert.deepEqual(rules(map({ by: "the owner of the code", on: "2026-12-01", until: "2026-12-10T00:00:00Z" })).deny, ["Read(/payments/**)", "Edit(/payments/**)", ...KEPT]);
});

test("a name that cannot be written as a rule is counted and said, never written wrongly; a folder spelled with other capital letters on the disk gets a rule for each spelling", () => {
  const got = rules({ gatecheck_map: 1, folders: [{ path: "web/", ai: "only", may: "change" }], rest: { ai: "no" } }, ["web/index.html", "a*b.txt", "what?/x", "[x]/y", " lead.txt", "plain (2024)/z"]);
  assert.deepEqual(got.deny, ["Read(/plain (2024)/**)", ...KEPT_READ, "Edit(/plain (2024)/**)", ...KEPT]);
  assert.deepEqual(got.notSaid, ["8 names the map closes cannot be written as a rule (a wildcard character, or a space at an end). The hook is the only wall for them."]);
  const spelled = rules(ALLOWED, ["Data/Customers/list.csv", "docs/readme.md"]);
  assert.equal(spelled.deny.includes("Read(/data/customers/**)") && spelled.deny.includes("Read(/Data/Customers/**)") && spelled.deny.includes("Edit(/Data/Customers/**)"), true, spelled.deny.join(" "));
  // More rules than one file should hold: said, and cut.
  const many = rules({ gatecheck_map: 1, folders: [{ path: "web/", ai: "only", may: "change" }], rest: { ai: "no" } }, ["web/x", ...Array.from({ length: MAX_DENY_RULES + 5 }, (_v, i) => `f${i}.txt`)]);
  assert.equal(many.deny.length, MAX_DENY_RULES);
  assert.equal(many.deny.some((r) => r.includes("/web")), false);
  assert.match(many.notSaid.join(" "), /more than 2000 rules/);
});

test("rules are added to what a file holds and taken out again: a rule a person wrote is never touched, and doing it twice changes nothing", () => {
  const mine = { permissions: { deny: ["Read(./.env)"], allow: ["Bash(ls)"] }, model: "x" };
  const want = rules(ALLOWED).deny;
  const put = withDeny(mine, want);
  assert.deepEqual(put.added, want);
  assert.deepEqual(put.settings, { permissions: { deny: ["Read(./.env)", ...want], allow: ["Bash(ls)"] }, model: "x" });
  assert.deepEqual(mine.permissions.deny, ["Read(./.env)"], "the value handed in is not changed");
  const again = withDeny(put.settings, want);
  assert.deepEqual([again.added, again.settings], [[], put.settings]);
  // A rule the person already had, which the map also asks for, is theirs: it is not noted as ours and stays.
  const shared = withDeny({ permissions: { deny: ["Edit(/docs/**)"] } }, want);
  assert.equal(shared.added.includes("Edit(/docs/**)"), false);
  assert.deepEqual(withoutDeny(shared.settings, shared.added).settings, { permissions: { deny: ["Edit(/docs/**)"] } });
  assert.deepEqual(withoutDeny(put.settings, put.added), { settings: mine, took: want });
  assert.deepEqual(withoutDeny({ permissions: { deny: want } }, want).settings, {}, "a list and a member left empty go with them");
  assert.throws(() => withDeny({ permissions: { deny: "Read" } }, want), /"permissions.deny" is not a list/);
  assert.throws(() => withDeny({ permissions: [] }, want), /"permissions" is not an object/);
  // The check: what is missing, and what was written for a map that no longer asks for it.
  assert.deepEqual(denyFindings(rules(ALLOWED), want, want), []);
  assert.match(denyFindings(rules(ALLOWED), want.slice(1), want)[0], /THE SETTINGS NO LONGER MATCH THE MAP: 1 rule the map asks for today is not in "permissions\.deny"/);
  assert.match(denyFindings(rules(ALLOWED), [], [])[0], /none of the 9 rules the map asks for today is in "permissions\.deny"\. The hook is the only wall\./);
  assert.match(denyFindings(rules(ALLOWED), [...want, "Read(/old/**)"], [...want, "Read(/old/**)"])[0], /1 rule this command wrote is no longer asked for by the map/);
  assert.deepEqual(denyFindings(rules(ALLOWED), [...want, "Read(/mine/**)"], want), [], "a rule a person wrote is no finding");
});

// ── The command, on a throwaway project. ──────────────────────────────────────────────────────────────────────────
const node = (args: string[]) => spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", fileURLToPath(new URL("../scripts/project-settings.ts", import.meta.url)), ...args], { encoding: "utf8" });
function project(map: unknown) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gate-map-settings-")));
  const top = join(root, "project"), cfgAt = join(root, "hook.json");
  for (const path of ["web/index.html", "docs/readme.md", "data/customers/list.csv", "payments/pay.ts", "src/apply.ts"]) {
    mkdirSync(join(top, path, ".."), { recursive: true });
    writeFileSync(join(top, path), "x\n");
  }
  const setMap = (m: unknown) => writeFileSync(join(top, MAP_FILE), typeof m === "string" ? m : JSON.stringify(m));
  setMap(map);
  writeFileSync(cfgAt, JSON.stringify({ policy: example.policy, tools: example.tools, state: join(root, "state"), map: join(top, MAP_FILE) }));
  const settingsAt = join(top, ".claude", "settings.local.json");
  return { root, top, cfgAt, setMap, settingsAt, settings: (): Json => JSON.parse(readFileSync(settingsAt, "utf8")), noteAt: join(top, ".gatecheck", "settings-written.json") };
}

test("the command, allowed unless stopped: it writes the hook, both parts of the stop and the map's rules into the file, beside what a person wrote; --check finds nothing wrong; --remove takes out only what it wrote", () => {
  const p = project(ALLOWED);
  mkdirSync(join(p.top, ".claude"));
  writeFileSync(p.settingsAt, JSON.stringify({ permissions: { deny: ["Read(./.env)"], allow: ["Bash(ls)"] } }));
  const want = ["Read(/data/customers/**)", "Read(/payments/**)", "Edit(/data/customers/**)", "Edit(/payments/**)", "Edit(/docs/**)", ...KEPT];
  const made = node([p.top, p.cfgAt]);
  assert.equal(made.status, 0, made.stderr);
  const s = p.settings();
  assert.deepEqual(s.permissions, { deny: ["Read(./.env)", ...want], allow: ["Bash(ls)"] });
  assert.deepEqual([Object.keys(s.hooks).sort(), s.env[TRAFFIC_ENV]], [["PreToolUse", PROMPT_EVENT].sort(), "1"], "a map needs the hook on prompts too: a map that cannot be read stops them");
  assert.match(made.stdout, /Second wall: 9 rules in "permissions\.deny" \(9 written now, 0 already there\)\. Claude Code applies them itself, without the hook\./);
  for (const rule of want) assert.equal(made.stdout.includes(`\n  ${rule}\n`), true, rule);
  for (const limit of DENY_LIMITS) assert.equal(made.stdout.includes(limit), true, limit);
  assert.equal(made.stdout.includes(`read on ${DENY_DOCS_READ_ON}`), true);
  assert.deepEqual(JSON.parse(readFileSync(p.noteAt, "utf8")).files["settings.local.json"].deny, want);

  // Twice changes nothing.
  const again = node([p.top, p.cfgAt]);
  assert.equal(again.status, 0);
  assert.deepEqual(p.settings(), s);
  assert.match(again.stdout, /Second wall: 9 rules in "permissions\.deny" \(9 written now, 0 already there\)/);

  const ok = node(["--check", p.top]);
  assert.equal(ok.status, 0, ok.stdout);
  assert.match(ok.stdout, /Second wall: the 9 rules the map asks for today are in "permissions\.deny"\./);
  assert.match(ok.stdout, /The hook is on UserPromptSubmit for the map of folders: it stops a prompt only while the map cannot be read or opens nothing\./);

  const removed = node(["--remove", p.top]);
  assert.equal(removed.status, 0, removed.stderr);
  assert.deepEqual(p.settings(), { permissions: { deny: ["Read(./.env)"], allow: ["Bash(ls)"] } }, "what the person wrote is all that is left");
  assert.match(removed.stdout, /Taken out of "permissions\.deny": the 9 rules this command wrote for the map of folders\. A rule you wrote yourself is kept\./);
  assert.equal(existsSync(p.noteAt), false, "the note goes with the rules");
});

test("the command twice writes the same bytes: with no settings file, and beside what a person wrote, the second run and the third leave the file as the first run wrote it, and a person's members keep their place", () => {
  for (const [map, theirs] of [[STOPPED, null], [ALLOWED, null], [ALLOWED, { model: "x", permissions: { allow: ["Bash(ls)"], deny: ["Read(./.env)"] }, env: { THEIRS: "1" }, hooks: { Stop: [{ hooks: [{ type: "command", command: "true" }] }] }, last: true }]] as const) {
    const p = project(map);
    if (theirs) {
      mkdirSync(join(p.top, ".claude"));
      writeFileSync(p.settingsAt, JSON.stringify(theirs, null, 2) + "\n");
    }
    assert.equal(node([p.top, p.cfgAt]).status, 0);
    const once = readFileSync(p.settingsAt, "utf8"), note = readFileSync(p.noteAt, "utf8");
    for (const run of ["the second run", "the third run"]) {
      assert.equal(node([p.top, p.cfgAt]).status, 0);
      assert.equal(readFileSync(p.settingsAt, "utf8"), once, run);
      assert.equal(readFileSync(p.noteAt, "utf8"), note, run);
    }
    if (!theirs) continue;
    const s = p.settings();
    assert.deepEqual(Object.keys(s), ["model", "permissions", "env", "hooks", "last"], "the members a person wrote stand where they stood");
    assert.deepEqual([Object.keys(s.permissions), Object.keys(s.env), Object.keys(s.hooks)], [["allow", "deny"], ["THEIRS", TRAFFIC_ENV], ["Stop", "PreToolUse", PROMPT_EVENT]]);
    assert.equal(node(["--remove", p.top]).status, 0);
    assert.equal(readFileSync(p.settingsAt, "utf8"), JSON.stringify(theirs, null, 2) + "\n", "and --remove gives the person's file back, byte for byte");
  }
});

test("the command, stopped unless allowed: the open folders are closed by no rule, and --check says when the settings no longer match the map", () => {
  const p = project(STOPPED);
  const made = node([p.top, p.cfgAt]);
  assert.equal(made.status, 0, made.stderr);
  const deny: string[] = p.settings().permissions.deny;
  assert.deepEqual(deny, ["Read(/data/**)", "Read(/gatecheck-map.json)", "Read(/payments/**)", "Read(/src/**)", "Read(/gatecheck-keys.json)", "Read(/.claude/**)", "Read(/.gatecheck/**)", "Edit(/data/**)", "Edit(/docs/**)", "Edit(/gatecheck-map.json)", "Edit(/payments/**)", "Edit(/src/**)", "Edit(/gatecheck-keys.json)", "Edit(/.claude/**)", "Edit(/.gatecheck/**)"]);
  assert.equal(deny.some((r) => r.includes("/web") || r === "Read(/docs/**)"), false, "what the map opens is closed by no rule");
  assert.match(made.stdout, /A closed folder holds an open one: it is closed name by name, as it stands today\./);
  assert.equal(node(["--check", p.top]).status, 0);

  // 1. Something new stands in the closed part of the project.
  mkdirSync(join(p.top, "secrets"));
  const added = node(["--check", p.top]);
  assert.equal(added.status, 1);
  assert.match(added.stdout, /PROBLEM: THE SETTINGS NO LONGER MATCH THE MAP: 2 rules the map asks for today are not in "permissions\.deny"/);
  assert.equal(node([p.top, p.cfgAt]).status, 0);
  assert.equal(p.settings().permissions.deny.includes("Read(/secrets/**)"), true);
  assert.equal(node(["--check", p.top]).status, 0);

  // 2. The map opens a folder: the settings still close it, and the check says so. Set up again, and they agree.
  p.setMap({ ...STOPPED, folders: [...STOPPED.folders, { path: "src/", ai: "only", may: "change" }] });
  const opened = node(["--check", p.top]);
  assert.equal(opened.status, 1);
  assert.match(opened.stdout, /PROBLEM: THE SETTINGS NO LONGER MATCH THE MAP: 2 rules this command wrote are no longer asked for by the map .* The settings still close what the map opens\./);
  assert.equal(node([p.top, p.cfgAt]).status, 0);
  assert.equal(p.settings().permissions.deny.some((r: string) => r.includes("/src")), false, "the rules for the folder the map opened are taken out");
  assert.equal(node(["--check", p.top]).status, 0);

  // 3. The map closes a folder that was open.
  p.setMap(STOPPED);
  const closed = node(["--check", p.top]);
  assert.equal(closed.status, 1);
  assert.match(closed.stdout, /2 rules the map asks for today are not in "permissions\.deny"/);

  // 4. The rules taken out by hand: none is there.
  const s = p.settings();
  delete s.permissions;
  writeFileSync(p.settingsAt, JSON.stringify(s));
  assert.match(node(["--check", p.top]).stdout, /none of the \d+ rules the map asks for today is in "permissions\.deny"\. The hook is the only wall\./);

  // 5. A map that cannot be read: the check says what the hook does then.
  p.setMap("{ not JSON");
  const broken = node(["--check", p.top]);
  assert.equal(broken.status, 1);
  assert.match(broken.stdout, /PROBLEM: the map of folders that .* names cannot be read \(.*\)\. The hook refuses every call and stops every prompt until it is mended\./);
});

test("the command refuses to set up for a map it cannot use, and writes nothing: a map that does not read, a map that is not valid, a map that stands somewhere else", () => {
  const p = project("{ not JSON");
  const unread = node([p.top, p.cfgAt]);
  assert.equal(unread.status, 2);
  assert.match(unread.stderr, /cannot be read: .*Nothing was written\./);
  p.setMap({ gatecheck_map: 1, folders: [] });
  const invalid = node([p.top, p.cfgAt]);
  assert.equal(invalid.status, 2);
  assert.match(invalid.stderr, /"rest" is missing/);
  p.setMap(ALLOWED);
  const elsewhere = node([join(p.top, "web"), p.cfgAt]);
  assert.equal(elsewhere.status, 2);
  assert.match(elsewhere.stderr, /The map stands in .* and not at the top of .*Nothing was written/);
  assert.equal(existsSync(p.settingsAt) || existsSync(join(p.top, "web", ".claude")) || existsSync(p.noteAt), false);
});

test("what the documentation says of these rules is quoted with the day it was read, and the list of what they do not stop uses honest words", () => {
  assert.match(DENY_DOCS_READ_ON, /^\d{1,2} [A-Z][a-z]+ 20\d\d$/);
  assert.equal(DENY_DOCS.length >= 12, true);
  for (const d of DENY_DOCS) {
    assert.match(d.url, /^https:\/\/code\.claude\.com\/docs\/en\/(permissions|sandboxing|settings-reference)\.md$/);
    assert.equal(d.quote.length > 20 && d.about.length > 10, true, d.about);
  }
  assert.equal(DENY_DOCS.some((d) => d.quote.includes("best-effort attempt")), true, "the documentation's own word for the reading rules is kept");
  assert.equal(DENY_DOCS.some((d) => d.quote.includes("A subprocess that reads or writes files indirectly")), true);
  assert.equal(DENY_DOCS.some((d) => d.quote.includes("isn't a security boundary")), true);
  assert.equal(DENY_LIMITS.length, 8);
  for (const text of DENY_LIMITS) assert.equal(/\b(secure|guaranteed?|prevents?|proof that)\b/i.test(text), false, text);
});
