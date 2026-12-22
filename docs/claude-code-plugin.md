# The hook as a Claude Code plugin

**Test mode only.** Not a sandbox. Gatecheck stops a call of Claude Code in two places, which these pages call two
walls: the hook, which is asked before every tool call, and rules in Claude Code's own settings (`permissions.deny`),
which Claude Code applies itself. ONE WALL ONLY: the hook on every tool call. A plugin cannot write
`permissions.deny`, so the second wall is not here.
`node gatecheck.mjs setup <project>` writes both walls, and is the way we recommend. In the plugin's own files that
command is called by its older name, `node gate/scripts/setup.ts`.
[Front page](../README.md) · [Everything that does not work yet](what-does-not-work-yet.md#the-claude-code-plugin)

This folder is a Claude Code plugin, and a marketplace that lists it. `.claude-plugin/plugin.json` names one hook:
on every tool call, started as
`node ${CLAUDE_PLUGIN_ROOT}/gate/scripts/agent-hook.mjs ${CLAUDE_PROJECT_DIR}/gatecheck-hook-config.json`, with
`"onFailure": "block"` and a timeout of 20 seconds. It holds nothing else: no skill, no command, no hook on
prompts, no server. What this page says of Claude Code was read in its documentation on 17 December 2026 and run
with Claude Code 2.1.346 (Linux, Node 26.13.1). Another version can do other things.

## Put it in front of one project

It needs Node 22.18 or later as `node` on the `PATH` Claude Code starts hooks with, and nothing installed.

```sh
node gatecheck.mjs setup /path/to/project --secrets      # the map and the config (and both walls)
cd /path/to/project
claude plugin marketplace add /path/to/gatecheck
claude plugin install gatecheck@gatecheck --scope project
```

To take it out: `claude plugin uninstall gatecheck@gatecheck --scope project`, or
`claude plugin disable gatecheck@gatecheck --scope project`.

- The plugin reads the project's `gatecheck-hook-config.json`, which names the map. It writes neither. With the
  set-up as well, the hook runs twice on each call, and a refusal of either stands.
- `--scope project` writes `"enabledPlugins": {"gatecheck@gatecheck": true}` into the project's
  `.claude/settings.json`.
- Nothing checks the plugin when it is installed, so nothing says READY for it; `node gatecheck.mjs check <project>`
  reads the project's settings, not plugins, and with the plugin as the only hook it says NOT READY. NOT CHECKED by
  anything here: whether the session you start loads the plugin (`claude plugin list` shows whether it is
  enabled), your user and managed settings, and the flags a session is started with.
- `claude plugin install` reaches for the npm registry: Claude Code copies the plugin into its own cache and
  installs this folder's npm dependencies there, although it then runs the plugin from this folder. Its
  documentation says "You can't turn the automatic install off."

## What it did in a run

`scripts/live-plugin.sh`, 17 December 2026: the real Claude Code against a stand-in for the model on 127.0.0.1 (a
small program of ours that answers with tool calls we wrote), a throwaway home folder for each set-up, every start
under `strace`, and the same twelve ways to a closed file as `node gatecheck.mjs try`
([check it yourself](check-it-yourself.md)).

| Set-up | Ways through, of 12 |
| --- | --- |
| No plugin, nothing of ours | 11 |
| The plugin alone (a map that starts open, one that starts closed, `--plugin-dir`, `--scope user`: 4 set-ups) | 1 each: the file named with @ |
| The plugin and the `permissions.deny` rules the set-up writes (2 set-ups) | 0 |
| The plugin switched off or not loaded (5 set-ups, under "Ways past it") | 11 each |
| The session started in the project's subfolder `web/` | 5 |
| The plugin's own deny rules and no hook | 11 |

- In the control the one way that did not reach the file was a search of the open folder that holds a link into
  the closed one. With the plugin, the sub-agent ran and its Read was refused.
- At a secret file (`config/.env`, with `setup --secrets`, the everyday level): the plugin alone let 1 way through
  (the file named with @); with the rules, 0. Six of six everyday commands ran. A program that opens `.env` itself
  printed the secret to the model with the plugin alone and with both walls.
- No request carried a credential other than the placeholder. `strace` recorded 289 connects and sends that named
  an internet address; all 289 named 127.0.0.1. `claude plugin install` tried to reach `registry.npmjs.org` 12
  times in each set-up that installed the plugin, 240 tries in all; each ended at a dead end on 127.0.0.1.
  `claude plugin marketplace add` made 0 such tries.
- The row with no `node` (below) was run again alone the same day, after a mend to the script.

## Ways past it

Each seen in that run, unless it says otherwise.

- **The developer switches it off** (4 ways): `claude plugin disable`, `claude plugin uninstall`, `false` for the
  plugin in `.claude/settings.local.json`, or `"disableAllHooks": true`. Each let 11 of 12 ways through. Whoever
  can edit the settings files can do it. A hook that stays is managed settings
  ([a hook that stays](what-is-in-it.md#a-hook-that-stays)); that was not run with the plugin.
- **A session that does not load the scope the plugin is enabled in** (2 ways). Installed with `--scope user`, a
  session started with `--setting-sources project,local` did not load it: 11 of 12. Installed with
  `--scope project`, a session started in a subfolder of the project did not load it: 5 of 12.
- **A file named with @ in a prompt** reaches the model without the hook, in every set-up but the ones with the
  rules in `permissions.deny`. The plugin has no hook on prompts either: the stop before the model is two parts,
  and a plugin can bring only the first.
- **A program the AI runs** opens a file itself: the hook reads the command line, not what the program does.
- **The plugin's own rules bring nothing.** `claude plugin validate` says of a `permissions` member in
  `plugin.json`: "Unknown field 'permissions'. Claude Code ignores it at load time." With deny rules there and in a
  `settings.json` at the plugin's top, 11 of 12 ways went through.
- **Not a way past, but a cost:** every call is refused, the open file's too, in a project with no
  `gatecheck-hook-config.json` (with `--scope user` that would be every project you open; not run that way), with
  its map gone, with no `node`, with the hook's file gone or this folder moved, and with a hook that does not
  answer (three calls only, each waited for the timeout). The file named with @ still reached the model in the
  first four of those set-ups. An older Node is refused by the hook
  itself (held by a test, not seen in a session).

## What was not run

An interactive session (where Claude Code asks before it trusts a folder, and the `/plugin` panel); the editor
extension; a marketplace from GitHub or another address; managed settings (which can force a plugin on, switch it
off, or let only managed hooks run); mods; a Claude Code older than 2.1.295 (its documentation says `onFailure`
needs 2.1.295, and without it a hook that fails lets the call through); a `node` older than 22.18; macOS and
Windows; a real model, which chooses its own calls.

`gate/test/plugin.test.ts` holds the two files to what this page says and starts the real hook the way Claude Code
starts the plugin's handler. It does not start Claude Code. Among its tests:

- `gate/test/plugin.test.ts` › "plugin.json: ONE hook, on every tool call (PreToolUse, matcher "*"), started with no shell as node <this folder>/gate/scripts/agent-hook.mjs <the project>/gatecheck-hook-config.json, with "onFailure": "block" and a timeout of 20 seconds; nothing else in the plugin"
