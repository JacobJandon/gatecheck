---
name: gatecheck
description: Keep the AI out of this project's secret files (.env, keys, tokens). A person types it. /gatecheck secrets sets it up, /gatecheck check reads it back, /gatecheck undo takes it out.
argument-hint: "[secrets | check | undo]"
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/run.mjs" *)
---

The person typed `/gatecheck $ARGUMENTS`. The command below has already run, before you read this. It is the
set-up command of Gatecheck (`gate/scripts/setup.ts`), started once by `run.mjs` beside this file, and this is all
it printed:

```!
node "${CLAUDE_SKILL_DIR}/run.mjs" "${CLAUDE_PROJECT_DIR}" $ARGUMENTS
```

Now answer the person in a few plain lines, from those lines and from nothing else:

1. Say the command's verdict word for word: the line that is `READY`, or starts with `NOT READY:`, `UNDONE`,
   `NOT UNDONE:` or `NOT RUN:`. If it is `NOT READY`, `NOT UNDONE` or `NOT RUN`, say what the line says is missing.
2. After `secrets` or `undo`, say this: do not count on this session, which was already open. Start a new session
   of Claude Code in this folder. In the sessions that were tested, a call right after the set-up was not stopped
   in the open session.
3. After `secrets`, say what it is and is not, in the command's own words: it is not a sandbox; it reads what the
   AI asks to do before it runs; whoever edits the settings can remove it; a secret file whose name is not on the
   list is not closed unless the map names it; and the price of its everyday level, as the command printed it: the
   hook reads the command line, not what a program does, so a program the AI runs can still read a secret file
   itself and print it.

Do not run any other command for this. Do not write or change `gatecheck-map.json`, `gatecheck-hook-config.json`
or anything under `.claude/` yourself: the set-up command is the only thing that writes them, and a person changes
the map. Do not say works, safe or secure: say what the command printed.
