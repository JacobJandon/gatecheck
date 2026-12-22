# The record for your client

**Test mode only.** [Front page](../README.md) · [Everything that does not work yet](what-does-not-work-yet.md#the-record-and-the-check-of-a-record)

The hook writes one signed line for each call it is handed, and one more for each call it refuses. A record is one
signed file made from those lines, in one of three modes: `counts` (the default: no text of a call), `calls` or
`commands`. **Making a record is the paid part. It is not in
this repository and not on sale yet.** The check of a record is here: a command, and a page your client opens
without you.

The worst three: a record is made from the developer's own log, on the developer's machine; it does not show that
nothing was left out, or that no other AI was used; and no client has checked one yet.

## Check the record this repository keeps

It is the one record kept here, written by the hook in an earlier test run and signed again two ways with a key
that was then deleted. The check needs the packages, so run `npm ci` once, in the folder of this repository.
Without them it says so and checks nothing (exit 2).

```sh
npm ci
node gatecheck.mjs record gate/test/fixtures/before-rules-two-ways/client-report.json
```

It printed eighteen lines for us (22 December 2026, Node 26.13.1, Linux). Its first seven and its last three, which
say what the check does not show. The fourth is the record's own fingerprint: the one a client names when they
reply about this record.

```text
signed and unchanged
in short: This record is as it was signed. In the time it covers (13 December 2026, UTC), the AI was let through 3 times and refused 2 times.
key fingerprint: FFRRUM3jY6ZygK-Enc0vL7R8o-2ESSdTWudt4vK3Xio
record fingerprint: db21aa96a9460f5c2e1fac22a8bbd2412fc0b6cc7aa3fd111b3c76dd013f5f76
decision chain: no records (no marked call carried a passport)
signed: Signed two ways: Ed25519 and ML-DSA-65. Both checked.
the record says: calls by AI tool: claude-code 5 (2 marked: 0 let through, 0 put to a person, 2 refused)
This shows the record was not changed after signing, and which key signed it. It does not show that nothing was left out, nor who holds the key.
Signed lines do not show that the log was not rewritten by someone who holds the key, nor that its last lines were not deleted (unless you were given the last line's number and digest earlier).
A witness's receipts cover the log only up to the last witnessed head, as it stood when the witness signed. They do not show that the witness's times are true, nor that every receipt the witness gave is in the record: this check does not ask the witness. Today the witness runs in test mode on one machine only.
```

Exit 0 when every check passed, 1 when one failed or the file is not as it was signed, 2 when a file could not be
read or the command line is wrong, and 3 when nothing failed and it is still no pass: a receipt could not be
verified, or the answer leaves something to ask the developer first (a replay, lines made in a test, lines that could
not be read or are not signed, an action let through into a closed part). `--fingerprint <the fingerprint you were
given>` makes the command compare the key too.

**Open the page.** Switch the network off, open `web/verify.html` from this folder in a browser, and drop that same
file on it. In Chromium, with the network off, it showed "Signed and unchanged" and "client-report.json is exactly
as it was signed.", and it asked for nothing but itself. The developer hands the client the record, and, once and
another way, the fingerprint of the key that signed it. The client compares the fingerprint.

## In one minute

Once a record is read, the page shows one block above everything else, written for a client who
is not technical: one plain answer ("This record is as it was signed. In the time it covers (13 December 2026,
UTC), the AI was let through 3 times and refused 2 times."), the fingerprint of the key that signed it, the map of
folders in plain words when the record carries it, four lines on what the record cannot show, two ready replies to
copy (one that accepts the record, one that asks a question) and one paragraph for a questionnaire. The page sends
none of them: the client copies a text and pastes it. Near its end the block holds one more line, for a client with
more than one contractor: "Other contractors work in your code too? You can ask each of them for the same: a map of your folders, a statement in their own name, and a record you check yourself." It is a sentence and nothing more: no link, no
address, nothing that counts who read it, and the page still loads nothing. A file that is not as it was signed gets one sentence, in
red, and nothing else. A map that says "No AI on our code." for every part is shown as that one line, not as a list
by folder. The same answer, as one line for a monthly report:

```sh
node gatecheck.mjs record report.json --line
```

It prints that line and nothing else, and exits as the whole check does. One function makes the line and the page's
answer (`minute` in `gate/src/record-check.ts`); the page holds the same code with its types taken out, and
`gate/test/record-check.test.ts` fails when the two differ. The whole check also prints `record fingerprint:`, the
SHA-256 of the bytes that were signed, which is what a client's reply names. What the answer is not: it is the
record's own count, from the developer's own log; "let through" is what was neither refused nor put to a person; it
does not show that no other AI was used, and whoever can change the AI tool's settings can take the hook out. The
block was tried in one browser, on records the real hook's lines were made into in the makers' own repository; no
client has read it yet.

## Which rules were in force

Every line the hook writes names the rules it was decided under: `"rules"`, the
SHA-256, in hex, of the canonical form of the config's `policy` and `tools`, and of its `repository` rule when it has
one (keys sorted, no white space; `gate/src/rules.ts`). Nothing else of the config is in it, and no text of a call, so it is written with
`logArguments: false` too. The record counts the calls and the marked calls by fingerprint, in the order the
fingerprints came, and the page shows them under "Rules in force". Lines written before the hook named its rules,
and a replay, read "Not recorded", never as rules that are known.

```sh
node gate/scripts/rules-fingerprint.ts /path/hook-config.json                  # the fingerprint, to give the client once
```

A record can also hold the rules themselves (`policy` and `tools`, and a `repository` rule with its reason, its
contact and an approval's role and day, in their canonical form), put in when it is made, for the client to read.
**Rules can name paths and command patterns**, so whoever holds such a record can read them. The default is the
fingerprint alone. The check and the page work the fingerprint out again from the rules in the record, and the page
shows the rules as text.

What a fingerprint does not show: that the hook was installed for every call (it shows which rules the hook had
loaded for each line it wrote; see [calls the hook never saw](#calls-the-hook-never-saw)); that the rules stayed the same (whoever sets them
can change them between sessions, or in the middle of one, and the record shows each change as another
fingerprint); that a line's fingerprint is true (whoever holds the key can write any value into a line and sign
it); and the settings beside the rules, such as `requirePassport`. It was in front of one real session, once
(13 December 2026, Claude Code 2.1.318 in print mode, a scratch folder: four shell commands, the rules swapped after
the second, and the record named two fingerprints with two calls each); the other AI tools, an interactive
session and a sub-agent's calls were not run for real.

## Marked calls, by reason

A rule with a condition gives a reason from a fixed list when it marks a call: the
sentences of the scope rule (`gate/src/scope.ts`) and of the read-only rule (`gate/src/read-only.ts`), 29 in all. The
record counts its marked calls by that reason (`counts.by_reason`, signed with the rest): one row for each reason, as
a fixed code (`scope.host`, `scope.url`, `read_only.program`; the list is `REASONS` in `gate/src/record-check.ts`),
with how many such calls were let through, put to a person and refused. A row `none` counts the marked calls whose
line gives no reason from the list (the rule has none of its own, or the call was refused for its passport), and a row
`other` those whose line gives a reason this version does not know. The reason's text is never copied into a record,
and no word of a command or of a URL is in a count, so the counts are the same in every mode and with
`logArguments: false`. The check prints them (`marked calls by reason: scope.address 2 (0 let through, 0 put to
a person, 2 refused): it names an address that is not in the scope list`), and the client's page shows them under
"Marked calls, by reason", each code with its sentence. A record made before reasons were counted has no such member:
the command says `NOT RECORDED` and the page "Not recorded", never that no call was marked. What a count is not: it is
taken from the developer's own log, as the record states it; a reason is what the tool read in the text of a command
or a URL, not what the command did; a call the hook did not see has no line; and it does not say which refusals were
needed and which were harmless.

## Prompts stopped before the model

Under a `repository` rule the hook writes one signed line for each prompt it
blocked, and the record counts them (`counts.prompts_stopped`, signed with the rest): how many, for how many of them
the hook saw the second setting, how many by each of five fixed codes for why, and how many under each rules
fingerprint. Counts only: no word of a prompt is in a line or a record. The check prints `prompts stopped
before the model: N`, and the page shows the same under "Prompts stopped before the model". A record made before
prompts were counted says `NOT RECORDED` and the page "Not recorded", never 0. What the count is not: it is of
prompts the hook was handed and blocked, from the developer's own log; a prompt sent where the hook was not loaded
has no line; and it does not show that nothing of a prompt reached the model, which depends on the second setting.
See [the stop before the model](what-does-not-work-yet.md#the-stop-before-the-model-no-ai-on-our-code).

## Calls the hook never saw

For Claude Code only: the hook's log compared with Claude Code's own session files. A call that never reached the hook is in no log, so the hook's log alone cannot show it.
Claude Code keeps its own session files (`~/.claude/projects/<project>/*.jsonl`, and a sub-agent's under
`<session>/subagents/`), and each tool call in them carries an id that the hook is also given (`tool_use_id`, see
"PreToolUse input" at https://code.claude.com/docs/en/hooks, read on 13 December 2026). The hook writes that id
into its call line as `call_id`, so the two can be compared. The comparison is `gate/src/unseen.ts`, which is here.
The command that runs it and writes its result into a record is the one that makes a record: the paid part, not in
this repository. What follows says what such a record holds, and what the check here reads from it.

Made with the session files, a record says, for example, `the hook saw 6 of the agent's 9 calls (...); it did NOT
see 3 calls between ...`, and it has one signed member, `unseen`: the number of calls in the session files, the number with a
line, the number without, the first and last time of each stretch without, how many session files were read, how
many lines of the hook's log have no call in those files, and how the calls were matched. Numbers, times and the
agent's name; never a path, a file name, a prompt, a command, a result or an id. The window runs, by default, from
the first call the hook saw to the time the record is made. It works the same with `logArguments: false`.

- **Made without the session files, the record says `"unseen": { "checked": false }`**, the check prints
  `NOT CHECKED`, and the page says "Not checked". Nothing reads that as "all seen", and nothing reads a record made before this
  existed that way either.
- **A record that counts unseen calls is still made.** The check then exits 1 and the page's verdict turns amber,
  with the count and the stretches.
- **What a call with no line can mean:** the hook was not in the settings at the time, the hook was removed or
  switched off, the session ran with other settings, the hook's process did not finish, or the log was cut. The
  count does not say which.
- **What a line with no call can mean:** the session file was deleted, edited or not yet written (Claude Code
  writes it a moment after the call), the session is in another folder than the one named, or the hook was started
  by hand. The count does not say which.
- **A line with no id** (written by an earlier version of the hook) is matched by time and tool name. That can
  pair the wrong call: of two calls of one tool at the same moment the count stays right and the time given for
  the unseen one can be the other's, and a line that a session outside the folder wrote for the same tool at the
  same moment makes an unseen call count as seen. The record says how many were matched that way.
- **What it is not.** It is not proof. The developer who can remove the hook can also delete or edit the session
  files, and the comparison is made on their machine. It raises the bar: hiding a call now takes changing two
  files that agree, one of them signed line by line. Claude Code does not put every call through the hook (a call
  its own validation rejects reaches no hook), so a record of honest work can show a few unseen calls. For Codex,
  Cursor, Gemini CLI, Qwen Code and OpenCode there is no such check: their session files are not read, and a record
  made from those AI tools says nothing about calls their hook did not see.

## A witness, and a public log

Two ways to have someone else hold the last line number of a log (its "head"). The witness runs in test mode, and
the filing in a public log is switched off.

**A witness.** With `"witness": { "url": "http://<witness>/v1/witness/heads" }` in the hook's config, the hook files the heads
after it has written its lines; `gate/scripts/witness-now.ts` files them at once. What goes to the witness: a log's
name, a line number, a digest, your public key and a signature. `api/src/witness-alone.ts` starts the witness's
routes by themselves on a loopback port.

**A public log.** Switched off. `gate/scripts/file-head-public.ts <state folder>` prints one line and exits 0 unless both
`GATECHECK_PUBLIC_LOG=on` and `GATECHECK_PUBLIC_LOG_URL=<the log's address>` are set. There is no default address in
the code, and the hook never files in a public log. With both set, the command first prints what it will file (one
hash for each log's head, your key's fingerprint, and that an entry in a public log can never be removed), then sends
one request for each head: the SHA-512 of a short statement naming the head, your public key and an Ed25519ph
signature. Never a line. The receipts go to `public-log.jsonl` in the state folder and into the next record.

`node gatecheck.mjs record` and the page read each receipt: the hash against the head, the proof against the log's
checkpoint, the checkpoint's signature against the one log key pinned in the code. Only then do they say "filed in a
public log run by others (Sigstore Rekor)". Any other log reads "a log this check does not know" and is not counted.
A receipt carries no time, and it covers no line written after the head it names.
