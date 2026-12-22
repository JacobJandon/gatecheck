// Putting the check into a client's repository: a copy of the check's own files under `.gatecheck/check/`, and the
// workflow file under `.github/workflows/`. The copy is what the workflow runs, read from the BASE commit of each
// pull request, never from the change. This file also holds what the workflow rests on: the pin of the one action
// it uses, and the sentences of GitHub's own pages, each with the day it was read.
//
// WHAT THE COPY IS. The files of CHECK_FILES, byte for byte, in the same two folders (`scripts/`, `src/`), a
// package.json that only says the files are modules, and COPY.json: the SHA-256 of each file, so a person can see
// that the copy is the one that was put there. It needs git and Node on the runner and no package.
//
// WHAT THIS DOES NOT DO. It writes files into a folder and nothing more: no commit, no push, no setting of the
// repository on GitHub. It does not write the map or the list of keys: those are the client's own words. It does
// not make the check "required": a person with the right to change the repository's branch rules does that, on
// GitHub. Node's own modules only.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CHECK_FILES, CHECK_FOLDER, DEFAULT_WORKFLOW, KEYS_FILE } from "./change-check.ts";
import { MAP_FILE } from "./map.ts";

/** The one action the workflow uses, pinned to a full commit. Read from the action's own repository. */
export const CHECKOUT_PIN = {
  action: "actions/checkout",
  commit: "3d3c42e5aac5ba805825da76410c181273ba90b1",
  tag: "v7.0.1",
  read: "15 December 2026",
  how: "git ls-remote --tags https://github.com/actions/checkout: the tags v7 and v7.0.1 both named this commit",
} as const;

/** What the GitHub runner held on the day the pages were read: the check needs Node 22.18 or newer, and git. */
export const RUNNER_READ = {
  read: "15 December 2026",
  url: "https://github.com/actions/runner-images",
  found: "ubuntu-latest was Ubuntu 26.04, with Node.js 24.22.3 and Git 2.56.1 (image 20261129.15.1); Ubuntu 24.04 had Node.js 22.23.5 and Git 2.56.1 (image 20261129.29.1)",
} as const;

/** The sentences of GitHub's own pages the workflow rests on, each with the page it is on. Read on 15 December 2026.
 *  A sentence is given as the page shows it; a link inside one is left out. */
export const GITHUB_DOCS: { url: string; about: string; quote: string }[] = [
  { url: "https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows", about: "a pull request from a fork gets no secret and a token that can only read", quote: "With the exception of GITHUB_TOKEN, secrets are not passed to the runner when a workflow is triggered from a forked repository. The GITHUB_TOKEN has read-only permissions in pull requests from forked repositories." },
  { url: "https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows", about: "which commit a pull_request run is given", quote: "Note that GITHUB_SHA for this event is the last merge commit of the pull request merge branch. If you want to get the commit ID for the last commit to the head branch of the pull request, use github.event.pull_request.head.sha instead." },
  { url: "https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows", about: "why the event is not pull_request_target", quote: "Running untrusted code on the pull_request_target trigger may lead to security vulnerabilities. These vulnerabilities include cache poisoning and granting unintended access to write privileges or secrets." },
  { url: "https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows", about: "a pull_request run is made from the merge commit, so from the change's own copy of the workflow file", quote: "This event runs in the context of the default branch of the base repository, rather than in the context of the merge commit, as the pull_request event does." },
  { url: "https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows", about: "a pull request that cannot be merged cleanly gets no run", quote: "Workflows will not run on pull_request activity if the pull request has a merge conflict." },
  { url: "https://docs.github.com/en/actions/reference/security/secure-use", about: "the action is pinned to a full commit", quote: "Pin references to actions to a commit SHA in your workflow files. This helps mitigate the risk of a bad actor adding a backdoor to the action's repository, as they would need to generate a SHA-1 collision for a valid Git object payload. When selecting a SHA, you should verify it is from the action's repository and not a repository fork." },
  { url: "https://docs.github.com/en/actions/reference/security/secure-use", about: "values of the pull request reach a script as environment variables", quote: "For inline scripts, the preferred approach to handling untrusted input is to set the value of the expression to an intermediate environment variable." },
  { url: "https://docs.github.com/en/actions/reference/security/secure-use", about: "the token is given the least it needs", quote: "It's good security practice to set the default permission for the GITHUB_TOKEN to read access only for repository contents." },
  { url: "https://github.com/actions/checkout (README.md at the pinned commit)", about: "the whole history is fetched, and the token is not kept", quote: "Only a single commit is fetched by default, for the ref/SHA that triggered the workflow. Set `fetch-depth: 0` to fetch all history for all branches and tags." },
  { url: "https://github.com/actions/checkout (README.md at the pinned commit)", about: "the token is not kept", quote: "The auth token is persisted in the local git config. This enables your scripts to run authenticated git commands. The token is removed during post-job cleanup. Set `persist-credentials: false` to opt-out." },
  { url: "https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches", about: "the check stops a merge only when it is required", quote: "After enabling required status checks, all required status checks must pass before collaborators can merge changes into the protected branch." },
  { url: "https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches", about: "an administrator can pass it", quote: "By default, the restrictions of a branch protection rule don't apply to people with admin permissions to the repository or custom roles with the \"bypass branch protections\" permission." },
  { url: "https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands", about: "where the result is shown", quote: "Job summaries support GitHub flavored Markdown, and you can add your Markdown content for a step to the GITHUB_STEP_SUMMARY environment file." },
];
/** What those pages, read on that day, do NOT say. Written out so that nobody takes silence for a yes. */
export const GITHUB_DOCS_DO_NOT_SAY = [
  "in so many words, that a pull request which edits the workflow file is run with its own edited file. The page says a pull_request run is made \"in the context of the merge commit\"; that the edited file is the one that runs is our reading of it, and was never tried",
  "that the merge commit GitHub makes for a run always holds the base commit and the head commit named in the event. The workflow asks git for both, and answers Not known when one is not there",
  "what the runner will hold tomorrow. The versions of Node and git are those of the day the page was read",
] as const;

/** What a person at the client still does by hand, said by the command and in the README. */
export const AFTER_INSTALL = [
  `Write ${MAP_FILE} at the top of the repository, with the client: one of the three answers for each folder, and "rest". Two maps to start from are in gate/examples/github-check/.`,
  `Write ${KEYS_FILE} beside it: the fingerprint of each developer's key the client accepts. A developer prints theirs with the statement command of their Gatecheck tool (--fingerprint). Compare it with the developer by some other way than the change itself.`,
  `Commit ${CHECK_FOLDER}/, ${DEFAULT_WORKFLOW}, ${MAP_FILE} and ${KEYS_FILE} on the branch that changes enter. Check that no rule of .gitignore leaves .gatecheck/ out.`,
  "On GitHub, in the branch rules of that branch, make the check \"Gatecheck check\" required. Until then it is shown and stops nothing.",
  "Decide who may pass it: by default the rules do not apply to administrators.",
] as const;

export interface Installed {
  /** Files written, from the top of the repository. */
  written: string[];
  /** The workflow file was there already and was left as it was. */
  workflowKept: boolean;
}

/** Copies the check into `repo`. `gate`: the folder `gate/` the files are taken from. Files of an earlier copy are
 *  written over; a workflow file that is already there is left as it is. Throws, in plain words, when `repo` is not
 *  the top of a git repository. */
export function installCheck(gate: string, repo: string): Installed {
  if (!existsSync(join(repo, ".git"))) throw new Error(`${repo} is not the top folder of a git repository. Nothing was written.`);
  const written: string[] = [], hashes: Record<string, string> = {};
  const write = (path: string, content: Buffer | string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
    written.push(path);
  };
  for (const name of CHECK_FILES) {
    const bytes = readFileSync(join(gate, name));
    hashes[name] = createHash("sha256").update(bytes).digest("hex");
    write(`${CHECK_FOLDER}/${name}`, bytes);
  }
  write(`${CHECK_FOLDER}/package.json`, JSON.stringify({ private: true, type: "module" }, null, 2) + "\n");
  write(`${CHECK_FOLDER}/COPY.json`, JSON.stringify({ _about: "The check's own files, copied from Gatecheck. The workflow runs them from the base commit of each pull request. sha256 of each file as it was copied.", files: hashes }, null, 2) + "\n");
  const workflowKept = existsSync(join(repo, DEFAULT_WORKFLOW)) && statSync(join(repo, DEFAULT_WORKFLOW)).isFile();
  if (!workflowKept) write(DEFAULT_WORKFLOW, readFileSync(join(gate, "examples/github-check/gatecheck-check.yml")));
  return { written, workflowKept };
}

/** One step of the example workflow file. */
export interface WorkflowStep {
  name: string;
  /** The action the step uses, as written: "owner/name@commit". */
  uses?: string;
  /** The step's script, as written, without its indentation. */
  run?: string;
}
/** The steps of the example workflow file, in order, each script exactly as the file holds it. THIS IS NOT A YAML
 *  READER: it reads the one shape gatecheck-check.yml is written in ("- name:", then "uses:" or "run: |" with the
 *  script indented under it). It is here so that the test and the live run start the scripts that are in the file,
 *  and not a copy of them. A file in another shape gives a fault, never a guess. */
export function workflowSteps(text: string): WorkflowStep[] {
  const lines = text.split("\n"), steps: WorkflowStep[] = [];
  const indent = (l: string) => l.length - l.trimStart().length;
  let i = lines.findIndex((l) => l.trim() === "steps:");
  if (i < 0) throw new Error("the workflow file has no steps");
  for (i++; i < lines.length; i++) {
    const l = lines[i], t = l.trim();
    if (t === "" || t.startsWith("#")) continue;
    if (t.startsWith("- name: ")) steps.push({ name: t.slice("- name: ".length) });
    else if (steps.length === 0) throw new Error("a step of the workflow file has no name");
    else if (t.startsWith("uses: ")) steps[steps.length - 1].uses = t.slice("uses: ".length).replace(/\s+#.*$/, "");
    else if (t === "run: |") {
      const at = indent(l), body: string[] = [];
      while (i + 1 < lines.length && (lines[i + 1].trim() === "" || indent(lines[i + 1]) > at)) body.push(lines[++i]);
      const cut = Math.min(...body.filter((b) => b.trim() !== "").map(indent));
      steps[steps.length - 1].run = body.map((b) => b.slice(cut)).join("\n").replace(/\n+$/, "") + "\n";
    } else if (t.startsWith("run:")) throw new Error("a script of the workflow file is not written as a block");
  }
  return steps;
}
