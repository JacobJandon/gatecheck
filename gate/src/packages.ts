// When a part of Gatecheck cannot be loaded: one plain line, and not a stack trace.
// The commands a person starts first (scripts/setup.ts, scripts/project-settings.ts, scripts/try-it.ts) and the hook
// need nothing installed: they run on Node and this folder's own files. What reads a passport, a record or a witness's
// receipt needs the packages `npm ci` fetches. A file that names a missing part in an ordinary import ends before its
// first line runs, so nothing of ours can say why. The commands therefore load the large parts with `import()` and
// hand a failure to `whyNotLoaded`. The hook (scripts/agent-hook.ts) does the same with its own refusal, in the
// agent's form and with exit code 2: it names no path, because an agent shows it to its model.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Whether a failed load is a PACKAGE that is not installed. A file of this folder that is gone has the same code in
 *  Node, and is told apart by its path: it means that the copy is not whole, and installing would not bring it back. */
export const isMissing = (e: unknown): boolean => {
  const { code, message } = (e ?? {}) as { code?: unknown; message?: unknown };
  return ["ERR_MODULE_NOT_FOUND", "MODULE_NOT_FOUND"].includes(String(code)) && /^Cannot find (?:package|module) '(?![./\\]|[A-Za-z]:|file:)/.test(String(message));
};
/** The folder `npm ci` is run in: the nearest one above this file that holds a package-lock.json. */
export function installFolder(from = dirname(fileURLToPath(import.meta.url))): string {
  for (let at = from; ; at = dirname(at)) if (existsSync(join(at, "package-lock.json")) || dirname(at) === at) return at;
}
/** The command a person types, from the folder they are in. */
export function installCommand(cwd = process.cwd(), folder = installFolder()): string {
  if (relative(cwd, folder) === "") return "npm ci";
  const at = folder === homedir() || folder.startsWith(homedir() + sep) ? `~${folder.slice(homedir().length)}` : folder;
  return `cd ${/^[\w./~-]+$/.test(at) ? at : JSON.stringify(folder)} && npm ci`;
}
/** Why a command cannot start, as one sentence: what is missing, and what to run. */
export const whyNotLoaded = (e: unknown): string => (isMissing(e) ? `Gatecheck's packages are not installed in this copy. Run this first: ${installCommand()}` : `a part of Gatecheck could not be loaded (${(e as NodeJS.ErrnoException | null)?.code ?? (e as Error | null)?.name ?? "no reason given"}). This copy is not whole: get it again from where you got it`);
