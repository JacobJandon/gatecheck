// How a command that Gatecheck prints is typed. A person who started with the front door (gatecheck.mjs at the top of
// this folder) is shown the front door's words; one who started a file of gate/scripts/ by its own name is shown that
// file. So every command a person reads is of the kind they just typed, and can be pasted.
import { homedir } from "node:os";
import { basename, isAbsolute, relative, sep } from "node:path";

/** A path as it is printed: with "~" for the home folder, so that no line of output names it. */
export const shown = (at: string): string => (at === homedir() || at.startsWith(homedir() + sep) ? `~${at.slice(homedir().length)}` : at);
/** A path as part of a command a person can paste: quoted when it holds anything a shell would read. */
export const typed = (at: string): string => (/^[A-Za-z0-9_.\/~+-]+$/.test(shown(at)) ? shown(at) : `'${at.replaceAll("'", "'\\''")}'`);

/** The front door this process was started through (its path), or null. */
const door = (): string | null => {
  const at = (globalThis as Record<symbol, unknown>)[Symbol.for("gatecheck.door")];
  return typeof at === "string" ? at : null;
};
const file = (script: string): string => {
  const from = relative(process.cwd(), script);
  return typed(from.startsWith("..") || isAbsolute(from) ? script : from);
};
/** The command that starts `script` (a file of gate/scripts/) with `args`, each already as it is typed. */
export function command(script: string, args: string[] = []): string {
  const at = door(), name = basename(script), flag = name === "setup.ts" ? args.find((a) => a === "--check" || a === "--undo") : undefined;
  const word = flag !== undefined ? flag.slice(2) : { "setup.ts": "setup", "try-it.ts": "try", "map.ts": "map", "check-record.ts": "record" }[name];
  if (at === null || word === undefined) return ["node", file(script), ...args].join(" ");
  return ["node", file(at), word, ...args.filter((a) => a !== flag)].join(" ");
}
