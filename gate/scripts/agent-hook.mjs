// Starts the hook. This is the file a set-up names in an AI tool's settings:
//   node scripts/agent-hook.mjs <hook-config.json> [--agent claude-code|codex|cursor|gemini|qwen|opencode]
// It decides nothing. scripts/agent-hook.ts does, with the same command line, the same input and the same answers.
// There are two reasons for a file in front of it:
//
// 1. A CALL IS NOT LET THROUGH BECAUSE THE HOOK COULD NOT START. When a file of ours is gone or cannot be read, Node
//    ends with exit code 1 before a line of the hook runs, and an AI tool may let the call through on any code but 2.
//    The same holds for a Node too old to read TypeScript. Here both end as a refusal, with exit code 2.
// 2. IT STARTS SOONER. Node keeps the compiled form of our files in ~/.gatecheck/cache, which only you can read, and
//    does not compile them again for the next call. That folder holds our own program and nothing of a call. Delete it
//    when you like: the next call makes it again. Where it cannot be written, the hook works without it.
//    It is used only where this file is yours to change. Where an administrator put the hook in front of you
//    (scripts/managed-settings.ts), nothing in your own home folder may stand in for a part of it.
import { accessSync, constants, mkdirSync } from "node:fs";
import module from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";

try {
  accessSync(import.meta.filename, constants.W_OK);
  const cache = join(homedir(), ".gatecheck", "cache");
  mkdirSync(cache, { recursive: true, mode: 0o700 });
  module.enableCompileCache?.(cache);
} catch {
  /* the hook starts more slowly, and nothing else changes */
}
try {
  await import("./agent-hook.ts");
} catch (e) {
  // agent-hook.ts watches for its own faults from its first line on, and answers them in the AI tool's own form.
  if (process.listenerCount("uncaughtException") > 0) throw e;
  console.error(`Gatecheck refused this call: ${e?.code === "ERR_UNKNOWN_FILE_EXTENSION" ? `it needs Node 22.18 or later, and this is ${process.version}` : "a part of the hook could not be loaded"}, so nothing was checked.`);
  process.exit(2);
}
