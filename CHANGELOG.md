# Changelog

Every change that someone who uses this would notice is written here, newest first. Versions follow Semantic
Versioning. While the version is below 1.0.0, anything may change between two of them.

## 0.1.0 (not released)

**Test mode only.** No tag, no release and no package of this version exists yet. This entry says what the first
one will hold. What does not work yet is in `docs/what-does-not-work-yet.md`.

### What is in it

- **One front door** (`gatecheck.mjs`): `node gatecheck.mjs try | setup | check | undo | map | record`. The hook,
  the set-up and the self-test need nothing installed; only `record` needs `npm ci`. The set-up prints one screen
  (`--all` prints the whole account), closes a folder with `--close <folder>`, lists a command the AI may run
  while a folder is closed with `--run "<exact command>"`, and in a git repository keeps its own files out of
  git by the repository's own exclude file.
- **A third wall, on request** (`setup --programs`, `gate/src/system-wall.ts`): Claude Code's own sandbox, switched on with
  the map's rules, so that a program the AI runs cannot open a closed file either (git can still give out an old copy of a committed secret). While a folder is closed and the
  rest is open, tests, builds and scripts then run without being listed. The hook reads at every call whether the
  wall stands. Off by default: it stops some ordinary work too.
- **The hook** (`gate/scripts/agent-hook.mjs`, `gate/src/hook.ts`): a command an AI tool runs before each tool
  call. When a part of the hook is gone the starter refuses the call. A call you did not mark passes with no
  opinion; a call you marked is let through, put to a person, or refused, by your rules. An agent whose passport
  was switched off is refused every call. A passport is a signed file that says which person or company answers
  for an agent; it is checked offline against a signed directory on your machine, and in this repository with
  test passports only.
- **A rules file that says what is wrong with it.** A policy with a value of the wrong kind, such as `"destructive": "deny"`
  (the word is `refuse`) or a limit written as a text, or with a name the hook does not know, decides nothing: the call
  is refused and the sentence names the rule. Before 27 December 2026 such a value was taken without a word.
- **A name written twice closes, it does not open.** JSON lets a file say `"rest"` twice, and a program reads the last
  one while a person may stop at the first. A map like that could look closed and be open. Since 31 December 2026 such a
  map cannot be read and closes every folder; the hook's rules file, the list of accepted keys and a developer's
  statement are refused in the same way (`writtenTwice` in `gate/src/map.ts`).
- **Six AI tools** (`gate/src/agents.ts`): Claude Code, Codex, Cursor, Gemini CLI, Qwen Code and OpenCode. Claude
  Code has run in real sessions. The other five are read as each tool's documentation gives its calls. Codex,
  Gemini CLI, Qwen Code and OpenCode have also run against the real program, with no account and a small program of
  ours in place of the model (a stand-in for the model), and Qwen Code in 14 short sessions with one real model
  (`scripts/live-codex.sh`, `scripts/live-gemini.sh`, `scripts/live-qwen.sh`, `scripts/live-opencode.sh`; what
  was stopped and what got through is in `docs/codex-cursor-gemini.md`). Cursor was never run. OpenCode has no
  command hook: the hook reads what a plugin of ours hands it. Gemini CLI's own reads and searches (`read_file`,
  `list_directory`, `glob`, `grep_search`) are now read as Claude Code's: before the run, under a map, they were refused, an open file's too.
- **One step for Codex** (`node gatecheck.mjs setup <project> --agent codex`, `gate/src/setup-codex.ts`): the command that sets
  a project up for one client writes, for Codex, the map, the hook's config, the message for the client and one
  wall, the hook in the project's own `.codex/hooks.json`. `check` reads it back and `undo` takes out this hook
  only. Codex runs the hook only after a person has trusted the project and reviewed the hook inside Codex
  (`/hooks`); no file shows the second, so the last line for Codex is never `READY` alone, and the command says
  every time that until then every call goes through. The message names Codex as the tool and lists the limits that
  come with it. Run with Codex 0.177.4 and a stand-in for the model (`scripts/live-codex.sh`, the set-ups named
  `setup-`): what held and what got through is in `docs/codex-cursor-gemini.md`. A project is set up for one AI
  tool at a time. Under a map the hook now also refuses every change to the project's `.codex/` folder.
- **One step for Gemini CLI** (`node gatecheck.mjs setup <project> --agent gemini`, `gate/src/setup-gemini.ts`): the same for
  Gemini CLI, with one wall, the hook in the project's own `.gemini/settings.json`. The check reads Gemini CLI's list
  of trusted folders and the switches in the user's settings that turn hooks off, and says every time what no file it
  reads shows. Run with Gemini CLI 0.73.0 and a stand-in for the model (`scripts/live-gemini.sh`, the set-ups named
  `setup-`). Under a map the hook now also refuses every change to the project's `.gemini/` folder.
- **Qwen Code** (`node gatecheck.mjs setup <project> --agent qwen`, `gate/src/agents.ts`,
  `gate/src/setup-qwen.ts`): its calls are read as the documentation in Qwen Code's npm package gives them, and
  the one step for it, with one wall, the hook in the project's own `.qwen/settings.json` with `"onFailure": "block"`. Run
  with Qwen Code 0.30.3, never signed in, and a stand-in for the model (`scripts/live-qwen.sh`): with folder trust
  switched on and the folder trusted, the hook refused all sixteen ways to the closed folder and both calls at
  `.qwen/`. With folder trust off, Qwen Code did not load the project's hook, also with `--approval-mode yolo`,
  although its page says such a run loads it. The check reads folder trust and the list of trusted folders, and
  cannot see whether a person approved the hook inside Qwen Code; its last line says so. Under a map the hook now
  also refuses every change to the project's `.qwen/` folder.
- **One step for OpenCode** (`node gatecheck.mjs setup <project> --agent opencode`, `gate/src/setup-opencode.ts`): the same for
  OpenCode, with one wall, our plugin in the project's own `.opencode/plugins/gatecheck.js`. It lets a call go on
  only when the hook answers that it may, so a hook that cannot start stops every call. The check reads the plugin
  back byte for byte, and says every time what no file shows: started with `--pure` or with
  OPENCODE_DISABLE_PROJECT_CONFIG, OpenCode does not load it; a plugin file that does not load is skipped without a
  word; a file handed over with `--file` reaches the model without it. Run with OpenCode 1.19.6 and a stand-in for
  the model (`scripts/live-opencode.sh`). Under a map the hook now also refuses every change to the project's
  `.opencode/` folder, `opencode.json` and `opencode.jsonc`, and the everyday level refuses a command line that names
  them, unless it only reads.
- **The hook as a Claude Code plugin** (`.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`,
  `docs/claude-code-plugin.md`): this folder is a marketplace of one plugin, put in front of a project with
  `claude plugin marketplace add <this folder>` and `claude plugin install gatecheck@gatecheck --scope project`. ONE
  WALL ONLY: the hook on every tool call, with `"onFailure": "block"`; a plugin cannot write `permissions.deny`, and
  `node gatecheck.mjs setup` writes both walls. It reads the project's `gatecheck-hook-config.json` and writes no map
  and no config. Run with Claude Code 2.1.346 and a stand-in for the model (`scripts/live-plugin.sh`, 17 December
  2026): the plugin alone let 1 of the 12 ways through (the file named with @), the plugin with the rules 0; with no
  config, no map, no `node`, the hook's file gone or a hook that never answers, every call was refused; disabled,
  uninstalled, switched off in `settings.local.json`, or not loaded by the session, it let 11 through.
  `claude plugin install` tries to reach the npm registry (Claude Code installs the dependencies into its own copy).
- **A reading of shell commands** (`gate/src/shell.ts`), and **a read-only list** (`gate/src/read-only.ts`) with a
  ready rules file for a client who bans changes by an AI tool (`gate/examples/ban-ai-changes/hook-config.json`).
  It reads the text of a command and does not watch what runs.
- **Signed lines** (`gate/src/lines.ts`, `gate/src/hybrid.ts`): one line per call and one per decision, each with a
  number, the digest of the line before it and two signatures, Ed25519 and ML-DSA-65; a line holds only when both do.
- **`logArguments: false`**: with it, no file the hook writes holds a text taken from a call's arguments.
- **The rules' fingerprint** (`gate/src/rules.ts`, `gate/scripts/rules-fingerprint.ts`): a SHA-256 of a config's
  `policy` and `tools`, and of its `repository` rule when it has one, in every line and counted in a record.
- **A rule for a repository where no AI may be used, or only after the client approved** (`gate/src/repository.ts`,
  two ready rules files in `gate/examples/no-ai/`): the hook blocks every prompt Claude Code hands it and refuses
  every tool call, and writes no word of the prompt anywhere. The stop is two settings, and the hook is one of them;
  the set-up writes both into a project's settings (and so does `gate/scripts/project-settings.ts`, for a rules
  file with no map), checks a set-up and takes it out. A
  record counts the prompts that were stopped. `scripts/live-no-ai.sh` is a check a person runs; it is not a test.
- **The check of a record** (`node gatecheck.mjs record <file>`; `gate/src/record-check.ts`,
  `gate/scripts/check-record.ts`): a record is one signed
  file, counts by default, checked on the command line or on **the page** (`web/verify.html`), which is one file
  that loads nothing. The check reads the marked calls by the fixed reason their rule gave, as codes and never as
  text. The page shows one plain answer first ("In one minute"), with what the record cannot show and a ready reply
  to copy, and `node gatecheck.mjs record <file> --line` prints that answer as one line. A record is offered for
  acceptance, and the command exits 0, only when there is nothing to ask the developer first. `--fingerprint` holds
  the key against the fingerprint you were given another way. Near its end the block has one line for a client with
  more than one contractor, who can ask each of them for the same; it is a sentence with no link. Making a record is
  the paid part and is not in this repository.
- **A scope rule** (`gate/src/scope.ts`) with a ready rules file for a tester on an engagement
  (`gate/examples/pentest-scope/hook-config.json`): a shell command that names a host outside the scope list is
  refused, and so is a `WebFetch` of a URL whose host is outside it. The words of a program that only prints, compares
  or records text are not targets. `WebSearch` is not checked, and an MCP tool only when a rule names it. It reads the
  text of a command and does not watch what runs. An entry of the list may be limited to ports
  (`app.client.test:8093`), a rule may have a window of time (`"from"`, `"until"`, in UTC, by the machine's clock),
  and text put into a plain file by `echo`, `printf` or `tee` alone is let through. Where the reader of commands
  stops before the end of a command, the command is refused with a reason of its own (`scope.gave_up`). A few words
  that look like a host and are not one are let through in the one place each belongs (git's `stash@{0}`, an email
  address in git's settings, a file and a line for an editor, an address in a file's name, the address a known
  server listens on, `localhost` in a command that ssh runs on a machine in scope), and the tests hold beside each
  the same word where it is still refused. The search of code in another language for calls that open a connection
  can never be complete.
- **A page for a tester with a scope, and for someone who wants to break the scope rule**
  (`gate/examples/pentest-scope/README.md`): what it claims, what it does not, a setup in a throwaway folder, the
  ways past it and the wrong refusals we already know, and how to check the record.
- **Managed settings for Claude Code** (`gate/scripts/managed-settings.ts`, `gate/src/managed.ts`): the command prints
  the settings file an organisation's administrator saves so that a developer cannot take the hook out by editing
  their own settings. It installs nothing. It was run in a private mount namespace, not installed on a real machine.
- **A count of the calls the hook never saw** (`gate/src/unseen.ts`), for Claude Code only, from its own session
  files. It is not proof.
- **A witness**: the client (`gate/src/witness.ts`, `gate/scripts/witness-now.ts`) and the server
  (`api/src/witness.ts`, `api/src/witness-alone.ts`) with its rate limiter. Heads of the logs, never a line.
- **Registrar heads** (`gate/src/registrar-heads.ts`), without their tests, which need a registrar program.
- **A hash of a head in a public log** (`gate/src/public-log.ts`, `gate/scripts/file-head-public.ts`): switched
  off unless two variables are set, and never sent to a real log.
- **A check you run yourself** (`node gatecheck.mjs try`; `gate/scripts/try-it.ts`, `docs/check-it-yourself.md`): one command starts your own
  Claude Code against a small program of ours in place of the model on 127.0.0.1, with no map and no wall and with both walls of a map of
  folders, and ends on how many of the ways it tried reached a closed folder. Each session gets a throwaway home
  folder and a dead end for every other address. It was run on one laptop, with one version of Claude Code.
- **The same check beside your own rules** (`node gatecheck.mjs try --yours <your settings file>`,
  `gate/src/try-yours.ts`): for a developer who already writes deny rules and hooks for Claude Code. It carries the
  `permissions` and `hooks` of one settings file of yours into the throwaway project, runs the same ways against
  your rules alone, against both walls, and against both together, and ends on one line of three counts. A rule that
  names your folder plainly is rewritten to the closed folder there and printed; a rule it cannot rewrite plainly is
  named and left out; `env` is dropped whole. A hook that runs a program is run in the throwaway project only, as
  you wrote it but for the name of your folder, and is refused when its text names a path outside your home folder
  or reaches for the network, unless you pass `--allow-their-hook-commands`. Run by us on two samples written after
  Claude Code's documentation, on one laptop; no developer's real settings have been run through it.
- **Secret files closed by name** (`node gatecheck.mjs setup <project> --secrets`; `gate/src/secrets.ts`): one
  command writes a map where everything is allowed except a short list of secret files (`.env`, keys, tokens; each
  name with its reason and the public page it rests on), then both walls. Every other start of the set-up closes
  the same names unless `--no-secrets` is given. A secret file whose name is not on the list is not closed unless
  the map names it, and a key in the home folder is outside the project and is not closed. `.env.example`,
  `.env.sample`, `.env.template` and `.env.dist` stay open: they are made to be shared. With `--agent codex`,
  `gemini`, `qwen` or `opencode` the same names are closed by the hook alone. The commands no longer say that a session already open keeps the
  settings it started with: in the sessions we ran, an open session took up the set-up, and lost it after an
  undo, within six seconds. Start a new session either way.
- **Two levels of reading shell commands under a map** (`gate/src/everyday.ts`, `--level everyday|strict`): at
  the everyday level, which `--secrets` now writes, every program runs (`npm test`, `node`, `python`, `make`,
  `git status`, `git commit`) except a command line that names a secret file, in any spelling the hook can read,
  or that reads, copies or prints a whole folder or a part of git that holds one without excluding it in a way the
  hook reads. Claude Code's own Grep is let through there while Claude Code's rules for those names stand in the
  project's settings. The price is said in the set-up's output and on the pages: the hook reads the command line, not what
  the program does, so a program the AI runs can still open a secret file itself and print it. The strict level is
  what the hook did before: a command runs only when every program in it is on the read-only list. It stays for
  `--level strict` and for every map that closes, limits or waits on a folder, whatever the config asks. A config
  without a level is read at the strict level, as before. `node gatecheck.mjs try --secrets` runs both levels and counts the
  everyday commands each refused and whether a program that opens the secret file itself brought it to the model.
- **`/gatecheck` inside Claude Code** (`gate/skill/gatecheck/`): a skill you install by one link, which starts that
  set-up command with fixed arguments (`secrets`, `check`, `undo`). Run with Claude Code 2.1.346 in print mode
  against a stand-in for the model; never in an interactive session. It is in no marketplace.
- **The check you run yourself, at a secret file** (`node gatecheck.mjs try --secrets`): the same twelve ways aimed
  at a file named `.env`, with no wall and with that set-up.
- **What leaves the machine, statement by statement** (`docs/what-we-collect.md`), with a test that holds the page
  to its rule (`gate/test/what-we-collect.test.ts`).
- **Tests** (`npm test`), run on fixtures and on 127.0.0.1, with a small fuzz of the reader of signed lines and of
  the check of a record (`gate/test/fuzz.test.ts`), and **test passports** made for one fixed moment
  (`gate/specimens/`).
- **For the repository**: `SECURITY.md`, `CONTRIBUTING.md`, a CI workflow, a CodeQL workflow, a Dependabot file
  and a form for telling us what happened (`.github/`), and our own few static analysis rules (`.semgrep/rules.yml`). The workflows had run on
  no host before the repository was published.

### Known limits

See `docs/what-does-not-work-yet.md` and "What is not proven, and what is not yet true" in
`docs/what-we-collect.md`. In one line: nobody outside has used it or checked it.
