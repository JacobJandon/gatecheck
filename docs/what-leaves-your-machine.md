# What leaves your machine, in short

**Test mode only.**
[Front page](../README.md) · [Everything that does not work yet](what-does-not-work-yet.md)

The whole account, statement by statement with the test or the line of code under each, is
[`docs/what-we-collect.md`](what-we-collect.md). In short:

- **By default the hook sends nothing.** With none of `passport.refresh`, `report`, `witness` and `registrarHeads`
  in its config it makes no network call, looks up no name and starts no other program. The real hook command was
  run for all six AI tools with every way to the network trapped.
- **Each of the four settings makes its own one request, to the address you gave it.** The witness and a registrar
  get a line number, a digest, your public key and a signature, and never a line, a command, a path, a prompt or a
  session's id. The owner's console gets the time, the tool, your rule's name for the call, the outcome, the
  session's id and the reason with the command taken out of it; `commands: true` adds the command.
- **On your own machine.** The local call log keeps the command text by default on your own machine; set `logArguments: false` to keep only tool names and times.
  The setting reaches both logs. With it off, no file the hook writes holds a command, a path or any other text of
  a call's arguments: a decision line keeps the tool, your rule's name for the kind of call, the outcome and the
  time, and says `[not kept]` where its reason quoted the command. The default is on, because a replay of the call
  log needs the arguments; with it off a replay shows less, and says so. Neither file is sent anywhere.
- **Each line names your rules by a fingerprint, and so does the record.** The fingerprint is a SHA-256 of your
  config's `policy` and `tools` (and its `repository` rule when it has one), written with `logArguments` on or off. It holds no text of a call and none of the
  rules. The rules themselves enter a record only if whoever makes it names their file; rules can name paths
  and command patterns, so read them first.
- **A submitted prompt is written nowhere by the hook.** Under a `repository` rule the hook is handed each prompt
  and blocks it. It takes the event's name and the session's id and drops the rest: no log, record, reason or error
  holds a word of the prompt. A stopped prompt leaves one signed line with a time, a code for why and the rules'
  fingerprint. The hook reads one variable of its environment, as a yes or a no, and with `--agent qwen` one more: the
  place of Qwen Code's own folder (`QWEN_HOME`). With `--programs` it reads one more (`CLAUDE_CONFIG_DIR`), and looks into your own
  settings of Claude Code to see whether the sandbox is on. It writes nothing of them down. What Claude Code itself sends while a line is typed is not the hook's
  doing: see [no AI in this repository](../gate/examples/no-ai/README.md).
- **A record can count the calls the hook never saw, and that reads files only.** The comparison
  (`gate/src/unseen.ts`) reads Claude Code's own session files on your machine and gives counts and times: no path,
  file name, prompt, command, result or id of a session file. It sends nothing. Writing it into a record is the
  paid part, which is not in this repository, and the two tests that hold a made record to this are with it.
- **What this does not show.** The tests run fixture calls (calls built by hand). Of the six AI tools, Cursor was
  never run against the real tool, and Codex, Gemini CLI and OpenCode only with a small program of ours in place
  of the model. The trap sees only what goes through Node's own modules, and no outside firm has audited any of it. A
  server you tell the hook to call sees your address and the time of each request.

The tests:

- `gate/test/no-network.test.ts` › "BY DEFAULT THE HOOK SENDS NOTHING (claude-code): every marked and unmarked call, with no passport, with a passport checked offline, and switched off; any use of the network fails"
- `gate/test/no-network.test.ts` › "the hook's own files: fetch is called at three places, each behind a setting that is off unless set; no other way out is named; no installed package holds a native addon"
- `gate/test/no-network.test.ts` › "WITH THE WITNESS SET (claude-code): each call makes exactly one request, to the witness, with a line number, a digest, the log's key and a signature; never a line, a command, a path, a prompt or a session"
- `gate/test/no-network.test.ts` › "the owner's console, when set: one POST per call; by default no command and no path, in any member, also not in the reason; `commands: true` adds them"
- `gate/test/no-network.test.ts` › "on your own machine, by default: the call log and the decision log keep the command text, each line as it was before `logArguments` reached the decision log; the folder and its files are for their owner only"
- `gate/test/no-network.test.ts` › "WITH logArguments SET TO FALSE (claude-code): no command, no path and no other text of a call's arguments is in any file the hook writes: the call log, the decision log, the counts, a witness's receipts; the answers are the same and every line is signed"
- `gate/test/rules.test.ts` › "the hook command writes the fingerprint into every line it writes: the call's line and the decision's, and the refusal of a switched-off agent; with `logArguments: false` the value is the same and no argument is beside it; every line is signed and the chain holds; another session under the same rules writes the same value"
- `gate/test/repository.test.ts` › "A SUBMITTED PROMPT, through the real hook command: no rule, nothing is answered and nothing written; `no`, the prompt is blocked with the reason and the contact and ONE signed line is written; no word of the prompt is anywhere"
- `gate/test/no-network.test.ts` › "A SUBMITTED PROMPT under a `no AI` rule: the hook stops it and uses no network; with the witness set it makes the one request the witness defines; no request, file, answer or error holds a word of the prompt or the session"
- `api/test/ratelimit-forgets.test.ts` › "an address idle for more than two minutes is forgotten at the next request from anyone; a busy one is kept"
