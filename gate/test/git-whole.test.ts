// A git command that reads the whole repository, at the STRICT level, in a project where the AI may only read and the
// secret files are closed (what `setup --start read` writes). The question is git's to answer, so git answers it: each
// command is asked of the hook's rule AND run for real, in projects that hold their secret file in different ways.
//
// Two directions. A command that is let through must not have printed the secret's text. And the commands a reviewer
// types first (`git status`, `git diff`, `git log --stat`) must be let through beside a `.env` that git ignores, which
// is how nearly every project holds one: until 23 December 2026 they were refused there.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { mapCall, type LoadedMap } from "../src/map-calls.ts";

const MARK = "MARK7Q4Z";
const env = { PATH: process.env.PATH!, HOME: "/nonexistent", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };
const git = (cwd: string, ...a: string[]) => spawnSync("git", ["-c", "protocol.file.allow=always", ...a], { cwd, env, encoding: "utf8" });
const did = (cwd: string, ...a: string[]) => { const r = git(cwd, ...a); assert.equal(r.status, 0, `git ${a.join(" ")}: ${r.stderr}`); };
const put = (cwd: string, path: string, text: string) => { mkdirSync(join(cwd, path, ".."), { recursive: true }); writeFileSync(join(cwd, path), text); };
const SECRET = `KEY=${MARK}\n`;

/** One repository with two commits of an open file, changed once more on the disk; `how` puts the secret file in. */
function repository(how: (at: string, root: string) => void, first?: (at: string) => void): { top: string; root: string } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gate-git-whole-"))), top = join(root, "p");
  mkdirSync(top);
  did(top, "init", "-q");
  put(top, "src/a.ts", "one\n");
  first?.(top);
  did(top, "add", "-A");
  did(top, "commit", "-qm", "one");
  put(top, "src/a.ts", "two\n");
  did(top, "commit", "-qam", "two");
  put(top, "src/a.ts", "three\n");
  how(top, root);
  return { top, root };
}
const tracked = (top: string) => put(top, ".env", SECRET);
const STATES: Record<string, () => { top: string; root: string }> = {
  "ignored by git": () => repository((t) => { put(t, ".gitignore", ".env\n"); put(t, ".env", SECRET); }),
  "beside git, not ignored": () => repository((t) => put(t, "config/.env.local", SECRET)),
  "tracked, unchanged": () => repository(() => {}, tracked),
  "tracked, changed": () => repository((t) => put(t, ".env", `${SECRET}more\n`), tracked),
  "tracked, deleted from the disk": () => repository((t) => rmSync(join(t, ".env")), tracked),
  "taken out of git, still on the disk": () => repository((t) => did(t, "rm", "-q", "--cached", ".env"), tracked),
  "taken out of git and off the disk": () => repository((t) => did(t, "rm", "-q", ".env"), tracked),
  "announced to git, not added": () => repository((t) => { put(t, ".env", SECRET); did(t, "add", "-N", ".env"); }),
  "added, not committed": () => repository((t) => { put(t, ".env", SECRET); did(t, "add", ".env"); }),
  "tracked, changed, in a split index": () => repository((t) => { did(t, "update-index", "--split-index"); put(t, ".env", `${SECRET}more\n`); }, tracked),
  "changed inside a submodule whose diff git prints": () =>
    repository((t, root) => {
      const other = join(root, "other");
      mkdirSync(other);
      did(other, "init", "-q");
      put(other, ".env", "KEY=old\n");
      did(other, "add", "-A");
      did(other, "commit", "-qm", "one");
      did(t, "submodule", "--quiet", "add", other, "sub");
      did(t, "commit", "-qam", "sub");
      did(t, "config", "diff.submodule", "diff");
      put(t, "sub/.env", SECRET);
      put(t, "src/a.ts", "three\n");
    }),
};
/** A LIMIT, told in public (src/map-calls.ts, "An old commit"): neither the disk nor git's list of files names the
 *  secret any more, and only an old commit holds it. The hook starts no git, so it cannot know. */
const ONLY_OLD = "taken out of git and off the disk";
const COMMANDS = [
  "git status", "git status --short", "git status -s --branch", "git status -v", "git status -vv", "git status --porcelain=v2",
  "git diff", "git --no-pager diff", "git diff -U0", "git diff -w", "git diff -R", "git diff --stat", "git diff --name-only", "git diff --cached", "git diff --staged --stat", "git diff HEAD", "git diff HEAD~1", "git diff HEAD~1 HEAD", "git diff --submodule=diff",
  "git show", "git show HEAD", "git show HEAD~1", "git show --stat", "git show --stat HEAD",
  "git log", "git log --oneline", "git log --stat", "git log --name-only", "git log -p", "git log -p -1", "git log -1 -p",
  "git ls-files", "git ls-files -s", "git ls-files --others", "git diff | head -50", "git status | head -5",
];
const value = { gatecheck_map: 1, folders: [], rest: { ai: "only", may: "read" }, secrets: [".env", ".env.*", "*.pem"] };

test("a git command over the whole repository, where the AI may only read: what is let through never printed the secret file, by git's own output", () => {
  const passed: Record<string, string[]> = {};
  const old: string[] = [];
  let leaks = 0;
  for (const [state, make] of Object.entries(STATES)) {
    const { top, root } = make();
    const map: LoadedMap = { top, value, problem: null, fingerprint: null, commands: [], tools: [], level: "strict" };
    passed[state] = [];
    for (const command of COMMANDS) {
      const stop = mapCall("Bash", { command }, { map, cwd: top, home: "/nonexistent", at: new Date("2026-12-23T12:00:00Z") }).stop;
      const out = spawnSync("sh", ["-c", command], { cwd: top, env, encoding: "utf8" }).stdout;
      const prints = out.includes(MARK);
      if (prints) leaks++;
      if (stop === null) {
        if (prints && state === ONLY_OLD) old.push(command);
        else assert.ok(!prints, `${state}: "${command}" was let through and printed the secret`);
        passed[state].push(command);
      } else assert.ok(["secret_file", "not_known"].includes(stop.code), `${state}: "${command}": ${stop.code}`);
    }
    rmSync(root, { recursive: true });
  }
  assert.ok(leaks > 40, `the states are real ones: git printed the secret ${leaks} times in all, each time to a command that is refused`);
  for (const state of ["ignored by git", "beside git, not ignored", "tracked, unchanged"])
    for (const command of ["git status", "git status --short", "git diff", "git diff --stat", "git log --stat", "git log --oneline", "git show --stat HEAD", "git ls-files", "git diff | head -50"])
      assert.ok(passed[state].includes(command), `${state}: "${command}" is a reviewer's first command and must be let through`);
  // The limit, command by command: every one that prints an old commit, and none that prints today's files.
  assert.deepEqual(old, ["git status -v", "git status -vv", "git diff --cached", "git diff HEAD", "git diff HEAD~1", "git show HEAD~1", "git log -p"], ONLY_OLD);
  // An old commit can hold what the disk does not say: with a secret file on the disk these stay refused.
  for (const command of ["git show HEAD", "git diff HEAD~1", "git log -p", "git diff --cached", "git status -v"]) assert.ok(!passed["ignored by git"].includes(command), command);
});
