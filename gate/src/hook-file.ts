// The file an AI tool starts before each call, and how an entry of a settings file is known to be ours.
//
// A set-up names scripts/agent-hook.mjs. It starts scripts/agent-hook.ts, which decides: sooner, because Node keeps the
// compiled form of our files, and with a refusal also when a part of the hook cannot be loaded. A line that names
// agent-hook.ts itself is the older form: it works as it did, and every set-up knows it as ours and writes the new one.

/** The file a set-up names, in this package's scripts folder. */
export const HOOK_STARTER = "agent-hook.mjs";
/** Whether one word of a command is the hook's file. */
export const isHookFile = (word: string): boolean => /(^|[\\/])agent-hook\.(?:mjs|ts)$/.test(word);
/** Whether a command line names the hook's file. */
export const namesHookFile = (line: string): boolean => /agent-hook\.(?:mjs|ts)(\s|'|"|$)/.test(line);
