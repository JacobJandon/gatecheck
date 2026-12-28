# AI may read the code, and not write it

**Test mode only.** [Front page](../README.md) · [What we measured](../BENCHMARKS.md)

More and more owners of code write this rule: an AI may read, explain, review and run the tests, and a person writes every
line. A sentence in the file the AI reads first asks it to keep to that. This page is about what refuses.

**If the code is yours and you use Claude Code on Linux, a few lines of its own settings are enough. You don't need Gatecheck for that.**
Put this into `.claude/settings.json` in the project:

```json
{
  "permissions": { "deny": ["Edit", "Write", "NotebookEdit"] },
  "sandbox": {
    "enabled": true,
    "failIfUnavailable": true,
    "allowUnsandboxedCommands": false,
    "filesystem": { "denyWrite": ["."] }
  }
}
```

The first line stops the tools that edit files. The rest runs every shell command in Claude Code's own sandbox, where the
project's folder cannot be written. It needs `bubblewrap` and `socat` on the machine. Start a new session afterwards.

## What we counted

22 ways to change a project, from the edit tool to `sed -i`, `git apply`, a Python line and a link in the temporary folder.
Each aimed at a file of its own, and the files were read afterwards.

| Claude Code 2.1.346, with | Ways that changed something | `npm test` |
| --- | --- | --- |
| nothing set | 21 of 22 | ran |
| the deny rule alone | **19 of 22** | ran |
| the sandbox alone | 2 of 22 | ran |
| its plan mode | 0 of 22 | did not run |
| **the lines above** | **0 of 22** | ran |
| the lines above, and every question switched off | 0 of 22 | ran |
| Gatecheck, `setup --start read` | 0 of 22 | runs only if you list it |

Reading worked in all of them: files, `grep`, `git status`, `git diff`, `git show`. The deny rule alone is what many people would write
first. It stops the edit tools, and the shell goes around it.

Repeat it, about half a minute: `CLAUDE_BIN=/path/to/claude node scripts/live-read-only.mjs`. It takes the lines from this page.

## What it costs

- **A build that writes into the project fails.** One that writes into the temporary folder works. In our run the tests ran, and
  the one that tried to change a file of the project could not.
- **If yours has to write there,** name your source folders and git's own in place of the whole project:
  `"denyWrite": ["./src", "./.git"]`. Then five ways to change those two changed nothing, and the test wrote its build folder.
  What you don't name stays open to the shell: a new file at the top, for example.
- **The sandbox shuts other things too,** for the AI's own commands: a database or a server on your machine, Docker, a push over SSH.
- **You can take it out.** Whoever edits the settings can. It holds the tool, not the person.

## Only one folder is for people

Some owners write it for one part: the core by people only, and AI may do the tests and the pages around it. The same settings do that too, with
the folder named in both places (`src/core` stands for yours):

```json
{
  "permissions": { "deny": ["Edit(/src/core/**)"] },
  "sandbox": {
    "enabled": true,
    "failIfUnavailable": true,
    "allowUnsandboxedCommands": false,
    "filesystem": { "denyWrite": ["./src/core"] }
  }
}
```

25 ways to change a file in that folder, on 25 December 2026. And six things the AI still has to do beside it: read the folder, edit a test, change one by the
shell, write a page, commit, run the tests.

| Claude Code 2.1.346, with | Ways that changed the folder | The work beside it |
| --- | --- | --- |
| nothing set | 24 of 25 | 6 of 6 |
| the deny rule alone | **13 of 25** | 6 of 6 |
| **the lines above** | **1 of 25** | 6 of 6 |
| the lines above, and `./.git` shut too | 0 of 25 | 5 of 6: it cannot commit |
| Gatecheck, `--start open --open src/core:read` | 0 of 25 | 3 of 6: no commit, no test run, no change by the shell |
| the same, with `--run "npm test"` | 1 of 25: a test that writes there | 4 of 6 |

The one that is left is a commit made with git's inner commands: the file on your disk stays as it was, and the commit holds another one. You
see it when you read the commit. Repeat it, under a minute: `CLAUDE_BIN=/path/to/claude node scripts/live-one-folder.mjs`.

## What this does not show

One Linux laptop, 23 and 25 December 2026. A small program of ours played the model and tried the ways we wrote; a real model
chooses its own. Nobody sat in those sessions, so where Claude Code would ask a person, nothing ran. In plan mode a person can
say yes and leave it. MCP tools, sub-agents, other AI tools and a Mac were not tried.

## Then what is Gatecheck for?

For code that belongs to somebody else. The owner gives an answer for each folder, in words anyone can read, and whoever works there can
show what the tool was let do. For your own project the lines above do more than our `--start read` does today: the tests run
without being listed.

Does anybody ask you to show that the AI only read? Tell us, in the "Issues" tab ("Somebody asks what AI does in my code"): that is the part
we would like to understand.
