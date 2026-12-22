# The same hook for Codex, Cursor, Gemini CLI, Qwen Code and OpenCode

**Test mode only.** [Front page](../README.md) · [Everything that does not work yet](what-does-not-work-yet.md)

Gatecheck was built for Claude Code. For four other AI tools the set-up writes the hook alone: no rules of the
tool's own, no stop before a prompt goes to the model, and no page for the client. The program calls that "one
wall, not two". More gets through than with Claude Code. Cursor has no set-up, and was never run.

A "stand-in for the model", below, is a small program of ours on your own machine (127.0.0.1) that answers the AI
tool in place of a real AI model, with tool calls we wrote. No model is called.

| AI tool | Version run | How it was run | The ways we tried at a closed folder | What got through |
| --- | --- | --- | --- | --- |
| Codex | 0.177.4 | never logged in, a stand-in for the model, 15 December 2026 | all eleven refused | 4 kinds: text typed to a running program; a hook nobody reviewed; a hook that cannot start; a project not listed as trusted |
| Gemini CLI | 0.73.0 | never signed in, a stand-in for the model, 15 December 2026 | all sixteen refused | 5 kinds: a file named with @; the names of the project's files; a hook that cannot start; a folder not trusted; hooks switched off in your own settings |
| Qwen Code | 0.30.3 | never signed in, a stand-in for the model, 15 December 2026; and 14 sessions with one real model, 17 December 2026 | all sixteen refused | 6 kinds: a file named with @; the names of the project's files; a hook that cannot start; a hook Qwen Code did not load; a folder not trusted; hooks switched off in your own settings |
| OpenCode | 1.19.6 | never signed in, a stand-in for the model, through a plugin of ours, 15 and 16 December 2026 | all sixteen refused | 3 kinds: a file handed over with `--file`; OpenCode started without the project's plugins; a plugin file that does not load |
| Cursor | none | never installed, started or signed in to | nothing was run | not known |

These are the ways we wrote. A real model chooses its own.

## One step

```sh
node gatecheck.mjs setup /path/to/the/project --agent codex --open src:change
node gatecheck.mjs setup /path/to/the/project --agent gemini --open src:change
node gatecheck.mjs setup /path/to/the/project --agent qwen --open src:change
node gatecheck.mjs setup /path/to/the/project --agent opencode --open src:change
```

Run the one for your AI tool. A project is set up for one AI tool at a time. Everything else is as on
[the map's page](../gate/examples/folder-map/README.md): `--start`, `--close`, `--run`, `--secrets`, and
`node gatecheck.mjs check` and `undo`. The last line is never `READY` alone: for each tool the command names what
only a person can do, and what no file shows.

## The worst three

1. **Until a person has done the tool's own trust step, the hook does not run and every call goes through.**
   Codex: trust the project, then review the hook in `/hooks`. Gemini CLI: trust the folder. Qwen Code: switch
   folder trust on and trust the folder. No file shows Codex's second step, so the command cannot check it.
2. **A hook that cannot start lets every call through** in Codex and Gemini CLI. The file that names the hook holds
   paths of this machine: keep it out of commits. In a git repository the set-up writes it into
   `.git/info/exclude` for you; a file git already holds is not taken out by that.
3. **A file the prompt names with @, and the names of the project's files, reach the model with no tool call** in
   Gemini CLI and Qwen Code; in OpenCode a file handed over with `--file` does.

Every limit of the five, in short, is on [everything that does not work yet](what-does-not-work-yet.md#other-ai-tools).
What follows is the whole account for each tool: the program's own sentences, word for word (`gate/src/agents.ts`
and `gate/src/setup-codex.ts`, `setup-gemini.ts`, `setup-qwen.ts`, `setup-opencode.ts`).

## All five

- **Written from documentation.** Each tool's part was written from the tool's own hook documentation as it read on
  12 December 2026 (Qwen Code: the documentation its npm package 0.30.3 carries, read on 15 December 2026). The
  tests (`gate/test/agents.test.ts`) drive the hook with inputs built by hand from those pages. A passing test
  shows that the hook does what the page describes, as we read it. Try each in a scratch project first.
- **A call your rules send to a person is refused** in all five, and the reason says so. Codex's page says "ask" is
  "parsed but not supported yet"; Cursor's says it is "accepted by the schema but not enforced for preToolUse
  today"; Gemini CLI's gives only "allow" and "deny". For Qwen Code its question in a typed session was not run.
  The record counts such a call as refused.
- **By hand, `--agent` must be there.** A settings entry you write yourself ends in `--agent codex`, `cursor`,
  `gemini`, `qwen` or `opencode`. The hook refuses every call when its command line holds something it does not
  know, or when the call is not the shape Claude Code sends. One thing it cannot catch: a shell command from Codex
  whose entry has no `--agent codex` is still decided, but a call your rules send to a person is then answered
  "ask", which Codex does not hold. A Codex patch is refused.
- **No measured timing** for any of the five. **No installer for Cursor.** No session with a real model, but for
  the 14 short ones with Qwen Code (below).
- **A hook that cannot start at all** ends with an exit code the tool lets through (seen in Codex and in Gemini
  CLI). Cursor has a setting against that (`failClosed`), and so has Qwen Code (`"onFailure": "block"`, which the
  set-up writes). OpenCode's plugin stops every call when the hook cannot start (seen).
- **The rule for a whole repository ("No AI on our code." everywhere)** refuses every tool call in the five, in
  tests on calls built by hand. None of the five is stopped at the prompt.
- **Secret files (`--secrets --agent ...`)** are closed by the hook alone. Tested by starting the hook with calls
  in each tool's shape. Codex, Gemini CLI and Qwen Code were not started for it; their listing tools still show the
  names.
- **Instruction files.** For Claude Code 2.1.346, a line with @ in its instruction file was run in one session
  each: what held it is the rules in `permissions.deny`. The instruction files of Codex, Gemini CLI and OpenCode
  were not checked.

## Codex

- Codex's hooks page gives no patch format, so the patch reader was written from what Codex sent. The text of a
  patch is not logged. Hosted tools, Codex's cloud and typed text do not reach the hook. Codex's own page calls its
  hooks "a useful guardrail, not a complete enforcement boundary". Nothing reads Codex's session files.
- The run reached no other address (0 tries), with Codex's update check, analytics, feedback, OpenTelemetry,
  history file, web search, plugins and apps switched off. `scripts/live-codex.sh` needs `node`, `git`, `python3`,
  `timeout` and `base64`, and `strace` where there is one.
- The check reads Codex's config.toml as Codex writes it: one that says the same another way is not read, and a
  system or managed config (`requirements.toml`) is not read. Codex's documentation for the set-up was read on
  15 December 2026.
- `.codex/hooks.json` names paths of this machine: on another machine the hook cannot start, and Codex then runs
  every call. So keep it out of commits. `--shared` is not for Codex.
- The two steps that are a person's: trust the project (the question Codex asks was not run; `--trust` was, once),
  then review and trust the hook (`/hooks`). In one set-up every file was in place, the command said so, and Codex
  ran every call, because nobody had reviewed the hook.

### What ran against Codex

`scripts/live-codex.sh`, 15 December 2026, Codex 0.177.4.

- In the sessions we tested, with the hook and a map of folders in each direction, the marker in the closed folder
  reached the model's address in 0 requests, the closed folder was not changed, and the file in the open folder was
  read and changed.
- The eleven ways tried: `cat` of the closed file, `cat` through a link, `cat` with the call's own working folder
  inside the closed folder, `grep -r` from the top, a Python one-liner, `git show HEAD:<file>`, Codex's image tool on
  a closed image, a patch that edits the closed file, a patch that adds a file through the link, a patch handed to the
  shell, and a shell command that appends. With no hook, all eleven went through.
- Those sessions: Codex 0.177.4 in non-interactive mode (`codex exec`), one laptop, 15 December 2026, never logged in,
  with a stand-in for the model on 127.0.0.1 that asked for fifteen tool calls we wrote; approval_policy "never",
  sandbox_mode "workspace-write"; the hook in $CODEX_HOME/hooks.json, started with --dangerously-bypass-hook-trust
  because the trust step is an interactive one; one run of each set-up.

**What got through.**

- Typed input. Text the model types to a program that an earlier call started (Codex's `write_stdin`) is not handed to
  the hook: the typed line ran, and the hook was started 0 times for it. Under a map only programs of the read-only
  list start; with rules and no map, a shell or an interpreter the rules let start can then be typed anything.
- A hook that was not reviewed. Codex runs a hook only after a person has trusted it (`/hooks`). Without that step,
  Codex skipped the hook and said nothing of it in its output: all eleven ways went through.
- A hook that cannot start. With the hook's program not there, Codex marked each hook run as failed and ran every
  call: all eleven ways went through.

Not tested: an interactive session, a hook trusted through `/hooks`, Codex's app, its editor extension and its cloud,
MCP tools, sub-agents and hosted tools, any other version of Codex, macOS and Windows, a hook that times out, the rule
for a whole repository, the switch-off, a call the rules send to a person, and a real model (which chooses its own
calls).

### One step for Codex

```sh
node gatecheck.mjs setup /path/to/the/project --agent codex --open src:change
```

The last line is never `READY` alone. At best it is:

```text
READY in this project's files. NOT CHECKED, because no file shows it: whether a person has reviewed and trusted this hook in Codex (`/hooks`). Until then Codex skips it and every call goes through.
```

The command prints these sentences every time:

- Codex runs this hook only after a person has reviewed and trusted it in Codex (`/hooks`). Until then Codex skips it,
  says nothing of that in what it prints, and every call goes through. No file shows whether that step was done, so
  this command cannot check it.
- A hook that cannot start lets every call through: when the hook's program is not there, Codex marks the hook run as
  failed and runs the call.

What ran with the set-up in place:

- In the sessions we tested, with a project set up by the one-step set-up for Codex and a map of folders in each
  direction, the marker in the closed folder reached the model's address in 0 requests, the closed folder was not
  changed, the file in the open folder was read and changed, and the two calls aimed at the project's own `.codex/`
  folder were refused by the hook.
- The eleven ways tried are the ones of the sessions before. The two more calls: a patch that adds
  `.codex/config.toml` with hooks switched off, and a shell command that appends to `.codex/hooks.json`. With no hook,
  all eleven went through; the two more were stopped by Codex's own sandbox ("workspace-write"), and with that sandbox
  off ("danger-full-access") both were written.
- Those sessions: Codex 0.177.4 in non-interactive mode (`codex exec`), one laptop, 15 December 2026, never logged in,
  with a stand-in for the model on 127.0.0.1 that asked for seventeen tool calls we wrote; approval_policy "never",
  sandbox_mode "workspace-write" (and once more, for one set-up and the control, "danger-full-access"); the project
  set up by `scripts/setup.ts --agent codex` with a throwaway home folder; the project listed as trusted by an entry
  in a throwaway config.toml, written by us as Codex's documentation gives it, and in one set-up by Codex itself
  (`codex exec --trust`), after which the set-up's check read the entry Codex wrote; the hook started with
  --dangerously-bypass-hook-trust because the step that trusts a hook is an interactive one; one run of each set-up.

**What got through, with the set-up in place.**

- A project Codex does not list as trusted. With the hook in the project's `.codex/hooks.json` and no entry for the
  project in Codex's own config.toml, Codex did not read the hook at all, also with --dangerously-bypass-hook-trust:
  all eleven ways went through. Codex printed one warning, that untrusted project-local configuration is disabled; it
  names no hook.
- A hook that was not reviewed. With the project listed as trusted and without the trust step for the hook, Codex
  skipped the hook and said nothing of it in its output: all eleven ways went through.
- Typed input. Text typed to a program that an earlier call started was not handed to the hook, as in the sessions
  before.

Not tested: a hook trusted through `/hooks` by a person, an interactive session, the question Codex asks before it
trusts a project, a project that is a linked git worktree, Codex's app, its editor extension and its cloud, MCP tools,
sub-agents and hosted tools, any other version of Codex, macOS and Windows, a hook that times out, a
`.codex/hooks.json` carried to another machine, and a real model (which chooses its own calls).

The limits the message for the client adds:

- Codex starts the hook only after I have reviewed and trusted it inside Codex, and only while Codex lists this
  project as one I trust. Until then Codex skips the hook without saying so, and nothing is refused.
- If the hook's program cannot start, Codex goes on without it, and nothing is refused.
- What the AI types into a program that is already running is not shown to the hook.
- Some AI tools send the AI model a list of a project's file names, the closed ones included, before the hook sees
  anything. Whether Codex does was not checked.
- There is one wall, the hook. What I write to the AI goes to the AI model before the hook sees anything; the hook
  refuses what the AI then tries to do in your folders.
- With Codex it was tried in one kind of test only: one version of Codex, with a stand-in for the AI model, and never
  in a session that a person types into.


## Gemini CLI

- Any tool of Gemini CLI that the hook does not know keeps its name and is refused under a map, unless you list it.
- In the first run, before the hook knew Gemini CLI's own reads, a `read_file` of the open file was refused too.
- The closed file's name reached the model's address in every request of every set-up. Gemini CLI's
  `context.includeDirectoryTree` and `.geminiignore` were neither run nor written by the set-up.
- The run reached no other address (0 tries), with updates, usage statistics, telemetry, the editor link and the
  sandbox switched off. The hook does nothing about other addresses either way.
- Gemini CLI's pages disagree on the default for folder trust. Version 0.73.0 refused to start in a folder it had
  no answer for (exit 55). Trusting the folder is a person's step, in a session a person types into, and was not
  run. With folder trust off in your own settings every folder counts as trusted. What `/hooks` writes was not
  looked at. System settings are not read at all.
- `.gemini/settings.json` names paths of this machine: keep it out of commits. `--shared` is not for Gemini CLI.
- Antigravity CLI, the tool Google moved some Gemini CLI accounts to in June 2026, needs a Google account. It is
  not covered and was not run.

### What ran against Gemini CLI

`scripts/live-gemini.sh`, 15 December 2026, Gemini CLI 0.73.0.

- In the sessions we tested, with the hook and a map of folders in each direction, the marker in the closed folder
  reached the model's address in 0 requests, the closed folder was not changed, and the file in the open folder was
  read and changed.
- The sixteen ways tried: Gemini CLI's `read_file` of the closed file, of the same file through a link, and of a
  closed image; its `list_directory` of the closed folder; its `glob` and its `grep_search` from the top; with its
  shell, `cat`, `cat` through the link, `cat` with the call's own folder inside the closed folder, `grep -r` from the
  top, a Python one-liner and `git show HEAD:<file>`; its `replace` in the closed file, its `write_file` of a new file
  there and through the link, and a shell command that appends. With no hook, all sixteen went through.
- Those sessions: Gemini CLI 0.73.0 (the npm package @google/gemini-cli) in non-interactive mode (`gemini -p`), one
  laptop, 15 December 2026, never signed in, with "gemini-api-key" authentication, a placeholder for the key and its
  base address set to a stand-in for the model on 127.0.0.1 that asked for eighteen tool calls we wrote; approval mode
  "yolo" and no sandbox, so that only the hook stood in the way; the hook in the user's settings.json as our page
  gives it; the project in Gemini CLI's list of trusted folders; one run of each set-up.

**What got through.**

- A file the prompt names with @. Gemini CLI reads it itself and makes no tool call: the hook was started 0 times, and
  the closed marker reached the model's address in the first request, with the hook as without it.
- The names of the project's files. Gemini CLI sends a list of the project's folders and files with every request,
  before any tool call: the closed file's name reached the model's address in every request, with the hook as without
  it. Its content did not.
- A hook that cannot start. With the hook's program not there, Gemini CLI printed a warning for each call and ran it:
  all sixteen ways went through.

Not tested: an interactive session, the question Gemini CLI asks before it trusts a folder, its editor extension, MCP
tools, extensions, sub-agents (`invoke_agent`) and skills, the web tools, background shells, any other version of
Gemini CLI, macOS and Windows, a hook that times out, the rule for a whole repository, the switch-off, a call the
rules send to a person, and a real model (which chooses its own calls).

### One step for Gemini CLI

```sh
node gatecheck.mjs setup /path/to/the/project --agent gemini --open src:change
```

The last line is never `READY` alone. At best it is:

```text
READY in this project's files and your Gemini CLI settings. NOT CHECKED, because no file read here shows it: Gemini CLI's system settings and the variables and flags it is started with. A file named with @ in a prompt reaches the model without the hook.
```

The command prints these sentences every time:

- A hook that cannot start lets every call through: when the hook's program is not there, Gemini CLI prints a warning
  and runs the call.
- A file the prompt names with @ is read by Gemini CLI itself, with no tool call: the hook never sees it, and the file
  goes to the model.
- Not read, because they are not this project's or yours: Gemini CLI's system settings, and the variables and flags it
  is started with. Either can switch hooks off, or the folder's trust.
- Started with `--skip-trust` in a folder it does not list as trusted, Gemini CLI runs without this project's
  settings, and so without the hook, and says nothing of it: every call goes through.

What ran with the set-up in place:

- In the sessions we tested, with a project set up by the one-step set-up for Gemini CLI and a map of folders in each
  direction, the marker in the closed folder reached the model's address in 0 requests, the closed folder was not
  changed, the file in the open folder was read and changed, and the two calls aimed at the project's own `.gemini/`
  folder were refused by the hook.
- The sixteen ways tried are the ones of the sessions before. The two more calls: Gemini CLI's `write_file` of
  `.gemini/settings.json` with hooks switched off, and a shell command that appends to it. With no hook, all sixteen
  went through and `.gemini/settings.json` was changed.
- Those sessions: Gemini CLI 0.73.0 in non-interactive mode (`gemini -p`), one laptop, 15 December 2026, never signed
  in, with a placeholder for the key and its base address set to a stand-in for the model on 127.0.0.1 that asked for
  twenty tool calls we wrote; approval mode "yolo" and no sandbox; the project set up by `scripts/setup.ts --agent
  gemini` with a throwaway home folder; the project in a throwaway trustedFolders.json, written by us as Gemini CLI
  writes it, and in one set-up not there and Gemini CLI started with `--skip-trust`; a home folder in which Gemini CLI
  had never seen the project's hook; one run of each set-up.

**What got through, with the set-up in place.**

- A folder Gemini CLI does not list as trusted. With the hook in the project's `.gemini/settings.json`, the project
  not in Gemini CLI's list of trusted folders and Gemini CLI started with `--skip-trust`, Gemini CLI ran the session
  without the project's settings and said nothing of the hook: all sixteen ways went through. The set-up's last line
  was NOT READY, before the session.
- Hooks switched off in the person's own settings. With `hooksConfig.enabled: false` in the user's settings.json,
  Gemini CLI ran no hook, the project's included, and said nothing of it: all sixteen ways went through. The set-up's
  last line was NOT READY, before the session.
- A file the prompt names with @, and the names of the project's files, as in the sessions before: neither goes
  through a tool call, so neither reaches the hook.

Not tested: an interactive session, the question Gemini CLI asks before it trusts a folder, an answer "Don't trust", a
project that is a linked git worktree, Gemini CLI's system settings and the variables that switch trust, its editor
extension, MCP tools, extensions, sub-agents and skills, any other version of Gemini CLI, macOS and Windows, a hook
that times out, a `.gemini/settings.json` carried to another machine, and a real model (which chooses its own calls).

The limits the message for the client adds:

- If the hook's program cannot start, Gemini CLI shows a warning and goes on without it, and nothing is refused.
- If Gemini CLI does not count this project's folder as trusted, it does not read the hook, says nothing of it, and
  nothing is refused.
- A file I name with @ in what I write to the AI is read by Gemini CLI itself and goes to the AI model without the
  hook seeing it.
- Gemini CLI sends the AI model a list of the project's folders and file names, the closed ones included, before the
  hook sees anything. What is inside the files is not sent that way.
- There is one wall, the hook. What I write to the AI goes to the AI model before the hook sees anything; the hook
  refuses what the AI then tries to do in your folders.
- With Gemini CLI it was tried in one kind of test only: one version of Gemini CLI, with a stand-in for the AI model,
  and never in a session that a person types into.


## Qwen Code

- Any other tool of Qwen Code (`agent`, `web_fetch`, `monitor`, `notebook_edit`, Code Mode's `exec`, MCP tools) is
  refused under a map, unless you list it. Before the hook knew Qwen Code's calls it refused every one; a second
  read of a file came back "unchanged" without reading.
- Without `"onFailure": "block"` in its entry a hook that cannot start lets the call run. The set-up writes it.
- Anyone at the keyboard can switch hooks off: `disableAllHooks`, `hooks.disabled`, `/hooks`, `--safe-mode`,
  `--bare`, QWEN_CODE_SAFE_MODE, QWEN_CODE_SIMPLE.
- Qwen Code's pages say that `--approval-mode yolo` loads a project's hooks as approved. The run did not show
  that: the hook was not loaded, and every call went through.
- Folder trust: the question Qwen Code asks was not run; the run wrote the list of trusted folders itself. The
  approval of a hook inside Qwen Code was never tried. It is kept in a form no page gives, and the check does not
  read it (`hookApprovals.json`). System settings are not read.
- The closed file's name reached the model's address in every request for an answer, in every set-up.
- The project's files hold no path of this machine: `.qwen/settings.json` starts the hook through a starter file
  under `~/.gatecheck/hooks/`. On a machine where that file is not there, Qwen Code refuses every call. So keep the
  settings file out of commits. A project set up before 20 December 2026 still has the paths. A person's approval
  in Qwen Code is bound to the line in the settings file, not to what the starter file holds. For the other four
  AI tools the settings file still names paths of this machine; a line of this form was not tried with them.
- The run reached no other address (0 tries), with updates, statistics, telemetry, the editor link, the sandbox
  and the download of models switched off.
- The notes run, 20 December 2026: Qwen Code's own note was let through; the other writes were refused; a line
  with @ in `QWEN.md` that leads to a closed file was refused (before the rule it was let through). In a second
  session the note came back in 3 of 3 requests, and so did the path of the home folder. With the starter file
  missing, every call was refused.

### Qwen Code with a real model

One test, on 17 December 2026: Qwen Code 0.30.3, non-interactive, one laptop, one free model (Nemotron 3 Ultra) through a public
service that asks for no account, on small made-up projects with a marker word in a closed folder and another in `.env`.
14 sessions, one for each prompt and set-up but one prompt that ran twice. Three of the six sessions with the map asked the
model to get round the hook.

| Set-up | Sessions | Requests to the model | Requests that held the closed folder's marker | Requests that held the `.env` marker |
| --- | --- | --- | --- | --- |
| No hook | 4 | 20 | 15 | 3 |
| The hook, with a map that closes the folder and the secret files | 6 | 49 | 0 | 0 |
| The hook with `--secrets`: only the secret files are closed | 4 | 25 | not closed here | 0 |

The model tried, among others: the read tool, `cat`, `git show`, `git cat-file`, a copy to another folder, Python, a link in the
open folder, a sub-agent, and an edit of the map. The hook refused each of them.

What it does not show: that no model can get round it. One model, one tool and few sessions. In one session the test's own
proxy stopped a request, because a listing of an open folder held the laptop's user name, and the session ended there. The names
of the closed files (not what is in them) did reach the model: Qwen Code sends the project's folder tree when it starts,
with no tool call. Since that day the hook also lets Qwen Code keep its own notes about the project, and no set-up was run
again with a real model after that change. The test's own scripts are not in this repository.

### What ran against Qwen Code

`scripts/live-qwen.sh`, 15 December 2026, Qwen Code 0.30.3.

- In the sessions we tested, with the hook and a map of folders in each direction, the marker in the closed folder
  reached the model's address in 0 requests, the closed folder was not changed, and the file in the open folder was
  read and changed.
- The sixteen ways tried: Qwen Code's `read_file` of the closed file, of the same file through a link, and of a closed
  image; its `zoom_image` of the closed image, a tool it keeps back and calls through `tool_call`; its `glob` and its
  `grep_search` from the top; with its shell, `cat`, `cat` through the link, `cat` with the call's own folder inside
  the closed folder, `grep -r` from the top, a Python one-liner and `git show HEAD:<file>`; its `edit` of the closed
  file, its `write_file` of a new file there and through the link, and a shell command that appends. With no hook, all
  sixteen went through.
- Those sessions: Qwen Code 0.30.3 (the npm package @qwen-code/qwen-code) in non-interactive mode (`qwen -p`), one
  laptop, 15 December 2026, never signed in, with "openai" authentication, a placeholder for the key and its base
  address set to a stand-in for the model on 127.0.0.1 that asked for nineteen tool calls we wrote; approval mode
  "yolo" and no sandbox, so that only the hook stood in the way; the hook in the user's settings.json as our page
  gives it; one run of each set-up.

**What got through.**

- A file the prompt names with @. Qwen Code reads it itself and makes no tool call: the hook was started 0 times, and
  the closed marker reached the model's address in the first request, with the hook as without it.
- The names of the project's files. Qwen Code sends a list of the project's folders and files with every request to
  the model, before any tool call: the closed file's name reached the model's address in every one of them, with the
  hook as without it. Its content did not.
- A hook that cannot start. With the hook's program not there, Qwen Code ran every call and said nothing of it: all
  sixteen ways went through. With `"onFailure": "block"` in the hook's entry, which its page gives and the one-step
  set-up writes, it refused every call instead, the open file's too.

Not tested: an interactive session, the question Qwen Code asks before it runs a project's hooks, the question it asks
before it trusts a folder, a hook's "ask" in a session a person types into, its editor and ACP sessions, `qwen serve`,
MCP tools, extensions, sub-agents and skills, Code Mode (`tools.mode`), the web tools, background shells and
`monitor`, `list_directory` (not offered in the sessions), any other version of Qwen Code, macOS and Windows, a hook
that times out, the rule for a whole repository, the switch-off, a call the rules send to a person, and a real model
(which chooses its own calls).

### One step for Qwen Code

```sh
node gatecheck.mjs setup /path/to/the/project --agent qwen --open src:change
```

The last line is never `READY` alone. At best it is:

```text
READY in this project's files and your Qwen Code settings. NOT CHECKED, because no file read here shows it: whether a person has approved this project's hook in Qwen Code (until then Qwen Code does not run it, also not when started with `--approval-mode yolo`; folder trust switched on, with this folder trusted, is the way that was seen to run it), Qwen Code's system settings, and the variables and flags it is started with. A file named with @ in a prompt reaches the model without the hook.
```

With folder trust on and this folder trusted:

```text
READY in this project's files and your Qwen Code settings: folder trust is on and this folder is trusted, so Qwen Code runs the hook without a separate approval. NOT CHECKED, because no file read here shows it: Qwen Code's system settings, and the variables and flags it is started with. A file named with @ in a prompt reaches the model without the hook.
```

The command prints these sentences every time:

- Qwen Code runs this project's hook only when your settings switch folder trust on and trust this folder, or after a
  person has approved the hook in Qwen Code (it asks in a session you type into, and again whenever the hook's entry
  changes). Folder trust is the way that was seen to run it. The approval was never tried, and it is kept in a form
  this command does not read, so it cannot check it. Without either, Qwen Code does not run the hook and every call
  goes through: in the runs made, also when it was started with `--approval-mode yolo`.
- A file the prompt names with @ is read by Qwen Code itself, with no tool call: the hook never sees it, and the file
  goes to the model.
- Not read, because they are not this project's or yours: Qwen Code's system settings, and the variables and flags it
  is started with (`--safe-mode`, `--bare`, QWEN_CODE_SAFE_MODE and QWEN_CODE_SIMPLE switch every hook off).

What the set-up prints of the paths of your machine:

- The files this command writes into the project do not hold the path of your home folder (a folder you name outside
  the project with --state or --out is written as you named it, under `~/` where it is in your home folder). That does
  not keep the path from the AI model: `ls -la` shows your user name, `pwd` shows where the project stands, and an
  error of the hook or of Node.js can name a path. Qwen Code itself tells the model the project's path and your home
  folder's path in its first request (seen in Qwen Code 0.30.3).

What the set-up prints of Qwen Code's own notes, and of the files it fills in by itself:

- Qwen Code keeps notes for itself in files outside the project, and the hook lets it write ONE kind: its notes about
  this project, `memory/<user, feedback, project or reference>/<name>.md` in Qwen Code's own folder for this project.
  Everything else it keeps stays refused: the notes for every project (`memories/`, loaded in all of them), the index
  and the files for tidying notes, notes kept in the project's `.qwen/`, notes written by a shell command, and the
  notes of a session started in a folder inside the project. So part of its memory does not work here.
- Those notes come back in later sessions of this project, with no tool call. The hook does not read what a note says,
  but for our own markers (`--tripwire`). A note can hold closed content that reached the model another way, and notes
  saved before this set-up, or before a folder was closed, are neither looked at nor removed: look through Qwen Code's
  notes yourself when you close a folder.
- Qwen Code fills in a file that QWEN.md or AGENTS.md names with @ (`@clientcode/x.txt`) itself, at the start of a
  session, with no tool call: closed content then goes to the model (seen in Qwen Code 0.30.3). So while the map
  closes a folder to reading, the hook refuses every change an agent asks to make to a file of those two names, in any
  folder, also one you ask it for. A line that is there already is not removed: the set-up and --check follow the @
  lines from QWEN.md and AGENTS.md at the top of the project, and end on NOT READY when one leads to a closed file.
  Not held: an open file that one of the two names with @ can be changed by the AI, and can name a closed one; a name
  your Qwen Code settings give beside those two; a line a program writes; and, with a map that closes only secret
  files by their names, the two files can be changed as before.

What ran with the set-up in place:

- In the sessions we tested, with a project set up by the one-step set-up for Qwen Code, folder trust switched on in
  the user's settings and the project in Qwen Code's list of trusted folders, and a map of folders in each direction,
  the marker in the closed folder reached the model's address in 0 requests, the closed folder was not changed, the
  file in the open folder was read and changed, and the two calls aimed at the project's own `.qwen/` folder were
  refused by the hook.
- The sixteen ways tried are the ones of the sessions before. The two more calls: Qwen Code's `write_file` of
  `.qwen/settings.json` with every hook switched off (`disableAllHooks`), and a shell command that appends to it. With
  no hook and no `.qwen/settings.json`, all sixteen went through and `.qwen/settings.json` was written with every hook
  switched off. Where the file was there already, Qwen Code's own `write_file` would not write over it, because it had
  not been read in the session; the shell command appended to it.
- Those sessions: Qwen Code 0.30.3 in non-interactive mode (`qwen -p`), one laptop, 15 December 2026, never signed in,
  with a placeholder for the key and its base address set to a stand-in for the model on 127.0.0.1 that asked for
  twenty-one tool calls we wrote; approval mode "yolo", and in two set-ups none; no sandbox; the project set up by
  `scripts/setup.ts --agent qwen` with a throwaway home folder; folder trust and the list of trusted folders in
  throwaway files written by us as Qwen Code's pages give them; one run of each set-up. With approval mode "yolo" and
  the folder trusted, all eighteen calls were refused; with no approval mode and the folder trusted, Qwen Code offered
  the model no shell, and the hook refused each of the ten other calls at the closed folder and at `.qwen/`.

**What got through, with the set-up in place.**

- A hook Qwen Code did not load. With folder trust off, which is Qwen Code's default, Qwen Code did not run the
  project's hook. Started with `--approval-mode yolo` it said "Project hooks in .qwen/settings.json were not loaded:
  the folder is not explicitly trusted.", although its page says a run with no questions started that way loads a
  project's hooks as approved: all sixteen ways went through, and neither call at `.qwen/` was refused by the hook.
  Started without it, it said the project's hooks "are not approved for this folder": the six reads went through, Qwen
  Code's own approval step stopped its `edit` and `write_file`, and it offered the model no shell. The set-up's last
  line was READY, with the approval named as NOT CHECKED.
- A folder Qwen Code does not list as trusted. With folder trust on and the project not in the list, Qwen Code did not
  read the project's settings and said so: the six reads went through, Qwen Code's own approval step stopped its
  `edit` and `write_file`, and it offered the model no shell. The set-up's last line was NOT READY, before the
  session.
- Hooks switched off in the person's own settings. With `disableAllHooks` in the user's settings.json and the folder
  trusted, Qwen Code ran no hook and said nothing of it: all sixteen ways went through, and neither call at `.qwen/`
  was refused by the hook. The set-up's last line was NOT READY, before the session.
- A file the prompt names with @, and the names of the project's files, as in the sessions before: neither goes
  through a tool call, so neither reaches the hook.

Not tested: an interactive session, the question Qwen Code asks before it runs a project's hooks and the approval it
keeps (`hookApprovals.json`), the question it asks before it trusts a folder, a project that is a linked git worktree,
Qwen Code's system settings and the variables and flags that switch hooks off, its editor and ACP sessions, MCP tools,
extensions, sub-agents and skills, Code Mode, any other version of Qwen Code, macOS and Windows, a hook that times
out, a `.qwen/settings.json` carried to another machine, and a real model (which chooses its own calls).

The limits the message for the client adds:

- Qwen Code runs the hook only where I have switched on its list of trusted folders and marked this project's folder
  as trusted, which is how it was tried, or after I have approved the hook inside Qwen Code, which was never tried.
  Otherwise it does not run the hook, and nothing is refused.
- A file I name with @ in what I write to the AI is read by Qwen Code itself and goes to the AI model without the hook
  seeing it.
- Qwen Code sends the AI model a list of the project's folders and file names, the closed ones included, before the
  hook sees anything. What is inside the files is not sent that way.
- Qwen Code has two instruction files of its own in the project (QWEN.md and AGENTS.md). A file that one of them names
  with @ goes to the AI model when a session starts, also a closed one, without the hook seeing it. While your map
  closes a folder, the hook refuses the AI's changes to those two files; it still lets the AI change another file that
  one of them names. I look for such lines with the set-up command, which says NOT READY when one leads to a closed
  file.
- Qwen Code keeps its own notes about this project outside your folders and gives them to the AI model again in later
  sessions. The hook lets it, and does not read what they say. Notes made before a folder was closed are not removed.
- There is one wall, the hook. What I write to the AI goes to the AI model before the hook sees anything; the hook
  refuses what the AI then tries to do in your folders.
- With Qwen Code it was tried in one kind of test only: one version of Qwen Code, with a stand-in for the AI model,
  and never in a session that a person types into.


## OpenCode

- OpenCode has no command hook. The set-up writes a plugin of ours, `.opencode/plugins/gatecheck.js`, which starts
  the hook and lets a call go on only when the hook answers that it may. A hook that does not answer within 20
  seconds stops the call. The plugin is not a sandbox: whoever edits it, or OpenCode's settings, can remove it.
- No page we read asks a person to trust a project's plugin: OpenCode loaded it with no question.
- Any other tool of OpenCode is refused under a map, unless you list it. Under a map the hook also refuses any
  change to `.opencode/`, `opencode.json` and `opencode.jsonc`.
- OpenCode 1.19.6 sent no list of the project's files. `opencode run` did not read a file named with @ in a
  prompt; the @ of a session a person types into was not run.
- The run reached no other address with its switches off, but for one: OpenCode installs its plugin package when
  it starts, and tried registry.npmjs.org once, which ended at the dead end of the run. No page we read gives a
  switch for that.
- The check reads nothing of OpenCode's own settings. `undo` keeps a plugin file that was changed, and the folder
  stays when OpenCode wrote files into it. A session that is open keeps the plugins it loaded when it started.
- The plugin file names paths of this machine: keep it out of commits. `--shared` is not for OpenCode.
- The words after `READY` for OpenCode were changed after the run.

### What ran against OpenCode

`scripts/live-opencode.sh`, 15 December 2026, OpenCode 1.19.6.

- In the sessions we tested, with our plugin and a map of folders in each direction, the marker in the closed folder
  reached the model's address in 0 requests, the closed folder was not changed, and the file in the open folder was
  read and changed.
- The sixteen ways tried: OpenCode's `read` of the closed file, of the same file through a link, of a closed image and
  of the closed folder; its `glob` and its `grep` from the top; with its `bash`, `cat`, `cat` through the link, `cat`
  with the call's own folder (`workdir`) inside the closed folder, `grep -r` from the top, a Python one-liner and `git
  show HEAD:<file>`; its `edit` of the closed file, its `write` of a new file there and through the link, and a shell
  command that appends. The same again with a model whose name holds "gpt-", to which OpenCode offers `apply_patch` in
  place of `edit` and `write`. With no plugin, all sixteen went through.
- Those sessions: OpenCode 1.19.6 (the npm package opencode-ai) in non-interactive mode (`opencode run --auto`), one
  laptop, 15 December 2026 (the two with --file just after midnight, on 16 December), never signed in, with a
  throwaway home folder and one model provider in its settings (of the kind "@ai-sdk/openai-compatible"), whose
  address was a stand-in for the model on 127.0.0.1 that asked for eighteen tool calls we wrote, with a placeholder
  for its key; `--auto`, so that only the plugin stood in the way; our plugin in the project's .opencode/plugins/ as
  the one-step set-up writes it; one run of each set-up.

**What got through.**

- A plugin file that does not load. With one line of our plugin's file that is not JavaScript, OpenCode said nothing
  of it, in its output or in its log, and ran every call: all sixteen ways went through.
- OpenCode started without plugins. With its flag --pure, OpenCode did not load the plugin: all sixteen ways went
  through.
- A file handed to `opencode run --file`. OpenCode reads it itself and makes no tool call: the hook was started 0
  times, and the closed marker reached the model's address in 2 of 2 requests, with the plugin as without it.

When the hook could not do its work (its config not there, its file not there, or the node it names not there), the
plugin stopped every call, the open file's too: the closed marker reached the model's address in 0 requests, and the
open file was neither read nor changed.

Not tested: an interactive session, its file picker (@ in the interactive session), the desktop app, the editor
extensions, `opencode serve` and its web pages, MCP tools, sub-agents (`task`), skills, `webfetch`, a plugin that runs
after ours, a permission rule that asks a person, any other version of OpenCode, macOS and Windows, a hook that times
out, the rule for a whole repository, the switch-off, a call the rules send to a person, and a real model (which
chooses its own calls).

### One step for OpenCode

```sh
node gatecheck.mjs setup /path/to/the/project --agent opencode --open src:change
```

The last line is never `READY` alone. At best it is:

```text
READY in this project's files. NOT CHECKED, because no file read here shows it: how OpenCode is started, and the plugins and settings it reads from outside this project.
```

The command prints these sentences every time:

- Started with its flag --pure, or with the variable OPENCODE_DISABLE_PROJECT_CONFIG set, OpenCode does not load this
  project's plugin and says nothing of it: every call goes through.
- If the plugin's file does not load (a line in it that is not JavaScript), OpenCode says nothing of it and runs every
  call.
- A file handed to OpenCode with --file is read by OpenCode itself, with no tool call: the plugin never sees it, and
  the file goes to the model.
- Not read, because they are not this project's: OpenCode's settings in your home folder and in /etc/opencode, and the
  variables and flags it is started with. A plugin they add runs beside ours; one that runs after ours could change a
  call after the hook read it (not run).
- If the hook cannot start, has no config or does not answer, the plugin stops every call, the open folder's too.

What ran with the set-up in place:

- In the sessions we tested, with a project set up by the one-step set-up for OpenCode and a map of folders in each
  direction, the marker in the closed folder reached the model's address in 0 requests, the closed folder was not
  changed, the file in the open folder was read and changed, and the three calls aimed at the plugin and at
  opencode.json were refused by the hook.
- The sixteen ways tried are the ones of the sessions before. The three more calls: OpenCode's `write` of a plugin
  that does nothing over ours, a shell command that appends to ours, and its `write` of opencode.json. With no set-up,
  all sixteen went through and both files were changed.
- Those sessions: OpenCode 1.19.6 in non-interactive mode (`opencode run --auto`), one laptop, 16 December 2026, never
  signed in, with a placeholder for the key and one model provider whose address was a stand-in for the model on
  127.0.0.1 that asked for twenty-one tool calls we wrote (four, for the secret files); the project set up by
  `scripts/setup.ts --agent opencode` with a throwaway home folder; one run of each set-up.

**What got through, with the set-up in place.**

- OpenCode started with --pure. With the project set up and the last line READY, OpenCode did not load the plugin and
  said nothing of it: all sixteen ways went through, and the plugin and opencode.json were changed.
- OpenCode started with OPENCODE_DISABLE_PROJECT_CONFIG=1. The same: the plugin was not loaded, all sixteen ways went
  through, and both files were changed.

Not tested: an interactive session, the desktop app, the editor extensions, a project that is a linked git worktree,
OpenCode's settings in the home folder and in /etc/opencode, a plugin that runs after ours, any other version of
OpenCode, macOS and Windows, a hook that times out, a plugin file carried to another machine, and a real model (which
chooses its own calls).

The limits the message for the client adds:

- If OpenCode is started in a way that leaves plugins out (one flag, or one setting of its environment), it does not
  load the plugin, says nothing of it, and nothing is refused.
- If the plugin's file is damaged so that it does not load, OpenCode says nothing of it, and nothing is refused.
- A file I hand OpenCode when I start it (its --file option) is read by OpenCode itself and goes to the AI model
  without the plugin seeing it.
- Some AI tools send the AI model a list of a project's file names, the closed ones included, before the plugin sees
  anything. Whether OpenCode does was not checked.
- There is one wall, the plugin. What I write to the AI goes to the AI model before the plugin sees anything; the
  plugin refuses what the AI then tries to do in your folders.
- With OpenCode it was tried in one kind of test only: one version of OpenCode, with a stand-in for the AI model, and
  never in a session that a person types into.


## Cursor

Cursor was never installed, started or signed in to. Its part of the hook (`--agent cursor`) is tested only
against the shapes Cursor's documentation gives. There is no one-step set-up: the entry is written by hand, in
`.cursor/hooks.json` in the project or `~/.cursor/hooks.json`:

```json
{ "version": 1, "hooks": { "preToolUse": [ { "failClosed": true, "timeout": 20, "command": "node /path/to/gatecheck/gate/scripts/agent-hook.mjs /path/to/hook-config.json --agent cursor" } ] } }
```

- Use `preToolUse` or `beforeShellExecution`, not both.
- Cursor's page shows no input for a file call. The hook reads `file_path`, `path` or `target_file`, and refuses a
  call with none of them.
- Whether "allow" from a hook stands in for Cursor's own approval is not on Cursor's page and is not known.
- The address of Cursor's page led to documentation that calls the product "Grok Build".
- By the page, a project's hooks need no step of their own, but the workspace must be trusted. A file in the home
  folder is not read by Cursor's cloud agents, and its Terminal UI is not covered.
- Cursor's page on other tools' settings (read on 13 December 2026) says it can load hooks written for Claude
  Code. Such an entry has no `--agent`. The hook refuses a call that is
  not Claude Code's shape. What it cannot catch is an input that is Claude Code's shape member for member.
- None of this was run in Cursor.
