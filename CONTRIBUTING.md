# Contributing

**Test mode only.** This repository is test-mode software. Read `README.md` first, and
`docs/what-does-not-work-yet.md`.

## Get it and run it

It needs Node 22.18 or later. Nothing is built: Node runs the TypeScript files as they are. The hook, the set-up
and the self-test (`node gatecheck.mjs`) need nothing installed; the tests and the check of a record need the
packages:

```sh
npm ci
npm run typecheck
CHROMIUM_PATH=/path/to/chromium npm test
```

Without `CHROMIUM_PATH` the browser tests are skipped and say so. A change to `web/verify.html` needs them run in a
browser. The tests work in throwaway folders in your temporary folder and remove them; a file with a failed test
keeps its own and says where (`gate/test/tidy.ts`).

## Report a problem, ask for something

- **A problem that is not a weakness:** an issue, in the repository's "Issues" tab. Say what you ran, what you saw, what you expected, the commit, and your version of
  Node.
- **A weakness:** not in public. See `SECURITY.md`.
- **Something you would like it to do:** an issue too. Say what you are trying to do, not only what to add.

## The test rule

**Every change comes with a test, and all suites pass.**

- New behaviour has a test that fails without it. A fix has a test that fails on the old code.
- `npm run typecheck` gives no error.
- `npm test` passes whole, with the browser tests run (not skipped) when a page changed.
- A change to what leaves the machine, or to what a file holds, changes `docs/what-we-collect.md` with it. One of
  the tests (`gate/test/what-we-collect.test.ts`) fails when a statement of that page has no test and no line of
  code under it, or names one that is not there.
- `npm run lint:security` gives no finding, where Semgrep is installed (see below).
- A test runs on fixtures and on 127.0.0.1. It asks nothing of any other host.
- A test's name says what it shows. Where a test does not show something a reader would expect, the file says so.

## What a good change is

- One thing. A small change is read sooner.
- It says what it does and what it does not do. If something does not work yet, the change says so, in
  `docs/what-does-not-work-yet.md` or beside the code.
- A sentence about what leaves the machine, or what a file holds, stands only with a test or a line of code under
  it. `docs/what-we-collect.md` is written that way; keep it so.
- No claim that the software is secure, compliant, audited or certified. Nobody outside has checked it.
- One name for one thing: "AI tool" for Claude Code, Codex and the like. A limit is said once, in
  `docs/what-does-not-work-yet.md`; another page gives its worst three and a link.
- No new package without a reason in the change. Versions are exact, and `package-lock.json` changes with them.
- No key, token, real name, real email or real project's log in a file, a test or a fixture. Fixtures are made up,
  and say so.
- Text in plain English, in full sentences.

## Static analysis

`npm run lint:security` runs Semgrep with the rules in `.semgrep/rules.yml`, from this folder only, with its
metrics off and no rule fetched. It needs Semgrep on your machine (it is not an npm package); without it the
command fails. The rules are our own and few: they look for ways out to a shell, code made from text, weak hashes,
guessable randomness, a connection check switched off, a pattern or a module made from text that is not written in
the file, and a page that takes text as markup or names another host. They are not a full scan. A line that a rule
marks and that is meant stays only with the reason written beside it.

The repository also carries a CodeQL workflow (`.github/workflows/codeql.yml`). It had run on no host before this
repository was published.

## Licence of what you send

The repository is under the Apache License, Version 2.0 (`LICENSE`). What you send for inclusion is taken under
the same licence, as its section 5 says. Send only what you may give under it.
