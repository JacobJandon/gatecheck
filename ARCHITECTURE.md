# How it works

**Test mode only.** The way of one call through Gatecheck, and where each step is in the code. Every part, file by file, is on
[what is in it](docs/what-is-in-it.md).

```mermaid
flowchart LR
  M["The AI model asks:<br>read data/customers.csv"] --> T["The AI tool<br>(Claude Code, Codex ...)"]
  T -- "before it runs" --> H{"The hook reads<br>what is asked"}
  A["The map: one answer<br>for each folder"] --> H
  H -- "go on" --> R["The tool does it"]
  H -- "refused, with the reason" --> M
  H --> L["A signed line in the log<br>on your machine"]
```

1. **The AI tool starts the hook** before each tool call and hands it the call: `gate/scripts/agent-hook.mjs`. If a part of the
   hook is gone, the starter refuses the call.
2. **The hook reads the call:** a file's path, or the text of a command: `gate/src/hook.ts`, `gate/src/shell.ts`. It does not
   run anything and does not open the file that is asked for, but for the cases that
   [every statement](docs/what-we-collect.md) names.
3. **The map answers:** `gate/src/map.ts`, `gate/src/map-calls.ts`. Secret files are closed by their names:
   `gate/src/secrets.ts`.
4. **The answer goes back:** go on, ask a person, or refused with the reason. The model reads the reason.
5. **The log:** one line for each call and one for each decision, each signed and tied to the line before: `gate/src/lines.ts`.

For Claude Code there is a second wall. The set-up (`gate/scripts/setup.ts`) also writes rules into Claude Code's own settings,
which stop a file that reaches the model with no tool call.

## What this shape cannot do

The hook sees what is asked, and not what a program does once it runs. A program the AI starts can open a closed file itself.
Whoever can edit the settings can take the hook out. [Everything that does not work yet](docs/what-does-not-work-yet.md).
