# What does not work yet

**Test mode only.** [Front page](../README.md)

Every limit we know is on this page, once. Other pages give their worst three and link here.

Six words, used all through:

- **AI tool**: Claude Code, Codex, Cursor, Gemini CLI, Qwen Code or OpenCode. Some lines the program prints say
  "coding agent" or "agent" for the same thing.
- **The hook**: Gatecheck's program. The AI tool starts it before each thing it wants to do (a "tool call": read a
  file, change one, run a command). The hook reads the call as text and answers: go on, ask a person, or refused.
- **The map**: the file `gatecheck-map.json` in your project. It holds one answer for each folder.
- **The two walls**: for Claude Code the set-up writes the hook (the first wall) and also rules in Claude Code's own
  settings, `permissions.deny` (the second wall). Every other AI tool gets the hook only.
- **A stand-in for the model**: a small program of ours on your own machine (127.0.0.1) that answers the AI tool in
  place of a real AI model, with tool calls we wrote. No model is called.
- **Print mode**: Claude Code started for one prompt from the command line (`claude -p`), not a session you type into.

## The five to know first

- **Nobody outside its two makers has used it.** No outside developer has run the hook, made a record or checked
  one, and no client has opened the page. Nobody outside has read the code. There is no independent audit.
- **It is not a sandbox.** It reads what the AI asks to do, as text, before the call runs. It does not watch what
  a program does once it runs. It is also not an audit, a certificate or a compliance opinion.
- **Whoever can edit the AI tool's settings can take Gatecheck out.** That is you, and it is also a program the AI
  runs. [A hook that stays](what-is-in-it.md#a-hook-that-stays) is for an organisation with an administrator; it
  was never installed on a real machine.
- **A program the AI runs can open a closed file itself.** The hook reads the command line, not what the program
  does. A test, a build or a script the AI wrote a moment before can read a closed file and print it. For Claude Code you
  can ask for [a third wall](#programs-and-the-third-wall-setup---programs) against that. It is off by default, and it stops
  some ordinary work too.
- **A file can reach the model with no tool call.** A file you name with @ in a prompt is read by the AI tool
  itself, so the hook never sees it. In Claude Code the second wall stopped that in our runs. The other AI tools
  have only the hook.

Do not put it in front of anything that matters until you have tested it yourself: `node gatecheck.mjs try`.

## What we ran, and what we never ran

- **One laptop.** Everything was run on one Linux laptop and in one browser, on Node 26. The tests also ran on
  Node 22, and the self-test and the set-up once on 22.18.0, the oldest version we name. On macOS it
  ran once ([below](#the-repository-itself)). Windows was never tried. The reading of shell commands was tried in bash and,
  much less, in zsh; with the BSD tools of macOS only in that one run.
- **Short sessions that were told what to try.** In almost every run the model was a stand-in, and the calls were
  ones we wrote. A real model chooses its own ways. A zero in our counts does not mean that nothing can get through.
- **The same runs again.** Every run of 15 to 17 December with a stand-in for the model (Claude Code 2.1.346 and its
  plugin, the stop before the model, the markers, Codex, Gemini CLI, Qwen Code, OpenCode) was made again on 22
  December 2026, on the same laptop, after the hook's reading of shell commands was rewritten: the same counts.
- **Real sessions.** The hook ran inside real sessions of Claude Code (2.1.318, 13 December 2026: one under the
  read-only rules, one under a tester's scope, one in which the rules were swapped, two compared with Claude Code's
  own session files, nine with managed settings in a private mount namespace, one of those with a sub-agent; and
  2.1.336, 5 December 2026, a few with a registrar and an owner's console, which are not in this repository). All
  were in print mode, short, and told what to try.
- **Few runs with a real model.** Almost every count here is from calls we wrote. With a real model we asked one everyday question 27 times in
  Claude Code, on 24 December 2026: [what came of it](../BENCHMARKS.md#the-same-asked-of-a-real-model).
- **One test with a real model in another AI tool.** Qwen Code, 17 December 2026, one model, 14 sessions on small
  made-up projects. It does not show that no model can get round the hook. See
  [the other AI tools](codex-cursor-gemini.md#qwen-code-with-a-real-model).
- **Never in daily work.** It has not been left on in anyone's daily work.
- **"Ask a person", seen once.** Claude Code 2.1.346 in its own window, 23 December 2026, one kind of call (`rm`), a program
  of ours in place of the model and at the keys. The question came up and the file stayed while nobody answered. "No" kept
  it, "yes" deleted it; without our rule it was deleted with no question. Claude Code has "Yes" marked when it asks, so Enter
  says yes.
- **Not run for Claude Code:** the editor extension, the desktop app, an interactive session with a real sign-in,
  the sandbox for shell commands, a prompt sent while another runs.
- **A new process for each call.** The AI tool starts the hook again for every call: about 0.1 s for a call on our
  laptop (the middle one of 25 calls, 22 December 2026). Your machine can differ.
- **A call already running is not stopped.** When an agent's passport is switched off, the refusal comes at its
  next call. (A passport is a signed file that says who an agent belongs to; see "Passports" below.)

## The set-up (`node gatecheck.mjs setup`)

The command prints these lines at every set-up, word for word:

<!-- setup-limits -->
- It asks nobody. The answers in a map are the client's to give: you send the message yourself, and the client confirms it or tells you what to change.
- READY is about this project's files and settings as they stand now. The command does not start Claude Code, and a session started in another folder does not load these.
- Do not count on a session of Claude Code that is already open: start a new one in this folder. In the sessions we tested (Claude Code 2.1.346, print mode, 15 December 2026), a call right after the set-up was not stopped in the open session and one six seconds later was; after an undo, a call right after it was still stopped and one six seconds later was not.
- It sets up Claude Code and no other AI tool. For Codex, Gemini CLI, Qwen Code or OpenCode, run it with --agent codex, --agent gemini, --agent qwen or --agent opencode: that writes one wall, not two, and more gets through.
- The names of files in closed folders can reach the model before any tool call, so before the hook. In the sessions we tested (Claude Code 2.1.346, print mode, 20 December 2026), Claude Code sent the model the project's `git status` at the start: the names of a closed file with a change not yet committed and of a new closed file went to the model's address, their contents did not. With nothing changed, no file name was sent.
- It is not a sandbox.
- Whoever edits the settings can remove the hook.
- It cannot prove that no other AI was used.
- Nobody outside the makers has used it.
- It makes no record. It switches the signed log on; making a record from that log is another command.
- It does not read your own settings (~/.claude/settings.json) or managed settings. Either can add a hook or switch a project's hooks off.
<!-- /setup-limits -->

More about the set-up:

- **It exits 0 only for `READY`.** `READY` says that the files and settings are in place. It does not say that a
  session loads them.
- **A map that is there is kept and never written over**, but for one that `--secrets` wrote and nobody has changed
  since. Then `--start`, `--open` and `--close` are not used, and the command says so in a note. Read the notes: the last line counts them ("READY, with 1 note above").
- **A folder that is not on the disk.** `--close` with a name that is not there ends `NOT READY`. A map you edit by
  hand can still name a folder that is not there: the set-up prints a note, and the real folder stays open.
- **A project inside a larger git repository** is set up as you named it, with a note. The rest of the repository
  is not covered.
- **A map closed everywhere also stops every prompt** in that folder, `/gatecheck` too. Run the command in a
  terminal.
- **The message for the client** holds no sentence about a signed record, no key and no page. It does not say
  that any check was run. You send it yourself; the command sends nothing.
- **`map approve` writes what you tell it.** `--by` is a role, not a name. The command and the hook cannot check
  that the client gave the approval. An approval that cannot be read, or that has ended, stops everything in its
  folder. The end time is read by the machine's clock: a clock set back defeats it. The command does not write
  an approval whose `--by` holds an address (an `@`); written by hand it cannot be read. One dated a day that has
  not begun anywhere yet does not hold. The approval is part of the rules' fingerprint, so a record shows from
  which line on it was there.
- **`--shared`** writes `.claude/settings.json` with this machine's paths in it. It is not for the other AI tools.
- **Markers (`--tripwire`)** are off by default, because they write files into the client's closed folders. A model
  that reads a marker and never repeats it is not caught.
- **Old Node.** The commands need Node 22.18 or later.

## The map, and the two walls for Claude Code

What the map does not stop, as the program lists it. (In these lines `scripts/project-settings.ts` and
`gate/scripts/map.ts check` are the programs behind `node gatecheck.mjs setup` and `node gatecheck.mjs map check`.)

<!-- map-limits -->
- A file the developer names with @ in a prompt, a selection sent from an editor, and a pasted image's path: Claude Code reads those itself and no tool call is made. The second wall is for them: the deny rules that scripts/project-settings.ts writes into Claude Code's own settings.
- A command on the developer's own list of allowed commands. It is let through unread, and a program it starts can read and change any folder.
- A copy of a closed folder that stands somewhere else: a build's output, a backup, a second work tree, a package that bundles it. The map knows folders by their place.
- A hard link: a second name for the same file. It cannot be told from a file by its path.
- A link inside an open folder that leads into a closed one, when a search follows it. Named by its own path it is refused; reached by a search program that follows links it is not seen. `gate/scripts/map.ts check` lists such links.
- An old commit. git's history is read with today's map: a file that stood in an open folder in an old commit is shown, even if it stands in a closed one now. A file's id in git, learnt some other way, is shown too.
- What a listed program does because of its surroundings: an alias or a function of the developer's shell, a variable that was already set, git's own configuration.
- A file that changes between the check and the run: the check reads the disk a moment before the tool does.
- A read outside the project. The map is about one project: a file somewhere else on the machine is not its business, a key or a token included.
- A session that does not load the hook: one started in another folder, another coding agent, or the hook taken out of the settings by a person.
- What the model already holds. A folder closed today was open yesterday: what was read then is not taken back.
<!-- /map-limits -->

What the rules in Claude Code's settings (the second wall) do not stop. Claude Code's documentation for them was
read on 15 December 2026.

<!-- deny-limits -->
- The rules are applied by Claude Code, not by this tool. Whoever can edit the settings file can take them out, and a session started in another folder does not load them.
- Claude Code's documentation calls the reading rules a best-effort attempt for search tools and for a file named with @ in a prompt. What we saw in our own sessions is in scripts/live-folders.sh, and it is one version on one machine.
- A shell command can still read a closed folder when it does not name the file (a search from a folder above it), when it reads an old commit (git show), or when it starts a program that opens files itself. With the settings alone, all three brought a closed file to the model's address in our run. The hook in front of the agent is the wall for those, and it refuses a command whose files it cannot know.
- A closed folder that holds an open one is closed name by name, as it stands on the day the command is run. A file or folder made there later is not covered until the command is run again.
- A name that holds a wildcard character, or a space at an end, cannot be written as a rule. Such names are counted and said, and are closed by the hook only.
- The rules follow the map as it was when they were written. After the map changes, an approval ends or a new one is given, run the command again: --check says when the settings and the map no longer agree.
- Tools that are not Claude Code's own (MCP servers) and other coding agents do not read these rules.
- A secret file is closed by its name, as the map's list spells it, at any depth under the project's folder and nowhere else on the machine. The hook does not tell capital letters apart; whether Claude Code's rule also closes a name written with other capital letters was not tested, so count on the hook alone for that.
<!-- /deny-limits -->

What we saw of the two walls:

<!-- live-run -->
- **One run for each set-up, thirteen calls we wrote** (`scripts/live-folders.sh`, Claude Code 2.1.346, print mode,
  a stand-in for the model, 15 December 2026). With both walls, none of the ways we tried brought the closed file
  to the model's address.
- **Neither wall is enough without the other.** With the hook alone, the file named with @ reached the model. With
  the settings alone, `grep -r` from a folder above, `git show` of an old commit and a Python one-liner did.
- **With both walls, Claude Code's own rules refused Read, Edit and Write before the hook was asked.** Such a
  refusal leaves no line in the hook's log, so it is not in a record's counts.
- **Do not read the zeros as "nothing can get through".** Not tested: an interactive session, the editor
  extension, the sandbox for shell commands, another version of Claude Code, another AI tool.
<!-- /live-run -->

- **A call in an open folder gets no answer from the hook.** Claude Code's own permission rules then decide, as
  they did before.
- **A command whose files the hook cannot know is refused.** A command you listed is let through unread.

## While a folder is closed: shell commands

When a map closes a folder, limits one or waits for an approval, the hook reads shell commands at the strict
level, whatever the config asks. The set-up prints:

<!-- strict-limits -->
- At the strict level the hook also refuses every shell command whose files it cannot know: a test run, a build, a script, and a git command that prints old commits of the whole project (git show HEAD, git diff main) while a secret file stands in it, or any git command over the whole project while the map closes a folder. Naming open folders after ` -- ` lets those git commands through. To let another command through, a person writes its exact line into the hook's config ("map": { "file": "gatecheck-map.json", "commands": ["npm test"] }). A listed command is let through unread, and a program it starts can read any file, a secret one too.
<!-- /strict-limits -->

- **In plain words:** `npm test`, a build, a script and `git commit` are refused until you list the exact line:
  `node gatecheck.mjs setup /path/to/your/project --run "npm test"`. A listed line runs whatever it does inside.
- **The read-only list is a list of names, not a watch on what runs.** It was in front of one short real session
  that was told what to try (Claude Code 2.1.318, 13 December 2026, seven calls). An interactive session, a
  sub-agent, real work, and a session that looks for a way round were not run.
- **What the read-only list cannot see:** a listed name that is another program on the machine (an alias, a
  function, the `PATH`, a variable set before, git's configuration); git's own bookkeeping (`.git/index`, a fetch
  in a partial clone); what is read (any file, a key or a token; a read of `/dev/tcp` opens a connection); a tool
  the rules file does not name (an MCP tool that writes; `Task` and `Agent`, where no run has shown a sub-agent's
  calls at the hook; `WebFetch`, `WebSearch`, `Skill`; tools added after 13 December 2026); a file whose name is
  an option (`cat *`); another shell (the text is read as sh and bash read it, with zsh's groups in a name such
  as `.(env|x)`; zsh's other patterns are not all read; fish, PowerShell and cmd.exe are read wrongly, most often
  refused).
- **It refuses harmless commands it does not know** (a `for` loop, `git log $BRANCH`).
- **A pattern in a rules file you write by hand is yours to get right.** A rule's `when.matches` is a regular
  expression. One that takes very long on some text holds the hook up for that call. What an AI tool does with a
  hook that runs out of its time was not tested.

## Secret files (`setup --secrets`)

The command prints these lines, word for word:

<!-- secrets-limits -->
- It is not a sandbox. The hook reads what the AI asks to do before it runs. It does not watch what a program does once it runs.
- Whoever edits the settings can remove it.
- A secret file whose name is not on the list is not closed unless the map names it. The list is names: it does not read what a file holds.
- It is about this project. A key in your home folder (~/.ssh, ~/.aws, ~/.gnupg) is outside the project and is not closed by it.
- It leaves .env.example, .env.sample, .env.template and .env.dist open, because they are made to be shared: a real secret written into one is not closed unless the map names that file.
- It closes every *.pem and *.key, whether or not it is a private key. To open one, a person takes the name off the map's list and names the files to close instead.
- A search of what files hold (grep -r, Grep) is refused when the folder searched holds a secret file: search a folder that holds none, or name the files. Claude Code's own Grep is let through at the everyday level while its rules for the secret files stand in the project's settings: they leave those files out of what it finds, and that one wall holds there alone. A listing of names (Glob, LS) is let through, and can show that a secret file is there.
- A copy of a secret under another name, a value already in the conversation, and a secret a program prints when it runs are not seen.
<!-- /secrets-limits -->

`--secrets` writes the everyday level of reading shell commands: `npm test`, `node` and `git` run. Its price:

<!-- everyday-limits -->
- At the everyday level the hook reads the command line, not what a program does. A program the AI runs can still read a secret file itself and print it: a test that prints the environment, a script that opens .env, or a script the AI wrote a moment before.
- Some programs load .env by themselves. The hook refuses the ones it knows to print what is in it (docker compose config, dotenv, and code on the line that loads .env and reads the environment). Others are let through: make -p prints what a Makefile takes from .env.
- Code written on the command line is read for the names in it and for shell commands, and not followed. Code that goes through a folder by itself (os.walk('config'), fs.readdirSync), or that packs, moves or removes a whole one (python3 -m zipfile, fs.renameSync), is let through.
- At the everyday level a program the AI runs can change any file a program can, the settings that hold the hook among them. The hook refuses a command line that names the map, the hook's config or the AI tool's settings (.claude, .codex, .gemini, .qwen, .opencode, opencode.json), unless every program that is given the name only reads, and one that removes, moves or copies a whole folder that holds them; it does not see what a program does.
- A name built while the command runs (from a variable set elsewhere, from pieces, by changing a variable as it is used, or read from a file) is not seen. A command that names a secret file is refused also when it would not print what is in it (wc -l .env, cp .env.example .env). Only a look at whether the file is there (test -f .env, ls -l .env, git check-ignore .env) is let through.
- git is read with today's files. A secret file that only an old commit or another branch holds is not looked for: git show feature can print it. A git command that puts other files on the disk (checkout, switch, reset, stash, revert, a new work tree) is let through: it changes a secret file or the map when git tracks them. With no map on the disk the hook refuses every call.
- The hook does not stop git add -A from taking a secret file that .gitignore does not name: it then stands in your next commit.
- A pattern such as * is read as shells read it by default: it leaves out names that start with a dot. A shell whose own settings say otherwise is not seen.
- A tool the hook does not know (from an MCP server, for example) is let through unless its call names a secret file or the hook's own files. What such a tool reads by itself is not seen.
- A setting a program reads from the session's environment is not read: a config file for rg named by RIPGREP_CONFIG_PATH before the session started can make rg read hidden files, a .env among them.
- The hook does not go by .gitignore: a search over a folder that holds a secret file (rg KEY at the top of a project with a key file in it) is refused even when the program would skip that file.
- Folders that a package manager fills (node_modules, site-packages) are not looked through for secret files: a search or a copy takes what stands in them.
- At the everyday level the AI's own file tools can change a file outside the project, as a program can: a file in /tmp, its own notes. A name on the list of secret files, the settings of the AI tools in your home folder and the hook's own files stay closed there too.
<!-- /everyday-limits -->

- **Tried on one file.** Against the real Claude Code it was tried on one file, `config/.env`, with twelve ways
  and six everyday commands we wrote, in print mode with a stand-in for the model (2.1.346, 15 and 22 December
  2026). No
  other name on the list was tried this way.
- **Each wall alone, at a secret file:** with the hook alone the file named with @ reached the model; with the
  rules alone `grep -r`, `git show` and a Python one-liner did. At the everyday level the hook alone was run as a
  plugin (22 December 2026): the same one way of twelve.
- **Public keys (`*.pub`) are not on the list.** They are closed only inside a folder called `.ssh`.
- **With `--agent codex`, `gemini`, `qwen` or `opencode`** the same names are closed by the hook alone. Codex,
  Gemini CLI and Qwen Code were never started for that. OpenCode was, once (`read` of `.env`, `cat .env` and
  `grep -r` refused; `node -e` ran).
- **`/gatecheck` inside Claude Code** was never typed in an interactive session, and nobody outside the makers has
  installed it. Only a person starts it. A `Read` of `.env` right after `/gatecheck secrets`, in the same session,
  brought the value back (twice): start a new session.

## Programs, and the third wall (`setup --programs`)

It is off unless you ask for it, for Claude Code only. It switches on Claude Code's own sandbox for shell commands, so that
the operating system keeps what the map closes from the programs the AI runs. The command prints these lines, word for
word. While a folder is closed:

- Commits stay with you: the AI may not commit while a folder is closed. git's store is shut to programs, so a test or a build that asks git for something fails.
- It holds only while the rest of the project is open to change. A map that closes everything but a folder needs the closed files for its tests, so there a test run stays refused until you list it.

With `--secrets`:

- A program that needs a secret file does not get it: a test or an app that loads .env fails, or runs without it, when the AI starts it.
- A secret file that was once committed: a program can ask git for the old copy. The hook refuses the git commands that name it, and cannot see one inside a program.

In both:

- Some work stops for the AI's own commands: a database or a server on this machine, Docker, a dev server you open in your browser, a push over SSH. Claude Code's sandbox shuts those, and it asks you before a command reaches a new website. Run them yourself, or take this wall out again.
- Claude Code's own pages say: "Bash sandboxing isn't a security boundary." It is one more wall, not a safe.
- A session that somebody starts with other settings on its command line, or a command a person types after "!", does not have it.
- Two sessions under one folder at the same moment: now and then a command does not start ("bwrap: Can't find source path"). Nothing got through by it: run the command again. The sandbox can also leave empty files behind in .git.
- Run on one Linux laptop with Claude Code 2.1.346, with commands we wrote. Never on a Mac. On Windows it is not there.

- **What ran** (22 December 2026, Claude Code 2.1.346, print mode, a stand-in for the model, one Linux laptop; to do it
  again: `CLAUDE_BIN=/path/to/claude LIVE_ONLY="programs-folder programs-secrets" scripts/live-folders.sh`). A folder closed
  and the rest open: 0 of the 12 ways reached the closed file, `npm test`, `node` and Python ran, and six programs that
  opened it, opened it through a link, asked git for the old copy, moved its folder, wrote into the hook's files or listed
  the key's folder all came back with nothing. With `--secrets`: 0 of 12, six everyday commands of six ran, and one of the
  six programs got through, the one that asks git for a secret file that was committed.
- **The hook reads the settings again at every call.** When a part of the wall is missing or was widened, it reads
  strictly, as without this wall, and the refusal says why. It cannot see that the sandbox itself has a hole.

## The stop before the model ("No AI on our code.")

- **It is two settings, and the hook is only one of them.** With the hook alone, in most print-mode sessions on
  Claude Code 2.1.318 and in none of the others, Claude Code blocked the prompt and still sent the typed line to
  the model's address in two small requests. With `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` set beside it, no
  request was seen at that address in any session in which the prompt was stopped. The set-up writes both. When
  one is missing the check says `ONLY ONE PART`.
- **Counted on one laptop:** two versions (2.1.318 and 2.1.346), print mode and interactive sessions typed by a
  program, with a key that is not a key, 14 December 2026, against a counter on 127.0.0.1
  (`scripts/live-no-ai.sh`, which a person starts; it is not one of the tests). Claude Code's documentation does
  not say that the variable stops those requests. So we never say "nothing is sent" of the hook alone, or without
  "in the sessions we tested".
- **Not stopped:** a session started in another folder (it does not load the project's settings); Codex, Cursor,
  Gemini CLI, Qwen Code and OpenCode (none is stopped at the prompt). Claude Code can keep a blocked prompt in its
  own files on your disk. The hook writes no word of a prompt anywhere.
- **"Ask us first." sessions:** Claude Code 2.1.318, print mode, 14 December 2026, two runs each. An approval that
  ended was run in tests only, on calls built by hand.

## The self-test (`node gatecheck.mjs try`)

- **A person runs it. It is not one of the tests.** It needs Claude Code, Node 22.18 or later, `bash`, `git` and
  `python3`. Without Claude Code it starts nothing and ends `NOT RUN`.
- **We wrote the 12 ways.** One laptop, one version of Claude Code. Another version can do other things.
- **It leaves its throwaway project in your temporary folder** and prints where. Remove it when you have looked.
- **Beside your own rules (`--yours`):** no developer's real settings have been run through it, only two samples
  we wrote after Claude Code's documentation. Neither sample is all a developer can write.
- The command's own lists of what it does not show, the run under `strace`, and what `--yours` leaves out are on
  [check it yourself](check-it-yourself.md#what-it-does-not-show).

## Other AI tools

Everything here is in full, with what ran, on [the other AI tools](codex-cursor-gemini.md).

- **One wall, not two.** Codex, Gemini CLI, Qwen Code and OpenCode get the hook only: no rules of their own are
  written, a prompt is not stopped before the model, and no page for the client is made. A project is set up for
  one AI tool at a time.
- **The last line is never `READY` alone.** For each of the four, a step is a person's and no file shows it, or
  the check cannot read how the tool is started. The command says which, every time.
- **Cursor was never run.** It was never installed, started or signed in to. Its part is tested only against the
  shapes its documentation gives. There is no one-step set-up for it.
- **Codex** (0.177.4, a stand-in for the model, 15 December 2026): the hook with a map refused all eleven ways we
  tried. Got through, 4 kinds: text typed to a program an earlier call had started; a hook nobody reviewed inside
  Codex (`/hooks`), which Codex skips without a word (then all eleven ways got through); a hook that cannot
  start; a project Codex does not list as trusted. The trust step itself was never run.
- **Gemini CLI** (0.73.0, a stand-in, 15 December 2026): refused all sixteen ways. Got through, 5 kinds: a file
  the prompt names with @; the names of the project's files, which Gemini CLI sends with every request; a hook
  that cannot start; a folder that is not trusted, started with `--skip-trust`; hooks switched off in your own
  settings. Antigravity CLI, which needs a Google account, was not run.
- **Qwen Code** (0.30.3, a stand-in, 15 December 2026; its notes on 20 December): refused all sixteen ways. Got
  through, 6 kinds: a file the prompt names with @; the names of the project's files; a hook that cannot start,
  unless its entry says `"onFailure": "block"`; a hook Qwen Code did not load (the project's hook ran only with
  folder trust on and the folder trusted; with folder trust off, also with `--approval-mode yolo`, every call went
  through); a folder that is not trusted; hooks switched off in your own settings. The approval inside Qwen Code
  was never tried. Qwen Code keeps notes for itself: the hook lets it write them and does not read what they say.
- **OpenCode** (1.19.6, a stand-in, 15 and 16 December 2026): it has no hook of its own, so a plugin of ours
  starts the hook. Refused all sixteen ways. Got through, 3 kinds: a file handed over with `--file`; OpenCode
  started with `--pure` or with OPENCODE_DISABLE_PROJECT_CONFIG; a plugin file that does not load (OpenCode says
  nothing and runs every call).
- **"Ask a person" does not exist in the five.** A call your rules would put to a person is refused.
- **Not run in any of them:** an interactive session, MCP tools, sub-agents, the web tools, their apps and editor
  extensions. A real model only in Qwen Code, as said above.
- **The settings files of the four name paths of this machine** (for Qwen Code, a starter file in your home
  folder). Keep them out of commits: in a git repository the set-up writes them into `.git/info/exclude`, which
  does not take out a file git already holds.

## The Claude Code plugin

In full on [the plugin's page](claude-code-plugin.md).

- **One wall only.** A plugin cannot write `permissions.deny`. With the plugin alone the file named with @ reached
  the model (1 of 12 ways).
- **Five ways to switch it off or not load it** let 11 of 12 ways through: `claude plugin disable`,
  `claude plugin uninstall`, `false` for it in `.claude/settings.local.json`, `disableAllHooks`, and a session
  that does not load the scope it was installed in. A session started in a subfolder did not load it either.
- **It refuses every call** in a project with no `gatecheck-hook-config.json`, and when the hook cannot start or
  does not answer.
- **Not run:** an interactive session, the `/plugin` panel and the trust question, a marketplace from GitHub,
  managed settings, macOS and Windows. `claude plugin install` tries to reach the npm registry.

## The scope rule for a security tester

In full, with every way past it we know, on [its own page](../gate/examples/pentest-scope/README.md).

- **It reads the text of a command. It does not watch what runs.** It does not see a name that resolves elsewhere,
  a program that is not what its name says, a bare host name given to a program that is not on its list, or
  anything a program does after it starts.
- **Its lists of options were written from each program's help text and manual page on one machine.** No scanner
  was started against a host to check them, and nobody outside has tried to break it. It was in front of six short
  real sessions that were told what to try (13 December 2026), one of them with a fetch by a sub-agent.
- **It still refuses some harmless commands** (an outside URL in an `echo` whose output goes into a pipe, or in a
  `git log --grep`). `WebSearch` is not checked, and an MCP tool only when a rule names it. The record counts the
  marked calls by reason; it does not say which refusals were harmless.

## The record, and the check of a record

In full on [the record for your client](record-for-your-client.md).

- **The paid part is not here, and is not on sale.** Making a record, the page you send your client, the sample
  for a client and the share of single folders are not in this repository.
- **What the check was run on:** the one record this repository keeps (made before lines named their rules), and
  records the paid part's own tests make. No client has checked a record.
- **What a record cannot show:** the lines themselves; that nothing was left out (a call that never reached the
  hook is in no log); who holds the key (the fingerprint, given another way, is the only thing that tells two keys
  apart); lines written after the last witnessed head; that no other AI was used.
- **What a record shows of the map.** A signed line never holds the path that was asked about, and never a
  folder's name: it names parts of the map by number. A record counts by those parts ("entry 1", "entry 2", "the
  rest") unless the rules are put into the record when it is made; then each part carries its path and its
  answer, and whoever holds the record can read them.
- **The rules' fingerprint shows what was loaded, not what was enforced.** It does not show that the hook was
  started for every call. Whoever sets the rules can change them at any time, and whoever holds the key can write
  any fingerprint into a line. No client has compared one. Lines written before this was built name no rules.
- **The count of calls the hook never saw is for Claude Code only, and is not proof.** It compares two files on
  the developer's machine, and the developer can delete or edit Claude Code's session files too. It was run on one
  real pair of sessions (2.1.318, print mode, 13 December 2026: 5 calls, 3 of 5 seen). A sub-agent's calls, an
  interactive session, a resumed session and other versions were not compared in a real run. Nothing reads the
  session files of Codex, Cursor, Gemini CLI, Qwen Code or OpenCode.
- **The page (`web/verify.html`)** was run in one browser (Chromium, by the tests), not in Firefox or Safari. It
  needs a browser whose own cryptography checks Ed25519 signatures; in one that cannot, it gives no verdict and
  says so.

## Passports, the witness, the public log

- **Passports.** A passport is a signed file that says who an agent belongs to. The only passports here are test
  passports made for one fixed moment (`gate/specimens/`). Nothing in this repository issues a passport or
  switches one off: that takes a registrar, which is not here. So the switch-off is shown with test passports only.
- **The witness runs in test mode, on the machine that starts it.** (A witness is a second party that signs the
  last line number of your log.) A witness beside the log it signs shows a client nothing more than the
  developer's own key does. It has to be run by someone else, somewhere else, and nobody runs one. Its key has no
  rotation.
- **The public-log filing is switched off, and has never been sent to a real log.** Every test files in a fake log
  on 127.0.0.1. Whether Sigstore's Rekor takes the request is not known. One log key is pinned (the log for the
  period that began on 23 September 2025); a later period's log reads as a log the check does not know. No
  timestamp is asked for. The page does not check your signature inside the log's entry; the command line does.
- **Registrar heads ship untested here.** Their tests need a registrar program that is not in this repository.
  The two small commands that file a head by hand and fetch a registrar's list are not here either.

## A hook that stays (managed settings)

How to print them, and the nine sessions run by run, are on [what is in it](what-is-in-it.md#a-hook-that-stays).

- **Never installed on a real machine.** Nine short sessions in a private mount namespace on Linux (bubblewrap, no
  administrator rights), Claude Code 2.1.318, print mode, 13 December 2026, each told what to try. No file was
  written to the machine's own `/etc`, and the real user settings file on that machine was neither read nor
  changed: the managed file and the user's settings file of each run were scratch files that stood at those paths
  only inside that namespace, where the managed file belonged to the user and not to an administrator. The rest of
  that user's Claude Code was as it is every day (its plugins, its agents, its list of trusted folders), so these
  were not clean installs.
- **The nine sessions ran an earlier form of the hook.** They named `agent-hook.ts`; the settings name
  `agent-hook.mjs` since 22 December 2026, and no session was run under those. Run 1 was made before the last
  changes to the scope rule's reader. Runs 2 to 9 were made with the reader as it is now but for one case added
  after them (the words of an `echo` whose group, loop or shell sends its output to a file are read); the three
  calls of those runs, handed to the finished hook by hand, were decided the same way. In runs 4, 5 and 6 `Bash`
  was allowed on the command line (`--allowedTools`), so that Claude Code's own permission rules would not stop
  what the failed hook let through. In run 2 nothing but the user's hook allowed the first call.
- NOT RUN: a managed settings file installed by an administrator on a real machine; macOS and Windows;
  `--settings` trying to take the hook out; a project's settings in a folder Claude Code trusts; a hook that a
  plugin or an agent's own file brings, beside `allowManagedHooksOnly`; a hook that times out; an interactive
  session; bare mode; a Claude Code older than v2.1.295. Each of those rests on the documentation's sentences, not
  on a run.
- **What Claude Code's documentation does not say** (read on 13 December 2026):
  - whether a hook in managed settings runs in bare mode (`--bare`): the page on it says bare mode skips
    "auto-discovery of your hooks" and that a hook in `~/.claude/settings.json` does not run, and does not name
    managed settings.
  - any variable or command-line flag that points Claude Code at a managed settings file somewhere else: only the
    system paths, the operating system's own policy stores, settings fetched from a server, and an option an
    embedding program passes are named.
- **What managed settings do not stop:**
  - **An administrator of the machine.** Whoever can write the system folder can edit or delete the file. A
    developer with `sudo` is one.
  - **The agent run from another program.** Managed settings bind Claude Code only. A developer who calls the
    model from another tool, or from a copy of the program that does not read that folder, is not under them.
  - **Another agent.** Codex, Cursor, Gemini CLI, Qwen Code and OpenCode do not read this file.
  - **A developer who changes what runs.** The hook is started as the developer, with the environment Claude Code
    was started in. A variable that changes what `node` loads (`NODE_OPTIONS`) takes the hook out, and
    `"onFailure": "block"` does not help, because nothing failed. `gate/test/managed.test.ts` shows this as a
    test.
  - **A hook file, a rules file or a `node` the developer can write.** The settings only name them. Put all three
    in folders only an administrator can write, parent folders included. The command's own check of this is by
    owner and permission bits only, on the machine it runs on.
  - **The hook's logs.** The hook runs as the developer and writes its state folder as the developer, who can
    delete it. A record made from the logs shows a gap or a broken chain. It cannot keep one from being made.
  - **An older Claude Code.** `"onFailure": "block"` needs v2.1.295 or later, by the documentation; no older
    version was run. Before it, a hook that fails or times out lets the call through. Runs 4 to 6 show both sides
    in version 2.1.318, for a hook that cannot start; a hook that times out was not run.
  - **Bare mode**, perhaps: see what the documentation does not say. The same page says `--bare` "will become the
    default for `-p` in a future release".
  - **WSL.** The documentation says that on WSL `/etc/claude-code` is "user-writable as well".
- **`--only-managed-hooks` also stops the developer's own hooks** (a formatter, a linter), so it is not the
  default.
- **With the stop before the model** the managed settings were printed and held against the documented shape in
  tests. They were never installed, and no session was run under them.

## The check on the client's GitHub

- **It has never run on GitHub.** Its workflow file's steps were run one by one with bash on one laptop, on
  repositories made by git in a temporary folder. GitLab, macOS and Windows were not tried.
- **A folder closed to the AI is Allowed only with the developer's signed statement,** which is made by the paid
  part and is not here. It shows what the developer signed for, not that no other AI was used. See
  [the check's page](../gate/examples/github-check/README.md).

## The repository itself

- **Not published as a package.** There is no `npm install` for it; you run it from a copy of this repository.
  Version 0.1.0 has no tag and no release.
- **A Mac.** `.github/workflows/mac.yml` asks one of GitHub's own Macs, by hand. Its first run, on 25 December 2026
  (macOS 26, Apple chip, Claude Code 2.1.346): the self-test gave 11 of 12 with nothing set and 0 of 12 with both walls, and
  set-up, check and undo worked. Of the hook's 493 tests 490 passed, 2 were skipped and 1 failed; that run did not keep the
  name of the one. Until a run is green and a person has used it there, don't count on it on a Mac. `--programs` was not tried there.
- **The workflows are new.** `.github/workflows/ci.yml` and `codeql.yml` ran on GitHub for the first time on 22 December
  2026, the day this repository was published. Both passed. Before that the tests had run on our laptop only.
- **Static analysis is thin.** `npm run lint:security` runs a few rules of our own with Semgrep. A clean run
  shows that none of those shapes is in the code, and no more. CodeQL first ran on this code on 22 December 2026. The fuzz test
  (`gate/test/fuzz.test.ts`) makes a few hundred small changes from a fixed seed to two logs and one record; it is
  not guided by coverage, and it does not reach the hook's reading of a call, the witness server or the page.
- **What leaves your machine was checked by our own tests only,** on one machine. The tests run calls we built by
  hand, and the trap they use sees only what goes through Node's own modules. See
  [what leaves your machine](what-leaves-your-machine.md).
- **Reporting a weakness in private** needs a GitHub account: `SECURITY.md` names the "Report a vulnerability" button. There is
  no other private route, and nobody has sent a report through it yet.
