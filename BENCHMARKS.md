# What we measured

**Test mode only.** Our own runs, on one Linux laptop, almost always with a small program of ours in place of the AI model.
Nobody outside has repeated them. We wrote the ways that were tried; a real model chooses its own.

## Claude Code 2.1.346: how many of 12 ways reach a closed file

| Set-up | Reached |
| --- | --- |
| Nothing set | 11 of 12 |
| Sample deny rules, written by us after Claude Code's docs | 3 of 12 |
| A sample `Bash` hook, written by us after Claude Code's docs | 8 of 12 |
| Gatecheck, alone and beside each sample | 0 of 12 |

Repeat it: `node gatecheck.mjs try`. Beside your own rules: [check it yourself](docs/check-it-yourself.md).

## The other AI tools: how many of the ways we tried were refused

| AI tool | Version | Refused | Kinds of ways that still got through |
| --- | --- | --- | --- |
| Codex | 0.177.4 | 11 of 11 | 4 |
| Gemini CLI | 0.73.0 | 16 of 16 | 5 |
| Qwen Code | 0.30.3 | 16 of 16 | 6 |
| OpenCode | 1.19.6 | 16 of 16 | 3 |
| Cursor | never run | not known | not known |

Each kind is named on [the other AI tools](docs/codex-cursor-gemini.md).

## What it costs

Signing a call's two log lines took 32.9 ms on that laptop, and more on a busy one. The test `the hook stays fast` in
`gate/test/lines.test.ts` prints the number for your machine.
