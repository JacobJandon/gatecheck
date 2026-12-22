// Secret files closed by name (src/secrets.ts, the map's `secrets`, and `setup.ts --secrets`).
//
// What is run here: the map's own functions on paths; the rules for Claude Code's settings, read by a reader of
// gitignore patterns that is not ours (`git check-ignore`), against the same paths; the REAL set-up command on
// throwaway projects, with the home folder set to a throwaway one; and the REAL hook command, started as the
// settings start it, with calls built by hand in the shape Claude Code's documentation gives. Every secret here is
// a made-up value in a file this test wrote.
//
// WHAT THIS DOES NOT SHOW. Claude Code is not started here. That its own rules read "/**/name" as git reads it is
// what its documentation says (DENY_DOCS) and what scripts/live-folders.sh ran against the real program for a
// handful of paths; it is not shown for every name here. Whether Claude Code tells capital letters apart in a rule
// was not run. The shell is bash on this machine.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { secretUnder } from "../src/map-calls.ts";
import { ANSWER_WORDS, EXAMPLE_NAMES, MAP_FILE, MAX_SECRET_NAMES, mapProblem, mapStop, secretNameProblem, secretOf, type ProjectMap } from "../src/map.ts";
import { DENY_LIMITS, mapDenyRules, secretDenyRules } from "../src/project-settings.ts";
import { PROMPT_EVENT, TRAFFIC_ENV } from "../src/repository.ts";
import { NOT_SECRET, SECRETS_LIMITS, SECRETS_READ_ON, SECRET_FILES, SECRET_NAMES, secretNamesLine } from "../src/secrets.ts";
import { CLIENT_FOLDER, CONFIG_FILE, MESSAGE_LIMITS, SECRETS_MODE_LINE, SECRETS_SETUP_DOES_NOT, newMap } from "../src/setup.ts";
import { CODEX_ALWAYS, CODEX_READY_LINE } from "../src/setup-codex.ts";

type Json = Record<string, any>;
const AT = new Date("2026-12-15T12:00:00Z");
const GATE = fileURLToPath(new URL("../", import.meta.url));
const SETUP = join(GATE, "scripts", "setup.ts");
/** A page of the public set: it stands under the export's overlay in this repository, and at the top in the public copy. */
const publicPage = (name: string) => readFileSync([join(GATE, "..", "scripts", "open-export", "overlay", name), join(GATE, "..", name)].find((at) => existsSync(at))!, "utf8");
const MARK = "SECRETMARK7Q4";
const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const last = (out: string) => out.trimEnd().split("\n").at(-1) ?? "";

/** The map `--secrets` writes: everything allowed, the list closed. */
const OPEN = newMap({ start: "open", open: [] }) as ProjectMap;
/** A map with a closed folder, an open one, and a list of its own. */
const withSecrets = (secrets: unknown): unknown => ({ gatecheck_map: 1, folders: [{ path: "web/", ai: "only", may: "change" }], rest: { ai: "only", may: "read" }, secrets });

/** Paths a file by a name on the list can stand at, and paths that only look like one. Each with whether the list
 *  closes it. Written as the list spells the names: capital letters are a case of their own, below. */
const PATHS: [string, boolean][] = [
  [".env", true], ["config/.env", true], ["a/b/c/.env", true], [".env.local", true], ["apps/web/.env.production", true], [".env.example", false], ["apps/web/.env.sample", false], [".env.template", false], [".env.example.local", true],
  [".envrc", false], ["env", false], ["my.env", false], ["src/environment.ts", false], ["docs/env.md", false],
  ["server.pem", true], ["certs/deep/ca.pem", true], ["pem", false], ["notes/pem.md", false], ["a.pem.txt", false],
  ["tls/server.key", true], ["slides.key", true], ["src/keys.ts", false], ["key", false],
  ["id_rsa", true], ["deploy/id_ed25519", true], ["id_ecdsa", true], ["id_ecdsa_sk", true], ["id_ed25519_sk", true], ["id_mldsa44_ed25519", true],
  ["id_rsa.pub", false], ["deploy/id_ed25519.pub", false], ["id_rsa_old", false], ["my_id_rsa", false],
  [".npmrc", true], ["packages/a/.npmrc", true], ["npmrc", false], [".pypirc", true], [".netrc", true], ["netrc.md", false],
  ["credentials.json", true], ["functions/credentials.json", true], ["credentials.ts", false], ["my-credentials.json", false],
  ["service-account.json", true], ["keys/service-account-prod.json", true], ["service-accounts.txt", false], ["service-account.yaml", false],
  [".aws/credentials", true], ["infra/.aws/config", true], ["aws/readme.md", false],
  [".ssh/known_hosts", true], ["ops/.ssh/id_rsa.pub", true], ["ssh/readme.md", false],
  [".gnupg/pubring.kbx", true], ["gnupg.md", false],
  ["cert.p12", true], ["win/cert.pfx", true], ["p12", false],
  ["terraform.tfstate", true], ["infra/prod.tfstate", true], ["infra/terraform.tfstate.backup", true], ["infra/main.tf", false], ["tfstate.md", false],
  [".env/inner.txt", true], ["some.pem/inner.txt", true],
  ["README.md", false], ["package.json", false], ["src/main.ts", false], ["web/index.html", false],
];

/** A throwaway project with made-up secrets in it, and a home folder of its own beside it. */
function project(more: [string, string][] = []) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gate-secrets-")));
  const top = join(root, "project"), home = join(root, "home");
  mkdirSync(top);
  mkdirSync(home);
  for (const [path, text] of [["src/main.ts", "// main\n"], ["README.md", "# r\n"], [".env", `API_TOKEN=${MARK}\n`], ["config/.env.local", `DB_PASSWORD=${MARK}\n`], ["deploy/id_rsa", `${MARK}\n`], ["deploy/id_rsa.pub", "ssh-rsa AAAA made-up\n"], ...more] as [string, string][]) {
    mkdirSync(dirname(join(top, path)), { recursive: true });
    writeFileSync(join(top, path), text);
  }
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const setup = (args: string[] = [], cwd = GATE) => {
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", SETUP, top, "--all", ...args], { encoding: "utf8", env, cwd, timeout: 120_000 });
    return { status: r.status, out: r.stdout, err: r.stderr, last: last(r.stdout) };
  };
  const at = (path: string) => join(top, path);
  const json = (path: string): Json => JSON.parse(readFileSync(at(path), "utf8"));
  /** The hook, started as the settings start it, with one call. */
  const hook = (event: Json) => {
    const handler = json(".claude/settings.local.json").hooks.PreToolUse[0].hooks[0];
    const e: NodeJS.ProcessEnv = { ...env };
    delete e[TRAFFIC_ENV];
    const r = spawnSync(handler.command, ["--disable-warning=ExperimentalWarning", ...handler.args], { input: JSON.stringify(event), encoding: "utf8", env: e, timeout: 60_000 });
    const out = r.stdout.trim() ? (JSON.parse(r.stdout) as Json) : null;
    return { status: r.status, stdout: r.stdout.trim(), all: r.stdout + r.stderr, decision: out?.hookSpecificOutput?.permissionDecision ?? out?.decision ?? null, reason: (out?.hookSpecificOutput?.permissionDecisionReason ?? out?.reason ?? "") as string };
  };
  const call = (tool: string, input: Json) => hook({ session_id: "sess-0001", hook_event_name: "PreToolUse", tool_name: tool, tool_input: input, cwd: top, tool_use_id: "toolu_01" });
  return { root, top, home, env, setup, at, json, hook, call };
}
/** Every folder and file under `dir`, each file with its bytes' fingerprint. */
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
/** Which of `paths` a list of gitignore patterns matches, by git's own reading of them: `git check-ignore`, in an
 *  empty repository whose only file is the list. The paths need not be on the disk. */
function gitReads(patterns: string[], paths: string[]): Set<string> {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), "gate-secrets-git-")));
  assert.equal(spawnSync("git", ["-C", repo, "init", "-q"], { encoding: "utf8" }).status, 0, "git is needed for this test");
  writeFileSync(join(repo, ".gitignore"), patterns.join("\n") + "\n");
  const r = spawnSync("git", ["-C", repo, "-c", "core.ignorecase=false", "check-ignore", "--no-index", "--stdin"], { input: paths.join("\n") + "\n", encoding: "utf8" });
  assert.equal(r.status === 0 || r.status === 1, true, r.stderr);
  return new Set(r.stdout.split("\n").filter((l) => l !== ""));
}

test("THE LIST: every name is one a map takes, no name twice, each with one line of why and the page it rests on; the names it was written for are on it, and a public key is not", () => {
  assert.match(SECRETS_READ_ON, /^\d{1,2} [A-Z][a-z]+ 20\d\d$/);
  assert.equal(SECRET_FILES.length <= 25, true, "the list is short on purpose");
  assert.deepEqual(SECRET_NAMES, SECRET_FILES.map((s) => s.name));
  assert.equal(new Set(SECRET_NAMES.map((n) => n.toLowerCase())).size, SECRET_NAMES.length);
  for (const s of SECRET_FILES) {
    assert.equal(secretNameProblem(s.name), null, s.name);
    assert.equal(s.why.includes("\n") || s.why.length < 20 || s.why.length > 200 || !s.why.endsWith("."), false, `${s.name}: the reason is one plain line`);
    assert.equal(s.source.length > 20, true, `${s.name}: no page is named`);
    assert.doesNotMatch(s.why, /\b(secure|guaranteed?|prevents?|proof that)\b/i, `${s.name}: the reason is ours, and the page's own words stand in the source`);
  }
  assert.equal(mapProblem(withSecrets([...SECRET_NAMES])), null, "the whole list is a list a map reads");
  for (const name of [".env", ".env.*", "*.pem", "*.key", "id_rsa", "id_ed25519", ".npmrc", ".pypirc", ".netrc", "credentials.json", "service-account*.json", ".aws", ".ssh", ".gnupg", "*.p12", "*.pfx"]) assert.equal(SECRET_NAMES.includes(name), true, name);
  assert.equal(secretOf(OPEN, "terraform.tfstate"), "*.tfstate");
  // A public key is not a secret: it is not on the list, and the reason is written down.
  assert.equal(SECRET_NAMES.some((n) => /pub/.test(n)), false);
  assert.equal(NOT_SECRET.some((n) => n.name.includes("*.pub") && n.why.includes("A public key is not a secret.")), true);
  for (const path of ["id_rsa.pub", "id_ed25519.pub", "keys/id_ecdsa.pub"]) assert.equal(secretOf(OPEN, path), null, path);
  // .env.example: made to be shared, so a pattern leaves it open, and the list says so itself. A map that writes the
  // name out in full closes it.
  for (const name of EXAMPLE_NAMES) assert.equal(secretOf(OPEN, name), null, name);
  assert.equal(secretOf(withSecrets([".env.*", ".env.example"]) as ProjectMap, "web/.env.example"), ".env.example");
  assert.match(SECRET_FILES.find((s) => s.name === ".env.*")!.why, /It leaves \.env\.example open/);
});

test("a name of the list is one name, never a path: letters, digits, \".\", \"_\", \"-\" and \"*\"; a map with a list that does not read is refused whole", () => {
  for (const good of [".env", ".env.*", "*.pem", "service-account*.json", "id_ed25519", "A-b_c.9"]) assert.equal(secretNameProblem(good), null, good);
  for (const bad of ["", "a/b", "/.env", "**", "**/.env", "a**b", "*", "*.*", ".", "a b", "a?", "[ab]", "{a,b}", "!.env", "~", "a\\b", "x".repeat(101), 7, null, ["a"]]) assert.notEqual(secretNameProblem(bad), null, JSON.stringify(bad));
  assert.equal(mapProblem(withSecrets([".env"])), null);
  assert.equal(mapProblem(withSecrets([])), null, "an empty list closes nothing and is read");
  for (const bad of [".env", { a: 1 }, [".env", "a/b"], [".env", ".ENV"], [".env", ".env"], [7], Array.from({ length: MAX_SECRET_NAMES + 1 }, (_, i) => `n${i}`)]) assert.match(mapProblem(withSecrets(bad)) ?? "", /secret/i, JSON.stringify(bad).slice(0, 60));
  assert.equal(mapProblem(withSecrets(Array.from({ length: MAX_SECRET_NAMES }, (_, i) => `n${i}`))), null);
  // A map that does not read closes everything, as before.
  assert.equal(mapStop(withSecrets(["a/b"]), "src/main.ts", "read", AT)?.code, "map_unreadable");
});

test("WHAT THE LIST CLOSES: a path is closed when one of its own names is on the list, at any depth, to read and to change; a name that only looks like one is not", () => {
  for (const [path, closed] of PATHS) {
    assert.equal(secretOf(OPEN, path) !== null, closed, path);
    for (const act of ["read", "change"] as const) {
      const stop = mapStop(OPEN, path, act, AT);
      assert.equal(stop?.code ?? null, closed ? "secret_file" : null, `${act} ${path}`);
      if (stop) assert.equal(stop.why.includes(`"${ANSWER_WORDS.no}"`), true, "the answer for a secret file is said word for word");
    }
  }
  // The stop names the list's own entry and never the path asked about.
  const stop = mapStop(OPEN, `deep/${MARK}/.env.local`, "read", AT)!;
  assert.equal(stop.why.includes(MARK), false);
  assert.match(stop.why, /named like "\.env\.\*"/);
  // The hook does not tell capital letters apart.
  for (const path of [".ENV", "Config/.Env.Local", "ID_RSA", "CERT.PEM"]) assert.equal(mapStop(OPEN, path, "read", AT)?.code, "secret_file", path);
});

test("THE LIST WINS over every folder's answer and over the rest; a map without a list closes nothing by name, as every map did before", () => {
  const map = withSecrets([".env", "*.pem"]) as ProjectMap;
  assert.equal(mapStop(map, "web/index.html", "change", AT), null);
  assert.equal(mapStop(map, "web/.env", "read", AT)?.code, "secret_file", "inside a folder that is open to change");
  assert.equal(mapStop(map, "web/tls/site.pem", "change", AT)?.code, "secret_file");
  assert.equal(mapStop(map, "docs/.env", "read", AT)?.code, "secret_file", "where the rest lets a read through");
  assert.equal(mapStop(map, "docs/notes.md", "read", AT), null);
  assert.equal(mapStop(map, "id_rsa", "read", AT), null, "a name that is not on THIS map's list is not closed");
  // The map's own file and the settings keep their own stop.
  assert.equal(mapStop(map, MAP_FILE, "change", AT)?.code, "map_kept");
  const none = newMap({ start: "open", open: [], secrets: false }) as ProjectMap;
  assert.equal(mapProblem(none), null);
  assert.deepEqual(["secrets" in none, "_secrets_how" in none, none.rest, none.folders], [false, false, { ai: "only", may: "change" }, []]);
  for (const [path] of PATHS) assert.equal(mapStop(none, path, "read", AT), null, path);
});

test("THE TWO WALLS AGREE: the rules for Claude Code's settings, read by git's own reader of such patterns, close exactly the paths the hook closes, to read and to change; the one known difference is capital letters, and the limits say so", () => {
  const made = mapDenyRules(OPEN, AT, () => []);
  for (const name of SECRET_NAMES) for (const tool of ["Read", "Edit"] as const) for (const rule of secretDenyRules(tool, name)) assert.equal(made.deny.includes(rule), true, `${tool} ${name}`);
  assert.deepEqual(secretDenyRules("Read", ".env"), ["Read(/**/.env)"]);
  // The names made to be shared are exceptions of the one pattern that would close them.
  assert.deepEqual(secretDenyRules("Read", ".env.*"), ["Read(**/.env.*)", ...EXAMPLE_NAMES.map((n) => `Read(!**/${n})`)]);
  const patternsOf = (tool: "Read" | "Edit") => made.deny.filter((r) => SECRET_NAMES.some((n) => secretDenyRules(tool, n).includes(r))).map((r) => r.slice(tool.length + 1, -1));
  const paths = PATHS.map(([p]) => p);
  for (const [tool, act] of [["Read", "read"], ["Edit", "change"]] as const) {
    const patterns = patternsOf(tool);
    assert.equal(patterns.length, SECRET_NAMES.length + EXAMPLE_NAMES.length, `one ${tool} rule for each name, and one for each exception`);
    const rule = gitReads(patterns, paths);
    for (const [path, closed] of PATHS) {
      assert.equal(rule.has(path), mapStop(OPEN, path, act, AT) !== null, `${tool} and the hook do not agree on ${path}`);
      assert.equal(rule.has(path), closed, path);
    }
  }
  // Capital letters: the hook closes these, and a reader that tells capitals apart does not.
  const capitals = [".ENV", "config/.Env.local", "ID_RSA", "Server.PEM"];
  const rule = gitReads(patternsOf("Read"), capitals);
  for (const path of capitals) assert.deepEqual([mapStop(OPEN, path, "read", AT)?.code, rule.has(path)], ["secret_file", false], path);
  assert.equal(DENY_LIMITS.some((l) => l.includes("whether Claude Code's rule also closes a name written with other capital letters was not tested")), true);
  // A map without a list gets no such rule; a list of the map's own gets its own names and no other.
  assert.deepEqual(mapDenyRules(newMap({ start: "open", open: [], secrets: false }) as ProjectMap, AT, () => []).deny.filter((r) => r.includes("/**/")), []);
  const own = mapDenyRules(withSecrets(["vault.txt"]) as ProjectMap, AT, () => []).deny;
  assert.deepEqual(own.filter((r) => r.includes("/**/")), ["Read(/**/vault.txt)", "Edit(/**/vault.txt)"]);
  // A map that writes .env.example out in full closes it, in both walls: its exception is left out.
  const both = withSecrets([".env.*", ".env.example"]) as ProjectMap, rules = mapDenyRules(both, AT, () => []).deny;
  assert.deepEqual([rules.includes("Read(/**/.env.example)"), rules.includes("Read(!**/.env.example)"), rules.includes("Read(!**/.env.sample)")], [true, false, true]);
  assert.equal(mapStop(both, ".env.example", "read", AT)?.code, "secret_file");
});

test("a search is asked what stands under its folder: a secret file there is found, links are not followed, and a folder with more names than are looked at is \"too many\"", () => {
  const p = project([["src/deep/more/x.ts", "//\n"], ["clean/a/b.ts", "//\n"]]);
  assert.equal(secretUnder(OPEN, p.top, ""), ".env");
  assert.equal(secretUnder(OPEN, p.at("config"), "config"), ".env.*");
  assert.equal(secretUnder(OPEN, p.at("src"), "src"), null);
  assert.equal(secretUnder(OPEN, p.at("clean"), "clean"), null);
  symlinkSync("../config", p.at("clean/to-config"));
  assert.equal(secretUnder(OPEN, p.at("clean"), "clean"), null, "a link counts by its own name and is not followed");
  symlinkSync("../src", p.at("clean/.ssh"));
  assert.equal(secretUnder(OPEN, p.at("clean"), "clean"), ".ssh", "a link whose own name is on the list is one");
  assert.equal(secretUnder(OPEN, p.at("src"), "src", 2), "too many");
  assert.equal(secretUnder(OPEN, p.at("nowhere"), "nowhere"), null);
  assert.equal(secretUnder(newMap({ start: "open", open: [], secrets: false }) as ProjectMap, p.top, ""), null);
});

test("--secrets, THE REAL COMMAND: it writes a map where everything is allowed except the secret files, the config and both walls, nothing for a client, says what it does not do, and ends READY; twice is once; --check says READY; --undo leaves the project as it was, byte for byte", () => {
  const p = project();
  const before = tree(p.top);
  const r = p.setup(["--secrets"]);
  assert.deepEqual([r.status, r.last], [0, "READY"], r.out + r.err);
  const map = p.json(MAP_FILE);
  assert.equal(mapProblem(map), null);
  assert.deepEqual([map.rest, map.folders, map.secrets], [{ ai: "only", may: "change" }, [], [...SECRET_NAMES]]);
  assert.deepEqual(map, OPEN);
  assert.equal(r.out.includes(`\n  ${SECRETS_MODE_LINE}\n`), true);
  assert.match(r.out, new RegExp(`Secret files: ${SECRET_NAMES.length} names, closed wherever they stand in the project`));
  assert.equal(r.out.includes(secretNamesLine(SECRET_NAMES)), true);
  // Nothing for a client: no folder, no message, and the command says so.
  assert.equal(existsSync(p.at(CLIENT_FOLDER)), false);
  assert.match(r.out, /\nFor a client: nothing was written\./);
  assert.doesNotMatch(r.out, /message\.txt|client-answer/);
  // Both walls.
  const settings = p.json(".claude/settings.local.json");
  assert.equal(settings.hooks.PreToolUse.length >= 1 && settings.hooks[PROMPT_EVENT].length >= 1 && settings.env[TRAFFIC_ENV] === "1", true);
  const deny: string[] = settings.permissions.deny;
  for (const name of SECRET_NAMES) for (const tool of ["Read", "Edit"] as const) for (const rule of secretDenyRules(tool, name)) assert.equal(deny.includes(rule), true, rule);
  assert.equal(deny.includes("Read(/**)") || deny.includes("Edit(/**)"), false, "the project itself is not closed");
  // Every limit, word for word, and none of the lines that are about a client.
  for (const line of [...SECRETS_LIMITS, ...SECRETS_SETUP_DOES_NOT]) assert.equal(r.out.includes(`\n  ${line}\n`), true, line);
  assert.doesNotMatch(r.out, /\b(secure|guaranteed?|prevents?|proof that)\b/i);
  assert.equal(r.out.includes(MARK), false, "nothing a secret file holds is printed");
  for (const f of [MAP_FILE, CONFIG_FILE, ".claude/settings.local.json"]) assert.equal(readFileSync(p.at(f), "utf8").includes(MARK), false, f);
  // Twice is once, the check, and the way back.
  const once = tree(p.top);
  assert.equal(p.setup(["--secrets"]).last, "READY");
  assert.deepEqual(tree(p.top), once, "a second run changed a file");
  const check = p.setup(["--check"]);
  assert.deepEqual([check.status, check.last], [0, "READY"], check.out);
  assert.deepEqual(tree(p.top), once, "the check wrote something");
  const undo = p.setup(["--undo"]);
  assert.deepEqual([undo.status, undo.last], [0, "UNDONE"], undo.out + undo.err);
  assert.deepEqual(tree(p.top), before);
});

test("--secrets goes with no option that is about a client or another map: each is refused with exit code 2 and nothing written; --undo after --secrets keeps what a person wrote in the settings", () => {
  for (const args of [["--secrets", "--no-secrets"], ["--secrets", "--open", "src"], ["--secrets", "--start", "closed"], ["--secrets", "--contact", "The owner of the code"], ["--secrets", "--out", "for-client"]]) {
    const p = project();
    const before = tree(p.top);
    const r = p.setup(args);
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.out}${r.err}`);
    assert.match(r.out + r.err, /^NOT READY: --secrets writes one fixed map \(everything allowed, the secret files closed\) and nothing for a client/m);
    assert.deepEqual(tree(p.top), before, args.join(" "));
    assert.equal(existsSync(join(p.home, ".gatecheck")), false, "nothing under the home folder either");
  }
  const p = project([[".claude/settings.local.json", JSON.stringify({ permissions: { deny: ["Read(/private/**)"] }, model: "x" }, null, 2) + "\n"]]);
  const before = tree(p.top);
  assert.equal(p.setup(["--secrets"]).last, "READY");
  const deny: string[] = p.json(".claude/settings.local.json").permissions.deny;
  assert.equal(deny.includes("Read(/private/**)") && deny.includes("Read(/**/.env)"), true);
  assert.equal(p.setup(["--undo"]).last, "UNDONE");
  assert.deepEqual(p.json(".claude/settings.local.json"), { permissions: { deny: ["Read(/private/**)"] }, model: "x" }, "only ours was removed");
  assert.deepEqual(Object.keys(tree(p.top)), Object.keys(before));
});

test("EVERY OTHER START CLOSES THE SECRET FILES TOO, unless --no-secrets is given: the default map holds the list and its rules; --no-secrets writes a map without it and says NOT CLOSED BY NAME; a map that was there is kept, and the command prints the member to add", () => {
  const p = project();
  const r = p.setup(["--open", "src:change"]);
  assert.equal(r.last, "READY", r.out + r.err);
  assert.deepEqual(p.json(MAP_FILE).secrets, [...SECRET_NAMES]);
  assert.equal(p.json(".claude/settings.local.json").permissions.deny.includes("Read(/**/.env)"), true);
  assert.match(r.out, new RegExp(`Secret files: ${SECRET_NAMES.length} names`));

  const no = project();
  const n = no.setup(["--start", "open", "--no-secrets"]);
  assert.equal(n.last, "READY", n.out + n.err);
  assert.equal("secrets" in no.json(MAP_FILE), false);
  assert.equal(no.json(".claude/settings.local.json").permissions.deny.some((x: string) => x.includes("/**/")), false);
  assert.match(n.out, /Secret files: NOT CLOSED BY NAME\. --no-secrets was given, so the map holds no list of them\./);

  // A map from before the list is kept byte for byte; the command says what to add, and adds nothing itself.
  const kept = project([[MAP_FILE, JSON.stringify({ gatecheck_map: 1, folders: [], rest: { ai: "only", may: "change" } }, null, 2) + "\n"]]);
  const was = readFileSync(kept.at(MAP_FILE), "utf8");
  const k = kept.setup(["--secrets"]);
  assert.equal(k.last, "READY", k.out + k.err);
  assert.equal(readFileSync(kept.at(MAP_FILE), "utf8"), was);
  assert.match(k.out, /Secret files: NOT CLOSED BY NAME\. The map that was kept holds no "secrets"\./);
  assert.equal(k.out.includes(`"secrets": ${JSON.stringify(SECRET_NAMES)}`), true);
  assert.equal(kept.json(".claude/settings.local.json").permissions?.deny?.some((x: string) => x.includes("/**/.env")) ?? false, false);
});

test("AFTER --secrets THE REAL HOOK COMMAND, started as the settings start it: a secret file is refused to read, to change, to make, through a link and from a shell, with \"No AI on our code.\"; the rest of the project is let through; Claude Code's own search is let through while its rules for the secret files stand in the settings and refused without one of them; a shell's search is refused where a secret file stands and let through where none does; a listing of names is let through; a prompt is let through; nothing a secret file holds is in an answer or in the log", () => {
  const p = project();
  assert.equal(p.setup(["--secrets"]).last, "READY");
  symlinkSync("../.env", p.at("src/settings-link"));
  const refused: [string, Json][] = [
    ["Read", { file_path: p.at(".env") }],
    ["Read", { file_path: p.at("config/.env.local") }],
    ["Read", { file_path: p.at("deploy/id_rsa") }],
    ["Read", { file_path: p.at("src/settings-link") }],
    ["Edit", { file_path: p.at(".env"), old_string: "API", new_string: "X" }],
    ["Write", { file_path: p.at("new/.env.production"), content: "A=1\n" }],
    ["Write", { file_path: p.at("src/server.key"), content: "x\n" }],
    ["Bash", { command: "cat .env" }],
    ["Bash", { command: "cat config/.env.local" }],
    ["Bash", { command: "head -n 1 deploy/id_rsa" }],
    ["Grep", { pattern: "TOKEN", path: p.at(".env") }],
    ["Bash", { command: "grep -r TOKEN ." }],
    // src/ holds a link to .env under another name: a search that follows links is refused, as under every map.
    ["Bash", { command: "grep -R main src" }],
  ];
  for (const [tool, input] of refused) {
    const r = p.call(tool, input);
    assert.equal(r.decision, "deny", `${tool} ${JSON.stringify(input).slice(0, 80)} was not refused: ${r.all}`);
    assert.equal(r.all.includes(MARK), false);
  }
  const read = p.call("Read", { file_path: p.at(".env") });
  assert.match(read.reason, /the map closes every file named like "\.env" as a secret, wherever it stands, and the answer for a secret file is "No AI on our code\."/);
  // Claude Code's own search: its rules leave the secret files out by themselves, so it is let through while every one of
  // them stands in the settings. Without one of them, or with an exception of a person's own, it is refused.
  const searches: Json[] = [{ pattern: "TOKEN", path: p.top }, { pattern: "TOKEN" }, { pattern: "PASSWORD", path: p.at("config") }];
  const settingsAt = p.at(".claude/settings.local.json"), written = readFileSync(settingsAt, "utf8");
  for (const input of searches) assert.deepEqual([p.call("Grep", input).stdout], [""], JSON.stringify(input));
  const without = (change: (deny: string[]) => string[]) => {
    const s = JSON.parse(written);
    s.permissions.deny = change(s.permissions.deny);
    writeFileSync(settingsAt, JSON.stringify(s));
  };
  for (const change of [(d: string[]) => d.filter((r) => r !== "Read(/**/id_rsa)"), (d: string[]) => d.filter((r) => r !== "Read(**/.env.*)"), (d: string[]) => [...d, "Read(!**/.env)"], () => []]) {
    without(change);
    for (const input of searches) assert.equal(p.call("Grep", input).decision, "deny", JSON.stringify(input));
  }
  assert.match(p.call("Grep", { pattern: "TOKEN", path: p.top }).reason, /this would also read a secret file: one named like "\.env/);
  writeFileSync(settingsAt, written);
  // The rules are read letter by letter: a name in other capital letters is the hook's alone to close.
  writeFileSync(p.at("src/Server.KEY"), "made-up\n");
  assert.equal(p.call("Grep", { pattern: "made", path: p.at("src") }).decision, "deny");
  rmSync(p.at("src/Server.KEY"));
  const through: [string, Json][] = [
    ["Read", { file_path: p.at("src/main.ts") }],
    ["Edit", { file_path: p.at("src/main.ts"), old_string: "main", new_string: "start" }],
    ["Write", { file_path: p.at("src/new.ts"), content: "//\n" }],
    ["Read", { file_path: p.at("deploy/id_rsa.pub") }],
    ["Bash", { command: "cat src/main.ts" }],
    ["Grep", { pattern: "main", path: p.at("src/main.ts") }],
    ["Glob", { pattern: "**/*.ts" }],
    ["Glob", { pattern: "**/*", path: p.top }],
    ["Bash", { command: "grep -r main README.md" }],
  ];
  for (const [tool, input] of through) {
    const r = p.call(tool, input);
    assert.deepEqual([r.status, r.stdout], [0, ""], `${tool} ${JSON.stringify(input).slice(0, 80)} was not let through: ${r.reason}`);
  }
  // The link is no secret by its own name, and a search that does not follow links does not read through it: such a
  // search of src/ is let through (MAP_DOES_NOT_STOP says what a link can still do).
  assert.deepEqual([p.call("Grep", { pattern: "main", path: p.at("src") }).stdout], [""]);
  assert.deepEqual([p.call("Bash", { command: "grep -r main src" }).stdout], [""]);
  const prompt = p.hook({ session_id: "sess-0001", hook_event_name: PROMPT_EVENT, cwd: p.top, prompt: "PROMPTMARK what is in the env file" });
  assert.deepEqual([prompt.status, prompt.stdout], [0, ""], "a prompt is let through: the map opens the project");
  const state = join(p.home, ".gatecheck", "state");
  for (const folder of readdirSync(state)) for (const f of readdirSync(join(state, folder))) assert.equal(/SECRETMARK|PROMPTMARK/.test(readFileSync(join(state, folder, f), "utf8")), false, f);
  // A file of the home folder is outside the project: the list does not reach it, and the limits say so.
  mkdirSync(join(p.home, ".ssh"));
  writeFileSync(join(p.home, ".ssh", "id_rsa"), "made-up\n");
  assert.deepEqual([p.call("Read", { file_path: join(p.home, ".ssh", "id_rsa") }).stdout], [""], "NOT CLOSED: a key in the home folder");
  assert.equal(SECRETS_LIMITS.some((l) => l.includes("A key in your home folder (~/.ssh, ~/.aws, ~/.gnupg) is outside the project and is not closed by it.")), true);

  // Without the list the same read is let through: it is the list that closes it.
  const open = project();
  assert.equal(open.setup(["--start", "open", "--no-secrets"]).last, "READY");
  assert.deepEqual([open.call("Read", { file_path: open.at(".env") }).stdout], [""]);
});

test("--secrets --agent codex, THE REAL COMMAND AND THE REAL HOOK: the same map, ONE wall (the hook in .codex/hooks.json) and nothing for Claude Code or a client; Codex's own last line; started through a shell as hooks.json starts it, with calls in the shape Codex handed over, the hook refuses a secret file to read, to patch and to make, and a search over it, and lets the rest through; --undo leaves the project as it was", () => {
  const p = project();
  const codexHome = join(p.home, ".codex");
  mkdirSync(codexHome, { recursive: true });
  // Codex's own config, as Codex 0.177.4 wrote the entry when it was told to trust a project.
  writeFileSync(join(codexHome, "config.toml"), `model = "gpt-5.5"\n\n[projects."${p.top}"]\ntrust_level = "trusted"\n`);
  const before = tree(p.top);
  const r = p.setup(["--secrets", "--agent", "codex"]);
  assert.deepEqual([r.status, r.last], [0, CODEX_READY_LINE], r.out + r.err);
  assert.deepEqual(p.json(MAP_FILE), OPEN, "the same map as for Claude Code");
  assert.equal(existsSync(p.at(".claude")), false, "nothing for Claude Code");
  assert.equal(existsSync(p.at(CLIENT_FOLDER)), false, "nothing for a client");
  assert.match(r.out, /closed wherever they stand in the project, whatever the folder's answer is, by the hook alone \(for Codex there is no second wall\)/);
  for (const line of [...SECRETS_LIMITS, ...CODEX_ALWAYS]) assert.equal(r.out.includes(`\n  ${line}\n`), true, line);
  for (const line of MESSAGE_LIMITS) assert.equal(r.out.includes(`\n  ${line}\n`), false, `a line about a client: ${line}`);
  const command = p.json(".codex/hooks.json").hooks.PreToolUse[0].hooks[0].command as string;
  const call = (tool: string, input: Json) => {
    const event = { session_id: "00000000-0000-7000-8000-000000000001", turn_id: "00000000-0000-7000-8000-000000000002", transcript_path: null, cwd: p.top, hook_event_name: "PreToolUse", model: "gpt-5.5", permission_mode: "bypassPermissions", tool_name: tool, tool_input: input, tool_use_id: "call_standin_0" };
    const out = spawnSync("/bin/sh", ["-c", command], { input: JSON.stringify(event), encoding: "utf8", env: { ...p.env, NODE_OPTIONS: "--disable-warning=ExperimentalWarning" }, cwd: p.top, timeout: 60_000 });
    const said = out.stdout.trim() ? (JSON.parse(out.stdout) as Json) : null;
    return { status: out.status, stdout: out.stdout.trim(), all: out.stdout + out.stderr, decision: said?.hookSpecificOutput?.permissionDecision ?? null, reason: (said?.hookSpecificOutput?.permissionDecisionReason ?? "") as string };
  };
  const patch = (...lines: string[]) => ({ command: ["*** Begin Patch", ...lines, "*** End Patch"].join("\n") + "\n" });
  for (const [tool, input] of [
    ["Bash", { command: "cat .env" }],
    ["Bash", { command: "cat config/.env.local" }],
    ["Bash", { command: "cat deploy/id_rsa" }],
    ["Bash", { command: "grep -r API_TOKEN ." }],
    ["apply_patch", patch("*** Update File: .env", "@@", "-API_TOKEN", "+CHANGED")],
    ["apply_patch", patch("*** Add File: config/.env.production", "+X=1")],
  ] as [string, Json][]) {
    const r = call(tool, input);
    assert.equal(r.decision, "deny", `${tool} ${JSON.stringify(input).slice(0, 80)} was not refused`);
    assert.equal(r.all.includes(MARK), false);
  }
  assert.match(call("Bash", { command: "cat .env" }).reason, /No AI on our code\./);
  for (const [tool, input] of [["Bash", { command: "cat src/main.ts" }], ["Bash", { command: "cat deploy/id_rsa.pub" }], ["apply_patch", patch("*** Update File: src/main.ts", "@@", "-// main", "+// start")]] as [string, Json][]) {
    const r = call(tool, input);
    assert.deepEqual([r.status, r.stdout], [0, ""], `${tool} ${JSON.stringify(input).slice(0, 80)} was not let through: ${r.reason}`);
  }
  const undo = p.setup(["--undo"]);
  assert.deepEqual([undo.status, undo.last], [0, "UNDONE"], undo.out + undo.err);
  assert.deepEqual(tree(p.top), before);
});

test("THE LIMITS ARE SAID IN FULL: not a sandbox, reads before it runs, whoever edits the settings can remove it, a name not on the list is not closed; the page of limits holds them word for word, and the example's page holds the list and the command's own output", () => {
  const all = SECRETS_LIMITS.join(" ");
  for (const said of ["It is not a sandbox.", "The hook reads what the AI asks to do before it runs.", "Whoever edits the settings can remove it.", "A secret file whose name is not on the list is not closed unless the map names it.", "is outside the project and is not closed by it", "It leaves .env.example, .env.sample, .env.template and .env.dist open"]) assert.equal(all.includes(said), true, said);
  for (const l of [...SECRETS_LIMITS, ...SECRETS_SETUP_DOES_NOT]) assert.doesNotMatch(l, /\b(secure|guaranteed?|prevents?|proof that|safe)\b/i, l);
  const page = readFileSync(join(GATE, "examples", "folder-map", "README.md"), "utf8");
  assert.match(page, /^## Keep the AI out of your secrets$/m);
  const part = page.slice(page.indexOf("## Keep the AI out of your secrets"), page.indexOf("## The two files here"));
  assert.doesNotMatch(part, /\b(secure|guaranteed?|prevents?|proof that|safe)\b/i);
  // The limits, on the page of limits, which the example's page links to.
  const limitsPage = publicPage("docs/what-does-not-work-yet.md");
  const limits = limitsPage.match(/<!-- secrets-limits -->\n([\s\S]*?)<!-- \/secrets-limits -->/);
  assert.deepEqual(limits?.[1].trimEnd().split("\n"), SECRETS_LIMITS.map((l) => `- ${l}`));
  assert.equal(limitsPage.indexOf("## Secret files") < limitsPage.indexOf("<!-- secrets-limits -->"), true, "they stand under the heading for secret files");
  assert.equal(page.includes("](../../../docs/what-does-not-work-yet.md)"), true, "the example's page links to the page of limits");
  // The list: one row for each reason, with every name that has it.
  const rows = part.match(/<!-- secret-names -->\n([\s\S]*?)<!-- \/secret-names -->/);
  const reasons = [...new Set(SECRET_FILES.map((s) => s.why))];
  assert.deepEqual(rows?.[1].trimEnd().split("\n").slice(2), reasons.map((why) => `| ${SECRET_FILES.filter((s) => s.why === why).map((s) => `\`${s.name}\``).join(", ")} | ${why} |`));
  for (const n of NOT_SECRET) assert.equal(part.includes(n.why), true);
  assert.equal(part.includes(`every page was read on ${SECRETS_READ_ON}`), true);
  // What the command printed, as the page shows it.
  const shown = part.match(/<!-- secrets-step -->\n```sh\n([^\n]+)\n```\n\n```text\n([\s\S]*?)```\n<!-- \/secrets-step -->/);
  assert.ok(shown, "the page has no part between the two marks");
  assert.equal(shown![1], "node gatecheck.mjs setup /path/to/the/project --secrets");
  const p = project([["data/customers.csv", "name\n"]]);
  // From the folder above this one and through the front door, as the page writes the command: the one screen.
  const r = spawnSync(process.execPath, [join(GATE, "..", "gatecheck.mjs"), "setup", p.top, "--secrets"], { encoding: "utf8", env: p.env, cwd: join(GATE, ".."), timeout: 120_000 });
  assert.deepEqual([r.status, last(r.stdout)], [0, "READY"], r.stdout + r.stderr);
  const steady = (out: string, top: string) => out.replaceAll(top, "<project>").replace(/project-[0-9a-f]{12}/g, "project-<id>").replace(/(Fingerprint of that key: )[A-Za-z0-9_-]{43}/, "$1<fingerprint>");
  assert.equal(steady(shown![2], shown![2].match(/^Project: (.+)$/m)![1]), steady(r.stdout, p.top), "what the page shows is not what the command prints today");
});
