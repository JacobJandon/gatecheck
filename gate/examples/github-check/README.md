# The check on your own GitHub

Test mode. When a change arrives in the client's repository, this check says **Allowed**, **Stopped** or
**Not known**, in plain words. It holds the change against the map the client agreed to (`gatecheck-map.json`) and
against what the developer signed about the AI's work (`.gatecheck/change.json`). Signing that is a paid part, which is
not in this repository and not on sale yet: without it a change in a closed folder is **Not known**.

**This check shows what the developer signed for, and whether it fits the map. It cannot prove that no other AI was used.**
**Never run on GitHub itself. Every run was on one laptop, with two git repositories in a temporary folder and the steps of the workflow file started one by one, by the makers' live run.**

## Put it into a repository

```sh
node gate/scripts/change-check-install.ts <the top folder of the client's repository>
```

It copies the check's own files to `.gatecheck/check/` and the workflow file to
`.github/workflows/gatecheck-check.yml`. It makes no commit and changes nothing on GitHub. Then, by a person at the client:

1. Write gatecheck-map.json at the top of the repository, with the client: one of the three answers for each folder, and "rest". Two maps to start from are in gate/examples/github-check/.
2. Write gatecheck-keys.json beside it: the fingerprint of each developer's key the client accepts. A developer prints theirs with the statement command of their Gatecheck tool (--fingerprint). Compare it with the developer by some other way than the change itself.
3. Commit .gatecheck/check/, .github/workflows/gatecheck-check.yml, gatecheck-map.json and gatecheck-keys.json on the branch that changes enter. Check that no rule of .gitignore leaves .gatecheck/ out.
4. On GitHub, in the branch rules of that branch, make the check "Gatecheck check" required. Until then it is shown and stops nothing.
5. Decide who may pass it: by default the rules do not apply to administrators.

The first change that brings these files is itself Not known: the base has no check yet. A person at the client takes
it in by hand.

## What each answer means

The map and the list of accepted keys are read from the **base**: the branch as it is before the change. A change
cannot bring its own map or its own key.

| The map's answer for the folder | The developer's statement | Result |
|---|---|---|
| "Yes, but only this." with changes, or "Ask us first." with an approval that counts now | any, or none | **Allowed** |
| "No AI on our code.", or any other folder closed to the AI | fits, and counts 0 changes by the AI there | **Allowed**: changed by a person, says the developer's signed statement |
| closed to the AI | fits, and counts changes by the AI there | **Stopped** |
| closed to the AI | none, or it does not fit: other content, another map, a key that is not accepted, a log that is not whole, calls that were missed | **Not known** |
| the map, the keys, `.gatecheck/`, `.claude/`, the workflow file, a link into a closed folder, a submodule | any | **Not known**: a person at the client looks at this |

Any Stopped makes the whole Stopped. Else any Not known makes it Not known. Else Allowed. The command ends with 0 for
Allowed, 1 for Stopped and 2 for Not known, so it closes when it does not know. `--not-known warn` lets a client go
on; the result still says Not known.

It works both ways: with a map that closes everything except a few folders (`map-closed-first.json`), and with a map
that opens everything except a few folders (`map-open-first.json`).

**An approval that has ended.** The AI worked in an "Ask us first." folder while the approval counted, and the approval
ended before the check. The answer is Not known: the folder is closed now, and the time of the work is known only from
the developer's clock. A person at the client decides, or writes a new approval into the map.

**When it says Stopped.** Only when the statement itself counts a change by the AI in a closed folder. The developer's
tool refuses such a change before it happens, so with that tool and the same map this is rare. An AI that worked under
another map, or with no tool at all, shows as Not known, not as Stopped.

## The developer's side

```sh
git commit -am "the work"
# Make the statement with the developer's Gatecheck tool, from origin/main: the paid part, not in the open repository.
git add .gatecheck/change.json && git commit -m "the statement"
```

The statement holds numbers, times, three ids and a key. No prompt, no file's content, no path, no command. A folder
is a number in it, never a name. Change anything after it and it no longer fits.

Since 17 Dec 2026 the statement is signed two ways (Ed25519 and ML-DSA-65), and both must check. `--fingerprint` now
covers both keys: add it to the keys file. One signed one way is accepted until 31 Mar 2027 (decided on 17 Dec 2026).

## What this check does not show

- Who changed a file. A changed file does not say who changed it, and a person may change a folder that is closed to the AI. Only the developer's signed statement speaks of that.
- That the statement is true. The developer holds the key that signs it, and whoever holds a key can sign any count. The check sees that an accepted key signed it, and that it speaks of this map and this content.
- A call of an AI that the developer's tool did not see: another AI tool, a session started in another folder, or the tool taken out of the settings. The comparison with the AI tool's own session files is made on the developer's machine, and for Claude Code only.
- How often the AI tried. A call that the AI tool's own deny rules blocked never reaches the developer's tool: it has no line in the log and is in no count. The count of refused calls is of the calls the developer's tool itself refused.
- A command the developer chose to allow by name. The developer's tool lets it through unread, it is counted under no folder, and a program it starts can change any folder.
- The time of the work. The times in a statement come from the developer's own clock.
- What happened between the start and the end of the change. Only the two ends are compared: a file put into a closed folder and taken out again in a later commit of the same change is not seen.
- Whether the change is good or safe. The check reads the names of changed files and a statement. It reads no line of code.
- A change it is not run for. An administrator can pass the check by hand, a person who can edit the workflow file can take it out, and a branch without the rule is not checked at all.
- Never run on GitHub itself. Every run was on one laptop, with two git repositories in a temporary folder and the steps of the workflow file started one by one, by the makers' live run.

## Who can get past it

The check stops a merge only when the branch rules make it required: on GitHub, in the rules of the branch that changes
enter, make the check "Gatecheck check" required. An administrator can pass the check by hand unless the rules are
set to hold for administrators too. And a person who can edit the workflow file can take it out: the check answers
Not known for a change to that file, but only while the file that runs is still this one.

## What the workflow file rests on

The event is `pull_request`, never `pull_request_target`. The token reads contents and nothing more. No secret, no
token of ours, no call to a server of ours. The check's own files come from the base commit, and nothing of the
change is run. One action is used: `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` (v7.0.1), read on
15 December 2026 with git ls-remote --tags https://github.com/actions/checkout: the tags v7 and v7.0.1 both named this commit.

GitHub's own pages, read on 15 December 2026:

- A pull request from a fork gets no secret and a token that can only read. "With the exception of GITHUB_TOKEN, secrets are not passed to the runner when a workflow is triggered from a forked repository. The GITHUB_TOKEN has read-only permissions in pull requests from forked repositories." (https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)
- Which commit a pull_request run is given. "Note that GITHUB_SHA for this event is the last merge commit of the pull request merge branch. If you want to get the commit ID for the last commit to the head branch of the pull request, use github.event.pull_request.head.sha instead." (https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)
- Why the event is not pull_request_target. "Running untrusted code on the pull_request_target trigger may lead to security vulnerabilities. These vulnerabilities include cache poisoning and granting unintended access to write privileges or secrets." (https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)
- A pull_request run is made from the merge commit, so from the change's own copy of the workflow file. "This event runs in the context of the default branch of the base repository, rather than in the context of the merge commit, as the pull_request event does." (https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)
- A pull request that cannot be merged cleanly gets no run. "Workflows will not run on pull_request activity if the pull request has a merge conflict." (https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)
- The action is pinned to a full commit. "Pin references to actions to a commit SHA in your workflow files. This helps mitigate the risk of a bad actor adding a backdoor to the action's repository, as they would need to generate a SHA-1 collision for a valid Git object payload. When selecting a SHA, you should verify it is from the action's repository and not a repository fork." (https://docs.github.com/en/actions/reference/security/secure-use)
- Values of the pull request reach a script as environment variables. "For inline scripts, the preferred approach to handling untrusted input is to set the value of the expression to an intermediate environment variable." (https://docs.github.com/en/actions/reference/security/secure-use)
- The token is given the least it needs. "It's good security practice to set the default permission for the GITHUB_TOKEN to read access only for repository contents." (https://docs.github.com/en/actions/reference/security/secure-use)
- The whole history is fetched, and the token is not kept. "Only a single commit is fetched by default, for the ref/SHA that triggered the workflow. Set `fetch-depth: 0` to fetch all history for all branches and tags." (https://github.com/actions/checkout (README.md at the pinned commit))
- The token is not kept. "The auth token is persisted in the local git config. This enables your scripts to run authenticated git commands. The token is removed during post-job cleanup. Set `persist-credentials: false` to opt-out." (https://github.com/actions/checkout (README.md at the pinned commit))
- The check stops a merge only when it is required. "After enabling required status checks, all required status checks must pass before collaborators can merge changes into the protected branch." (https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
- An administrator can pass it. "By default, the restrictions of a branch protection rule don't apply to people with admin permissions to the repository or custom roles with the "bypass branch protections" permission." (https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
- Where the result is shown. "Job summaries support GitHub flavored Markdown, and you can add your Markdown content for a step to the GITHUB_STEP_SUMMARY environment file." (https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands)

The runner, read on 15 December 2026 at https://github.com/actions/runner-images: ubuntu-latest was Ubuntu 26.04, with Node.js 24.22.3 and Git 2.56.1 (image 20261129.15.1); Ubuntu 24.04 had Node.js 22.23.5 and Git 2.56.1 (image 20261129.29.1). The check needs Node 22.18 or newer and git.

What those pages do not say:

- They do not say in so many words, that a pull request which edits the workflow file is run with its own edited file. The page says a pull_request run is made "in the context of the merge commit"; that the edited file is the one that runs is our reading of it, and was never tried.
- They do not say that the merge commit GitHub makes for a run always holds the base commit and the head commit named in the event. The workflow asks git for both, and answers Not known when one is not there.
- They do not say what the runner will hold tomorrow. The versions of Node and git are those of the day the page was read.

## On GitLab, or on a laptop

It is one command, with git and Node and nothing else:

```sh
node .gatecheck/check/scripts/change-check.ts --base <the branch the change enters> --head <the change> --html result.html
```

On a laptop this is how every run so far was made. On GitLab: not tried.

## See it run

`node --test gate/test/change-workflow.test.ts` runs the workflow file's steps one by one, for changes that need no
statement. The makers' live run also makes statements, so it needs the paid part. Two git repositories in a temporary folder (the client's, and the developer's clone), the steps of the workflow file
started one by one, and twelve kinds of change, each with the answer it must get; the first six under both example
maps, so 18 runs. It uses no AI: the script writes the calls and hands them to the developer's tool. Two log lines are
written by the script and not by the tool, and it says which: a change by the AI in a closed folder (the tool refuses
that call, so it never writes such a line under the same map), and work done inside an approval that has ended since.
