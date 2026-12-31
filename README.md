<p align="center">
  <img src="assets/logo.svg" width="330" alt="Gatecheck">
</p>

<p align="center">
  <a href="../../actions/workflows/ci.yml"><img src="../../actions/workflows/ci.yml/badge.svg" alt="Tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache%202.0-0e5a36" alt="License: Apache-2.0"></a>
  <img src="https://img.shields.io/badge/Node-22.18%2B-0e5a36" alt="Node 22.18 or later">
  <img src="https://img.shields.io/badge/State-test%20mode-a8321d" alt="State: test mode">
</p>

<p align="center">
  <b>No AI without your yes. And only as much as you say.</b>
  <br>
  Whoever owns the code says how much AI may do in it. Gatecheck holds the tool to that.
</p>

Gatecheck is a hook. Your AI tool (Claude Code, Codex and the like) starts it before each file it reads or changes and each
command it runs, and Gatecheck answers "go on" or "refused".

- **Both ways.** Close the whole project, open one folder, or have everything wait for a person's yes.
- **On your own machine.** No account and no server. By default the hook sends nothing.
- **For both sides.** Whoever owns the code gives the answer. Whoever works in it types it once.
  Only want the lines for Claude Code's own settings? The website (its address stands in "About") has a page that writes them.

> [!IMPORTANT]
> **Test mode only.** Nobody outside its two makers has used it or reviewed it. Test it yourself before you count on it.

<p align="center">
  <img src="assets/gatecheck.png" width="900" alt="A drawing in coloured pencil: a camel guards a tall green C in a desert. The sign says: Yes, but only this. One laden camel, marked docs, goes in; two others wait outside.">
</p>

**Get started** (under a minute). Clone this repository: the "Code" button on its page gives the address. Nothing needs
installing. In its folder:

```sh
node gatecheck.mjs try
```

It starts your own Claude Code in a small test project that it makes itself, and tries 12 ways to read a closed file. No real AI model is called. Your own settings and account are not used.

**Then tell us, in the "Issues" tab:** the last line it printed or the first error, what got in your way, and which files you
would want closed, and for whom. An issue is public: leave out real names and keys. A way through goes to us [in private](SECURITY.md).

---

## See it in action

<p align="center">
  <img src="assets/demo.svg" width="700" alt="A terminal: the self-test counts 11 of 12 ways without Gatecheck and 0 of 12 with it; the set-up closes secret files and ends on READY; a read of .env is refused.">
</p>

Real output, on one laptop, 22 December 2026. The answers between square brackets are shortened by us.

## What we measured

| Set-up | Ways that reached the closed file |
| --- | --- |
| Nothing set | 11 of 12 |
| Claude Code's own deny rules | 3 of 12 |
| Gatecheck | 0 of 12 |

Claude Code 2.1.346, one Linux laptop. We wrote these 12 ways. A real model chooses its own, so 0 of 12 does not mean that
nothing can get through. More counts, and how to repeat each: [BENCHMARKS.md](BENCHMARKS.md).

## What it does

| | What you get |
| --- | --- |
| **A map of folders** | One answer for each folder: closed, read only, open, or ask first. Written in `gatecheck-map.json` |
| **Secret files closed by name** | `.env` files, keys and tokens, wherever they stand in the project |
| **Two walls in Claude Code** | The hook, and rules in Claude Code's own settings. The other AI tools have the hook alone |
| **A third wall, if you ask for it** | With `--programs`, Claude Code's own sandbox keeps closed files from the tests and scripts the AI runs too. Linux only. Git can still give out an old copy of a secret file that was committed |
| **A set-up that reads itself back** | The last line is `READY` or `NOT READY`, and `undo` takes everything out |
| **A signed log on your machine** | One line for each call and each decision. It stays with you |
| **The check of a record** | A record you were given can be checked on your own computer with the network off |

## When to reach for it

- **It is your code and others work in it.** You say what their AI tools may touch, and you can check a record yourself.
- **You work in somebody's code.** They said no, ask first, or only this. You set your tool to it and send them what you set. It does not show them that it was kept.
- **It is your own project.** You want the AI to build with you and stay out of your keys.

## Close your secret files

```sh
node gatecheck.mjs setup /path/to/your/project --secrets
```

The last line is `READY` or `NOT READY`. `npm test`, `node` and `git` still run. A secret file whose name is not on the list is not closed unless the map names it.
The hook reads the command line, not what a program does, so a program the AI runs can still print a secret. `--programs` narrows that. It does not keep a
secret file out of git: name it in `.gitignore`. Start a new session of Claude Code in the project afterwards.
`node gatecheck.mjs check /path/to/your/project` reads the set-up back, and `undo` in place of `check` takes it out.
[The list of names, and what it does not do](gate/examples/folder-map/README.md#keep-the-ai-out-of-your-secrets). Inside Claude
Code the same is [`/gatecheck secrets`](gate/skill/gatecheck/README.md).

## Set the answer of whoever owns the code

| They say | Run `node gatecheck.mjs setup /path/to/your/project` and add |
| --- | --- |
| "No AI on our code." | nothing |
| "Ask us first." | `--start ask` |
| "Yes, but only this." (for example only `src/`) | `--open src:change` |
| Yes, but not in one folder | `--start open --close data/customers` |

It writes the map, and a short message that you send to your client yourself. **While a folder is closed, the AI may not run
`npm test`, a build, a script or `git commit`** until you list the exact line:
`node gatecheck.mjs setup /path/to/your/project --run "npm test"`. A listed line runs whatever it does inside. If the rest is
open, `--programs` lets tests and builds run, and Linux keeps the closed folder from them.
[Every step, with what it prints](gate/examples/folder-map/README.md).

<details>
<summary><b>Pick your AI tool</b> (Claude Code is the default)</summary>
<br>

| AI tool | Add | What to know |
| --- | --- | --- |
| Claude Code | nothing | Two walls. Version 2.1.295 or later |
| Codex | `--agent codex` | One wall. Trust the project, then review the hook in `/hooks` |
| Gemini CLI | `--agent gemini` | One wall. Trust the folder |
| Qwen Code | `--agent qwen` | One wall. Switch folder trust on, and trust the folder |
| OpenCode | `--agent opencode` | One wall, through a plugin of ours |

Until you have done the tool's own trust step, the hook does not run and every call goes through. Cursor (called Grok Build since 30 November 2026) has no set-up and
was never run. [What ran, and what got through](docs/codex-cursor-gemini.md).

</details>

## Common commands

| Command | What it does |
| --- | --- |
| `node gatecheck.mjs` | says all of this in one screen |
| `node gatecheck.mjs try` | the self-test, with your own Claude Code |
| `node gatecheck.mjs setup <project>` | sets a project up; add an answer from the table above |
| `node gatecheck.mjs check <project>` | reads the set-up back |
| `node gatecheck.mjs undo <project>` | takes it out again |
| `node gatecheck.mjs map check <project>` | says the map in plain words |
| `node gatecheck.mjs record <file>` | checks a signed record, offline. This one needs the packages: see [CONTRIBUTING.md](CONTRIBUTING.md) |

The hook runs from this folder. Keep it, and run `undo` before you move or delete it.

## Prerequisites

You need Claude Code 2.1.295 or later (an older one lets a call through when a hook fails), Node 22.18 or later, `bash`, `git` and `python3`. It is made and tested on Linux. On one of GitHub's Macs the self-test held too, and one of 493 tests failed ([what we know](docs/what-does-not-work-yet.md#the-repository-itself)). Windows is not supported.

## What it does not do

- It is not a sandbox, an audit, a certificate or a compliance opinion. It reads what the AI asks to do, as text, before it runs. It does not watch what a program does once it runs.
- Whoever can edit the AI tool's settings can take Gatecheck out. A program the AI runs can open a closed file itself: the hook reads the command, not what the program does. `--programs` is against that, and [stops some ordinary work too](docs/what-does-not-work-yet.md#programs-and-the-third-wall-setup---programs).
- A file can reach the model with no tool call, for example one you name with `@`. For Claude Code the set-up also writes rules into Claude Code's own settings, and those stopped it in our test. The other AI tools have only the hook. On Linux, Claude Code's own rules and sandbox can be set to hold the same twelve ways without us: [the lines](BENCHMARKS.md).
- Codex, Gemini CLI, Qwen Code and OpenCode were run with a small program of ours in place of the AI model (Qwen Code also in 14 short sessions with one real model), and more gets through there. Cursor was never run.
- Making the record that the owner of the code can check is not in this repository, and nothing is on sale. The check of one is here.

[Everything that does not work yet](docs/what-does-not-work-yet.md) is the page to read before you count on it.

## What leaves your machine

By default nothing: with no network setting in its config the hook makes no network call.
[The short account](docs/what-leaves-your-machine.md), and [every statement](docs/what-we-collect.md) with the test or
the line of code under it. The first sentence is held by `gate/test/no-network.test.ts` › "BY DEFAULT THE HOOK SENDS NOTHING (claude-code): every marked and unmarked call, with no passport, with a passport checked offline, and switched off; any use of the network fails".

## Troubleshooting

| You see | Do this |
| --- | --- |
| Claude Code was not found | `CLAUDE_BIN=/path/to/claude node gatecheck.mjs try` |
| `NOT READY` | the lines above it name the part that is missing; then run `check` again |
| the AI may not run `npm test` or a build | a folder is closed: list the exact line with `--run "npm test"` |
| nothing is refused after the set-up | start a new session of the AI tool, and do its own trust step |

## Documentation

| Page | What is in it |
| --- | --- |
| [Everything that does not work yet](docs/what-does-not-work-yet.md) | every limit we know |
| [Check it yourself](docs/check-it-yourself.md) | the self-test, also beside your own rules |
| [AI may read, and not write](docs/read-not-write.md) | the lines that hold it, without us, and what we counted |
| [What is in it](docs/what-is-in-it.md) | every part, file by file |
| [The other AI tools](docs/codex-cursor-gemini.md) | Codex, Gemini CLI, Qwen Code, OpenCode, Cursor (now Grok Build) |
| [As a Claude Code plugin](docs/claude-code-plugin.md) | the hook only |
| [The record for your client](docs/record-for-your-client.md) | how to check one |
| [What leaves your machine](docs/what-leaves-your-machine.md) | the short account; [every statement](docs/what-we-collect.md) with its test |
| [How it works](ARCHITECTURE.md) · [What we measured](BENCHMARKS.md) | the way of one call; every count |
| [A scope for a security tester](gate/examples/pentest-scope/README.md) · [The check on a client's GitHub](gate/examples/github-check/README.md) | two special cases; the second was never run on GitHub itself |

## Contributing

A failing self-test is the best help: open an issue. A change comes with a test: [CONTRIBUTING.md](CONTRIBUTING.md). Where to
ask: [SUPPORT.md](SUPPORT.md). [Report a weakness](SECURITY.md), not in public. What we believe: [VISION.md](VISION.md). What
changed: [CHANGELOG.md](CHANGELOG.md).

Apache License, Version 2.0: see [LICENSE](LICENSE) and [NOTICE](NOTICE). Built on the AINRA open standard.

## An agent that is switched off

In this repository the line below is shown with test agents only: giving an agent its identity and switching it off
take a registrar, which is not here. A machine that is offline learns of a new switch-off only when a newer status file reaches it.

Once your machine holds the news that an agent's owner switched it off, that agent is refused its next call, checked offline, with no one in the middle.
