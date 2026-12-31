# What we collect

**Test mode only.** Nothing here is in live use, and nobody outside has checked any of it. No outside firm has
audited this code.

This page says what leaves a developer's machine when the hook runs, and what the witness server in this repository
keeps. The other servers the hook can be told to call (a registrar, the owner's console) are not part of this
repository, and this page says nothing about what they keep.

The rule it is written under: **a sentence about privacy stands only when a test or a line of code is under it.**
Where there is none, the page says so, and the last section lists what is not proven and what is not yet true.

## How to read this page

Paths are from the repository's root. Under each statement:

- a test is written as the file, then `›`, then the test's name in quotes. Run it with `node --test <file>` in that
  file's package;
- a line of code is written as the file, a colon, the line's number, the word `has`, and the words on that line.

`gate/test/what-we-collect.test.ts` fails when a test named here does not exist, when a line does not hold the words
quoted, when a statement has neither under it, or when a file named here is not in this repository. `npm test` runs
it.

Every test here runs on fixtures and on 127.0.0.1. What a test does not show is said beside it.

## The hook on your machine

With no network setting in its config, the hook sends nothing. It was run as the real command for each of the six
AI tools it reads the calls of: every marked and unmarked fixture call, with no passport, with a
passport checked against the directory on disk, and with a passport that was switched off. Every way a Node process
reaches the network, looks up a name, or starts another program or a thread was trapped, and any use fails the test.

- `gate/test/no-network.test.ts` › "BY DEFAULT THE HOOK SENDS NOTHING (claude-code): every marked and unmarked call, with no passport, with a passport checked offline, and switched off; any use of the network fails"
- `gate/test/no-network.test.ts` › "the trap itself: every way out it names is seen and refused, and Node's own fetch is caught one layer down when fetch is left alone"

The hook's own files call the network at three places, and each is behind a setting that is off unless you set it:
`passport.refresh`, `report`, and `witness` or `registrarHeads`. They import no module that opens a socket, and no
installed package holds a native addon.

- `gate/test/no-network.test.ts` › "the hook's own files: fetch is called at three places, each behind a setting that is off unless set; no other way out is named; no installed package holds a native addon"
- `gate/scripts/agent-hook.ts:232` has `if (refresh?.url) {`
- `gate/scripts/agent-hook.ts:169` has `if (state && (config.witness?.url || config.registrarHeads?.url)) {`
- `gate/scripts/agent-hook.ts:326` has `if (config.report?.url && config.report.token && !testClock) {`

What it keeps on your own machine, when you give it a `state` folder: a line for each call (`calls.jsonl`), a line
for each decision (`decisions.jsonl`), the key that signs them, and, once a marked call is let through, two files
of counts. The folder and every file in it are made for their owner only. With or without that folder, it keeps the
compiled form of its own program in `~/.gatecheck/cache`, so that the next call starts sooner: that folder is made
for its owner only too, holds no word of a call, and can be deleted at any time.

- `gate/test/starter.test.ts` › "THE KEPT PROGRAM lies in ~/.gatecheck/cache, only for its owner, and holds no word of a call; without the folder the answer is the same"
- `gate/test/no-network.test.ts` › "on your own machine, by default: the call log and the decision log keep the command text, each line as it was before `logArguments` reached the decision log; the folder and its files are for their owner only"
- `gate/test/no-network.test.ts` › "BY DEFAULT THE HOOK SENDS NOTHING (claude-code): every marked and unmarked call, with no passport, with a passport checked offline, and switched off; any use of the network fails"

The set-up command puts one more file into that folder: when it writes into a settings file that was there before, it
first keeps the text of that file, for its owner only (`before-` and the file's path). `undo` gives the file back from
it, byte for byte, and takes the copy away.

- `gate/test/setup.test.ts` › "--undo GIVES A PERSON'S OWN SETTINGS FILE BACK BYTE FOR BYTE, however it was written: with their own hook, rules, model and values, and with the variable the set-up needs already set to anything; what they changed since is kept, and no copy of the file is left anywhere"
- `gate/scripts/setup.ts:586` has `const beforeFile = (state: string, file: string) => join(state, `

What the hook looks at in your project to answer a call: the map, the names of files and folders, git's own index,
the ignore files (for a line that lets a hidden file back in), and the rules in Claude Code's settings (before a search
with its Grep tool). It opens another file in three cases, and keeps, prints and sends nothing of it. For `git diff`, a
secret file that git tracks is hashed, to see whether it has changed since it was added. For a search whose names go on
to a program that can change files, a file of the hook's own is read for the word searched, to see whether it would be
among them. For `npm pack` and `npm publish`, package.json is read, to see whether it lists the files to take.

- `gate/src/everyday.ts:635` has `// git's own name for the file's content, not a check of ours.`
- `gate/src/everyday.ts:1086` has `const mentions = (pattern: string) => (at: string): boolean => {`
- `gate/test/everyday.test.ts` › "AT THE EVERYDAY LEVEL every way on the list is refused, with its code, and at the strict level too; nothing a secret file holds is in a reason"

The local call log keeps the command text by default on your own machine; set `logArguments: false` to keep only tool names and times.
To be exact about that setting. By default (`logArguments` not set, or true) both logs keep what a call would do: a
line of the call log holds the call's arguments, and the decision line of a call you marked holds the command or the
file's path, in its `action` and in its reason. The default stays that way because a replay of the call log needs
the arguments. Both files stay on your machine. One call keeps no argument whatever the setting says: a call the
hook refused because it carried the marker of a closed folder (the set-up's `--tripwire`), since what it carries is
that folder's content.

- `gate/test/no-network.test.ts` › "on your own machine, by default: the call log and the decision log keep the command text, each line as it was before `logArguments` reached the decision log; the folder and its files are for their owner only"
- `gate/scripts/agent-hook.ts:302` has `arguments: withArgs ? c.args : {}`
- `gate/scripts/agent-hook.ts:298` has `const withArgs = keep && results[i].map?.refused !== "tripwire";`
- `gate/test/tripwire.test.ts` › "the set-up with --tripwire, then the real hook: a marker in each closed folder and none in an open one; kept out of git by the exclude file and never .gitignore; --check reads them; a call that brings one back is refused and its line keeps no argument; other calls are decided as before"

With `logArguments: false`, no file the hook writes holds a text taken from a call's arguments: not the call log, not
the decision log, not the two files of counts, and not the receipts of a witness or a registrar. A line of the call
log then holds the time, the tool's name, who called (a label), the session's id as the agent gave it, the agent's
name, and (from Claude Code and from Cursor) the id it gave the call. A line of the decision log holds the time, the tool with your rule's own name for the kind of call,
who called, the passport's state and the outcome. Where its reason quoted the command or the path, it says
`[not kept]`. The two SHA-256 values a decision line otherwise carries are left out, because they are taken over
the command and a short command could be guessed and confirmed with them. Each line the setting changes says
`"arguments_kept": false`. The real hook command was run with the setting off on every fixture call of all six
AI tools, with a witness set so that the folder holds every kind of file, and every file under the state
folder was searched for every text of every call's arguments, the folders and the prompt.

- `gate/test/no-network.test.ts` › "WITH logArguments SET TO FALSE (claude-code): no command, no path and no other text of a call's arguments is in any file the hook writes: the call log, the decision log, the counts, a witness's receipts; the answers are the same and every line is signed"
- `gate/test/hook.test.ts` › "decisionLine: with the arguments kept it is the replay's own line; without, the target, the merchant, the instrument and the category are out of the action and the reason, also a long target that the reason names shortly, and the two hashes over them are gone"
- `gate/scripts/agent-hook.ts:308` has `decisionLine({ line: 0, at: at.toISOString(), ...r.decision }, keep)`
- `gate/src/hook.ts:425` has `export function decisionLine(d: ReplayDecision, keepArguments: boolean)`

In a project with a map of folders (the file `gatecheck-map.json`, named by the config's `map`), a line of the
call log also says what the map said of the call: the map's own fingerprint, the numbers of the parts of the map the
call reads and the parts it changes (0 is everything the map's list does not name, 1 its first entry), and, for a
call the map refused, a short code (`folder_no`, `not_known`) with the number of the part that refused it. The
decision line of such a refusal holds the same code, the code's words and that number. Neither line holds a folder's
name from the map: the reason the agent is given names a folder, and it is not written into either log. By default
the call's own arguments are in its line of the call log, as said above; with `logArguments: false` they are not,
and the numbers stay. A number does say which entry of your map a call touched, to whoever holds the log and the map.

- `gate/test/map-hook.test.ts` › "with `logArguments: false` no file of the hook holds the path that was asked about, and the map's numbers stay"
- `gate/test/map-hook.test.ts` › "stopped unless allowed: what the list opens is let through, to read and to change, and everything else is refused"
- `gate/scripts/agent-hook.ts:315` has `summary: r.map?.refused ? mapLogSummary(r.map.refused, r.map.entry) : r.reason,`

Since 13 December 2026 a rule can mark a shell command that is not known to only read (`notReadOnly`).
The decision line of a call it marks carries one more member in its `action`, `because`: one of twelve fixed
sentences that say why (for example "it starts a program that is not on the read-only list"). The sentence is
chosen by the command and holds no word of it, so it is kept with the setting on or off, and it is part of the
reason that is shown and, when a console is set, sent. It does tell a reader of the log which of the twelve kinds
the command was.

- `gate/test/read-only.test.ts` › "every reason is one of a fixed set of sentences, and none of them holds a word of the command"
- `gate/test/read-only.test.ts` › "the rules file and the off switch: a switched-off agent is refused `ls` too; and with `logArguments: false` no file the hook writes holds a word of a refused command, while the reason for it is still there"

Since 13 December 2026 a rule can mark a shell command that names a host outside a scope list
(`outsideScope`), and a call of a tool that is given a URL whose host is outside it (`"url": true` beside it). The
decision line of a call it marks carries the same member, `because`: one of eighteen fixed sentences (for example "it
names an address that is not in the scope list"). The sentence holds no word of the command or of the URL and no
host's name, so it is kept with the setting on or off, and like the twelve above it is part of the reason that is
shown and, when a console is set, sent. It does tell a reader of the log which of the eighteen kinds the command or
the URL was. The scope list itself is in the hook's config on the developer's machine and is
written to no log; a rules fingerprint is taken over it, so a record shows that the scope changed and never what
it is, unless the developer puts the rules into the record.

- `gate/test/scope.test.ts` › "every reason is one of a fixed set of sentences, and none of them holds a word of the command"

From Claude Code, from Codex and from Cursor the hook keeps one more thing in a call line, with the setting on or
off: the id the agent gave the tool call (`call_id`, from `tool_use_id` in what the agent hands its hook). It is an
id that the agent makes up for the call, not a text of the call's arguments, and only an id's characters are kept:
letters, digits, `-` and `_`, at most 128; anything else that arrives in its place is not written. For Claude Code
it is there so that a record can count the calls in Claude Code's own session files that have no line (below, "The
calls the hook never saw"). For Cursor it is kept since 13 December 2026 and nothing is compared with it
yet: Cursor's page shows the member in the input of `preToolUse` by an example, and a `beforeShellExecution` call,
for which the page lists none, has none. For Codex it is kept since 13 December 2026: Codex's page lists
the member among the fields of its PreToolUse input, and a patch that names several files is several lines that
carry the one id. **Nothing is compared with Codex's ids yet either:** there is no reader of Codex's session files
and what those files hold is on no page that was read. In the one run against the real Codex (version 0.177.4, 15
December 2026, with a stand-in for the model) the id was the one the model gave the call, so the ids that went
through were the stand-in's own: no id that a real model made has been through it. The id stays in the call log on your machine: the tests that read every
request to a witness, to a registrar and for a passport look for it and do not find it, the report to the owner's
console has no member for it, and it is in no record. The adapter for Gemini CLI keeps no such id. The adapter for
OpenCode keeps the one our plugin hands it (OpenCode's own id for the call); in the run against OpenCode 1.19.6 it was
the id the stand-in gave the call.

- `gate/test/unseen.test.ts` › "the hook keeps the call's id only when it is an id: letters, digits, `-` and `_`, at most 128; anything else that arrives in its place is not written into the log"
- `gate/test/agents.test.ts` › "Cursor's id for a tool call is kept in the call line as `call_id`, as Claude Code's is: only an id's characters, also with `logArguments: false`; a `beforeShellExecution` call, whose input lists none, has none"
- `gate/test/fixtures/agents/codex.json:23` has `"tool_use_id", "tool_input"]`
- `gate/test/no-network.test.ts` › "WITH THE WITNESS SET (claude-code): each call makes exactly one request, to the witness, with a line number, a digest, the log's key and a signature; never a line, a command, a path, a prompt or a session"
- `gate/test/no-network.test.ts` › "the owner's console, when set: one POST per call; by default no command and no path, in any member, also not in the reason; `commands: true` adds them"
- `gate/src/agents.ts:146` has `const callId = (v: unknown): string | undefined => (typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : undefined);`

Since 14 December 2026 the same command answers one more event of Claude Code, a submitted prompt
(`UserPromptSubmit`), and it does something with it only when its config holds a `repository` rule (`ai: "no"`, or
`ai: "approval"`). Claude Code hands the hook the prompt's text. **The hook never looks at that text and writes it
nowhere:** it reads the event's name and the session's id from what it was handed, and drops the rest before the
config is read. A prompt that is let on (no rule, or an approval that holds) leaves no line and no file. A prompt
that is stopped leaves one signed line in `decisions.jsonl`: the time, `"event": "prompt"`, `"decision": "stopped"`,
one of five fixed codes for why (`no`, `approval_missing`, `approval_ended`, `approval_unreadable`,
`rule_unreadable`), whether the hook saw the second setting (below), the session's id as Claude Code gave it, the
agent's name and the rules fingerprint. The answer Claude Code is given holds the reason and the contact from your
rules file, and asks Claude Code to leave the prompt out of what it shows. A marker text was put into a prompt and
every file under the state folder, every answer, every error and every request was searched for it.

- `gate/test/repository.test.ts` › "A SUBMITTED PROMPT, through the real hook command: no rule, nothing is answered and nothing written; `no`, the prompt is blocked with the reason and the contact and ONE signed line is written; no word of the prompt is anywhere"
- `gate/test/repository.test.ts` › "SOMETHING UNREADABLE BLOCKS, and never quotes the prompt: an input that is not JSON, a config that is not there, another event, a prompt event of another agent"
- `gate/test/no-network.test.ts` › "A SUBMITTED PROMPT under a `no AI` rule: the hook stops it and uses no network; with the witness set it makes the one request the witness defines; no request, file, answer or error holds a word of the prompt or the session"

**What that does not cover.** The hook's files are not the only place a prompt can be. Claude Code's documentation
says a blocked prompt "may still be recorded in the local session transcript or prompt history file": those are
Claude Code's own files on your machine, and the hook does not touch them. And the hook runs when a prompt is
submitted, not while it is typed: in the sessions we ran, Claude Code sent requests that held the typed line before
the hook's answer was used, unless the setting `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` was on. That is why the
hook reads one variable of its environment, that one, as a yes or a no, and writes into the line and says in its
answer whether it was set. Started with `--agent qwen` it reads one more, `QWEN_HOME`, to know where Qwen Code keeps
its notes about this project. With the third wall asked for (`setup --programs`) it reads a third, `CLAUDE_CONFIG_DIR`, to find your
own settings of Claude Code, and looks in them, in the project's and in an organisation's for the sandbox alone: whether it is on
and what it leaves open. It reads no other variable by name, and writes none of the three, and nothing of those settings, into a file. (Where your
home folder is, it asks Node.js, which looks at `HOME`.)

- `gate/test/no-network.test.ts` › "the hook's own files: fetch is called at three places, each behind a setting that is off unless set; no other way out is named; no installed package holds a native addon"
- `gate/scripts/agent-hook.ts:192` has `const trafficSetting = (process.env[TRAFFIC_ENV] ?? "") !== "";`
- `gate/scripts/agent-hook.ts:261` has `const qwen = agent.name === "qwen" ? qwenBase(process.env.QWEN_HOME, homedir()) : null;`
- `gate/scripts/agent-hook.ts:267` has `const ownSettings = process.env.CLAUDE_CONFIG_DIR;`
- `gate/test/repository.test.ts` › "the documentation the stop rests on is quoted with its day and its address, and what it does not say is written down"

Since 13 December 2026 every line the hook writes names the rules it was decided under: one more member,
`rules`, in a call's line, in a decision's and in the refusal of a switched-off agent. It is the SHA-256, in hex, of
your config's `policy` and `tools`, and of its `repository` rule when it has one (since 14 December 2026; a config
without that member has the fingerprint it had), in a canonical form (keys sorted, no white space), and of nothing
else in the config: not the state folder, not a path to a file, not a passport, not a key, not a token. **It is a hash of your
rules, not of the call.** No word of a command, a path or a prompt goes into it, and it is the same on every line
until the rules change. That is why it is kept with `logArguments: false` too: it is not a text taken from a call's
arguments, and it could not be used to guess one. What it does tell a reader of the log: which lines were decided
under the same rules, when the rules changed, and, to someone who holds a rules file, whether that file is the one.
Rules that someone could guess (a ready file from `examples/`, unchanged) can be confirmed from the fingerprint by
trying them; rules cannot be read back out of it. The fingerprint stays in the logs on your machine: the requests for a
passport, to a witness, to a registrar and to the owner's console were searched for it and do not hold it. A witness
and a registrar are sent a digest of a line, and the line holds the fingerprint, so that digest depends on it.

- `gate/test/rules.test.ts` › "the fingerprint: the same rules give the same fingerprint whatever the order of the keys or the spacing of the file; any change to `policy` or `tools` gives another; `state`, a passport, a key file and the other members of a config that are not rules do not"
- `gate/test/repository.test.ts` › "the rules' fingerprint: a config without the rule keeps the fingerprint it had; the rule, its words and an approval are each part of it"
- `gate/test/rules.test.ts` › "the hook command writes the fingerprint into every line it writes: the call's line and the decision's, and the refusal of a switched-off agent; with `logArguments: false` the value is the same and no argument is beside it; every line is signed and the chain holds; another session under the same rules writes the same value"
- `gate/test/no-network.test.ts` › "WITH logArguments SET TO FALSE (claude-code): no command, no path and no other text of a call's arguments is in any file the hook writes: the call log, the decision log, the counts, a witness's receipts; the answers are the same and every line is signed"
- `gate/scripts/agent-hook.ts:154` has `rules = rulesFingerprint(config, map ? (map.value ?? null) : undefined);`
- `gate/src/rules.ts:74` has `return canonicalJson({ policy: c.policy, ...("repository" in c ? { repository: c.repository } : {}), tools: c.tools });`

For rules that name a map of folders, the fingerprint also covers what the map file holds, and the commands and the
tools you allowed by name. The path of the map file is not part of it. Rules without a map keep the fingerprint
they had.

- `gate/test/map-hook.test.ts` › "the rules' fingerprint covers the map, and a config without a map keeps the fingerprint it had"
- `gate/src/rules.ts:77` has `return canonicalJson({ map: { allowed, content: mapContent }, policy: c.policy,`
- `gate/test/no-network.test.ts` › "the passport refresh, when set: one GET to the address given, with no body, and nothing of the call"
- `gate/test/no-network.test.ts` › "WITH THE WITNESS SET (claude-code): each call makes exactly one request, to the witness, with a line number, a digest, the log's key and a signature; never a line, a command, a path, a prompt or a session"
- `gate/test/no-network.test.ts` › "a registrar for the decision log's head, when set: one POST to <url>/decision-head with a head statement and the log's key; never a line, a command, a path, a prompt or a session"
- `gate/test/no-network.test.ts` › "the owner's console, when set: one POST per call; by default no command and no path, in any member, also not in the reason; `commands: true` adds them"

Lines written before that day have no such member, and nothing was changed in how they are read: a line is signed
over its own bytes as it was written, so an older line, and a record made before, check out as they did. One limit
since 17 Dec 2026: a line or a record signed one way (Ed25519 alone) is read only until 31 Mar 2027, and refused after.

- `gate/test/record-check.test.ts` › "the kept record as signed on 13 Dec 2026 (one way) reads signed and unchanged by the checking half alone with a clock before the cut-off, and is refused after it; its lines check out against the key it names"

What stays with the setting off, said plainly: an amount in cents and the side of a trade (buy or sell), where one of
your rules reads them. They are numbers and one of two words that the limits count with; the amount is in the
decision line, in its reason where the reason names it, and in the file of counts. The names of a payment's
merchant and category and of a trade's instrument are taken out, like a command.

- `gate/test/no-network.test.ts` › "WITH `logArguments: false`, a payment and a trade: no merchant, instrument or category is in any file the hook writes; the amount in cents and the side stay, and are said to"

What the setting does not change: the decision, and what the agent and the person at the keyboard are shown (the
reason on the screen still quotes the command). Signing, the lines' chain and the heads filed with a witness or a
registrar work as before, over the lines as they are kept. A record for a client still verifies in its three modes
and has the same counts; in commands mode it lists each marked call with no command text, and the record's page and
the command line say that it has none. A replay of a call log written this way does not fail, and shows less: a
rule with a condition on an argument cannot be tried on a call without its arguments, and the replay's report says
how many calls that is.

- `gate/test/no-network.test.ts` › "WITH logArguments SET TO FALSE (claude-code): no command, no path and no other text of a call's arguments is in any file the hook writes: the call log, the decision log, the counts, a witness's receipts; the answers are the same and every line is signed"

**The passport refresh** (`passport.refresh`, off unless set). On every call the hook makes one GET to the address
you gave, with no body, and keeps the answer as the passport on disk. Nothing of the call is in the request. What
the other side can see: that this passport was asked for, when, and from which address; so with this setting on,
your registrar can tell when your agent makes a tool call, though not what the call is.

- `gate/test/no-network.test.ts` › "the passport refresh, when set: one GET to the address given, with no body, and nothing of the call"
- `gate/scripts/agent-hook.ts:235` has `const res = await fetch(refresh.url,`

## The record for a client

A record is a file: one signed file made from the hook's lines. **Nothing in this repository makes one.** Making a
record is the paid part, which is not here; what it puts into a record, and what it leaves out, is for its own page
and its own tests to show, and this page says nothing of it. What is here is the check: the command reads the file
you name, prints what it finds and writes nothing, and it uses no network.

- `gate/test/no-network.test.ts` › "CHECKING A RECORD uses no network: the checking command, on the record kept in test/fixtures/before-rules-two-ways/, under the trap: no use of the network, of DNS, of another program or of a thread; it reads signed and unchanged, and it writes no file"
- `gate/test/record-check.test.ts` › "the command check-record.ts: exit 0 and "signed and unchanged" for the kept record; exit 1 for a changed one; exit 2 with how it is used when it is given nothing, or a file that is not JSON; and it writes no file"

## The calls the hook never saw

Whoever can edit the coding agent's settings can take the hook out, so the hook's call log can be compared with the
session files Claude Code keeps of its own accord. The comparison is in this repository (`gate/src/unseen.ts`); the
command that runs it and writes its counts into a record is the one that makes a record, which is the paid part and
is not here. What the comparison reads of a session file: of each record its kind and its time; of a tool call its
id and its tool's name; of a tool's result the id of the call it answers. It does not look at a call's arguments or
a result's content. It reads files on your machine and has no way to the network in it.

- `gate/src/unseen.ts:149` has `// Of the call: its id and its tool's name. Its input is never looked at.`
- `gate/src/unseen.ts:162` has `// Of the result: which call it answers, and when. Its content is never looked at.`

**This raises the bar and is not proof.** The session files are on your machine, and whoever can take the hook out
can delete or edit them too. It covers Claude Code only.

- `gate/src/unseen.ts:59` has `"This is not proof. The session files are on the developer's machine: whoever can take the hook out can delete or edit them too, or compare with only some of them.",`
- `gate/src/unseen.ts:60` has `"It covers Claude Code only. Calls of Codex, Cursor, Gemini CLI, Qwen Code and OpenCode are not compared with anything.",`

## The page that checks a record

`web/verify.html` is one file. Opened from a disk with the network off, it reads a record and asks for nothing but
itself. Its own policy allows no network at all. It was run in one browser (Chromium), on the one record this
repository keeps and on copies of it changed by hand.

- `web/test/verify-kept-record.test.ts` › "verify.html opened from a folder on the disk, network off: the kept record reads signed and unchanged with its key's fingerprint; one count changed reads changed and nothing it says is shown; a file that is no record is said to be none; and the page asks for nothing but itself"
- `web/verify.html:5` has `<meta http-equiv="Content-Security-Policy" content="default-src 'none';`

## The witness

Off unless you set `witness`. Then, after the hook has written its lines and when heads are due, it makes one POST
to the witness's address. The body is a list of at most two heads, one for each log, and a head is five things: the
log's name (`calls` or `decisions`), a line number, the SHA-256 of that line, the public half of the key that signs
your lines, and a signature by it. Never a line, a command, a path, a prompt or a session's id. The test files a head
after every line, for every fixture call of all six AI tools, and reads each request whole: its
address, its headers and its body.

- `gate/test/no-network.test.ts` › "WITH THE WITNESS SET (claude-code): each call makes exactly one request, to the witness, with a line number, a digest, the log's key and a signature; never a line, a command, a path, a prompt or a session"
- `gate/src/witness.ts:234` has `const res = await askJson("witness", url, { method: "POST", body: { heads: heads.map((h) => signHead(secret, h)) }, timeoutMs });`

What the witness can see all the same: the address the request comes from, when it comes, your public key, and the
line numbers, which say how many lines your logs hold. The request's headers are the ones Node sends with any
request, and the test checks that none holds this machine's name, the user's name or the home folder.

- `gate/test/no-network.test.ts` › "WITH THE WITNESS SET (claude-code): each call makes exactly one request, to the witness, with a line number, a digest, the log's key and a signature; never a line, a command, a path, a prompt or a session"

What our own witness keeps of a head: a row number, the log's name, the line number, the digest, the fingerprint of
your key, its own name, the time by its clock, and its signature. A request that carries anything else is refused.

- `api/test/witness.test.ts` › "the witness takes digests only: a request that carries anything else is refused, and nothing but numbers, digests and times is kept"

## The log's head at a registrar

Off unless you set `registrarHeads`. Then, when the decision log's head has moved and is due, the hook makes one
POST to `<url>/decision-head`. The body is two things: a head statement in AINRA's format (a version, the fingerprint
of your key, a line number, that line's time in whole seconds, the line's digest and a signature) and the public
half of your key. Never a line, a command, a path, a prompt or a session's id. The call log's head is not sent there.
The registrar can see the address, the time, your key and how many decisions your log holds.

- `gate/test/no-network.test.ts` › "a registrar for the decision log's head, when set: one POST to <url>/decision-head with a head statement and the log's key; never a line, a command, a path, a prompt or a session"
- `gate/src/registrar-heads.ts:178` has `{ method: "POST", body: { statement, gate_key: Buffer.from(publicBytes(secret)).toString("base64url") }, timeoutMs }`

## The report to the owner's console

Off unless you set `report` (an address and a token). Then the hook makes one POST for each call, after it has
decided. By default the body holds the time, the tool's name, your rule's own name for the kind of call, the outcome,
the session's id as the agent gave it, and, for a call that was held, the reason. **The reason is sent with the
command or the path taken out of it:** where the reason shown at the keyboard quotes them, the one that is sent says
`[not sent]`. With `commands: true` the body also holds the first 300 characters of the command or the file's path,
and the reason as it was shown. The test reads every fixture call of the six AI tools.

- `gate/test/no-network.test.ts` › "the owner's console, when set: one POST per call; by default no command and no path, in any member, also not in the reason; `commands: true` adds them"
- `gate/test/hook.test.ts` › "the report to the owner's console: no command unless asked, also not inside the reason; cut to 300 characters; and the reason for a refusal"
- `gate/src/hook.ts:400` has `export function reasonWithoutArguments(reason: string, r: HookResult): string {`

## A hash in a public log

Switched off, and never done by the hook. It is a command a person runs, and it does nothing unless two variables
are set. With them set it sends one hash for each log's head, your public key and a signature, and no line. It has
only ever been run against a fake log on 127.0.0.1.

- `gate/test/public-log.test.ts` › "the hook never files in a public log: run with the switch on and the fake public log's address in its environment, it makes no request"

## The witness server's rate limiter

**The rate limiter** is the one file of the API that reads a visitor's address. It holds it in memory only,
to count lookups, and forgets it once it has been idle for two minutes: at the next request from anyone, or, when no
request comes, by a timer that looks every 30 seconds. So an address is held for at most two and a half minutes
after its last request, and never on a disk. Forgetting changes no answer, and the timer does not keep the process
alive.

- `api/test/ratelimit-forgets.test.ts` › "an address idle for more than two minutes is forgotten at the next request from anyone; a busy one is kept"
- `api/test/ratelimit-forgets.test.ts` › "with no request at all, the timer forgets: nothing is held once two idle minutes have passed"
- `api/test/ratelimit-forgets.test.ts` › "the timer does not keep the process alive: a process that holds an address ends when its work is done"
- `api/test/ratelimit-forgets.test.ts` › "forgetting changes no answer: a client over its budget is still refused until its minute has passed, and starts full after it was forgotten"
- `api/test/ratelimit-forgets.test.ts` › "the limiter's file names no file, database or log to write an address to"
- `api/test/ratelimit-forgets.test.ts` › "the limiter is the only file of the API that reads a client's address"
- `api/src/ratelimit.ts:16` has `export const FORGET_AFTER_SECONDS = 120;`

## What is not proven, and what is not yet true

- **The other servers are not here.** A registrar, the owner's console, and the site and the API that take an order
  for a passport are not part of this repository. What they keep is not said on this page, and nothing here tests
  it. The witness server is here (`api/src/witness.ts`), and so is its rate limiter.
- **Some of the page's own behaviour is tested elsewhere.** That `web/verify.html` reads a record made without
  arguments, shows the count of calls the hook never saw, shows the rules in force, shows the marked calls by
  reason, and shows rules put into a record as text and never as markup, is tested by a browser test that is not in
  this repository. The browser test
  that is here opens the three sample records. The registrar heads' own tests, which need a registrar program, and
  the replay's own tests are not here either.

- **No independent audit.** Everything above was checked by our own tests on one machine. Nobody outside has read
  the code or run it.
- **The tests run fixtures.** The hook was run on calls built by hand from each agent's documentation, and on the
  same calls in the one shape that has run in a real session. A call of another shape was not run. Of the six AI
  tools, Cursor was never run against the real tool, and Codex, Gemini CLI and OpenCode only with a small program of
  ours in place of the model.
- **The trap sees Node's own modules.** A native addon, or code that reached below those modules, would not be seen;
  the test only checks that no installed package holds an addon. Nothing watched the machine from outside the
  process.
- **The agent is not the hook.** What the coding agent itself sends to its maker, and what the commands it runs
  send, is outside this page.
- **`logArguments: false` counts from the call after it is set.** Lines written before stay as they were written,
  with their commands: the hook never rewrites a line, and a rewrite would break the chain. To be rid of them you
  delete those files yourself. With the setting off, the reason shown to the agent and at the keyboard still quotes
  the command, so the agent's own transcript keeps it; an amount in cents and buy or sell are kept (above); and a
  replay of that call log shows less.
- **The count of calls the hook never saw is not proof, and is for Claude Code only.** Whoever can take the hook
  out can delete or edit Claude Code's session files too; nothing outside the machine sees them. It was run for
  real once (13 December 2026, Claude Code 2.1.318, print mode, a scratch folder: one session of three commands
  with the hook and one of two without; three calls matched by id, two counted as not seen). A sub-agent's calls,
  an interactive session, a resumed session and calls made side by side were not run for real: for those the tests
  use session files built by hand in the shape of Claude Code 2.1.341's files. That the hook is handed the call's
  id is Claude Code's documentation as read on 13 December 2026 and that one run; another version may differ, and
  then every call would read as not seen. A call that Claude Code turns down before any hook runs is counted as not
  seen. Lines written before the hook kept ids are matched by time and tool name, which can be wrong.
- **A rules fingerprint does not show that rules were in force.** It shows which rules the hook had loaded for each
  line it wrote. It does not show that the hook was installed, or started, for every call: a call with no hook has
  no line and no fingerprint. Whoever sets the rules can change them between sessions, or in the middle of one; the
  record shows each change as another fingerprint with its calls, and does not stop one. The lines and the counts by
  fingerprint come from the developer's own log, signed with a key that is a file on the developer's machine. The
  fingerprint covers `policy`, `tools` and a `repository` rule only: `requirePassport`, which changes what is refused, is not in it. The
  canonical form follows RFC 8785's rules for the JSON a config holds (sorted keys, no white space, strings and
  numbers as JavaScript writes them); it was not run against that RFC's test vectors, and the same value was
  reproduced with two other tools by hand, once, for the two rules files in `gate/examples/` only. It was in front
  of one real session, once (13 December 2026, Claude Code 2.1.318, print mode, a scratch folder: four shell
  commands, the rules swapped after the second, two fingerprints in the record with two calls each). The other
  three agents' adapters write the member in tests on calls built by hand. No client has compared a fingerprint.
- **A server sees an address.** Any server the hook is told to call (a registrar, a witness, the console) sees the
  address the request comes from and the time. We cannot test what a server run by someone else keeps.

- **One browser.** The page was run in Chromium only.

