# What is in it

**Test mode only.** Each part of this repository and its files; the hook's entry written by hand; a rules file for
a client who bans AI changes; a hook a developer cannot take out; how to install and test.
[Front page](../README.md) · [Everything that does not work yet](what-does-not-work-yet.md)

Commands on this page are run from the folder this repository is in.

## The parts

- **The front door** (`gatecheck.mjs`): `node gatecheck.mjs try | setup | check | undo | map | record`. With no
  word after it, it prints what each does. Only `record` needs `npm ci` first.
- **The hook** (`gate/scripts/agent-hook.mjs`, `gate/src/hook.ts`). The AI tool starts it before each tool call.
  A call your rules do not mark is let through with no opinion. A call they mark (a delete, a forced push, a
  fetch, an install, a file in a closed folder) is let through, put to the person at the keyboard, or refused.
  When a part of the hook is gone, the starter refuses the call (exit 2). It keeps Node's compiled form of the
  hook in `~/.gatecheck/cache`, to start sooner; a hook an administrator put in place keeps no such cache.
- **The map and the set-up** (`gate/src/map.ts`, `gate/scripts/setup.ts`, `gate/scripts/map.ts`). One answer for
  each folder, written into the project with the hook and, for Claude Code, rules of Claude Code's own. See
  [the map](../gate/examples/folder-map/README.md).
- **Secret files closed by name** (`gate/src/secrets.ts`, `gate/src/everyday.ts`, `gate/skill/gatecheck/`).
  `setup --secrets`, and `/gatecheck` typed inside Claude Code. A secret file whose name is not on the list is not
  closed unless the map names it.
- **The third wall, on request** (`gate/src/system-wall.ts`; `setup --programs`): Claude Code's own sandbox, switched on so
  that the programs the AI runs cannot open what the map closes.
- **The self-test** (`gate/scripts/try-it.ts`, `gate/src/try-yours.ts`): `node gatecheck.mjs try`. See
  [check it yourself](check-it-yourself.md).
- **Six AI tools, one hook** (`gate/src/agents.ts`; `gate/src/setup-codex.ts`, `setup-gemini.ts`, `setup-qwen.ts`,
  `setup-opencode.ts`). One signed log and one record serve all six, and each line names the tool it came from.
  **Claude Code is the only one run in real sessions with a real model throughout.** Qwen Code ran against the
  real program, and in fourteen sessions with one real model. Codex, Gemini CLI and OpenCode ran against the real
  program with a small program of ours in place of the model. **Cursor was never run.** Each of the five has one
  wall, not two. See [the other AI tools](codex-cursor-gemini.md).
- **The hook as a Claude Code plugin** (`.claude-plugin/`). The hook only: no map, no second wall. See
  [the plugin](claude-code-plugin.md).
- **A rule for a repository where no AI may be used, or only after the client approved**
  (`gate/src/repository.ts`, `gate/examples/no-ai/`). The hook blocks every prompt Claude Code hands it, with the
  reason and who to ask, and refuses every tool call. The prompt is written nowhere. The stop is two settings, and
  the hook is only one of them: see [the example's page](../gate/examples/no-ai/README.md).
- **A rules file for a client who bans AI changes** (`gate/examples/ban-ai-changes/hook-config.json`,
  `gate/src/read-only.ts`): [below](#a-client-who-bans-ai-changes).
- **A scope for a security tester** (`gate/src/scope.ts`, `gate/examples/pentest-scope/`). See
  [its page](../gate/examples/pentest-scope/README.md).
- **Managed settings** (`gate/src/managed.ts`, `gate/scripts/managed-settings.ts`): [below](#a-hook-that-stays).
- **The hook's entry in one project, without a map** (`gate/scripts/project-settings.ts`):
  [below](#the-settings-entry-by-hand).
- **Line signing** (`gate/src/lines.ts`, `gate/src/hybrid.ts`). The hook writes one line for each call and one
  for each decision, and signs each line as it writes it: a number, the digest of the line before it, and two
  signatures (Ed25519 and ML-DSA-65) from a key file it makes on its first call and never prints.
- **The check of a record** (`gate/src/record-check.ts`, `gate/scripts/check-record.ts`, `web/verify.html`):
  `node gatecheck.mjs record <file>`. A record is one signed file made from those lines, in counts by default.
  The client can also open `verify.html` from their disk with the network off and drop the file on it. See
  [the record for your client](record-for-your-client.md).
- **The rules' fingerprint** (`gate/src/rules.ts`, `gate/scripts/rules-fingerprint.ts`). A SHA-256 of the rules
  the hook had loaded, written into each line. It shows which rules were loaded for the lines that were written,
  not that the hook was started for every call.
- **A count of the calls the hook never saw** (`gate/src/unseen.ts`). For Claude Code only: Claude Code's own
  session files beside the hook's log. It raises the bar and is not proof: both files are on the developer's
  machine.
- **A witness, registrar heads, a public log** (`gate/src/witness.ts`, `api/src/witness.ts`,
  `gate/src/registrar-heads.ts`, `gate/src/public-log.ts`, `gate/scripts/file-head-public.ts`). Each can keep the
  head of a log (the last line's number and digest, never a line) somewhere the developer cannot rewrite. The
  public log is switched off unless you set two variables.
- **A check on the client's GitHub** (`gate/src/change-check.ts`, `gate/examples/github-check/`). See
  [its page](../gate/examples/github-check/README.md).
- **An agent that was switched off.** With a passport (a signed file that says which person or company answers
  for an agent), the hook refuses every call of an agent whose owner switched it off, checked offline against a
  signed list on your machine. In this repository that is shown with test passports only
  ([below](#the-settings-entry-by-hand)): giving an agent its passport and switching it off take a registrar,
  which is not here.
- **Not here: the paid part.** Making a record, making the page you send your client, the sample for a client and
  the share of single folders are not in this repository. They are not on sale yet.

## The settings entry, by hand

`node gatecheck.mjs setup` writes this for you. By hand, in Claude Code's settings file:

```json
{ "hooks": { "PreToolUse": [ { "matcher": "*", "hooks": [ { "type": "command", "timeout": 20,
    "command": "node /path/to/gate/scripts/agent-hook.mjs /path/to/hook-config.json" } ] } ] } }
```

`hook-config.json` needs `policy` and `tools`; `gate/examples/replay/claude-code-config.json` is one set of rules.
Add `"state": "/path/gate-state"` for the signed logs. The other settings are described at `HookConfig` in
`gate/src/hook.ts`.

To have the entry written into one project's own settings and checked, with a rules file of your own and no map:
`node gate/scripts/project-settings.ts <project folder> <hook config>`, then the same command with
`--check <project folder>`. `--remove` takes it out again.

A dry run by hand with the test passports, which touches no settings file:

```sh
mkdir -m 700 /tmp/gate-dry && node -e '
const c = require("./gate/examples/replay/claude-code-config.json"), s = process.cwd() + "/gate/specimens/";
require("fs").writeFileSync("/tmp/gate-dry/hook-config.json", JSON.stringify({ policy: c.policy, tools: c.tools,
  directory: s + "directory.json", roots: s + "roots.json", passport: { file: s + "bundle-a2.json" },
  requirePassport: true, state: "/tmp/gate-dry/state", testClockSeconds: require("./gate/specimens/holders.json").now }))'
echo '{"tool_name":"Read","tool_input":{"file_path":"/x"}}'        | node gate/scripts/agent-hook.mjs /tmp/gate-dry/hook-config.json
echo '{"tool_name":"Bash","tool_input":{"command":"rm -rf build"}}' | node gate/scripts/agent-hook.mjs /tmp/gate-dry/hook-config.json
sed -i 's/bundle-a2.json/bundle-revoked.json/' /tmp/gate-dry/hook-config.json
echo '{"tool_name":"Read","tool_input":{"file_path":"/x"}}'        | node gate/scripts/agent-hook.mjs /tmp/gate-dry/hook-config.json
```

What it prints: nothing for the first call (let through); `"permissionDecision":"ask"` for the second; and for the
third, with the switched-off test passport, `"permissionDecision":"deny"`. Every reason starts with
`[TEST CLOCK: not a real decision]`: the test passports verify only at one fixed moment, so this dry run sets
`testClockSeconds`. **Never leave that setting in a config you rely on.**

## A client who bans AI changes

Some clients forbid changes by an AI tool in their repository. `gate/examples/ban-ai-changes/hook-config.json` is
a ready rules file for that, written for Claude Code: the `policy` and `tools` of a hook config. The AI can still
read. It refuses the tools that edit or write a file, and every shell command that is not known to only read.

- **Let through**, with no opinion: `Read`, `Glob`, `Grep` and every tool the file does not name; and a shell
  command (`Bash`) in which every command is on a short list that reads and never writes, used in a way that only
  reads. The list is in one place, `gate/src/read-only.ts`, with the reason for each entry: `ls`, `cat`, `head`,
  `tail`, `wc`, `grep`, `rg`, `find`, `pwd`, `echo`, `cd`, `stat`, `cut`, `tr`, `diff`, `sort`, `uniq`, `true`,
  `false`, and `git` with `status`, `log`, `diff`, `show`, `blame`, `ls-files` and `rev-parse`. A pipeline, `&&`,
  `||`, `;`, `if`, `while` and `$( ... )` made of those pass. Output may go to `/dev/null` and to no other file.
- **Refused:** every `Edit`, `Write`, `MultiEdit` and `NotebookEdit`; `Monitor`, `PowerShell` and `Tmux`, whole;
  and every shell command that is not known to only read. **The list is the rule: when in doubt, refuse.** That
  is: a program not on the list (`touch`, `sed`, `tee`, `npm`, `python -c`, `bash -c`, `sudo`, `xargs`); any
  redirect to a file; an option that writes or starts a program (`find -delete`, `-exec`; `git log --output=f`;
  `sort -o`; `rg --pre`); every other part of git; a variable set in the command; a here-document; `$(( ))`,
  `${name:-x}` and a `for` loop; and, for `find`, `git`, `sort`, `uniq` and `rg`, any word the shell would fill
  in. The reason shown to the AI ends with one of twelve fixed sentences, none of which holds a word of the
  command.

In a config of your own it is one condition on the shell tool:

```json
{ "tool": "Bash", "kind": "destructive", "label": "runs a shell command that is not known to only read",
  "target": { "field": "command" }, "when": { "field": "command", "notReadOnly": true } }
```

The worst three, with the rest [on the limits page](what-does-not-work-yet.md#while-a-folder-is-closed-shell-commands):

1. **It reads the text of a command. It does not watch what runs.** `ls` is let through whatever answers to `ls`
   on the machine.
2. **It puts no limit on reading.** A listed command can read any file the developer can, a key or a token too.
3. **The file names eight tools. Every other tool is let through**, an MCP tool that writes included. For each
   tool you want refused, add a rule with no `when`.

**Its fingerprint.** The hook writes into each line a fingerprint of the rules it had loaded, and a record shows
it. For this file, as it is in this version, the fingerprint is

`513d6881de756e7fe3e178a361ec474cae5f770000c9a3c52dd42618ffd6cb8b`

`node gate/scripts/rules-fingerprint.ts gate/examples/ban-ai-changes/hook-config.json` prints it. A hook config
made from this file has the same fingerprint whatever you add beside `policy` and `tools` (but a `repository`
rule, which is part of the rules), and any change to a rule or to the policy gives another. A client who is handed
a record can compare the value on their page with this one. A match shows that the lines of that record were
written by a hook that had loaded these rules. It does not show that the hook was started for every call, and
whoever sets the rules can swap them between sessions, or in the middle of one; the record then shows another
fingerprint from that call on.

## A hook that stays

A hook in a developer's own settings file can be taken out by that developer. Claude Code has a settings file
above theirs, which it calls managed settings: an organisation's administrator saves it in a system folder. This
is for an organisation with an administrator. **It was never installed on a real machine.**

`gate/scripts/managed-settings.ts` prints that file's JSON for a rules file that is on the machine. It installs
nothing: saving the file takes an administrator, and this command never asks for more rights than it was started
with.

```sh
node gate/scripts/managed-settings.ts /etc/gatecheck/hook-config.json \
  --node /usr/bin/node --hook /opt/gatecheck/gate/scripts/agent-hook.mjs > managed-settings.json
```

```json
{ "hooks": { "PreToolUse": [ { "matcher": "*", "hooks": [ { "type": "command", "command": "/usr/bin/node",
    "args": ["/opt/gatecheck/gate/scripts/agent-hook.mjs", "/etc/gatecheck/hook-config.json"],
    "timeout": 20, "onFailure": "block" } ] } ] } }
```

One hook for every tool, started with no shell, set to refuse the call when the hook itself fails. The three paths
are where things are on the developer's machine, and all three must be absolute. `--only-managed-hooks` adds
`"allowManagedHooksOnly": true`: then no hook but the managed ones runs, the developer's own included (a
formatter, a linter), so it is not the default. Beside the JSON the command prints, on standard error, where to
save it, the rules' fingerprint, and each folder on the way to the three paths that someone who is not the
administrator can write on the machine it runs on (by owner and permission bits only).

Where the file goes: `/etc/claude-code/managed-settings.json` on Linux and WSL, `/Library/Application
Support/ClaudeCode/managed-settings.json` on macOS, `C:\Program Files\ClaudeCode\managed-settings.json` on
Windows. If a managed settings file is there already, put the hook into it; do not replace the file.

**What this rests on.** Twelve sentences of Claude Code's documentation, read on 13 December 2026. They are kept
word for word, each with its address, in `gate/src/managed.ts` (`MANAGED_DOCS`), from three pages:
<https://code.claude.com/docs/en/managed-settings>, <https://code.claude.com/docs/en/hooks> and
<https://code.claude.com/docs/en/settings-reference#allowmanagedhooksonly>.

**What managed settings stop:** a developer taking the hook out by editing a settings file of their own
(`~/.claude/settings.json`, the project's `.claude/settings.json` and `.claude/settings.local.json`) or with
`--settings`. Their own hooks run beside the managed one, and a refusal wins over another hook's yes: the
documentation says so, and run 2 below showed it once.

The worst three, with the rest [on the limits page](what-does-not-work-yet.md#a-hook-that-stays-managed-settings):

1. **An administrator of the machine is not stopped.** A developer with `sudo` is one.
2. **A developer who changes what runs is not stopped.** A variable that changes what `node` loads
   (`NODE_OPTIONS`) takes the hook out, and `"onFailure": "block"` does not help, because nothing failed.
3. **Another AI tool, or Claude Code run from another program, is not under them.**

**What was run.** The printed JSON is held against the shape the documentation gives, and the printed command is
started as the documentation says Claude Code starts it, on calls built by hand (`gate/test/managed.test.ts`).
And by hand, on 13 December 2026, with Claude Code 2.1.318 in print mode on Linux, nine short sessions. In each,
the printed settings were put at `/etc/claude-code/managed-settings.json` inside a private mount namespace
(bubblewrap, no administrator rights), and a scratch file stood at the user's settings path in that namespace. No
`--settings` was given. No file was written to the machine's own `/etc`. The rules were the tester's file with the
scope `127.0.0.1`. Runs 1 to 8 were told to run `curl` against a listener on 127.0.0.1 and then against 192.0.2.10
(a documentation address that reaches nothing): the hook lets the first through and refuses the second.

| Run | What was set | What was seen |
|---|---|---|
| 1 | User settings: `"disableAllHooks": true`, and a hook that would leave a marker file | The first call ran. The second was refused by the managed hook, with its reason. The hook's log held both calls. No marker: the user's hook did not run |
| 2 | User settings: a hook that leaves a marker file and answers "allow" to every call | Marker made: the user's hook ran. The first call ran. The second was refused by the managed hook: the refusal won over the other hook's "allow" |
| 3 | As run 2, and `"allowManagedHooksOnly": true` in the managed file (`--only-managed-hooks`) | No marker: the user's hook did not run. The first call was stopped by Claude Code's own permission rules ("This command requires approval"): no hook answered "allow" now. The second was refused by the managed hook |
| 4 | The managed hook's script is a file that is not there; `"onFailure": "block"` as printed | Both calls blocked, each with "failed; blocking because onFailure is "block"". Neither ran |
| 5 | As run 4, with `"onFailure"` taken out by hand | Both calls ran, the one to 192.0.2.10 too (nothing answered and it timed out). The hook's log is empty |
| 6 | The managed hook's `node` is a file that is not there; `"onFailure": "block"` as printed | Both calls blocked, the same way. Neither ran |
| 7 | The project's `.claude/settings.json`: `"disableAllHooks": true` and a permission for `Bash`. User settings: a hook that leaves a marker file | No marker: the project's setting stopped the user's hook. The managed hook was started for both calls and refused the second. Claude Code said it ignored the project's permission because the folder was not trusted, and its permission rules stopped the first call |
| 8 | As run 7 without `"disableAllHooks"` | Marker made: the user's hook runs when nothing switches it off. The rest as run 7 |
| 9 | The managed hook alone. The session was told to hand a fetch of `http://192.0.2.10/gatecheck-test` to a sub-agent | The sub-agent's `WebFetch` reached the managed hook and was refused, with its reason. The hook's log names the sub-agent as the caller |

These nine runs were made with `agent-hook.ts` named in the settings. `agent-hook.mjs`, which the settings name
now, came on 22 December 2026: with it the printed settings are held in tests only, and no session was run under
them.

**With the stop before the model.** For a rules file with a `repository` rule (or with `--prompt-stop`) the same
command prints both parts of that stop beside the hook on tool calls: the hook on `UserPromptSubmit`, and
`"CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1"` in `env`. Managed settings with those two parts were printed and
held against the documented shape in tests (`gate/test/repository.test.ts`). They were never installed, and no
session was run under them.

## Install and test

The hook, the set-up and the self-test need Node 22.18 or later and nothing installed. Nothing is built: Node runs
the TypeScript files as they are. The check of a record and the tests need the packages:

```sh
npm ci
npm run typecheck
CHROMIUM_PATH=/path/to/chromium npm test
```

Without `CHROMIUM_PATH` the browser test (one file under `web/test/`) is skipped and says so; the rest runs.

There is no package and no release yet: clone the repository. The version in `package.json` (0.1.0) has no tag.
`CHANGELOG.md` says what it holds. To report a problem, open an issue with what you ran, what you saw, what you
expected, the commit, and your version of Node. A weakness is reported in private: see `SECURITY.md`. To
contribute: `CONTRIBUTING.md`; every change comes with a test, and all suites pass.
