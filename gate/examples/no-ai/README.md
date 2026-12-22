# No AI in this repository

Test mode only. Two ready rules files for a repository whose client does not allow AI tools on its code, for the hook
in front of Claude Code.

| File | The client's rule | What the hook does |
| --- | --- | --- |
| `hook-config-no.json` | No AI here. | Stops every prompt it is handed. Refuses every tool call. |
| `hook-config-approval.json` | No AI until we approve. | The same, until an approval is written into the file. Then it decides as it does without the rule. |

The person who sent the prompt sees the reason and who to ask, in the words you put in the file:

```
UserPromptSubmit operation blocked by hook:
Gatecheck stopped this prompt: no AI may be used in this repository. Reason given: The contract for this
repository forbids the use of AI tools on this code. Who to ask: The person at our company who holds this
client's contract.
```

## Switch it on in one project

With a map, the set-up does this in one step: `node gatecheck.mjs setup /path/to/the/project` writes "No AI on our
code." for every folder, and `--start ask` writes "Ask us first."; see [the map](../folder-map/README.md). What
follows is for a rules file of your own, with no map.

Copy one of the two files, change `reason` and `contact` to your own words, and add `"state": "/path/gate-state"`
for the signed log. Then, from the folder this repository is in:

```sh
node gate/scripts/project-settings.ts /path/to/the/project /path/to/your/hook-config.json
node gate/scripts/project-settings.ts --check /path/to/the/project
```

The first command adds the hook to `/path/to/the/project/.claude/settings.local.json` and keeps what the file holds.
The second reads the set-up back and says what is there. Start a new session of Claude Code in that folder afterwards.
`--remove` takes it out again. `--shared` writes `.claude/settings.json`, the file a repository shares, instead; the
paths in it are this machine's.

## The stop is two settings, and the hook is only one of them

The command writes both, together:

1. the hook on `UserPromptSubmit`, the event on which Claude Code hands a hook the prompt before the model sees it;
2. `"CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1"` in the settings' `env`.

With the hook alone, Claude Code blocked the prompt and still sent the line that was typed to the model's address,
in two small requests. What we counted, with a counter in place of the model's address on the same machine
(Claude Code 2.1.318, print mode, one laptop, 14 December 2026, two runs of each):

| Set-up in the project's own settings | Requests that reached the model's address | Of them, holding the typed line |
| --- | --- | --- |
| No hook | 9 | 8 (6 of them also held a line of a project file) |
| The hook alone (one part) | 3 | 2 |
| The variable alone (the other part) | 6 | 6 (all 6 also held a line of a project file) |
| Both parts | 0 | 0 |
| Both parts, `approval` with no approval | 0 | 0 |
| Both parts, `approval` with an approval that holds | 6 | 6 (the prompt goes on, as the rule says) |
| Both parts, two prompts in one session | 0 | 0 |
| Both parts, a session made earlier and continued | 0 | 0 |
| Both parts in the project, Claude Code started in the folder above it | 9 | 8 |

The same day we ran 40 more sessions by hand, on two versions of Claude Code, in print mode and interactive (two
prompts in each interactive session, typed into a terminal by a program, with a key that is not a key and a settings
folder of its own). Four sessions of each set-up with the hook, two of each without it. Requests that held a typed
line, session by session:

| Claude Code | Session | No hook | The hook alone | Both parts |
| --- | --- | --- | --- | --- |
| 2.1.318 | print mode | 8, 8 | 2, 2, 2, 0 | 0, 0, 0, 0 |
| 2.1.318 | interactive | 21, 21 | 0, 0, 0, 0 | 0, 0, 0, 0 |
| 2.1.346 | print mode | 10, 10 | 0, 0, 0, 0 | 0, 0, 0, 0 |
| 2.1.346 | interactive | 21, 21 | 0, 0, 0, 0 | 0, 0, 0, 0 |

**Do not read the zeros under "the hook alone" as safe.** In the first row the same set-up sent the typed line in
three sessions and not in the fourth: whether it goes out looks like a matter of timing, and it can happen where we
did not see it. In the second half of the sessions every request was counted, not only those that carry text: with
the hook alone one empty request still went out each time, and with both parts there was none of any kind. The
program that typed into the terminal is not in this repository.

So: with both parts, in the sessions we tested, no request reached the model's address. That sentence is about those
sessions and nothing else. Never say "nothing is sent" of the hook alone, or without "in the sessions we tested".
`scripts/live-no-ai.sh` runs the same check on your machine; a person starts it, and it is not part of the tests.

The variable also switches off what Claude Code's documentation lists for it: updates, telemetry, error reporting,
feedback, release notes, availability checks and feature flags. That documentation does not say that it stops the two
small requests; that it did is what the check above saw.

If one part is missing, the check command says `ONLY ONE PART`, and the hook says so in its answer to each prompt it
stops and writes it into its log line (`"traffic_setting": false`).

## The approval

When the client approves, write it into the `repository` rule of the `approval` file:

```json
"approval": { "by": "the client's head of engineering", "on": "2026-12-14", "until": "2027-03-31T00:00:00Z" }
```

`by` is a role, not a person's name. `on` is the day. `until` is optional and in UTC; from that moment everything is
stopped again. An approval that cannot be read stops everything. It is you who writes it: the hook cannot check that
the client said so. The approval is part of the rules' fingerprint, so a record shows from which line on it was there.

## The log and the record

With a `state` folder the hook writes one signed line for each prompt it stopped: the time, why (as a code), whether
it saw the second setting, the session's id, and the rules' fingerprint. It holds no word of the prompt. A record
made from the log counts them, as "prompts stopped before the model: N", with how many of them had the second
setting, and the check of a record (`node gatecheck.mjs record <record>`) and the page that checks one show
the same. Making a record is the paid part.

## What it does not do

It was not shown, and so it is not claimed:

- The editor extension, and an interactive session with a real sign-in: the interactive sessions that were run had a key that is not a key and a settings folder of their own.
- A prompt sent while another is running.
- A sub-agent started in another folder that reads this one, and any session started in another folder: a session started in the folder above this one does not load this project's settings, so nothing here stops it.
- Other AI tools. Codex, Cursor, Gemini CLI, Qwen Code and OpenCode are not stopped at the prompt: for them the rule refuses tool calls only, and that was never run against the real tools.
- What Claude Code sends to other addresses (updates, telemetry). Only the model's address was counted.
- Whoever can edit the project's settings file can take both parts out. Managed settings (gate/scripts/managed-settings.ts) are harder to take out; they stop an edit of the developer's own files and not an administrator.
- Claude Code can keep a blocked prompt on the developer's own disk (its session file, its prompt history). The hook writes none of it; it does not remove what Claude Code wrote.
- Any Claude Code but the two versions that were run (2.1.318 and 2.1.346).

And three more things to know:

- A hook that is too slow or fails would let the prompt through; the settings this command writes say
  `"onFailure": "block"`, which needs Claude Code 2.1.295 or later.
- The count in a record is of prompts the hook was handed and blocked. A prompt sent where the hook was not loaded has
  no line.
- It is not a sandbox, an audit or a certificate.

What Claude Code's documentation says of each step, sentence by sentence with its address and the day it was read
(14 December 2026), is `PROMPT_DOCS` in `gate/src/repository.ts`.
