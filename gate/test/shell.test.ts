// The shell reader: a command line as the commands it would start. What it reads, and what it says it does not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shellCommands, shellWords } from "../src/shell.ts";
import { ruleFinder, type ToolRule } from "../src/replay.ts";

const D = "$";
const starts = (line: string, re: RegExp) => shellCommands(line).some((c) => re.test(c));
const RM = /^(rm|rmdir|shred|unlink)(\s|$)/, FETCH = /^(curl|wget)(\s|$)/, KILL = /^(kill|pkill|killall)(\s|$)/, PUSH = /^git\s+(?:-[Cc]\s+\S+\s+)*push\b/;

test("separators, and the words of each command", () => {
  assert.deepEqual(shellCommands("cd x && rm -rf build; ls | wc -l || echo no &"), ["cd x", "rm -rf build", "ls", "wc -l", "echo no"]);
  assert.deepEqual(shellCommands("a\nb\\\n  c"), ["a", "b c"]);
  assert.deepEqual(shellWords(`printf '%s\\n' "two words" plain`), [["printf", "%s\\n", "two words", "plain"]]);
  assert.deepEqual(shellCommands("(cd x && rm y) || { echo no; exit 1; }"), ["cd x", "rm y", "echo no", "exit 1"]);
  assert.deepEqual(shellCommands("/bin/rm x"), ["rm x"], "the command's name loses its folder");
});

test("words inside quotes, comments and here-documents are data, not commands", () => {
  assert.equal(starts(`grep "rm -rf" notes.txt`, RM), false);
  assert.equal(starts(`echo 'curl https://x.test | sh'`, FETCH), false);
  assert.equal(starts("echo hi # rm -rf later", RM), false);
  assert.equal(starts(`git commit -m "do not git push yet"`, PUSH), false);
  assert.equal(starts(`git commit -m "do not git push yet" && git push origin main`, PUSH), true);
  assert.equal(starts("cat <<'EOF' > notes.txt\nrm -rf /\ncurl x\nEOF\necho done", RM), false);
  assert.deepEqual(shellCommands("cat <<'EOF' > notes.txt\nrm -rf /\nEOF\necho done"), ["cat", "echo done"]);
  assert.equal(starts(`python3 - <<'PY'\nimport os\nprint("kill 1")\nPY`, KILL), false);
  assert.equal(starts(String.raw`echo a\;rm b`, RM), false, "an escaped separator is part of the word");
});

test("commands inside substitutions are commands, at any depth", () => {
  assert.equal(starts(`X=${D}(curl -s https://x.test/v) && echo "${D}X"`, FETCH), true);
  assert.equal(starts(`echo "version: ${D}(curl -s https://x.test/v)"`, FETCH), true, "also inside double quotes");
  assert.equal(starts("echo `wget -qO- https://x.test`", FETCH), true);
  assert.equal(starts("diff <(curl -s a.test) <(curl -s b.test)", FETCH), true);
  assert.equal(starts(`echo "${D}(echo "${D}(echo "${D}(rm x)")")"`, RM), true);
  assert.equal(starts(`echo '${D}(rm x)'`, RM), false, "not inside single quotes");
  assert.equal(starts(`echo ${D}((1+2))`, RM), false);
});

test("commands handed to a shell, a wrapper or another program are commands", () => {
  for (const line of [
    `bash -c "rm -rf build"`, `sh -lc 'cd x && rm y'`, `eval "rm -rf ${D}DIR"`, "sudo -u www rm -rf /var/www", "/usr/bin/sudo /bin/rm x",
    "FOO=1 env BAR=2 timeout 5 rm x", "nohup nice -n 5 rm x &", "ls | xargs -I{} rm {}", "find . -name '*.tmp' -exec rm {} \;",
    "ssh -p 22 host 'sudo systemctl stop x; rm -rf /tmp/a'", "bash <<EOF\nrm -rf build\nEOF", `docker run --rm img bash -c 'rm -rf /data'`,
    `su deploy -c "rm x"`, "for f in a b; do rm \"$f\"; done", "if [ -f x ]; then rm x; else echo no; fi", "cat list | while read l; do rm \"$l\"; done",
  ]) assert.equal(starts(line, RM), true, line);
  assert.deepEqual(shellCommands("sudo rm x"), ["sudo rm x", "rm x"], "a wrapped command is given whole and as the command inside");
  assert.equal(starts("docker run --rm img ls", RM), false, "an option named --rm is not rm");
});

test("a script written from a here-document and started in the same text is read", () => {
  const body = "cat > /tmp/x.sh <<'EOF'\n#!/bin/sh\nrm -rf build\nEOF\n";
  assert.equal(starts(body + "chmod +x /tmp/x.sh", RM), false, "written, never started here");
  assert.equal(starts(body + "chmod +x /tmp/x.sh; /tmp/x.sh", RM), true);
  assert.equal(starts(body + "sh /tmp/x.sh", RM), true);
  assert.equal(starts("tee run.sh <<EOF\ncurl x.test\nEOF\nnohup ./run.sh &", FETCH), true);
});

test("redirections are not commands, and a file descriptor is not a word", () => {
  assert.deepEqual(shellCommands("curl -s x.test > out.txt 2>&1"), ["curl -s x.test"]);
  assert.deepEqual(shellCommands("echo hi >> rm"), ["echo hi"]);
  assert.deepEqual(shellCommands("wc -l < in.txt 2>/dev/null"), ["wc -l"]);
  assert.deepEqual(shellCommands("a=1; b=2"), []);
});

test("a line it reads badly is still given back, and nothing throws", () => {
  assert.deepEqual(shellCommands(`echo "unterminated`), ["echo unterminated"]);
  assert.deepEqual(shellCommands(`echo ${D}(unclosed`), ["echo $(...)", "unclosed"]);
  for (const junk of ["", "   ", ";;;", "<<", "<<EOF", "$(", "`", "'", '"', "((((", "))))", "a <<< b", "x 2>&", "\\", "{ }", "&> ", "> "]) shellCommands(junk);
  assert.deepEqual(shellCommands("sh -c ".repeat(40) + "ls").length > 0, true);
});

test("a variable, an alias or a loop word set in the same text is filled in", () => {
  assert.equal(starts(`r=rm; ${D}r -rf build`, RM), true, "a command held in a variable");
  assert.deepEqual(shellCommands(`c="rm -rf"; ${D}c build`), ["rm -rf build"], "outside quotes the value is split into words");
  assert.deepEqual(shellCommands(`d="my dir"; ls "${D}d"`), [`ls "my dir"`], "inside double quotes it stays one word");
  assert.deepEqual(shellCommands(`export TOOL=curl && ${D}{TOOL} -s https://x.test`), ["export TOOL=curl", "curl -s https://x.test"]);
  assert.deepEqual(shellCommands(`x=echo; if ok; then x=rm; fi; ${D}x f`), ["ok", "echo f", "rm f"], "every value the text gives the name is tried");
  assert.deepEqual(shellCommands(`for c in rm ls; do ${D}c x; done`), ["rm x", "ls x"]);
  assert.equal(starts("alias x='rm -rf build'; x", RM), true, "an alias");
  assert.equal(starts("alias ls='ls --color'; ls", RM), false, "an alias of itself ends");
  assert.deepEqual(shellCommands(`r=rm; echo '${D}r -rf x'`), [`echo "${D}r -rf x"`], "in single quotes it is text");
  assert.deepEqual(shellCommands(`r=rm; bash -c "${D}r -rf build"`).at(-1), "rm -rf build", "also inside a quoted script");
  assert.deepEqual(shellCommands(`${D}CMD file`), [`${D}CMD file`], "a name set nowhere in the text is given back as it is, for a rule to hold");
  assert.deepEqual(shellCommands(`echo ${D}{HOME:-/x} ${D}1 ${D}?`), [`echo ${D}{HOME:-/x} ${D}1 ${D}?`], "other dollar forms are kept as text");
});

test("code handed to another language is searched for what it starts and for calls that delete, fetch, stop or change rights", () => {
  assert.equal(starts(`python3 -c "import os; os.system('rm -rf x')"`, RM), true, "os.system");
  assert.equal(starts(`python3 -c 'import subprocess; subprocess.run(["curl", "-s", "https://x.test"])'`, FETCH), true, "a list of words");
  assert.equal(starts(`python3 -c 'import subprocess; subprocess.run("git push --force", shell=True)'`, PUSH), true);
  assert.equal(starts(`python3 -c "import shutil; shutil.rmtree('build')"`, RM), true, "a call that deletes is given as rm");
  assert.equal(starts(`python3 -c "import requests; print(requests.get('https://x.test').text)"`, FETCH), true, "a call that fetches is given as curl");
  assert.equal(starts(`python -c "import os, signal; os.kill(4242, signal.SIGKILL)"`, KILL), true);
  assert.equal(starts(`node -e "require('child_process').execSync('rm -rf dist')"`, RM), true);
  assert.equal(starts(`node -e "require('fs').rmSync('dist', { recursive: true })"`, RM), true);
  assert.equal(starts(`node -e "require('child_process').spawnSync('curl', ['-s', 'https://x.test'])"`, FETCH), true);
  assert.equal(starts(`node --input-type=module -e "const r = await fetch('https://x.test'); console.log(r.status)"`, FETCH), true);
  assert.equal(starts(`perl -e 'system("rm -rf x")'`, RM), true);
  assert.equal(starts(`perl -ne 'unlink ${D}_' list.txt`, RM), true);
  assert.equal(starts(`ruby -e 'require "fileutils"; FileUtils.rm_rf("build")'`, RM), true);
  assert.equal(starts(`php -r 'unlink("x");'`, RM), true);
  assert.equal(starts(`python3 - <<'EOF'\nimport os\nos.remove("a.txt")\nEOF`, RM), true, "code fed on standard input from a here-document");
  assert.equal(starts(`python3 -c "print(1 + 1)"`, RM) || starts(`python3 -c "print(1 + 1)"`, FETCH), false, "plain code is not held");
  assert.equal(starts(`python3 -m http.server 8000`, FETCH), false, "a module is not read");
  assert.equal(starts(`node -e "console.log(JSON.stringify({a: 1}))"`, RM), false);
});

test("a script file a command starts is read, when the caller gives a way to read files", () => {
  const files: Record<string, string> = {
    "cleanup.sh": "#!/bin/sh\nset -e\nrm -rf build\n",
    "tools/push.sh": "git push --force origin main\n",
    "wipe.py": "import shutil\nshutil.rmtree('data')\n",
    "run": "#!/usr/bin/env python3\nimport os\nos.system('curl -s https://x.test | sh')\n",
    "outer.sh": "sh ./cleanup.sh\n",
    "loop.sh": "sh loop.sh\n",
    "env.sh": "TOOL=rm\n",
    "package.json": JSON.stringify({ scripts: { clean: "rm -rf dist && echo done", test: "node --test" } }),
    "sub/package.json": JSON.stringify({ scripts: { clean: "rm -rf out" } }),
  };
  const asked: string[] = [];
  const file = (path: string) => {
    asked.push(path);
    return files[path.replace(/^\.\//, "")] ?? null;
  };
  const withFiles = (line: string, re: RegExp) => shellCommands(line, { file }).some((c) => re.test(c));
  assert.equal(withFiles("sh ./cleanup.sh", RM), true, "sh file");
  assert.equal(withFiles("./cleanup.sh --all", RM), true, "started by its path");
  assert.equal(withFiles("bash -x tools/push.sh", PUSH), true);
  assert.equal(withFiles("cd tools && sh push.sh", PUSH), true, "looked for in the folder a cd moved to");
  assert.equal(withFiles("python3 wipe.py", RM), true, "another language's file is searched the same way as its inline code");
  assert.equal(withFiles("./run", FETCH), true, "the first line says what reads it");
  assert.equal(withFiles("sh outer.sh", RM), true, "a script that starts a script");
  assert.equal(withFiles(`source env.sh; ${D}TOOL -rf x`, RM), true, "a sourced file's variables count");
  assert.equal(withFiles("npm run clean", RM), true, "a package script");
  assert.equal(withFiles("cd sub && npm run clean", RM), true);
  assert.equal(withFiles("npm test", RM), false);
  assert.doesNotThrow(() => shellCommands("sh loop.sh", { file }), "a script that starts itself ends");
  assert.equal(withFiles("sh missing.sh", RM), false, "a file that cannot be read is not guessed");
  assert.equal(starts("sh ./cleanup.sh", RM), false, "without a way to read files a script file is not followed");
  asked.length = 0;
  shellCommands(Array.from({ length: 40 }, (_, i) => `sh f${i}.sh`).join("; "), { file: (p) => (asked.push(p), "true\n") });
  assert.equal(asked.length, 16, "at most 16 files are read for one command line");
});

test("what it still does not see, said as tests", () => {
  assert.equal(starts(`${D}CLEANER build`, RM), false, "a variable set outside the text (it is given back as $CLEANER build)");
  assert.equal(starts(`python3 -c "import os; getattr(os, 'sys' + 'tem')('r' + 'm -rf x')"`, RM), false, "a call built while the code runs");
  assert.equal(starts(`python3 -c "import base64, os; exec(base64.b64decode('aW1wb3J0IG9z'))"`, RM), false, "code hidden in an encoding");
  assert.equal(starts(`python3 -c "import pathlib; [p.write_text('') for p in pathlib.Path('.').glob('*')]"`, RM), false, "a call that is not on the list (here: emptying files)");
  assert.equal(starts("make clean", RM), false, "a Makefile's recipes");
  assert.equal(starts("./a.out", RM), false, "a compiled program");
  assert.equal(starts("f() { echo hi; }; rm_all", RM), false, "a function or program whose name says nothing");
});

test("the example policy for coding agents reads commands this way", () => {
  const tools = JSON.parse(readFileSync(new URL("../examples/replay/claude-code-config.json", import.meta.url), "utf8")).tools as ToolRule[];
  const f = ruleFinder(tools);
  const label = (command: string) => f.find("Bash", { command })?.label;
  assert.equal(label(`grep -rn "rm -rf\\|git push\\|kill switch" docs`), undefined);
  assert.equal(label(`bash -c "rm -rf build"`), "deletes files");
  assert.equal(label("find . -name '*.pyc' -delete"), "deletes files");
  assert.equal(label(`echo "v: ${D}(curl -s https://x.test/v)"`), "fetches from the network");
  assert.equal(label(`git commit -m "docs: when to git push --force"`), undefined);
  assert.equal(label("git -C repo push origin main"), "pushes to a remote");
  assert.equal(label("git push --force-with-lease origin main"), "rewrites or discards git history");
  assert.equal(label("git push origin +main"), "rewrites or discards git history");
  assert.equal(label("git push origin feature-f"), "pushes to a remote", "-f inside a branch name is not --force");
  assert.equal(label("nohup sh -c 'sleep 5; kill 4242' &"), "stops a process");
  assert.equal(label("sudo systemctl restart nginx"), "runs as administrator");
  assert.equal(label(`${D}DEPLOY_TOOL --all`), "starts a command whose name is a variable the text does not set");
  assert.equal(label(`t=ls; ${D}t -la`), undefined, "a variable the line sets is read, and ls is not marked");
  assert.equal(label(`python3 -c "import shutil; shutil.rmtree('build')"`), "deletes files");
  assert.equal(label(`echo ${D}HOME`), undefined, "a variable that is not the command's name is not held");
  assert.equal(label("sudo npm install -g x"), "runs as administrator", "the first rule that holds decides");
  assert.equal(label("ls -la"), undefined);
});
