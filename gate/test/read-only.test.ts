// A shell command that only reads (src/read-only.ts), the rule that lets through nothing else (`notReadOnly`), and
// the ready rules file for a project whose client bans changes by an AI agent (examples/ban-ai-changes/).
//
// WHAT THESE TESTS ARE, AND ARE NOT. The first tests hand command lines to the check and read its answer: no command
// is started. They show what the rule lets through and what it marks. They do not show that a program on the list
// only reads on your machine: the rule reads names, not programs (the last test of the list says what follows from
// that). The tests of the rules file run the real hook command (scripts/agent-hook.ts) on calls built by hand in
// Claude Code's shape (test/fixtures/ban-ai-changes/calls.json). No agent is started here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NOW, read, verifier } from "./support.ts";
import { ADAPTERS } from "../src/agents.ts";
import { hookDecide, strictest, type HookConfig } from "../src/hook.ts";
import { GIT_READS, NOT_READ_ONLY, READ_ONLY_COMMANDS, notReadOnly } from "../src/read-only.ts";
import { NOT_READ_ONLY_LABEL, memoryUsage, replay, replayReport, ruleFinder, type ToolRule } from "../src/replay.ts";
import { shellCommands, shellParts } from "../src/shell.ts";

const D = "$", BT = "`";
const R = NOT_READ_ONLY;
const passes = (line: string) => assert.equal(notReadOnly(line), null, `let through: ${JSON.stringify(line)}`);
const marked = (line: string, why: string) => assert.equal(notReadOnly(line), why, `marked: ${JSON.stringify(line)}`);

/** One use of each program on the list that the rule is meant to let through. A program added to the list without a
 *  line here fails the first test. */
const USES: Record<string, string[]> = {
  ls: ["ls", "ls -la src/fees", `ls "${D}HOME/notes"`, "ls *.md"],
  cat: ["cat README.md", "cat a.txt b.txt", "cat src/*.ts"],
  head: ["head -n 20 README.md", "head -c 100 f"],
  tail: ["tail -n 5 build.log", "tail -20 f"],
  wc: ["wc -l src/fees/late-fee.ts", "wc -c f g"],
  grep: [`grep -rn "rm -rf" docs`, "grep -c TODO src/a.ts", `grep -E "(a|b)+" f`],
  rg: ["rg -n roundHalfUp src", `rg --files -g "*.ts"`, "rg -z -c x logs"],
  find: [`find . -name "*.test.ts" -type f`, "find src -maxdepth 2 -newer package.json -print", String.raw`find . \( -name a -o -name b \) -not -path "./node_modules/*"`],
  pwd: ["pwd", "pwd -P"],
  echo: ["echo hi", `echo "${D}HOME" ${D}USER`, "echo -n a b c"],
  cd: ["cd src", "cd src/fees && ls", "cd .. ; pwd"],
  true: ["true"],
  false: ["false", "false || echo no"],
  stat: ["stat package.json", "stat -c %s f"],
  cut: ["cut -d: -f1 /etc/hostname", "cut -c1-80 f"],
  tr: ["tr a-z A-Z < README.md"],
  diff: ["diff a.txt b.txt", "diff -ru old new"],
  sort: ["sort names.txt", "sort -rn -k2 f", "sort -u -t: -k1,1 f"],
  uniq: ["sort f | uniq -c", "uniq -d < f"],
  git: [
    "git status", "git status --short --branch", "git log", "git log --oneline -20", "git log -p --stat -- src/fees", "git diff", "git diff HEAD~1 --name-only", "git diff --cached -- src",
    "git show HEAD", "git show HEAD:README.md", "git show HEAD@{1}", "git blame -L 10,20 src/fees/late-fee.ts", "git ls-files -o --exclude-standard", "git rev-parse --abbrev-ref HEAD",
    "git -C packages/api --no-pager log -3", "git log --format='%h %s' -5", `git log -- "${D}FILE" *.md`,
  ],
};

test("THE LIST: every program on it has a reason, each passes in the ways it is meant to be used, and a name that is not on it is marked", () => {
  assert.deepEqual(Object.keys(READ_ONLY_COMMANDS).sort(), Object.keys(USES).sort(), "every program on the list has its uses here, and nothing else does");
  assert.deepEqual(Object.keys(READ_ONLY_COMMANDS).sort(), ["cat", "cd", "cut", "diff", "echo", "false", "find", "git", "grep", "head", "ls", "pwd", "rg", "sort", "stat", "tail", "tr", "true", "uniq", "wc"], "the list is short, and a change to it is a change to this line");
  for (const [name, entry] of Object.entries(READ_ONLY_COMMANDS)) {
    assert.ok(entry.why.length > 20 && entry.why.endsWith("."), `${name} is on the list with a reason`);
    for (const line of USES[name]) passes(line);
  }
  assert.deepEqual([...GIT_READS], ["status", "log", "diff", "show", "blame", "ls-files", "rev-parse"]);
  for (const part of GIT_READS) passes(`git ${part}`);
  // The plain uses, one by one.
  for (const line of ["ls", "cat f", "head f", "tail f", "wc f", "grep x f", "rg x", "find . -name x", "git status", "git log", "git diff", "git show", "pwd", "echo a"]) passes(line);
  // A name that only looks like one on the list, and a name every object has, are not on it.
  for (const line of ["lsx", "Ls", "gitk", "git-log", "cat2 f", "toString", "constructor", "__proto__", "hasOwnProperty x", "valueOf"]) marked(line, R.program);
  // Nothing to run is nothing to mark.
  for (const line of ["", "   ", "# only a comment", "\n\n"]) passes(line);
});

test("MARKED, each one by name: a redirect, tee, find -delete, find -exec rm, git commit, git push, sed -i, python -c, bash -c with a write inside, $(...) with a write inside, and a program that is not on the list", () => {
  marked("echo a > f", R.redirect);
  marked("echo a >> f", R.redirect);
  marked("ls | tee listing.txt", R.program);
  marked("find . -name '*.pyc' -delete", R.option);
  marked(String.raw`find . -name '*.tmp' -exec rm {} \;`, R.option);
  marked("git commit -m 'x'", R.git);
  marked("git push origin main", R.git);
  marked("sed -i s/a/b/ notes.txt", R.program);
  marked(`python -c "open('f', 'w').write('x')"`, R.program);
  marked(`bash -c "echo a > f"`, R.program);
  marked(`bash -c "ls"`, R.program); // a shell is not on the list, whatever it is handed
  marked(`echo "${D}(touch f)"`, R.program);
  marked(`ls ${D}(echo a > f)`, R.redirect);
  marked(`cat ${BT}rm x${BT}`, R.program);
  marked("frobnicate --all", R.program);
  for (const line of ["touch x", "mkdir d", "rm x", "cp a b", "mv a b", "chmod +x f", "npm test", "node -e 1", "curl https://x.test", "make", "awk '{print}' f", "date", "xargs grep x", "sudo ls", "env ls", "nohup ls", "timeout 5 ls", "command ls", "exec ls", "eval ls", "source x", ". x"]) marked(line, R.program);
});

test("a pipeline, a list or a block of listed commands passes; one command in it that is not listed marks the whole call", () => {
  for (const line of [
    "cat f | grep x | sort | uniq -c | sort -rn | head -5", "git log --oneline | head -20 | wc -l", "ls src && cat src/a.ts || echo missing", "cd src; ls; pwd", "{ ls; pwd; }", "(cd src && ls)",
    "if grep -q TODO src/a.ts; then echo yes; else echo no; fi", "! grep -q x f", "while false; do ls; done", "ls 2>/dev/null", "ls > /dev/null 2>&1", "grep x f &> /dev/null", "ls >&2", "cat <<< hello", "ls &",
    `echo "${D}(git log -1 --format=%h) ${D}(git rev-parse --abbrev-ref HEAD)"`, "diff <(git show HEAD:a.txt) a.txt",
  ]) passes(line);
  marked("cat f | grep x | tee out | wc -l", R.program);
  marked("ls && touch f", R.program);
  marked("ls; rm -rf build", R.program);
  marked("ls || mkdir d", R.program);
  marked("ls\ntouch f", R.program);
  marked("ls & touch f", R.program);
  marked("if ls; then touch f; fi", R.program);
  marked("{ ls; touch f; }", R.program);
  marked("(ls; touch f)", R.program);
  marked("git log | sh", R.program);
  marked("diff <(ls) <(touch f)", R.program);
  marked(`echo ${D}(echo ${D}(echo ${D}(touch f)))`, R.program);
  marked("git log; git push", R.git);
});

test("every way to send output to a file is marked; only /dev/null, written out, is not a file", () => {
  for (const line of [
    "ls > f", "ls >> f", "ls >| f", "ls 2> f", "ls &> f", "ls &>> f", "ls >& f", "ls >&f", "ls <> f", "ls 1<> f", "> f", ">> f", "ls>f", "ls 9> f", "{ ls; } > f", "(ls) > f", "if ls; then ls; fi > f", "while false; do ls; done > f",
    "ls > /dev/null > f", "ls > /dev/null/../f", "ls > /dev/stderr", `ls > "${D}F"`, `ls > ${D}(echo f)`, "ls >! f", "ls >>| f", "cat <<< x > f", "true > f", "cd . > f", "ls 2>&1 > f",
  ]) marked(line, R.redirect);
  // What the reader gives the rule for these, where it used to give nothing.
  assert.deepEqual(shellParts("> f").commands, [{ words: [], open: [], glob: [], out: ["f"], in: [], arrays: [], group: false, given: [], sep: "" }], "a redirect with no command in front of it empties the file");
  assert.deepEqual(shellParts("ls >& f").commands, [{ words: ["ls"], open: [false], glob: [false], out: ["f"], in: [], arrays: [], group: false, given: [], sep: "" }], "`>& f` sends both streams to the file, with or without a space");
  assert.deepEqual(shellParts("ls >&2 2>&1 <&3 >&-").commands, [{ words: ["ls"], open: [false], glob: [false], out: [], in: [], arrays: [], group: false, given: [], sep: "" }], "a descriptor is not a file");
  assert.deepEqual(shellParts("ls <> f").commands, [{ words: ["ls"], open: [false], glob: [false], out: ["f"], in: [], arrays: [], group: false, given: [], sep: "" }], "`<> f` opens the file for writing too");
  assert.deepEqual(shellParts("wc -l < in.txt").commands, [{ words: ["wc", "-l"], open: [false, false], glob: [false, false], out: [], in: ["in.txt"], arrays: [], group: false, given: [], sep: "" }], "a file that is read is not one that is written");
});

test("IN DOUBT, MARKED: a variable set in the command, a here-document, arithmetic, a loop over words, a function, a path, a name that is not written out, a line continued with a backslash", () => {
  for (const line of ["FOO=1 ls", "x=1", "PATH=/tmp/bin ls", "GIT_EXTERNAL_DIFF=./x git diff", "RIPGREP_CONFIG_PATH=./rc rg x", `x=${D}(ls)`, "a[1]=x", "if true; then x=1; fi"]) marked(line, R.assignment);
  for (const line of ["cat <<EOF\nhi\nEOF", `cat <<EOF\n${D}(touch f)\nEOF`, "cat <<'EOF'\nhi\nEOF", "<<EOF\nx\nEOF", "cat <<-EOF\n\tx\n\tEOF"]) marked(line, R.hereDocument);
  for (const line of [
    `echo ${D}((1+1))`, "((x))", `echo ${D}[1+1]`, `echo ${D}{x:-y}`, `echo "${D}{x:-${D}(touch f)}"`, `echo ${D}{#x}`, `echo ${D}x[1]`, "for f in a b; do cat f; done", "for ls in 'a[$(touch f)]'; do ((ls)); done",
    "function ls { touch f; }; ls", "case x in x) ls;; esac", "select x in a; do ls; done", "time ls", "coproc ls", "echo a \\\nb", "ls #x\\\ntouch f", "fi ls", "done ls",
  ]) marked(line, R.construct);
  for (const line of ["./ls", "/bin/ls", "bin/git status", `${D}CMD x`, `${D}(echo ls)`, `${BT}echo ls${BT} -la`, "l* x", `${D}'ls'`, "{ls,-la}"]) marked(line, R.name);
  marked("ls() { touch f; }; ls", R.program);
  marked(`echo ${D}(( ${D}(touch f) ))`, R.construct);
  // The reader now gives the commands inside these two, where it used to keep them as text.
  assert.deepEqual(shellCommands(`echo ${D}(( ${D}(rm -rf build) + 1 ))`).slice(1), ["rm -rf build"]);
  assert.deepEqual(shellCommands(`echo ${D}{x:-${D}(rm -rf build)}`).slice(1), ["rm -rf build"]);
  assert.deepEqual(shellCommands(`echo ${D}((1+2)) ${D}{x:-y}`), [`echo $((1+2)) ${D}{x:-y}`], "and a number or a default with no command in it is one word, as before");
  // A value that is not text cannot be read.
  for (const v of [undefined, null, 7, ["ls"], { command: "ls" }]) assert.equal(notReadOnly(v), R.notText);
  passes("echo " + `${D}(echo `.repeat(8) + "x" + ")".repeat(8));
  marked("echo " + `${D}(echo `.repeat(9) + "x" + ")".repeat(9), R.depth);
});

test("an option that writes a file or starts a program is marked, also cut short, quoted, or after other words: git, sort, uniq, find, rg", () => {
  for (const line of [
    "git log --output=f", "git log --output f", "git diff --outp=f", "git show --o=f", "git log -1 --format=%H --output=f", "git --no-pager show --output=f", "git log '--output=f'", `git log "--output=f"`, "git log --outp''ut=f",
    String.raw`git log --output\=f`, "git diff --ext-diff", "git log -p --ext-d", "find . -fprint f", "find . -fprintf f %p", "find . -fprint0 f", "find . -fls f", "find . -name x -execdir rm {} +", "find . -name x -ok rm {} ;",
    "find . -name x -okdir rm {} ;", String.raw`find . -name x \-delete`, `find . -name x "-delete"`, "find . -name x -del''ete", "sort -o f f", "sort f -of", "sort -uo f f", "sort --output=f f", "sort --out f f", "sort --compress-program=x f",
    "sort -T . f", "sort --temporary-directory=. f", "rg --pre cat x", "rg --pre=cat x", "rg x --pre cat", "rg --hostname-bin=./x x",
  ]) marked(line, R.option);
  for (const line of ["uniq in out", "uniq -c in out", "uniq f", "uniq -- in out", "uniq - out"]) marked(line, R.uniq);
  for (const line of ["git", "git stash", "git branch -D x", "git checkout .", "git add -A", "git reset --hard", "git config user.name x", "git -c core.pager=x log", "git -c alias.status=!x status", "git --exec-path=. status", "git --git-dir=x log", "git -p log", "git status; git stash list"]) marked(line, R.git);
  // A word the shell fills in may hold such an option, so a program whose options matter is given none.
  for (const line of [
    `git log ${D}X`, `git log "${D}X"`, "git diff *.md", "git log {--output=f,-1}", "git log -1 -{-output=f,1}", `git log ${D}'--output=f'`, `git -C ${D}DIR log`, `git ${D}SUB`, `find ${D}DIR -name x`, "find . -name *.ts",
    `find . ${D}'-\\x64elete'`, "find . {-delete,-print}", `sort ${D}OPTS f`, "sort {-o,f,g}", `rg ${D}PATTERN src`, "rg x *.md", `uniq ${D}X`, `find . -name ${D}(echo x)`,
  ]) marked(line, R.open);
  // After `--` git takes every word as a path, so there the shell may fill in what it likes.
  passes(`git log -- ${D}FILE *.md {a,b}`);
  passes("git log -- --output=f");
  // A program with no option that writes is given any word.
  for (const line of [`cat ${D}FILE`, "cat *", `grep "${D}PATTERN" src/*.ts`, `ls ${D}'a b'`, `echo {a,b}{1..3}`, `head -n ${D}N f`]) passes(line);
});

test("every reason is one of a fixed set of sentences, and none of them holds a word of the command", () => {
  const reasons = new Set<string>(Object.values(R));
  const lines = ["touch SECRET-PATH", "echo SECRET-TEXT > SECRET-PATH", "git commit -m SECRET-TEXT", "SECRET=1 ls", "cat <<EOF\nSECRET-TEXT\nEOF", `git log ${D}SECRET`, "sort -o SECRET-PATH f", "uniq SECRET-PATH", `echo ${D}{SECRET:-x}`, "./SECRET-PATH"];
  for (const line of lines) {
    const why = notReadOnly(line)!;
    assert.ok(reasons.has(why), `${line}: ${why}`);
    assert.equal(/SECRET/.test(why), false);
  }
  assert.equal(new Set(lines.map((l) => notReadOnly(l))).size >= 8, true, "the lines above are marked for at least eight different reasons");
});

test("WHAT IT DOES NOT SEE, said as tests: what is read, what a listed name really is on this machine, and what git's own configuration starts", () => {
  // Reading is not limited. A key or a token the developer can read, the agent can read through a listed program.
  passes("cat .env");
  passes("cat ~/.ssh/id_ed25519");
  passes("grep -r API_KEY ~");
  // The rule reads names. `ls` is let through whatever program, alias or function answers to `ls` in the
  // developer's shell, and `git diff` whatever external diff, text conversion or file-system monitor the
  // repository's configuration tells git to start. Nothing here looks at either.
  passes("ls");
  passes("git diff");
  passes("git status");
  // A file whose name is an option, picked up where the shell may expand a pattern for a program with no option
  // that writes, or after `--`.
  passes("cat *");
  passes("git log -- *");
  // A variable that was set before the command: the rule marks one set in the command, and cannot see this one.
  passes("rg x src"); // with RIPGREP_CONFIG_PATH already naming a file that holds --pre, rg starts that program
});

/** The lines the tests above expect to pass that are also started for real below: the uses of each program, and
 *  the pipelines, lists and blocks. */
const LET_THROUGH = [
  ...Object.values(USES).flat(),
  "cat f | grep x | sort | uniq -c | sort -rn | head -5", "git log --oneline | head -20 | wc -l", "ls src && cat src/a.ts || echo missing", "cd src; ls; pwd", "{ ls; pwd; }", "(cd src && ls)",
  "if grep -q TODO src/a.ts; then echo yes; else echo no; fi", "! grep -q x f", "while false; do ls; done", "ls 2>/dev/null", "ls > /dev/null 2>&1", "grep x f &> /dev/null", "ls >&2", "cat <<< hello",
  `echo "${D}(git log -1 --format=%h) ${D}(git rev-parse --abbrev-ref HEAD)"`, "diff <(git show HEAD:a.txt) a.txt", `git log -- ${D}FILE *.md {a,b}`, "git log -- --output=f", "cat *", `echo {a,b}{1..3}`,
];

test("STARTED FOR REAL: every line the tests expect to pass is run in bash, and in zsh where there is one, in a throwaway folder, and no file in it is made, changed or removed; a line the rule marks does change it", (t) => {
  // What this shows: on this machine, with these programs, the lines the rule lets through wrote nothing into the
  // folder they ran in. What it does not show: another machine's `ls`, an alias, or a git configuration that
  // starts a program. `.git/index` is left out of the comparison: `git status` may rewrite git's own stat data
  // in it, which the README says.
  const env = (home: string) => ({ PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: home, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", LC_ALL: "C" });
  const tree = (dir: string): string => {
    const out: string[] = [];
    const walk = (d: string, rel: string) => {
      for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        const p = join(d, e.name), r = `${rel}/${e.name}`;
        if (r === "/work/.git/index") continue;
        if (e.isDirectory()) (out.push(`${r}/`), walk(p, r));
        else out.push(`${r} ${e.isFile() ? `${createHash("sha256").update(readFileSync(p)).digest("hex")} ${(statSync(p).mode & 0o777).toString(8)}` : "not a regular file"}`);
      }
    };
    walk(dir, "");
    return out.join("\n");
  };
  assert.ok(LET_THROUGH.length >= 80);
  for (const line of LET_THROUGH) passes(line);
  const ran: string[] = [];
  for (const shell of ["bash", "zsh"]) {
    if (spawnSync(shell, ["-c", "true"]).status !== 0) continue; // this shell is not on the machine
    const root = mkdtempSync(join(tmpdir(), "gate-read-only-")), work = join(root, "work"), home = join(root, "home");
    for (const d of [work, home, join(work, "src", "fees"), join(work, "old"), join(work, "new"), join(home, "notes")]) mkdirSync(d, { recursive: true });
    for (const [f, text] of [["README.md", "# notes\nTODO x\n"], ["f", "b x\na\nb x\n"], ["a.txt", "one\n"], ["b.txt", "two\n"], ["names.txt", "b\na\n"], ["build.log", "ok\n"], ["package.json", "{}\n"], ["src/a.ts", "// TODO\n"], ["src/fees/late-fee.ts", "export const roundHalfUp = 1;\n"]]) writeFileSync(join(work, f), text);
    // A repository with two commits, when git is on the machine; without it the git lines fail and write nothing.
    spawnSync("git", ["init", "-q", "."], { cwd: work, env: env(home) });
    for (const m of ["one", "two"]) spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@gate.test", "commit", "-q", "--allow-empty", "-m", m], { cwd: work, env: env(home) });
    spawnSync("git", ["add", "a.txt"], { cwd: work, env: env(home) });
    const before = tree(root);
    for (const line of LET_THROUGH) {
      const r = spawnSync(shell, ["-c", line], { cwd: work, env: { ...env(home), FILE: "a.txt", N: "1", PATTERN: "TODO" }, input: "", timeout: 20_000 });
      assert.equal(r.error, undefined, `${shell}: ${line}`);
      assert.equal(tree(root), before, `${shell} -c ${JSON.stringify(line)} CHANGED THE FOLDER IT RAN IN`);
    }
    // The comparison does see a change: two lines the rule marks, run the same way.
    for (const line of ["touch made-by-a-marked-line", "echo a > f"]) {
      assert.notEqual(notReadOnly(line), null);
      spawnSync(shell, ["-c", line], { cwd: work, env: env(home) });
      assert.notEqual(tree(root), before, `${shell}: ${line} is seen to change the folder`);
    }
    ran.push(shell);
  }
  assert.ok(ran.includes("bash"), "bash is on the machine (this repository's own scripts need it)");
  t.diagnostic(`${LET_THROUGH.length} lines were started in: ${ran.join(", ")}`);
});

// ── the rule in a config ──────────────────────────────────────────────────────────────────────────────────────────

const rules = JSON.parse(readFileSync(new URL("../examples/ban-ai-changes/hook-config.json", import.meta.url), "utf8")) as HookConfig & { _about: string };
const at = new Date(NOW * 1000);
const decide = (tool: string, args: Record<string, unknown>, passport: unknown = read("bundle-a2.json"), config: HookConfig = rules) =>
  hookDecide(config, { tool, args, at, passport, verifier, usage: memoryUsage(), callerLabel: "coding agent (main session)" });

test("`notReadOnly: true` in a rule: it marks every call but one that only reads, says why in words that hold nothing of the command, and a mistyped one is an error, never a rule that marks nothing", () => {
  const rule: ToolRule = { tool: "Bash", kind: "destructive", target: { field: "command" }, when: { field: "command", notReadOnly: true } };
  const f = ruleFinder([rule]);
  assert.equal(f.find("Bash", { command: "ls -la" }), undefined);
  assert.equal(f.find("Bash", { command: "git log --oneline | head" }), undefined);
  assert.equal(f.find("Bash", { command: "touch x" }), rule);
  assert.equal(f.find("Bash", { command: "echo a > f" }), rule);
  // No command, or one that is not text: it cannot be known to only read, so it is marked.
  assert.equal(f.find("Bash", {}), rule);
  assert.equal(f.find("Bash", { command: ["ls"] }), rule);
  assert.equal(f.find("Bash", undefined), rule);
  assert.equal(f.find("Read", { command: "touch x" }), undefined, "a tool the rule does not name is not marked by it");
  // The first rule whose condition holds decides, as for every other rule.
  const two = ruleFinder([{ tool: "Bash", kind: "destructive", label: "pushes", decision: "review", target: { field: "command" }, when: { field: "command", shell: true, matches: "^git\\s+push\\b" } }, rule]);
  assert.equal(two.find("Bash", { command: "git push" })?.label, "pushes");
  assert.equal(two.find("Bash", { command: "git stash" }), rule);
  assert.equal(two.find("Bash", { command: "git status" }), undefined);
  // The reason. A rule with no label of its own is still named in the sentence; the sentence says why, and ends
  // with the policy's word.
  const r = decide("Bash", { command: "touch x" }, read("bundle-a2.json"), { policy: { ...rules.policy, destructive: "review" }, tools: [rule] });
  assert.equal(r.outcome, "ask");
  assert.equal(r.reason, `Gatecheck (Bash): To a person: This call ${NOT_READ_ONLY_LABEL} ("touch x"), because ${R.program}; your policy asks a person to confirm.`);
  assert.equal(r.decision!.action!.because, R.program);
  // A config that is wrong is an error when the rules are read, before any call is decided.
  const bad = (when: object, kind = "destructive") => () => ruleFinder([{ tool: "Bash", kind, when } as ToolRule]);
  assert.throws(bad({ field: "command", notReadOnly: false }), /"when\.notReadOnly" that is not true/);
  assert.throws(bad({ field: "command", notReadOnly: "true" }), /"when\.notReadOnly" that is not true/);
  assert.throws(bad({ notReadOnly: true }), /"when" without "field"/);
  assert.throws(bad({ field: "command", notReadOnly: true, matches: "^rm" }), /beside "matches", "shell" or "ignoreQuoted"/);
  assert.throws(bad({ field: "command", notReadOnly: true, shell: true }), /beside "matches", "shell" or "ignoreQuoted"/);
  assert.throws(bad({ field: "command", notReadOnly: true }, "payment"), /is not of kind "destructive"/);
  assert.throws(bad({ field: "command" }), /"when" without "field" and "matches"/, "a rule with neither is still an error, as before");
});

// ── the rules file, through the real hook command ───────────────────────────────────────────────────────────────

type Json = Record<string, any>;
interface Calls {
  _about: string;
  base: Json;
  passes: { what: string; tool_name: string; tool_input: Json; tool_use_id: string }[];
  refused: { what: string; tool_name: string; tool_input: Json; tool_use_id: string; kind: string; because?: string; holds: string[] }[];
}
const calls: Calls = JSON.parse(readFileSync(new URL("./fixtures/ban-ai-changes/calls.json", import.meta.url), "utf8"));
const script = fileURLToPath(new URL("../scripts/agent-hook.ts", import.meta.url));
const spec = (f: string) => fileURLToPath(new URL(`../specimens/${f}`, import.meta.url));
const inputOf = (c: { tool_name: string; tool_input: Json; tool_use_id: string }) => ({ ...calls.base, tool_name: c.tool_name, tool_input: c.tool_input, tool_use_id: c.tool_use_id });
/** A folder with the rules file as the hook's config: its `policy` and `tools` as they are in the file, and what a
 *  dry run with the test passports adds (README). */
function folder(extra: object = {}, passport = "bundle-a2.json") {
  const dir = mkdtempSync(join(tmpdir(), "gate-ban-")), cfgAt = join(dir, "hook-config.json"), state = join(dir, "state");
  writeFileSync(cfgAt, JSON.stringify({ policy: rules.policy, tools: rules.tools, directory: spec("directory.json"), roots: spec("roots.json"), passport: { file: spec(passport) }, requirePassport: true, testClockSeconds: NOW, state, ...extra }));
  const lines = (f: string): Json[] => {
    try {
      return readFileSync(join(state, f), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    } catch {
      return [];
    }
  };
  const hook = (input: unknown, config = cfgAt) => spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", script, config], { input: JSON.stringify(input), encoding: "utf8" });
  return { dir, state, cfgAt, lines, hook };
}

test("THE RULES FILE, through the real hook command: `ls` and `git log` and the reading tools pass with no opinion; `touch x`, `echo a > f`, a commit, an Edit, a Write, a MultiEdit and a NotebookEdit are refused, each with its reason, and every call is in the log", () => {
  assert.match(rules._about, /when in doubt, refuse/);
  assert.equal(rules.policy.destructive, "refuse");
  assert.deepEqual(rules.tools.map((t) => t.tool), ["Edit", "Write", "MultiEdit", "NotebookEdit", "Bash", "Monitor", "PowerShell", "Tmux"]);
  assert.deepEqual(calls.passes.slice(0, 2).map((c) => c.tool_input.command), ["ls", "git log"]);
  assert.deepEqual(calls.refused.slice(0, 2).map((c) => c.tool_input.command), ["touch x", "echo a > f"]);
  const f = folder();
  for (const c of calls.passes) {
    const r = f.hook(inputOf(c));
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, "", ""], `${c.what}: no opinion, so Claude Code's own permission rules decide`);
  }
  assert.equal(f.lines("decisions.jsonl").length, 0, "a call that is let through has no decision line");
  for (const c of calls.refused) {
    const r = f.hook(inputOf(c));
    assert.equal(r.status, 0, `${c.what}: ${r.stderr}`);
    const out = JSON.parse(r.stdout).hookSpecificOutput;
    assert.equal(out.permissionDecision, "deny", c.what);
    const target = c.tool_input.command ?? c.tool_input.file_path ?? c.tool_input.notebook_path;
    assert.ok(out.permissionDecisionReason.startsWith(`[TEST CLOCK: not a real decision] Gatecheck (${c.kind}): Refused: This call `), `${c.what}: ${out.permissionDecisionReason}`);
    assert.ok(out.permissionDecisionReason.includes(`("${target}")`), `${c.what}: the reason shown to the agent names what was refused`);
    assert.ok(out.permissionDecisionReason.endsWith(`${c.because ? `, because ${c.because}` : ""}; your policy refuses it.`), `${c.what}: ${out.permissionDecisionReason}`);
  }
  // The two logs: every call has a line, in order, with the id Claude Code gave it; every refusal has a decision.
  const all = [...calls.passes, ...calls.refused];
  const logged = f.lines("calls.jsonl"), decided = f.lines("decisions.jsonl");
  assert.deepEqual(logged.map((l) => [l.request.params.name, l.call_id]), all.map((c) => [c.tool_name, c.tool_use_id]));
  assert.deepEqual(decided.map((d) => [d.tool, d.decision, d.action.because]), calls.refused.map((c) => [c.kind, "refuse", c.because]));
  for (const l of [...logged, ...decided]) assert.ok(typeof l.sig === "string" && l.test_clock === true && l.coding_agent === "claude-code", "each line is signed, marked as a dry run, and names its agent");
  // The file as it is, with nothing added: it is a hook config by itself. No passport is asked for and nothing is
  // logged (it names no state folder); the same calls pass and are refused.
  const asIs = fileURLToPath(new URL("../examples/ban-ai-changes/hook-config.json", import.meta.url));
  assert.deepEqual([f.hook(inputOf(calls.passes[0]), asIs).stdout, f.hook(inputOf(calls.passes[1]), asIs).stdout], ["", ""]);
  for (const c of calls.refused.slice(0, 2)) assert.equal(JSON.parse(f.hook(inputOf(c), asIs).stdout).hookSpecificOutput.permissionDecision, "deny", c.what);
});

test("the rules file and the off switch: a switched-off agent is refused `ls` too; and with `logArguments: false` no file the hook writes holds a word of a refused command, while the reason for it is still there", () => {
  const off = folder({}, "bundle-revoked.json");
  const r = off.hook(inputOf(calls.passes[0]));
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "deny");
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason, /was switched off by its owner\. Every call is refused/);

  const bare = folder({ logArguments: false });
  for (const c of [...calls.passes, ...calls.refused]) assert.equal(bare.hook(inputOf(c)).status, 0, c.what);
  const texts = [...new Set([...calls.passes, ...calls.refused].flatMap((c) => [...Object.values(c.tool_input).filter((v): v is string => typeof v === "string"), ...("holds" in c ? (c.holds as string[]) : [])]))].filter((t) => t.length >= 4);
  assert.ok(texts.length >= 20 && texts.includes("touch x") && texts.includes("echo a > f"));
  for (const name of readdirSync(bare.state)) {
    const text = readFileSync(join(bare.state, name), "utf8");
    for (const t of texts) assert.equal(text.includes(t), false, `${name} holds "${t}"`);
  }
  const decided = bare.lines("decisions.jsonl");
  assert.equal(decided.length, calls.refused.length);
  assert.deepEqual(decided.map((d) => [d.tool, d.decision, d.arguments_kept, d.action.because]), calls.refused.map((c) => [c.kind, "refuse", false, c.because]));
  assert.equal(decided[0].summary, `Refused: This call runs a shell command that is not known to only read ([not kept]), because ${R.program}; your policy refuses it.`);
});

test("the rules file in a replay: a call log made with it is decided the same way afterwards; a line kept without its command is marked, because it cannot be known to only read, and the report says so", () => {
  const f = folder();
  for (const c of [...calls.passes, ...calls.refused]) f.hook(inputOf(c));
  const log = readFileSync(join(f.state, "calls.jsonl"), "utf8");
  const result = replay({ policy: rules.policy, tools: rules.tools }, log, { verifier });
  assert.deepEqual(result.decided.map((d) => [d.tool, d.decision.decision]), calls.refused.map((c) => [c.kind, "refuse"]));
  assert.equal(Object.values(result.passedThrough).reduce((n, v) => n + v, 0), calls.passes.length);

  const bare = folder({ logArguments: false });
  for (const c of calls.passes.slice(0, 2)) bare.hook(inputOf(c)); // `ls` and `git log`, which the hook let through
  const less = replay({ policy: rules.policy, tools: rules.tools }, readFileSync(join(bare.state, "calls.jsonl"), "utf8"), { verifier });
  assert.deepEqual(less.decided.map((d) => [d.tool, d.decision.decision, d.action?.because]), [1, 2].map(() => ["Bash (runs a shell command that is not known to only read)", "refuse", R.notText]));
  assert.deepEqual(less.argumentsNotKept, { calls: 2, ofToolsYouMarked: 2 });
  assert.match(replayReport(less), /The one exception is a rule that lets through only what reads \(`notReadOnly`\): a call without its command cannot be known to only read, so the replay marked it\./);
});

test("the same rules file behind the Codex, Cursor and Gemini CLI adapters (never run against the real tools): a shell command that only reads passes, and a shell command that writes, an edit, a patch and a delete are refused", () => {
  // The adapters hand the rules the names the rules file is written with: `Bash` for a shell command, `Write` and
  // `Edit` for a file, and `rm` for a file deleted by a tool of the agent's own. The shapes are each tool's page
  // as it read on 12 December 2026 (test/fixtures/agents/); no call of any of the three was ever seen.
  const outcome = (agent: "codex" | "cursor" | "gemini", input: Record<string, unknown>) => strictest(ADAPTERS[agent].read(input).calls.map((c) => decide(c.tool, c.args))).outcome;
  const codex = (tool_name: string, tool_input: object) => outcome("codex", { hook_event_name: "PreToolUse", cwd: "/w/app", session_id: "s", tool_name, tool_input });
  const cursor = (tool_name: string, tool_input: object) => outcome("cursor", { hook_event_name: "preToolUse", cwd: "/w/app", conversation_id: "c", tool_name, tool_input });
  const gemini = (tool_name: string, tool_input: object) => outcome("gemini", { hook_event_name: "BeforeTool", cwd: "/w/app", session_id: "s", tool_name, tool_input });
  assert.deepEqual([codex("Bash", { command: "git status --short" }), cursor("Shell", { command: "git status --short" }), gemini("run_shell_command", { command: "git status --short" })], ["pass", "pass", "pass"]);
  assert.deepEqual([codex("Bash", { command: "touch x" }), cursor("Shell", { command: "touch x" }), gemini("run_shell_command", { command: "touch x" })], ["deny", "deny", "deny"]);
  assert.equal(outcome("cursor", { hook_event_name: "beforeShellExecution", cwd: "/w/app", command: "echo a > f" }), "deny");
  assert.equal(codex("apply_patch", { command: "*** Begin Patch\n*** Update File: src/a.ts\n@@\n-a\n+b\n*** End Patch" }), "deny");
  assert.equal(codex("apply_patch", { command: "*** Begin Patch\n*** Delete File: src/a.ts\n*** End Patch" }), "deny", "a file deleted by a patch is read as rm, which is not on the list");
  assert.deepEqual([cursor("Write", { file_path: "src/a.ts" }), cursor("Edit", { file_path: "src/a.ts" }), cursor("Delete", { file_path: "src/a.ts" })], ["deny", "deny", "deny"]);
  assert.deepEqual([gemini("write_file", { file_path: "src/a.ts" }), gemini("replace", { file_path: "src/a.ts" })], ["deny", "deny"]);
  assert.deepEqual([codex("update_plan", { plan: [] }), cursor("Read", {}), gemini("read_file", { file_path: "src/a.ts" })], ["pass", "pass", "pass"], "a tool the file does not name is let through");
});
