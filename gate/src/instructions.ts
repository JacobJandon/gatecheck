// The files that Qwen Code's own instruction files name with @. Qwen Code 0.30.3 puts each of them into its first
// request by itself, with no tool call, so the hook is not asked (src/setup-qwen.ts, QWEN_MEMORY_LIMITS). The hook
// keeps an agent from writing such a line while the map closes a folder (src/map-calls.ts, `instructions`); a line
// that is there already is looked for here, when the set-up runs and with --check.
//
// It reads more than Qwen Code may: an @ counts wherever it stands on a line, in a block of code too, when it names
// something that is on the disk. It follows the files named, from one to the next. It looks at the two files at the
// top of the project. NOT looked at: the same names in other folders, Qwen Code's instructions in your home folder,
// and other names that its settings give (`context.fileName`).
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { QWEN_INSTRUCTIONS } from "./map-calls.ts";
import { mapStop, type ProjectMap } from "./map.ts";

export interface NamedFile {
  /** The file that holds the line, from the top of the project. */
  by: string;
  /** What it names, from the top of the project, where the name leads after links. */
  file: string;
  /** Whether the map closes it to reading today. */
  closed: boolean;
}
const MOST_FILES = 200, MOST_BYTES = 1024 * 1024;

/** Every file of the project that QWEN.md or AGENTS.md names with @, also through a file one of them names. */
export function namedByInstructions(top: string, map: ProjectMap, at: Date): NamedFile[] {
  const found = new Map<string, NamedFile>(), real = realpathSync(top), seen = new Set<string>();
  const inProject = (path: string): string | null => {
    const rel = relative(real, path);
    return rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel) ? null : rel.split(sep).join("/");
  };
  const todo: string[] = QWEN_INSTRUCTIONS.map((name) => join(real, name));
  for (let path = todo.shift(); path !== undefined && seen.size < MOST_FILES; path = todo.shift()) {
    let text: string, here: string;
    try {
      here = realpathSync(path);
      if (seen.has(here) || !statSync(here).isFile() || statSync(here).size > MOST_BYTES) continue;
      text = readFileSync(here, "utf8");
    } catch {
      continue;
    }
    seen.add(here);
    for (const m of text.matchAll(/(?<![\w@])@([^\s`"'<>()[\]]+)/g)) {
      // The name as written, and without a full stop or comma that ends a sentence.
      for (const name of new Set([m[1], m[1].replace(/[.,;:!?]+$/, "")])) {
        if (name === "") continue;
        const named = name.startsWith("~/") ? join(homedir(), name.slice(2)) : resolve(dirname(path), name);
        if (!existsSync(named)) continue;
        const file = inProject(realpathSync(named)), by = inProject(here);
        if (file === null || by === null) continue;
        const closed = mapStop(map, file, "read", at) !== null;
        found.set(`${by}\n${file}`, { by, file: file === "" ? "." : file, closed });
        if (!closed) todo.push(named);
      }
    }
  }
  return [...found.values()].sort((a, b) => (`${a.by}\n${a.file}` < `${b.by}\n${b.file}` ? -1 : 1));
}
