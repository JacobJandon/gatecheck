# The map: one answer for each folder

Test mode only. [Front page](../../../README.md) · [Everything that does not work yet](../../../docs/what-does-not-work-yet.md)

A map is one file in your project, `gatecheck-map.json`. It says, for each folder, what your AI tool may do there.
Gatecheck's hook is a small program that Claude Code starts before each thing the AI does (read a file, change one,
run a command). It reads the map and refuses what the map does not allow.

**The owner of the code gives the answers:** the client for the client's code, the developer for the developer's
own. There are three, and a map uses them word for word:

| The answer | In the map | What the AI may do in that folder |
| --- | --- | --- |
| No AI on our code. | `"ai": "no"` | Nothing. A call that reads or changes a file there is refused. |
| Ask us first. | `"ai": "ask"` | Nothing, until an approval is written into the map. Then read and change, until the approval ends. |
| Yes, but only this. | `"ai": "only"` with `"may": "read"` or `"may": "change"` | Read only, or read and change. |

A map also holds `"secrets"`: a list of file names, such as `.env` and `*.pem`. A file with one of those names is
closed wherever it stands in the project, whatever its folder's answer is.
[Keep the AI out of your secrets](#keep-the-ai-out-of-your-secrets) has the list.

## One step

One command sets a project up for one client. Run it in the folder of this repository; nothing needs installing.

<!-- one-step -->
```sh
node gatecheck.mjs setup /path/to/the/project --open src:change
```

```text
Project: /tmp/try/project
What Claude Code may do here:
  src/             read and change
  everything else  nothing: "No AI on our code."
  secret files     nothing, wherever they stand: .env, .env.*, *.pem, *.key, and 18 more
Shell commands: only ones that read, on files that are open. A test run, a build, a script and git commit are refused until you list the exact line.
  To list one: node gatecheck.mjs setup /tmp/try/project --run "npm test"
Written in the project: gatecheck-map.json (the answers), gatecheck-hook-config.json, .gatecheck/, .claude/settings.local.json (the hook, and rules of Claude Code's own), gatecheck-for-client/.
Signed log: ~/.gatecheck/state/project-f6185e5caa42, outside the project.
For the client: read /tmp/try/project/gatecheck-for-client/message.txt, then send it yourself. Nothing was sent.
What it does not do:
  It is not a sandbox. Whoever edits the settings can remove it.
  The names of changed files, closed ones too, can reach the model when a session starts. What is in them does not go that way.
  It cannot prove that no other AI was used.
  Nobody outside the makers has used it.
  Every limit, and all that was done: the same command with --all
Read it back: node gatecheck.mjs check /tmp/try/project
Take it out:  node gatecheck.mjs undo /tmp/try/project
Now start a new session of Claude Code in the project's folder. One that is already open may not be held.
Checked: 7 of 7 parts are in place.
READY
```
<!-- /one-step -->

That is what the command printed on 22 December 2026, in a copy that holds only this repository's part, for a
throwaway project with a folder `src/`, a folder `data/` and one file at the top. No AI tool was started for it.
`/tmp/try` stands for the throwaway folder we used. In a project that is a git repository it prints one line more,
about git (below).

The last line is `READY`, or `NOT READY: ` with what is missing and the one command to run. When the command has
something to tell you, it prints a `NOTE:` and the last line counts the notes: `READY, with 1 note above`. Read
them. The same command with `--all` prints every limit and everything that was done.

What you can add:

| You add | What it does |
| --- | --- |
| nothing | The whole project is "No AI on our code." Every prompt in that folder is stopped too. |
| `--start ask` | The whole project is "Ask us first." Nothing, until an approval is written (below). |
| `--start read` | The AI may read everything and change nothing. |
| `--open src` | Closed, but `src/` may be read. `--open src:change`: read and changed. Give it as often as you need. |
| `--start open --close data/customers` | Open, but `data/customers/` is "No AI on our code." `--close data/customers:ask`: "Ask us first." |
| `--run "npm test"` | Lets the AI run that exact line while a folder is closed (below). |
| `--programs` | Lets every test, build and script run, and the operating system keeps what is closed from them. With `--secrets`, or `--start open --close <folder>`. Claude Code on Linux; [what it stops](../../../docs/what-does-not-work-yet.md#programs-and-the-third-wall-setup---programs). |
| `--contact "the project lead"` | Who to ask, as a role and never a person's name. |
| `--no-secrets` | A map without the list of secret file names. |

`--start` is what holds for everything the map does not name: `closed` (the default), `ask`, `read` or `open`.

**A map that is there is kept and never written over.** Then `--start`, `--open` and `--close` change nothing, and
a note says so. One map is replaced: the one that `--secrets` wrote, when nobody has changed it since. To change a
kept map, edit `gatecheck-map.json` by hand, with the owner of the code, and run the command again.
`node gatecheck.mjs map check /path/to/the/project` reads a map back in plain words. It says
`Everything is stopped, except: ...` for a map that starts closed, and `Everything is allowed, except: ...` for one
that starts open.

**A folder with a typing mistake closes nothing.** `--close` with a name that is not on the disk ends `NOT READY`,
and nothing is written. A map edited by hand that names a folder that is not there gets a note.

## While a folder is closed: list the commands the AI may run

While a map closes a folder, limits one or waits for an approval, the AI may run only commands that read, on files
that are open. `npm test`, a build, a script, `git status` and `git commit` are refused: the hook cannot know which
files they touch. To let one through, list its exact line:

```sh
node gatecheck.mjs setup /path/to/the/project --run "npm test"
```

The set-up then prints: ``Listed, and they run whatever they do inside: `npm test` ``. That is the price: a listed
line is let through unread, and a program it starts can read any file, a closed one too. List few.

## "Ask us first.": write the approval down

When the owner of the code approves a folder that says "Ask us first.":

```sh
node gatecheck.mjs map approve /path/to/the/project --folder data/customers --by "the owner of the code" --on 2026-12-22 --until 2027-06-30T18:00:00Z
node gatecheck.mjs setup /path/to/the/project
```

After `--start ask` it is the whole project that waits: write `--rest` in place of `--folder data/customers`.
`--by` is a role, never a person's name. The command writes the approval down. It does not know whether it was
given: you keep the owner's word for it. When the approval ends, the folder is closed again.

## The message for your client

The folder `gatecheck-for-client/` holds `message.txt`, the few lines you send in your own name, and
`map-in-plain-words.txt`, one line for each folder. The message uses the three answers word for word, asks the
client to reply "confirmed" or to say what to change, says that "confirmed" changes no contract, and lists the
limits. Read it before you send it: the command sends nothing.

In this repository's part the message holds no sentence about a signed record, no key and no page, and it does not
say that any check was run. Making a record and the page for the client is the paid part, which is not here.

## What goes into git

In a project that is a git repository the set-up prints:

```text
  In git: gatecheck-map.json may be committed. The others name folders of this machine: the set-up keeps them out, in .git/info/exclude.
```

The others are `gatecheck-hook-config.json`, `.gatecheck/` and `.claude/settings.local.json`. The set-up writes
them into the repository's own exclude file, never into `.gitignore`, and `undo` takes that block out again.
`gatecheck-for-client/` is not kept out: it holds the message for your client and no path of this machine. The
signed log and its key are outside the project, under `~/.gatecheck/state/`. `--shared` writes
`.claude/settings.json`, the file a repository shares, with this machine's paths in it, and that file is not kept
out.

**A secret file is not kept out of git by this.** The hook does not stop `git add -A` from taking a secret file
that `.gitignore` does not name: it then stands in your next commit. Put `.env` and its like into `.gitignore`
yourself.

## Read it back, take it out

```sh
node gatecheck.mjs check /path/to/the/project
node gatecheck.mjs undo /path/to/the/project
```

`check` reads, writes nothing, and ends `READY` or `NOT READY: ...`. `undo` takes out what the set-up put in and
ends `UNDONE`. A file you changed since is kept and named. The signed log and its key are not touched. Running the
set-up twice is the same as running it once. Start a new session of Claude Code after each of them.

## What the AI is told

A refused call gets the reason in the map's own words:

```text
Gatecheck refused this call: the client's answer for "data/customers/" is "No AI on our code."
```

A call in a folder the map opens gets no answer from the hook: Claude Code's own permission rules then decide, as
they did before.

## Keep the AI out of your secrets

For yourself, with no client. One command closes the secret files of a project to the AI and leaves the rest of
the day's work alone: every program runs (`npm test`, `node`, `python`, `make`, `git status`, `git commit`), but a
command line that names a secret file, or reads a whole folder that holds one, is refused.

<!-- secrets-step -->
```sh
node gatecheck.mjs setup /path/to/the/project --secrets
```

```text
Project: /tmp/try/project
What Claude Code may do here:
  the whole project  read and change
  secret files       nothing, wherever they stand: .env, .env.*, *.pem, *.key, and 18 more
Shell commands: every program runs, but a command that names a secret file, or reads a whole folder that holds one, is refused. What a program does once it runs is not watched.
Written in the project: gatecheck-map.json (the answers), gatecheck-hook-config.json, .gatecheck/, .claude/settings.local.json (the hook, and rules of Claude Code's own).
Signed log: ~/.gatecheck/state/project-1937b7f6b191, outside the project.
What it does not do:
  It is not a sandbox. Whoever edits the settings can remove it.
  The names of changed files, closed ones too, can reach the model when a session starts. What is in them does not go that way.
  A secret file under a name that is not on the list is not closed.
  Nobody outside the makers has used it.
  Every limit, and all that was done: the same command with --all
Read it back: node gatecheck.mjs check /tmp/try/project
Take it out:  node gatecheck.mjs undo /tmp/try/project
Now start a new session of Claude Code in the project's folder. One that is already open may not be held.
Checked: 7 of 7 parts are in place.
READY
```
<!-- /secrets-step -->

That is what the command printed on 22 December 2026, for a throwaway project with one folder `data/`. No AI tool
was started for it. It writes nothing for a client. `check` and `undo` are the same as above.

The list of names, as a new map holds it. It is one file, `gate/src/secrets.ts`, where each name also carries the
public page its reason rests on; every page was read on 15 December 2026.

<!-- secret-names -->
| A file or a folder named | Why it is closed |
| --- | --- |
| `.env` | An application's settings as NAME=value lines, passwords and API keys among them. |
| `.env.*` | The same file for one mode or one machine (.env.local, .env.production). It leaves .env.example open, which is made to be shared. |
| `*.pem` | PEM text holds a private key as often as a certificate, and the name does not say which. |
| `*.key` | The usual ending for a server's private key. A presentation with the same ending is closed too. |
| `id_rsa`, `id_ecdsa`, `id_ecdsa_sk`, `id_ed25519`, `id_ed25519_sk`, `id_mldsa44_ed25519` | A private key for SSH, under the name ssh-keygen gives it. |
| `.npmrc` | npm's settings, which can hold the token for a registry. One that holds only a registry's address is closed too. |
| `.pypirc` | The user name and password, or token, for uploading Python packages. |
| `.netrc` | Login names and passwords for hosts, read by curl and by ftp. |
| `credentials.json` | The name Google's quickstarts give the OAuth client file you download, which their sample reads to sign in. |
| `service-account*.json` | A service account's key file holds its private key. Under another name the file is not closed. |
| `.aws` | The folder of the AWS command line, whose file credentials holds access keys. It stands in the home folder as a rule, where this list does not reach. |
| `.ssh` | The folder of SSH's keys. It closes the public keys and the list of known hosts in it too. It stands in the home folder as a rule, where this list does not reach. |
| `.gnupg` | GnuPG's folder, which holds the secret keys. It stands in the home folder as a rule, where this list does not reach. |
| `*.p12` | A PKCS#12 file, made to carry a private key together with its certificate. |
| `*.pfx` | The same kind of file under its other ending. |
| `*.tfstate` | Terraform's state, which holds every secret value of the configuration in plain text. |
| `*.tfstate.*` | A file beside the state with one more ending, as GitHub's ignore template for Terraform lists it. |
<!-- /secret-names -->

Not on the list:

- `id_rsa.pub`, `id_ed25519.pub` and every other `*.pub`: A public key is not a secret. ssh(1): "These files are not sensitive and can (but need not) be readable by anyone." Inside a folder called .ssh they are closed with the folder.

How it held against twelve ways at one secret file, and what it cost in everyday commands, is on
[check it yourself](../../../docs/check-it-yourself.md#at-a-secret-file).

### Inside Claude Code: `/gatecheck`

`gate/skill/gatecheck/` is a skill for Claude Code. Install it once, as a link from your own skills folder to that
folder of this repository:

```sh
mkdir -p ~/.claude/skills && ln -s "$PWD/gate/skill/gatecheck" ~/.claude/skills/gatecheck
```

Then, in a session in any project, a person types `/gatecheck secrets`, `/gatecheck check` or `/gatecheck undo`.
Each starts the set-up command above once, with fixed arguments, and nothing else. Start a new session afterwards.
Only a person starts it: the skill is marked so that the AI cannot start it by itself. To take the skill away:
`rm ~/.claude/skills/gatecheck`. What was run of it and what was not is on
[its own page](../../skill/gatecheck/README.md).

## The two files here

- `gatecheck-map.json` is an example map: customer data is "No AI on our code.", the payments code is "Ask us
  first.", the texts of the website are "Yes, but only this." (read and change), and the rest of the project may be
  read and not changed.
- `hook-config.json` is a hook config that names the map.

`node gatecheck.mjs map new /path/to/the/project --rest ask` starts an empty map by hand, in place of the set-up.

## The worst three

1. It is not a sandbox. The hook reads what the AI asks to do, as text, before it runs. A program the AI runs can
   open a closed file itself, unless you set up with `--programs`.
2. Whoever can edit the AI tool's settings can take the hook out. That is you, and a program the AI runs.
3. A listed command (`--run`) is let through unread, and the names of changed files in closed folders can reach
   the model when a session starts.

Every other limit of the map, of the set-up, of Claude Code's own rules and of the secret files is on
[everything that does not work yet](../../../docs/what-does-not-work-yet.md), under
"The set-up", "The map, and the two walls for Claude Code", "While a folder is closed" and "Secret files".
