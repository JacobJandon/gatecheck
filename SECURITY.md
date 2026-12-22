# Reporting a weakness

**Test mode only.** Everything in this repository runs in test mode. Nobody outside has audited it. This page says
how to tell us about a weakness in private, and what happens then.

## Which version is looked after

| Version | Looked after |
| --- | --- |
| The newest commit of the main branch (0.1.x) | yes |
| Anything older | no: there is no older release |

## How to report

Please do not open a public issue for a weakness, and do not put its details in a pull request.

**The private route:** on this repository's page on GitHub, open the "Security" tab and choose "Report a
vulnerability". It is there once the repository is public and private reporting is switched on; until then there
is no route. The report is not public: the people who look after this repository read it. It needs a GitHub
account.

In a report, say:

- what you did (a command, a file, a config), so that it can be done again;
- what you saw, and what you expected;
- the commit you ran, and your version of Node and of the operating system;
- whether you want to be named when it is fixed.

Do not send a real key, a real token, or a log of a real project. A made-up one shows the same thing.

## What happens then

- A first reply within 14 days of the report.
- If it is a weakness: a fix on the main branch with a test that fails without it, a line in `CHANGELOG.md`, and
  your name beside it if you asked for that.
- If we do not think it is one, the reply says why.

There is no reward programme. No time for a fix is promised: this is test-mode software with no release in use.

## What counts

- A call that the rules mark and that the hook lets through, or a switched-off passport that is not refused.
- A log line, a record or a receipt that was changed and still reads as signed and unchanged: on the command line
  (`node gatecheck.mjs record <file>`) or on the page (`web/verify.html`).
- Anything that leaves the machine and that `docs/what-we-collect.md` says does not.
- A text of a call's arguments in a file that the page says does not hold one.
- The page (`web/verify.html`) made to run a script, load something, or show a record's text as markup.
- The witness server (`api/src/witness.ts`) made to keep or give out more than the page says, to sign a head it
  should refuse, or to stop answering by a single request.

## What is already known, and written down

These are limits, not secrets. `docs/what-does-not-work-yet.md` and `docs/what-we-collect.md` ("What is not
proven, and what is not yet true") list them. For example:

- whoever can edit the AI tool's settings file can take the hook out;
- the read-only list reads the text of a command and does not watch what runs;
- the key that signs the lines is a file on the developer's machine, and whoever holds it can sign anything;
- of the six AI tools, Claude Code has run in real sessions. Codex, Gemini CLI, Qwen Code and OpenCode have run
  against the real program with a small program of ours in place of the model, Qwen Code also in 14 short sessions
  with one real model, and Cursor was never run.

A new way around one of these is still worth a report.
