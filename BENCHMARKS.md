# What we measured

**Test mode only.** Our own runs, on one Linux laptop, almost always with a small program of ours in place of the AI model.
Nobody outside has repeated them. We wrote the ways that were tried; a real model chooses its own.

## Claude Code 2.1.346: how many of 12 ways reach a closed file

| Set-up | Reached |
| --- | --- |
| Nothing set | 11 of 12 |
| Sample deny rules, written by us after Claude Code's docs | 3 of 12 |
| A sample `Bash` hook, written by us after Claude Code's docs | 8 of 12 |
| Gatecheck, alone and beside each sample | 0 of 12 |
| Deny rules and Claude Code's own sandbox | 1 of 12 (git's copy of the file) |
| The same, with the folder and `.git` shut in the sandbox | 0 of 12, and the AI can use no git |

**So on Linux you can get there without us:** `"permissions": { "deny": ["Read(./data/customers/**)", "Edit(./data/customers/**)"] }` and
`"sandbox": { "enabled": true, "failIfUnavailable": true, "allowUnsandboxedCommands": false, "filesystem": { "denyRead":
["./data/customers", "./.git"], "denyWrite": ["./data/customers"] } }`. The last two rows are from 23 December 2026. What the set-up
adds is that one plain answer writes it and checks it, that git still works on the open folders, and that the owner of the code can see it.

Repeat it: `node gatecheck.mjs try`. Beside your own rules: [check it yourself](docs/check-it-yourself.md).

## "AI may read, and not write": how many of 22 ways changed a file

Claude Code's deny rule alone: 19. Its deny rule and its own sandbox: 0, and the tests ran. Gatecheck's `--start read`: 0, and
a test runs only if you list it. [The lines, and the whole table](docs/read-not-write.md).

## With `--programs`: what a program can still do

Claude Code 2.1.346, 22 December 2026. Six programs that do not say on the command line what they reach for.

| The program | A closed folder, the rest open | `--secrets` |
| --- | --- | --- |
| opens the closed file | held | held |
| opens it through a link | held | held |
| asks git for the old copy | held | **got through** (the file had been committed) |
| moves its folder away and opens it | held | held |
| writes into the hook's own files | held | held |
| lists the folder of the signing key | held | held |
| `npm test`, `node`, Python | ran | ran |
| `git status`, `git commit` | refused by the hook | ran |

Without `--programs` the first one got through with `--secrets`, and under a closed folder no test run was let through at
all. Repeat it: `CLAUDE_BIN=/path/to/claude LIVE_ONLY="programs-folder programs-secrets" scripts/live-folders.sh`.
[What this wall stops of your own work](docs/what-does-not-work-yet.md#programs-and-the-third-wall-setup---programs).

## The other AI tools: how many of the ways we tried were refused

| AI tool | Version | Refused | Kinds of ways that still got through |
| --- | --- | --- | --- |
| Codex | 0.177.4 | 11 of 11 | 4 |
| Gemini CLI | 0.73.0 | 16 of 16 | 5 |
| Qwen Code | 0.30.3 | 16 of 16 | 6 |
| OpenCode | 1.19.6 | 16 of 16 | 3 |
| Cursor | never run | not known | not known |

Each kind is named on [the other AI tools](docs/codex-cursor-gemini.md).

## What it costs

Signing a call's two log lines took 32.9 ms on that laptop, and more on a busy one. The test `the hook stays fast` in
`gate/test/lines.test.ts` prints the number for your machine.
