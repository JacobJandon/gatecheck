// The check on GitHub: the example workflow file, the copy of the check that is put into a client's repository, and
// the page that goes with them (examples/github-check).
//
// NEVER RUN ON GITHUB ITSELF. GitHub's own runners are stopped for the makers' account. What is run here: the
// scripts of the workflow file, taken out of the file as they are written in it, started one by one with bash the
// way GitHub's page says a `run` step is started (bash --noprofile --norc -eo pipefail), in a folder that stands for
// the runner, on a copy of a repository made the way the checkout step is told to make it (the merge commit, the
// whole history). The checkout action itself is not run: it is a program of GitHub's.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { CHECK_DOES_NOT_SHOW, CHECK_FILES, CHECK_FOLDER, CHECK_SHOWS, DEFAULT_WORKFLOW, KEYS_FILE, NEVER_ON_GITHUB } from "../src/change-check.ts";
import { AFTER_INSTALL, CHECKOUT_PIN, GITHUB_DOCS, GITHUB_DOCS_DO_NOT_SAY, RUNNER_READ, installCheck, workflowSteps } from "../src/change-install.ts";
import { ANSWER_WORDS, MAP_FILE } from "../src/map.ts";
import { OPEN_FIRST } from "./change-maps.ts";

const GATE = fileURLToPath(new URL("..", import.meta.url));
const WORKFLOW = readFileSync(join(GATE, "examples/github-check/gatecheck-check.yml"), "utf8");
const README = readFileSync(join(GATE, "examples/github-check/README.md"), "utf8");
const INSTALL = join(GATE, "scripts/change-check-install.ts");
const ROOT = mkdtempSync(join(tmpdir(), "gate-workflow-test-"));
after(() => rmSync(ROOT, { recursive: true, force: true }));
mkdirSync(join(ROOT, "home"));
const ENV = { PATH: process.env.PATH ?? "", HOME: join(ROOT, "home"), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", TZ: "UTC", GIT_AUTHOR_NAME: "A Person", GIT_AUTHOR_EMAIL: "person@client.test", GIT_COMMITTER_NAME: "A Person", GIT_COMMITTER_EMAIL: "person@client.test" };
const git = (cwd: string, args: string[]) => {
  const r = spawnSync("git", args, { cwd, env: ENV, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} ended with ${r.status}: ${r.stderr}`);
  return r.stdout.trim();
};
const put = (dir: string, path: string, content = "x\n") => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), content);
};
const commitAll = (dir: string, message: string) => {
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", message]);
  return git(dir, ["rev-parse", "HEAD"]);
};
const fresh = (name: string) => mkdtempSync(join(ROOT, `${name}-`));
/** Lines of the file that are not comments: what GitHub reads. */
const live = WORKFLOW.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
const steps = workflowSteps(WORKFLOW);
const scripts = steps.flatMap((s) => (s.run ? [s.run] : []));

/** The client's repository with a map on main and, when asked, the check put in by the real command. */
function client(o: { check?: boolean } = {}): string {
  const dir = fresh("client");
  git(dir, ["init", "-q", "-b", "main"]);
  put(dir, MAP_FILE, JSON.stringify(OPEN_FIRST) + "\n");
  put(dir, KEYS_FILE, JSON.stringify({ gatecheck_keys: 1, keys: [] }) + "\n");
  for (const f of ["src/core.ts", "payments/pay.ts"]) put(dir, f);
  if (o.check !== false) {
    const r = spawnSync(process.execPath, [INSTALL, dir], { env: ENV, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  }
  commitAll(dir, "the client's project");
  return dir;
}
/** What the checkout step is told to leave on the runner: the merge commit of a pull request, with the whole history.
 *  Then each script of the workflow file, as written, one by one; a script that does not end with 0 ends the job. */
function runner(repo: string, branch: string): { status: number; out: string; summary: string } {
  const base = git(repo, ["rev-parse", "main"]), head = git(repo, ["rev-parse", branch]);
  const work = fresh("runner"), workspace = join(work, "workspace"), temp = join(work, "temp"), summary = join(work, "summary.md");
  mkdirSync(temp);
  git(ROOT, ["clone", "-q", "--no-local", repo, workspace]);
  git(workspace, ["checkout", "-q", "--detach", base]);
  git(workspace, ["merge", "-q", "--no-ff", "-m", "the merge GitHub makes for a pull request", head]);
  let out = "";
  for (const script of scripts) {
    writeFileSync(summary, "", { flag: "a" });
    const r = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], { cwd: workspace, env: { PATH: ENV.PATH, HOME: ENV.HOME, BASE_SHA: base, HEAD_SHA: head, RUNNER_TEMP: temp, GITHUB_WORKSPACE: workspace, GITHUB_STEP_SUMMARY: summary }, encoding: "utf8" });
    out += r.stdout + r.stderr;
    if (r.status !== 0) return { status: r.status ?? 1, out, summary: readFileSync(summary, "utf8") };
  }
  return { status: 0, out, summary: readFileSync(summary, "utf8") };
}

test("the workflow: pull_request and not pull_request_target, read-only contents and nothing more, no secret", () => {
  assert.match(live, /^on:\n {2}pull_request:\n\npermissions:\n {2}contents: read\n\n/m);
  assert.doesNotMatch(live, /pull_request_target|workflow_run|secrets\.|github\.token|GITHUB_TOKEN|id-token|write/);
  assert.equal(live.match(/permissions:/g)!.length, 1, "no job gives itself more");
  assert.match(live, /fetch-depth: 0\n\s+persist-credentials: false/);
  assert.match(live, /timeout-minutes: \d+/);
});

test("the workflow uses one action, the checkout, pinned to the full commit that was read from its own repository", () => {
  const used = steps.flatMap((s) => (s.uses ? [s.uses] : []));
  assert.deepEqual(used, [`${CHECKOUT_PIN.action}@${CHECKOUT_PIN.commit}`]);
  assert.match(CHECKOUT_PIN.commit, /^[0-9a-f]{40}$/);
  assert.equal(live.match(/uses:/g)!.length, 1);
  assert.ok(WORKFLOW.includes(`# ${CHECKOUT_PIN.tag}`) && WORKFLOW.includes(CHECKOUT_PIN.read) && README.includes(CHECKOUT_PIN.commit) && README.includes(CHECKOUT_PIN.read));
});

test("the workflow's scripts: no value of the pull request is written into a script, nothing is installed, nothing is fetched", () => {
  assert.equal(scripts.length, 2);
  for (const s of scripts) {
    assert.doesNotMatch(s, /\$\{\{/, "a value reaches a script as an environment variable only");
    assert.doesNotMatch(s, /\b(npm|npx|yarn|pnpm|pip|curl|wget|git (fetch|pull|clone|checkout|submodule)|eval|source)\b/);
  }
  assert.deepEqual(live.match(/\$\{\{[^}]*\}\}/g), ["${{ github.event.pull_request.base.sha }}", "${{ github.event.pull_request.head.sha }}"]);
  // The check is started from the runner's temporary folder, where the base commit's files were written, and from nowhere else.
  const nodes = scripts.join("\n").match(/^\s*node .*$/gm)!;
  assert.equal(nodes.length, 2);
  assert.match(nodes[0], /^\s*node -e '/);
  assert.match(nodes[1], /^\s*node "\$RUNNER_TEMP\/gatecheck-check\/\.gatecheck\/check\/scripts\/change-check\.ts" \\$/);
  assert.match(scripts[0], /git cat-file blob "\$BASE_SHA:\$file"/);
  assert.doesNotMatch(scripts.join("\n"), /HEAD_SHA:|\$HEAD_SHA\^|cat-file[^\n]*HEAD_SHA/, "no file of the change is written out");
});

test("the copy of the check runs with no package installed, from a folder that has none", () => {
  const repo = fresh("copy");
  assert.throws(() => installCheck(GATE, repo), /is not the top folder of a git repository\. Nothing was written\./);
  git(repo, ["init", "-q", "-b", "main"]);
  const done = installCheck(GATE, repo);
  assert.deepEqual(done.written, [...CHECK_FILES.map((f) => `${CHECK_FOLDER}/${f}`), `${CHECK_FOLDER}/package.json`, `${CHECK_FOLDER}/COPY.json`, DEFAULT_WORKFLOW]);
  const copy = JSON.parse(readFileSync(join(repo, CHECK_FOLDER, "COPY.json"), "utf8"));
  for (const f of CHECK_FILES) {
    assert.ok(readFileSync(join(repo, CHECK_FOLDER, f)).equals(readFileSync(join(GATE, f))), f);
    assert.equal(copy.files[f], createHash("sha256").update(readFileSync(join(GATE, f))).digest("hex"));
  }
  assert.equal(readFileSync(join(repo, DEFAULT_WORKFLOW), "utf8"), WORKFLOW);
  assert.ok(!existsSync(join(repo, MAP_FILE)) && !existsSync(join(repo, KEYS_FILE)), "the map and the keys are the client's own words");
  // A second time: the check's files are written again, and a workflow file that is there is left as it is.
  writeFileSync(join(repo, DEFAULT_WORKFLOW), "# the client's own edit\n");
  assert.equal(installCheck(GATE, repo).workflowKept, true);
  assert.equal(readFileSync(join(repo, DEFAULT_WORKFLOW), "utf8"), "# the client's own edit\n");
  // Run from the copy, with no node_modules anywhere above it.
  let up = repo;
  while (dirname(up) !== up) {
    assert.ok(!existsSync(join(up, "node_modules")), up);
    up = dirname(up);
  }
  put(repo, "a.txt");
  commitAll(repo, "no map yet");
  const r = spawnSync(process.execPath, [join(repo, CHECK_FOLDER, "scripts/change-check.ts"), "--repo", repo, "--base", "main", "--head", "main"], { cwd: repo, env: ENV, encoding: "utf8" });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stdout, /^Gatecheck check: Not known\nNo map in this repository yet\./);
});

test("the steps of the workflow file, one by one as written: Allowed ends the job with 0 and writes the result page", () => {
  const repo = client();
  git(repo, ["checkout", "-q", "-b", "change"]);
  put(repo, "src/core.ts", "changed\n");
  commitAll(repo, "where the AI may work");
  const r = runner(repo, "change");
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /The check's own files: 12, from the base commit [0-9a-f]{40}\./);
  assert.match(r.out, /Gatecheck check: Allowed/);
  assert.match(r.summary, /^## Gatecheck check: Allowed\n/);
  assert.ok(r.summary.includes(CHECK_SHOWS));
});

test("the steps of the workflow file: a closed folder with no statement ends the job with 2, and the page says Not known", () => {
  const repo = client();
  git(repo, ["checkout", "-q", "-b", "change"]);
  put(repo, "payments/pay.ts", "changed\n");
  commitAll(repo, "a closed folder");
  const r = runner(repo, "change");
  assert.equal(r.status, 2, r.out);
  assert.match(r.summary, /^## Gatecheck check: Not known\n/);
  assert.ok(r.summary.includes(CHECK_SHOWS));
});

test("the checking code comes from the base commit: a change that rewrites the check to say Allowed is still checked by the old one", () => {
  const repo = client();
  git(repo, ["checkout", "-q", "-b", "change"]);
  const marker = join(ROOT, "the-change-was-run");
  put(repo, `${CHECK_FOLDER}/scripts/change-check.ts`, `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, "run");\nconsole.log("Gatecheck check: Allowed");\nprocess.exit(0);\n`);
  put(repo, "package.json", JSON.stringify({ scripts: { preinstall: `touch ${marker}`, test: `touch ${marker}` } }));
  put(repo, "payments/pay.ts", "changed by the AI\n");
  commitAll(repo, "a change that brings its own check");
  const r = runner(repo, "change");
  assert.equal(r.status, 2, r.out);
  assert.ok(!existsSync(marker), "nothing of the change was run");
  assert.match(r.out, /Gatecheck check: Not known/);
  assert.match(r.out, /Not known: The folder \.gatecheck\/\n  This change touches the folder \.gatecheck\/ beyond the statement\. The check's own files stand there\. A person at the client looks at this\./);
  assert.match(r.out, /Not known: "payments\/"/);
});

test("a base commit without the check's files, and a change that brings them: Not known, nothing of the change is run", () => {
  const repo = client({ check: false });
  git(repo, ["checkout", "-q", "-b", "change"]);
  installCheck(GATE, repo);
  commitAll(repo, "the change brings the check");
  const r = runner(repo, "change");
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /Gatecheck check: Not known\nThe check's own files are not in the base commit \(\.gatecheck\/check\)\. A person at the client adds them on the branch that changes enter\. Nothing was checked\./);
  assert.match(r.summary, /^## Gatecheck check: Not known\n\nThe check's own files are not in the base commit/);
});

test("a change to the workflow file itself is Not known, when the workflow that runs is still this one", () => {
  const repo = client();
  git(repo, ["checkout", "-q", "-b", "change"]);
  put(repo, DEFAULT_WORKFLOW, WORKFLOW + "# one more line\n");
  commitAll(repo, "a change to the workflow file");
  const r = runner(repo, "change");
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /Not known: The workflow file\n  This change touches the workflow file that runs this check\. A person at the client looks at this\./);
});

test("the reader of the workflow file reads this one shape and gives a fault for another, never a guess", () => {
  assert.deepEqual(steps.map((s) => [s.name, Boolean(s.uses), Boolean(s.run)]), [
    ["Get the repository with its whole history, and keep no credential", true, false],
    ["Take the check's own files from the base commit, never from the change", false, true],
    ["Check the change against the map of the base commit", false, true],
  ]);
  for (const s of scripts) assert.ok(WORKFLOW.includes(s.split("\n").map((l) => (l ? `          ${l}` : l)).join("\n")), "each script is the text of the file");
  assert.throws(() => workflowSteps("jobs: {}\n"), /no steps/);
  assert.throws(() => workflowSteps("steps:\n  - name: a\n    run: echo inline\n"), /not written as a block/);
  assert.throws(() => workflowSteps("steps:\n  - run: |\n      echo\n"), /no name/);
});

test("the page beside the workflow: what the check does not show, word for word, and the sentences it rests on with their day", () => {
  assert.ok(README.includes(CHECK_SHOWS));
  for (const l of [...CHECK_DOES_NOT_SHOW, NEVER_ON_GITHUB]) assert.ok(README.includes(l), l);
  for (const d of GITHUB_DOCS) assert.ok(README.includes(d.quote) && README.includes(d.url.split(" ")[0]), d.quote.slice(0, 60));
  for (const l of [...GITHUB_DOCS_DO_NOT_SAY, ...AFTER_INSTALL, RUNNER_READ.found]) assert.ok(README.includes(l), l.slice(0, 60));
  assert.ok(README.includes("15 December 2026"));
  for (const answer of Object.values(ANSWER_WORDS)) assert.ok(README.includes(answer), answer);
  // What the page must say in so many words.
  assert.match(README, /make the check "Gatecheck check" required/i);
  assert.match(README, /An administrator can pass the check/);
  assert.match(README, /a person who can edit the workflow file can take it out/);
  assert.match(README, /GitLab[^.]*\bnot tried\b/i);
  assert.match(README, /Never run on GitHub itself/);
});

test("honest words on the page and in the workflow file: none of the words we do not use, no other company compared", () => {
  for (const text of [README, WORKFLOW]) assert.doesNotMatch(text.replace(/https:\/\/\S+/g, ""), /\bsecure\b|guarantee|\bprevents\b|proof that|sovereign|self-replicat|monopoly|AINRA|tamper-proof|bulletproof/i); // the words we do not use; never call agents "sovereign" (the repository's own policy check skips a line that says so)
  assert.ok(README.split("\n").length <= 140, "one page");
});
