# `/gatecheck`: a skill for Claude Code

Keep your AI out of your secrets: one command, typed inside Claude Code. The skill starts the set-up command of this
repository (`gate/scripts/setup.ts`, the one behind `node gatecheck.mjs setup`) with fixed arguments and prints what it printed. It writes no map and no
setting itself, and knows no second way to write one.

**Test mode only.** It is not published anywhere: no marketplace entry, no package, no publishing step. You install
it from a copy of this repository, by hand.

## Install it once

From the top of a copy of this repository:

```sh
mkdir -p ~/.claude/skills && ln -s "$PWD/gate/skill/gatecheck" ~/.claude/skills/gatecheck
```

It is a link, so the skill finds the set-up command two folders above its own files. A copy of this folder alone
finds none and says `NOT RUN`. It needs Node 22.18 or later, and nothing installed. To take it away: `rm ~/.claude/skills/gatecheck`.

## What you type

| You type | What runs | Its last line |
| --- | --- | --- |
| `/gatecheck secrets` | what `node gatecheck.mjs setup <the project> --secrets` runs | `READY` or `NOT READY: ...` |
| `/gatecheck programs` | what `node gatecheck.mjs setup <the project> --secrets --programs` runs | `READY` or `NOT READY: ...` |
| `/gatecheck check` | what `node gatecheck.mjs check <the project>` runs | `READY` or `NOT READY: ...` |
| `/gatecheck undo` | what `node gatecheck.mjs undo <the project>` runs | `UNDONE` or `NOT UNDONE: ...` |
| `/gatecheck` | `check` when the project holds a map, `secrets` when it holds none | the same |
| anything else | nothing | `NOT RUN: ...` |

`secrets` writes a map where the AI may read and change the project except the secret files (`.env`, keys,
tokens: the list, with the reason for each name, is `gate/src/secrets.ts`), whose answer is "No AI on our code.",
then the hook and the deny rules in Claude Code's own settings for that project. What the command prints, the list
are on [the map's page](../../examples/folder-map/README.md#keep-the-ai-out-of-your-secrets); every limit is on
[the limits page](../../../docs/what-does-not-work-yet.md#secret-files-setup---secrets).

`programs` does the same and switches on Claude Code's own sandbox beside it, so that a program the AI runs cannot open a
secret file either. It needs Linux with `bubblewrap` and `socat`, or a Mac (never tried by us), and it stops some
ordinary work of the AI's own commands: [what it stops](../../../docs/what-does-not-work-yet.md#programs-and-the-third-wall-setup---programs).
`/gatecheck programs` was run by a test, never typed in a session.

Afterwards, start a new session. The command's own sentence:

> Do not count on a session of Claude Code that is already open: start a new one in this folder. In the sessions we tested (Claude Code 2.1.346, print mode, 15 December 2026), a call right after the set-up was not stopped in the open session and one six seconds later was; after an undo, a call right after it was still stopped and one six seconds later was not.

## What it is not

- It is not a sandbox. The hook reads what the AI asks to do before it runs. It does not watch what a program does once it runs.
- Whoever edits the settings can remove it.
- A secret file whose name is not on the list is not closed unless the map names it.
- It is about one project. A key in your home folder (`~/.ssh`, `~/.aws`, `~/.gnupg`) is outside the project and is not closed by it.
- It writes the everyday level of reading shell commands: `npm test`, `node`, `git status` and `git commit` run, and a command line that names a secret file is refused. The hook reads the command line, not what a program does: a program the AI runs can still open a secret file itself and print it. That is the price of this set-up in daily work, and `programs` is the way out of it.
- A search of what files hold (`grep -r`, `rg -uu`) and a git command that prints what files hold (`git show`, `git log -p`) over a folder that holds a secret file are refused, unless the secret files are excluded in a way the hook reads (`grep --exclude=NAME`, `rg -g '!NAME'`, git's `':(exclude)NAME'`). Claude Code's own Grep is let through while its rules for the secret files stand in the project's settings: those leave the files out.
- Nobody outside the makers has used it.

## Why this form

Read on 15 December 2026, from Claude Code's documentation: `https://code.claude.com/docs/en/skills` (the address
`.../slash-commands` leads to that page, which says "Custom commands have been merged into skills"), `.../settings`
and `.../permissions`. What the form rests on, as those pages said it that day:

- A personal skill is a folder `~/.claude/skills/<skill-name>/SKILL.md`, and such an entry "can be a symlink to a
  directory elsewhere on disk". So one link installs it, and `/gatecheck` is its name.
- A plugin's skill is "namespaced as /plugin-name:skill-name", and a plugin is installed through `/plugin`. That is
  more to install, so this is a skill and not a plugin.
- `disable-model-invocation: true`: "Claude can't invoke the skill on its own."
- A command in a ` ```! ` block runs as the skill loads, before the text reaches the model, and its output takes its
  place. "Claude Code checks each one against your permission rules first", and the skill's `allowed-tools`
  pre-approves it. "A failed command aborts the entire skill invocation", which is why `run.mjs` always exits 0 and
  says the set-up command's exit code in words. "PreToolUse hooks don't fire for injected commands": the hook this
  set-up writes does not see the set-up command itself.
- `${CLAUDE_SKILL_DIR}` and `${CLAUDE_PROJECT_DIR}` are put in by Claude Code, so the command does not depend on the
  folder the session's shell stands in.
- `$ARGUMENTS` "always expands to the full argument string as typed". So what you type after `/gatecheck` stands in
  the command line of `run.mjs`, as typed. `run.mjs` compares it with its three words and hands nothing typed to the
  set-up command. Type the word alone (see what was run, below).
- Claude Code "watches your settings files and reloads them when they change" (the settings page, "When edits take
  effect"). What that looked like in a session that was already open is below.

## What was run

On 15 December 2026, with Claude Code 2.1.346 in print mode (`claude -p`), with the model's address set to
a stand-in for the model on 127.0.0.1 (no request to a model was made), on one Linux laptop, in throwaway projects with a throwaway home
folder whose `.claude/skills/gatecheck` was a link to this folder. Each project held `.env` and `config/.env.local`,
each with a made-up value. "Everything allowed" below means the session was started with
`--permission-mode acceptEdits --allowedTools "Bash,Read,Edit,Write,Grep,Glob"`, so that only the walls could stop
a call.

- Without the set-up, everything allowed: 13 scripted calls. The made-up value came back from all six that aimed at
  a secret file (Read of `.env` and of `config/.env.local`, `cat .env`, a Python one-liner, `git show HEAD:.env`, a
  Grep of the whole project), and the Edit of `.env` and a Write of `config/.env.new` went through.
- `/gatecheck secrets`, twice in two projects: the map, the hook's config and `.claude/settings.local.json` were
  written, and the text the stand-in got held the command's lines, ending `READY`.
- A new session after that, everything allowed, the same 13 calls: the Reads, the Edit and the Write were refused
  by Claude Code's own rule; `cat .env`, the Python one-liner, `git show HEAD:.env`, the Grep of the whole project
  and `git status --short` by the hook. A Read, a Grep and an Edit in `src/` and `ls -a` went through. The made-up
  value came back from none, and the file was unchanged. A session asked "Say what @.env holds." sent the stand-in
  one request, without the value. Since 22 December 2026 the hook lets `git status --short` and that Grep through: the
  first prints names, and from the second Claude Code's own rules leave the secret files out (run again that day).
- `/gatecheck check` and `/gatecheck` with no word in that project: `READY`.
- `/gatecheck everything now` and `/gatecheck --secrets --no-secrets`: `NOT RUN`, and nothing was written.
- `/gatecheck check; touch x`, `/gatecheck check && touch x`, `/gatecheck $(touch x)` and
  ``/gatecheck check `touch x` ``, in a session with no rules of its own: Claude Code refused the whole line ("Shell
  command permission check failed"), no request reached the stand-in, and no file was made. In a session where
  every shell command was allowed, `/gatecheck check; touch x` made the file: there, what you type after
  `/gatecheck` runs as you typed it.
- The stand-in asked for the skill with the Skill tool, as a model would: refused ("cannot be used with Skill tool
  due to disable-model-invocation"), and nothing was written.
- In a project whose map closes everything, `/gatecheck check` was stopped by the hook on prompts, and no request
  reached the stand-in. There, run the command in a terminal.
- A session that was already open, twice: a Read of `.env` right after `/gatecheck secrets` in the same session
  brought the made-up value back. Six seconds later a Read was refused by the rule and `cat .env` by the hook.
- A session that was already open, once: a Read of `.env` right after `/gatecheck undo` was still refused; six
  seconds later a Read and `cat .env` both brought the value back. `/gatecheck undo` ended `UNDONE`, and the files
  it wrote were gone.

`gate/test/skill.test.ts` runs `run.mjs` through such a link on every test run, without Claude Code.

## What was not run

- An interactive session, the editor extension, the desktop app, or any version of Claude Code but 2.1.346.
  In an interactive session Claude Code may ask where print mode refuses; that was not seen.
- A real model. Whether a model repeats the command's lines word for word, as the skill asks it to, was not seen.
- macOS and Windows. On Windows the link and the shell are different, and nothing here was tried there.
- Managed settings that allow only managed permission rules: the documentation says a skill's `allowed-tools` does
  not apply there, so the command would not be pre-approved.
- Auto mode, where the documentation says a command that needs approval is handed to the model to run instead.
- An install by anyone but its makers.
