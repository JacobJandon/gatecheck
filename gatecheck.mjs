#!/usr/bin/env node
// Gatecheck's one front door. Every command a person types starts here:
//   node gatecheck.mjs try                              see it hold on your own machine, with your own Claude Code
//   node gatecheck.mjs setup <project> --secrets        close the secret files to the AI
//   node gatecheck.mjs setup <project> --open src       a client's project: closed, but for the folders you open
//   node gatecheck.mjs check <project>                  read the set-up back; the last line starts READY or NOT READY
//   node gatecheck.mjs undo <project>                   take it out again
//   node gatecheck.mjs map check <project>              the map of folders, read back in plain words
//   node gatecheck.mjs record <file>                    check a signed record you were given, offline
// It decides nothing: each word starts one file of gate/scripts/ in this same process, with the rest of the line as it
// was typed. Those files can still be started by their own names. It is plain JavaScript, so that a Node too old for
// them can say so in words. It fetches nothing and needs nothing installed; only `record` needs `npm ci` first.
import { mkdirSync } from "node:fs";
import module from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WORDS = {
  try: ["try-it.ts", (rest) => rest],
  setup: ["setup.ts", (rest) => rest],
  check: ["setup.ts", (rest) => [...rest, "--check"]],
  undo: ["setup.ts", (rest) => [...rest, "--undo"]],
  map: ["map.ts", (rest) => rest],
  record: ["check-record.ts", (rest) => rest],
};
const HELP = `Gatecheck: say which files an AI coding tool may touch in a project, and hold it to that.

  node gatecheck.mjs try                          see it hold on this machine, with your own Claude Code
  node gatecheck.mjs setup <project> --secrets    your own project: close .env files, keys and tokens to the AI
  node gatecheck.mjs setup <project> --open src   a client's project: closed, but for the folders you open
  node gatecheck.mjs setup <project> --start open --close data/customers
                                                  a client's project: open, but for the folders you close
  node gatecheck.mjs check <project>              read it back; the last line starts READY or NOT READY
  node gatecheck.mjs undo <project>               take it out again
  node gatecheck.mjs map check <project>          the map of folders, in plain words
  node gatecheck.mjs record <file>                check a signed record you were given, offline (npm ci first)

It is not a sandbox, and whoever edits the settings can remove it. What gets past it: docs/what-does-not-work-yet.md`;

const [word, ...rest] = process.argv.slice(2);
const [major, minor] = process.versions.node.split(".").map(Number);
if (word === undefined || ["help", "--help", "-h"].includes(word)) {
  console.log(HELP);
} else if (!Object.hasOwn(WORDS, word)) {
  console.error(HELP);
  console.error(`\n"${word.slice(0, 40)}" is not one of the words above. Nothing was started.`);
  process.exitCode = 2;
} else if (major < 22 || (major === 22 && minor < 18)) {
  console.error(`Gatecheck needs Node 22.18 or newer, and this is Node ${process.versions.node}. Nothing was started. A newer one is at nodejs.org.`);
  process.exitCode = 2;
} else {
  // Node says once that reading TypeScript is an experiment. Only that one notice is held back; every other is shown.
  const emit = process.emitWarning;
  process.emitWarning = (warning, ...more) => {
    const type = typeof more[0] === "string" ? more[0] : (more[0]?.type ?? warning?.name);
    if (type === "ExperimentalWarning" && /strip/i.test(String(warning?.message ?? warning))) return;
    emit.call(process, warning, ...more);
  };
  try {
    const cache = join(homedir(), ".gatecheck", "cache");
    mkdirSync(cache, { recursive: true, mode: 0o700 });
    module.enableCompileCache?.(cache);
  } catch {
    /* it starts more slowly, and nothing else changes */
  }
  const [file, args] = WORDS[word];
  const script = fileURLToPath(new URL(`./gate/scripts/${file}`, import.meta.url));
  // The commands a command prints are typed the way this one was (gate/src/door.ts).
  globalThis[Symbol.for("gatecheck.door")] = fileURLToPath(import.meta.url);
  process.argv = [process.argv[0], script, ...args(rest)];
  try {
    await import(pathToFileURL(script).href); // One of this folder's own scripts, by the table above. nosemgrep: module-from-text
  } catch (e) {
    if (e?.code !== "ERR_MODULE_NOT_FOUND" || !/Cannot find package/.test(e.message)) throw e;
    console.error(`"${word}" needs packages that are not installed here. Run once, in ${fileURLToPath(new URL(".", import.meta.url))}: npm ci\nNothing was checked.`);
    process.exitCode = 2;
  }
}
