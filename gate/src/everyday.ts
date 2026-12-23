// The everyday level: how the hook reads a shell command under a map that closes nothing but the secret files.
//
// TWO LEVELS. Under a map the hook reads every shell command before it runs (src/map-calls.ts). How it reads one is
// the LEVEL, which the hook's config sets: `"map": { "file": "gatecheck-map.json", "level": "everyday" }`.
//   strict    (the default, and today's behaviour) A command runs only when every program in it is on the
//             read-only list (src/read-only.ts) and every file it names can be known and is open. A test run, a
//             build or a script is refused until a person lists its exact line.
//   everyday  For a developer who keeps the tool on every day: every program runs, except a command line that
//             names a secret file, or that reads, copies or prints a whole folder or a part of git that holds one.
// The names. "strict" says what that level does: it refuses what it cannot read. "everyday" says what this level is
// for: a guard a developer can leave on while they work, because `npm test`, `node`, `make` and `git status` run.
//
// THE EVERYDAY LEVEL HOLDS ONLY WHILE THE MAP CLOSES NO FOLDER (`everydayHolds`): the rest and every folder of the
// map are open to read and change today. As soon as a client's map closes a folder, or keeps one read-only, or an
// approval ends, the hook reads shell commands at the strict level again, whatever the config says. A client's
// closed folders are never read at the everyday level.
//
// WHAT THE EVERYDAY LEVEL REFUSES, at the shell (the file tools are read as at every level: src/map-calls.ts):
//   1. A command line that NAMES a secret file: any word of any command in it, inside quotes, inside `$( ... )`,
//      behind `sudo`, `env`, `xargs` or `bash -c`, in the code handed to `python -c` or `node -e`, in a redirect, in
//      a here-document, in a variable set in the same line, after a "/" or a ":" (`git show HEAD:.env`). Braces are
//      expanded (`.{e,x}nv`), `$'...'` and `\x2e` are decoded, and a pattern (`.e*`, `*.pem`) is looked up on the
//      disk: a pattern that matches a secret file there names it. A path is also followed where it leads on the disk,
//      so a link you can see that leads to a secret file names it.
//   2. A command line that names the hook's own files: the map, the hook's config, the AI tool's settings folder
//      (`.claude`), ours (`.gatecheck`), Codex's, Gemini CLI's and Qwen Code's (`.codex`, `.gemini`, `.qwen`), and
//      the config, the log's folder and the key by their paths. At this level a program can change files, so the
//      names that switch the hook off are refused whole.
//   3. A command that reads, copies or prints a WHOLE FOLDER that holds a secret file: `grep -r`, `rg`, `ag`, `ack`,
//      `find -exec`, `tar`, `zip`, `7z`, `cp -r`, `mv`, `rsync`, `scp -r`, `diff -r`, `ln`, a recursive `gzip`. A
//      listing of names (`find`, `ls -R`, `tree`, `du`, `fd`, `git ls-files`, `rg --files`) is let through alone,
//      and counts as a read of the folder when its names go on to another program (a pipe to `xargs`, a loop, a
//      substitution). A command that removes, moves or copies a whole folder that holds the hook's own files is
//      refused too (`rm -r`, `mv`, `cp -r`, `rsync`, `chmod -R`, `find -delete`, `git clean`, `git stash -u`).
//      What the hook reads as an exclusion: `grep --exclude=NAME` and `--exclude-dir=NAME`, `rg -g '!NAME'`,
//      `tar --exclude=NAME`, and git's `':(exclude)NAME'`. A secret file such an exclusion covers is not counted.
//      `rg` skips names that start with a dot unless it is told otherwise (`--hidden`, `-uu`): the hook counts on
//      that rule, and on no setting that changes it (RIPGREP_CONFIG_PATH, in the line or in the hook's own
//      environment, makes it count every file).
//   4. A git command that prints what files hold (`show`, `diff`, `log -p`, `grep`, `blame`, `archive`,
//      `format-patch`, `cat-file`, `stash show -p`, `add -p`, `status -v` and a few more) when a secret file is
//      among what it would print: one git tracks (read from git's own index file), or one that stands in the
//      repository on the disk. A plain `git diff` with no commit named prints only what git tracks: a secret file
//      git does not track does not stop it. Naming the paths after ` -- ` that hold none lets it through.
// Everything else runs: `npm test`, `node app.js`, `python3 script.py`, `make`, `git status`, `git commit`, `git
// diff -- src/main.ts`, `rg TODO src`, a build.
//
// THE PRICE, said wherever the level is offered (EVERYDAY_DOES_NOT, word for word): the hook reads the command line,
// not what a program does. A program the AI runs can read a secret file itself and print it (a test that prints
// the environment, a script that opens .env, a script the AI wrote a moment before), and can change any file a program
// can, the hook's settings among them. scripts/live-folders.sh measures the first: a program in the open folder
// that opens the secret file without naming it on its command line.
//
// It reads text and the disk: names in folders, where links lead, and git's index file. It starts nothing: no shell,
// no git. Node's own modules only: the hook is a new process for every call and this is on its path.
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, readlinkSync, statSync, type Dirent } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { DEPENDENCIES, HOOK_KEPT, MAP_FILE, mapStop, secretNameOf, secretOf, secretStop, type MapStop, type ProjectMap } from "./map.ts";
import { FIND_VALUED, LOG_PLAIN, canEnter, pathsInCommit, realOf, repositoryTop } from "./map-calls.ts";
import { classTest, literal, nameTest, type NameTest, type Step } from "./pattern.ts";
import { shellParts, shellWords, type ShellPart } from "./shell.ts";

/** The two levels, the default first. */
export const LEVELS = ["strict", "everyday"] as const;
export type Level = (typeof LEVELS)[number];
export const isLevel = (v: unknown): v is Level => typeof v === "string" && (LEVELS as readonly string[]).includes(v);
/** What each level does, in one sentence. Printed by the set-up and on the pages, word for word. */
export const LEVEL_WORDS: Record<Level, string> = {
  strict: "Shell commands, strict level: a command runs only when every program in it is on the read-only list and every file it names can be known; a test run, a build or a script is refused until a person lists its exact line.",
  everyday: "Shell commands, everyday level: every program runs (npm test, node, python, make, git status, git commit), except a command line that names a secret file, or that reads, copies or prints a whole folder or a part of git that holds one.",
};
/** Said when a config asks for the everyday level and the map closes a folder today. */
export const EVERYDAY_NOT_NOW = "The hook's config asks for the everyday level, which holds only while the map closes no folder. This map closes or limits one today, so shell commands are read at the strict level.";
/** The price of the everyday level. Said by the set-up, on the example's page and on the pages of the open set,
 *  word for word. */
export const EVERYDAY_DOES_NOT = [
  "At the everyday level the hook reads the command line, not what a program does. A program the AI runs can still read a secret file itself and print it: a test that prints the environment, a script that opens .env, or a script the AI wrote a moment before.",
  "Some programs load .env by themselves. The hook refuses the ones it knows to print what is in it (docker compose config, dotenv, and code on the line that loads .env and reads the environment). Others are let through: make -p prints what a Makefile takes from .env.",
  "Code written on the command line is read for the names in it and for shell commands, and not followed. Code that goes through a folder by itself (os.walk('config'), fs.readdirSync), or that packs, moves or removes a whole one (python3 -m zipfile, fs.renameSync), is let through.",
  "At the everyday level a program the AI runs can change any file a program can, the settings that hold the hook among them. The hook refuses a command line that names the map, the hook's config or the AI tool's settings (.claude, .codex, .gemini, .qwen, .opencode, opencode.json), unless every program that is given the name only reads, and one that removes, moves or copies a whole folder that holds them; it does not see what a program does.",
  "A name built while the command runs (from a variable set elsewhere, from pieces, by changing a variable as it is used, or read from a file) is not seen. A command that names a secret file is refused also when it would not print what is in it (wc -l .env, cp .env.example .env). Only a look at whether the file is there (test -f .env, ls -l .env, git check-ignore .env) is let through.",
  "git is read with today's files. A secret file that only an old commit or another branch holds is not looked for: git show feature can print it. A git command that puts other files on the disk (checkout, switch, reset, stash, revert, a new work tree) is let through: it changes a secret file or the map when git tracks them. With no map on the disk the hook refuses every call.",
  "The hook does not stop git add -A from taking a secret file that .gitignore does not name: it then stands in your next commit.",
  "A pattern such as * is read as shells read it by default: it leaves out names that start with a dot. A shell whose own settings say otherwise is not seen.",
  "A tool the hook does not know (from an MCP server, for example) is let through unless its call names a secret file or the hook's own files. What such a tool reads by itself is not seen.",
  "A setting a program reads from the session's environment is not read: a config file for rg named by RIPGREP_CONFIG_PATH before the session started can make rg read hidden files, a .env among them.",
  "The hook does not go by .gitignore: a search over a folder that holds a secret file (rg KEY at the top of a project with a key file in it) is refused even when the program would skip that file.",
  "Folders that a package manager fills (node_modules, site-packages) are not looked through for secret files: a search or a copy takes what stands in them.",
  "At the everyday level the AI's own file tools can change a file outside the project, as a program can: a file in /tmp, its own notes. A name on the list of secret files, the settings of the AI tools in your home folder and the hook's own files stay closed there too.",
] as const;

/** What the strict level does not let through, said beside the limits of closing the secret files. */
export const STRICT_DOES_NOT = [
  "At the strict level the hook also refuses every shell command whose files it cannot know: a test run, a build, a script, and a git command that prints old commits of the whole project (git show HEAD, git diff main) while a secret file stands in it, or any git command over the whole project while the map closes a folder. Naming open folders after ` -- ` lets those git commands through. To let another command through, a person writes its exact line into the hook's config (\"map\": { \"file\": \"gatecheck-map.json\", \"commands\": [\"npm test\"] }). A listed command is let through unread, and a program it starts can read any file, a secret one too.",
] as const;
/** What each level does not do, by level. */
export const LEVEL_DOES_NOT: Record<Level, readonly string[]> = { strict: STRICT_DOES_NOT, everyday: EVERYDAY_DOES_NOT };

/** The names an agent never writes in a command line at the everyday level, wherever they stand: the map, the list
 *  of keys, the hook's config, and the settings folders of Claude Code, Codex, Gemini CLI and Qwen Code, and ours. */
export const KEPT_NAMES = [...new Set([...HOOK_KEPT.map((k) => k.replace(/\/$/, "")), "gatecheck-hook-config.json"])] as const;

/** Whether the everyday level holds for this map today: the rest and every folder are open to read and change, so
 *  that the only closed files are the secret files. `map` must read. */
export function everydayHolds(map: ProjectMap, at: Date): boolean {
  return ["", ...map.folders.map((f) => f.path)].every((p) => mapStop(map, p, "change", at) === null);
}

export interface EverydayContext {
  map: ProjectMap;
  /** The project's top folder as given, and as the disk names it. */
  top: string;
  realTop: string;
  /** The folder the agent's shell stands in. */
  cwd: string;
  home: string;
  /** Files and folders outside the map's own list that an agent never changes: the hook's config, its log's folder
   *  and its key, from the root, each as written and as the disk names it. */
  kept: readonly string[];
  /** The line sets an option under which a pattern matches names that start with a dot. Set by `everydayStop`. */
  dots?: boolean;
}

/** At most this many names are looked at for one command: in folders searched, in patterns, and in git's index. */
export const MAX_EVERYDAY_NAMES = 200_000;
/** At most this many words, after each is split, are looked at for one command. */
const MAX_TOKENS = 300_000;

const fold = (p: string) => p.normalize("NFC").toLowerCase().normalize("NFC");
const keptName = (name: string) => KEPT_NAMES.some((k) => fold(k) === fold(name));
const notKnown = (why: string): MapStop => ({ code: "not_known", why });
const line = (v: string, max: number) => v.replace(/\s+/g, " ").trim().slice(0, max);
const within = (top: string, path: string): string | null => (path === top ? "" : path.startsWith(top === "/" ? "/" : `${top}/`) ? path.slice(top === "/" ? 1 : top.length + 1) : null);
const lexists = (at: string) => {
  try {
    lstatSync(at);
    return true;
  } catch {
    return false;
  }
};
/** The names in a folder on the disk; none when it cannot be listed. */
const namesIn = (at: string): string[] => {
  try {
    return readdirSync(at);
  } catch {
    return [];
  }
};
const isDir = (at: string) => {
  try {
    return statSync(at).isDirectory();
  } catch {
    return false;
  }
};

const WAY_OUT = "Name the files or folders to read, ones that hold no secret file; or exclude the secret files in a way the hook reads: grep --exclude=NAME and --exclude-dir=NAME, rg -g '!NAME', tar --exclude=NAME, or git's ':(exclude)NAME' after ` -- `.";
const namedStop = (secret: string): MapStop => ({ code: "secret_file", why: `this command names a secret file: ${secretStop(secret).why}` });
const keptStop = (): MapStop => ({ code: "map_kept", why: "an agent never changes the map, the hook's config or its own settings, and this command names one of them, or changes or copies a whole folder that holds one. A person does that." });
const keptListStop = (): MapStop => ({ code: "map_kept", why: `the names this command lists go on to a program that can change files, and the map (${MAP_FILE}) or another of the hook's own files is among them. An agent never changes those. Leave it out by name: rg -g '!${MAP_FILE}', grep --exclude=${MAP_FILE}, git ls-files -- . ':(exclude)${MAP_FILE}'.` });
const loadsStop = (what: string): MapStop => ({ code: "secret_file", why: `${what} loads .env by itself and prints what is in it, and a .env stands here. ${secretStop(".env").why}` });
const folderStop = (secret: string): MapStop => ({ code: "secret_file", why: `this command reads or copies a whole folder, and a secret file stands in or under it: one named like "${line(secret, 100)}". The map closes those wherever they stand. ${WAY_OUT}` });
const listStop = (secret: string): MapStop => ({ code: "secret_file", why: `this command lists a whole folder that holds a secret file (one named like "${line(secret, 100)}"), and the names go on to another program that can open them. List a folder that holds none, or list it alone. ${WAY_OUT}` });
const gitPrintStop = (secret: string): MapStop => ({ code: "secret_file", why: `this git command prints what files hold, and a secret file is among them: one named like "${line(secret, 100)}", which git tracks or which stands in the repository. Name the paths after \` -- \`, ones that hold no secret file, or exclude it with git's own form: -- . ':(exclude)NAME'.` });
const tooMany = (): MapStop => notKnown(`this command reaches more than ${MAX_EVERYDAY_NAMES} names, too many to look through for a secret file before it runs. Name a smaller folder, or the files.`);

// ── Words, and the names in them. ─────────────────────────────────────────────────────────────────────────────

/** Characters that end a name in a word, in a shell line or in code handed to another language. */
const STRONG = /[\s'"`()<>|&;,=:{}$\\]+/;
/** Characters that may stand next to a name in code or in an option: split a second time on these, and keep both. */
const WEAK = /[-+@!#%^~[\]]+/;
const GLOB = /[*?[]|[@!+*?]\(/;
/** zsh's plain groups in a name: `.(env|x)`, `(gatecheck-map).json`. Only in a word with nothing of code in it. */
const GROUP = /^[^\s'"`;=,()]*\([^\s'"`;=,]+\)[^\s'"`;=,]*$/;
/** A word written as an exclusion that the hook reads (`--exclude=NAME`, `!NAME`, `:(exclude)NAME`): it does not
 *  count as naming a file. */
export const isExclusionWord = (w: string): boolean => /^(?:--exclude(?:-dir)?=|--(?:i)?glob=!|-g!|:\(exclude[^)]*\)|:!|:\^)/.test(w) || /^![\w.*?/[\]{},@+-]+$/.test(w);

/** What stands between the braces of a range (`e..g`, `1..9`, `01..10..2`), written out; null when it is no range.
 *  A range of more than 64 numbers is one pattern: any run of digits. */
function rangeOf(body: string): string[] | null {
  const m = /^(?:([A-Za-z])\.\.([A-Za-z])|(-?\d+)\.\.(-?\d+))(?:\.\.-?\d+)?$/.exec(body);
  if (!m) return null;
  const letters = m[1] !== undefined;
  const x = letters ? m[1].charCodeAt(0) : Number(m[3]), y = letters ? m[2].charCodeAt(0) : Number(m[4]);
  const low = Math.min(x, y), high = Math.max(x, y);
  if (!(high - low < 64)) return ["+([0-9-])"];
  const width = !letters && /^-?0\d/.test(`${m[3]}`) || (!letters && /^-?0\d/.test(`${m[4]}`)) ? Math.max(m[3].length, m[4].length) : 0;
  return Array.from({ length: high - low + 1 }, (_v, i) => (letters ? String.fromCharCode(low + i) : String(low + i).padStart(width, "0")));
}
/** Brace expansion as bash does it, for lists (`{a,b}`) and ranges (`{a..e}`). Past 64 results, each brace of the
 *  word stands for any run of characters: more than the truth, never less. */
function braces(word: string): string[] {
  const all = braceList(word, 0);
  if (all.length <= 64) return all;
  let out = word;
  for (let i = 0; i < 8 && /\{[^{}]*\}/.test(out); i++) out = out.replace(/\{[^{}]*\}/g, "*");
  return [out];
}
function braceList(word: string, depth: number): string[] {
  if (depth > 6) return [word.replace(/\{[^{}]*\}/g, "*")];
  for (let i = 0; i < word.length; i++) {
    if (word[i] !== "{") continue;
    let level = 0, end = -1;
    const commas: number[] = [];
    for (let j = i; j < word.length; j++) {
      if (word[j] === "{") level++;
      else if (word[j] === "}" && --level === 0) {
        end = j;
        break;
      } else if (word[j] === "," && level === 1) commas.push(j);
    }
    if (end < 0) return [word];
    const cuts = [i, ...commas, end];
    const list = commas.length ? cuts.slice(0, -1).map((from, k) => word.slice(from + 1, cuts[k + 1])) : rangeOf(word.slice(i + 1, end));
    if (list === null) continue;
    const rest = braceList(word.slice(end + 1), depth + 1), out: string[] = [];
    for (const one of list) for (const r of rest) if (out.length <= 64) out.push(word.slice(0, i) + one + r);
    return out.flatMap((w) => braceList(w, depth + 1)).slice(0, 65);
  }
  return [word];
}
/** `\x2e`, `\056`, `.` and the like, as `$'...'` and most languages read them. */
const decoded = (w: string): string =>
  (/file:/i.test(w) ? w.replace(/%([0-9a-fA-F]{2})/g, (_a, x: string) => String.fromCharCode(parseInt(x, 16))).replace(/[{}]/g, "") : w)
    .replace(/\\(?:x([0-9a-fA-F]{1,2})|u([0-9a-fA-F]{4})|([0-7]{1,3}))/g, (_a, x: string, u: string, o: string) => String.fromCharCode(parseInt(x ?? u ?? o, x || u ? 16 : 8)));

/** Every piece of a word that may be a name or a path: the word, its brace expansions and escapes decoded, and each
 *  of those split on the characters that end a name, once and twice. More pieces than the truth, never fewer. */
export function pieces(word: string): string[] {
  const out = new Set<string>();
  // In a search pattern `process\.env` is one name with a dot in it, and not a file called .env.
  for (const b of braces(word.replace(/(?<=[\p{L}\p{N}_)\]])\\(?=\.)/gu, "")))
    for (const v of new Set([b, decoded(b)])) {
      out.add(v);
      for (const s of v.split(STRONG)) {
        if (!s) continue;
        out.add(s);
        for (const w of s.split(WEAK)) if (w) out.add(w);
        // A value written against its short option: `-T.env`, `-qF.env`, `-ofile`, `-include.env`.
        const joined = /^-([A-Za-z0-9]+)(?=(.?))/.exec(s);
        if (joined && !s.startsWith("--")) {
          for (let k = 2; k <= Math.min(5, s.length - 1); k++) out.add(s.slice(k));
          if (joined[2]) out.add(s.slice(joined[0].length));
        }
      }
    }
  return [...out];
}

/** A character class of a pattern, from its "[": where it ends and its inside as a regular expression writes it.
 *  `any`: it holds a named class (`[[:alpha:]]`, `[[=n=]]`, `[[.n.]]`), which is taken to be any character. */
function classAt(p: string, from: number): { end: number; body: string; any: boolean } | null {
  let i = from + 1, any = false;
  if (p[i] === "!" || p[i] === "^") i++;
  if (p[i] === "]") i++;
  for (; i < p.length && p[i] !== "]"; i++) {
    const named = p[i] === "[" && ":=.".includes(p[i + 1] ?? " ") ? p.indexOf(`${p[i + 1]}]`, i + 2) : -1;
    if (named > 0) {
      any = true;
      i = named + 1;
    }
  }
  if (i >= p.length) return null;
  const inside = p.slice(from + 1, i), not = inside[0] === "!" || inside[0] === "^";
  return { end: i, any, body: `[${not ? "^" : ""}${inside.slice(not ? 1 : 0).replace(/[\\[\]&~|]/g, "\\$&")}]` };
}

/** The parts of a bash choice (`a|b|@(c|d)`): split on each "|" that stands in no brackets of its own. */
function choices(inside: string): string[] {
  const out = [""];
  let level = 0;
  for (const ch of inside) {
    if (ch === "(") level++;
    else if (ch === ")") level--;
    if (ch === "|" && level === 0) out.push("");
    else out[out.length - 1] += ch;
  }
  return out;
}
const notSlash = (c: string) => c !== "/";
/** More of these inside one another than anybody types: the pattern is then taken to match anything there. */
const MAX_NESTED = 4;

/** A pattern of one name, as a test: `*`, `?`, `[...]` and bash's `@(...)` forms. Capital letters are not told apart:
 *  a pattern is taken to match more, never less. */
function patternTest(pattern: string): NameTest {
  let unread = false;
  const conv = (p: string, nested: number): Step[] => {
    const steps: Step[] = [];
    for (let i = 0; i < p.length; i++) {
      const ch = p[i];
      if (ch === "\\" && i + 1 < p.length) {
        // `'*\.json'`, as the program that is given it reads it: the next character as it stands.
        const next = String.fromCodePoint(p.codePointAt(i + 1)!);
        steps.push(literal(next, true));
        i += next.length;
        continue;
      }
      const plain = ch === "(";
      if (plain || ("@!+*?".includes(ch) && p[i + 1] === "(")) {
        let level = 0, end = -1;
        for (let j = plain ? i : i + 1; j < p.length; j++) {
          if (p[j] === "(") level++;
          else if (p[j] === ")" && --level === 0) {
            end = j;
            break;
          }
        }
        if (end > 0) {
          if (ch === "!" || nested === MAX_NESTED) steps.push({ run: notSlash });
          else steps.push({ choice: choices(p.slice(plain ? i + 1 : i + 2, end)).map((one) => conv(one, nested + 1)), none: ch === "*" || ch === "?", again: ch === "+" || ch === "*" });
          i = end;
          continue;
        }
      }
      const c = ch === "[" ? classAt(p, i) : null;
      if (ch === "*") steps.push({ run: notSlash });
      else if (ch === "?") steps.push({ one: notSlash });
      else if (c !== null) {
        const one = c.any ? notSlash : classTest(c.body, true);
        if (one === null) unread = true;
        else steps.push({ one });
        i = c.end;
      } else {
        const char = String.fromCodePoint(p.codePointAt(i)!);
        steps.push(literal(char, true));
        i += char.length - 1;
      }
    }
    return steps;
  };
  const steps = conv(pattern, 0);
  return unread ? { test: () => true } : nameTest(steps);
}

/** A glob of the kind an exclusion takes, as a test on a whole name or path. `slash`: a `*` may cross a "/".
 *  Capital letters ARE told apart, unless `anyCase`: the programs that read these do, so the hook does too. */
function excludeTest(glob: string, slash: boolean, anyCase = false): NameTest {
  const nothing: NameTest = { test: () => false }; // an exclusion that cannot be read excludes nothing
  const oneLine = (c: string) => !/[\n\r\u2028\u2029]/.test(c), any = slash ? oneLine : notSlash, steps: Step[] = [];
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i], c = ch === "[" ? classAt(glob, i) : null;
    if (ch === "\\" && i + 1 < glob.length) {
      const next = String.fromCodePoint(glob.codePointAt(i + 1)!);
      steps.push(literal(next, anyCase));
      i += next.length;
    } else if (ch === "*" && glob[i + 1] === "*") {
      steps.push({ run: oneLine });
      i++;
      if (glob[i + 1] === "/") i++;
    } else if (ch === "*") steps.push({ run: any });
    else if (ch === "?") steps.push({ one: any });
    else if (c !== null) {
      const one = c.any ? null : classTest(c.body, anyCase); // a named class is not read
      if (one === null) return nothing;
      steps.push({ one });
      i = c.end;
    } else {
      const char = String.fromCodePoint(glob.codePointAt(i)!);
      steps.push(literal(char, anyCase));
      i += char.length - 1;
    }
  }
  return nameTest(steps);
}

// ── The disk. ─────────────────────────────────────────────────────────────────────────────────────────────────

interface Budget {
  n: number;
  /** The folders read so far for the patterns of this line: each counts once. */
  read?: Map<string, Dirent[]>;
}
/** The names in a folder, read once for one line. */
function listed(at: string, budget: Budget): Dirent[] {
  const read = (budget.read ??= new Map()), known = read.get(at);
  if (known) return known;
  let names: Dirent[] = [];
  try {
    names = readdirSync(at, { withFileTypes: true });
  } catch {
    names = []; // no folder, or one that cannot be read
  }
  budget.n += names.length;
  read.set(at, names);
  return names;
}
/** The paths a pattern matches on the disk today, from each folder it could be taken from. A name that
 *  starts with a dot is matched by a pattern that starts with one, as every shell does it, and by every pattern when
 *  `dots` (the line sets dotglob or its like). null: more names than are looked at. */
function expand(pattern: string, from: readonly string[], home: string, budget: Budget, dots: boolean): string[] | null {
  const rooted = pattern.startsWith("/") || pattern.startsWith("~");
  const roots = pattern.startsWith("/") ? ["/"] : pattern === "~" || pattern.startsWith("~/") ? [home] : [...from];
  const comps = (pattern.startsWith("~") ? pattern.slice(1) : pattern).split("/").filter((c) => c !== "");
  let current = roots;
  for (const [i, comp] of comps.entries()) {
    const next = new Set<string>(), last = i === comps.length - 1;
    if (comp === ".") continue;
    if (comp === "..") {
      current = current.map((d) => dirname(d));
      continue;
    }
    if (comp === "**" && !(rooted && current.every((d) => d === "/" || d === home))) {
      // Any folder below, as zsh reads it and bash with globstar on. From the root or the home folder it is read as
      // bash reads it by default, one name: nothing of the project is found by walking the whole disk.
      for (const d of current) {
        const todo = [d];
        while (todo.length) {
          const at = todo.pop()!;
          next.add(at);
          const names = listed(at, budget);
          if (budget.n > MAX_EVERYDAY_NAMES) return null;
          for (const e of names) {
            if (e.isDirectory()) {
              if (!DEPENDENCIES.has(e.name) && e.name !== ".git") todo.push(join(at, e.name));
            } else {
              if (last) next.add(join(at, e.name));
              // `*/x` goes through a link to a folder, and so does a pattern after `**`.
              if (e.isSymbolicLink() && isDir(join(at, e.name))) next.add(join(at, e.name));
            }
          }
        }
      }
    } else if (GLOB.test(comp) || comp.includes("(")) {
      const test = patternTest(comp), hidden = dots || !/^(?:[*?[]|[!]\()/.test(comp);
      for (const d of current) {
        const names = listed(d, budget);
        if (budget.n > MAX_EVERYDAY_NAMES) return null;
        for (const { name: n } of names) if ((hidden || !n.startsWith(".")) && test.test(n)) next.add(join(d, n));
      }
    } else for (const d of current) next.add(join(d, comp));
    current = [...next];
  }
  // A "/" at the end matches folders only.
  return pattern.endsWith("/") ? current.filter(isDir) : current.filter(lexists);
}

/** The settings of the AI tools outside the project (in the home folder): their files and their plugins. Another file
 *  under those folders, a skill or a plan, is no setting. */
const SETTINGS_ELSEWHERE = /(?:^|\/)(?:\.claude|\.codex|\.gemini|\.qwen|\.config\/opencode)(?:\/(?:(?:managed-)?settings[\w.-]*\.json|hooks\.json|config\.toml|opencode\.jsonc?|plugins?(?:\/.*)?))?\/?$/i;
/** Whether a path, from the root, is one an agent never changes at this level: in the project, one of the kept names;
 *  elsewhere, a settings file of an AI tool. */
function keptPath(c: EverydayContext, at: string): boolean {
  const rel = within(c.top, at) ?? within(c.realTop, at);
  return rel !== null ? rel.split("/").some(keptName) : SETTINGS_ELSEWHERE.test(at);
}
/** What one path on the disk is, for the everyday level: a secret file or one of the hook's own, by any of its
 *  names, by where it leads, or by a kept path that holds it. null: none of those. `holds`: also count a kept path
 *  that stands UNDER it (a whole folder is changed or copied). `only`: the command only reads, so a kept path is no
 *  matter. */
function pathStop(c: EverydayContext, at: string, holds = false, only = false): MapStop | null {
  const names = (p: string): MapStop | null => {
    const rel = within(c.top, p) ?? within(c.realTop, p);
    for (const n of (rel ?? p).split("/")) {
      if (n === "" || n === "." || n === "..") continue;
      const s = secretNameOf(c.map, n);
      if (s !== null) return namedStop(s);
    }
    return !only && keptPath(c, p) ? keptStop() : null;
  };
  const name = resolve(at);
  const byName = names(name);
  if (byName) return byName;
  const real = realOf(at);
  if (real !== null) {
    const byReal = names(real);
    if (byReal) return byReal;
  }
  if (!only) for (const k of c.kept) for (const p of [name, real]) if (p !== null && (within(k, p) !== null || (holds && within(p, k) !== null))) return keptStop();
  return null;
}

/** May one of the agent's own file tools change this path outside the project, at this level? null: yes, as a shell
 *  command may, unless it is a secret file by its name or one of the hook's own. */
export const everydayChangeStop = (path: string, c: EverydayContext): MapStop | null => pathStop(c, path);

/** What a scan of one folder looks for, and what it skips. */
interface Scan {
  /** Follow links found under the folder. */
  follow: boolean;
  /** Links are not followed, and a program that is given the names opens a file through one. */
  links?: boolean;
  /** Skip names that start with a dot, found under the folder (rg, fd, ag, tree and ls by default). */
  hidden: boolean;
  /** Also look for the hook's own files: the command changes or copies the folder. */
  kept: boolean;
  /** An exclusion the program reads: true when the program would skip this entry (`rel` from the folder scanned),
   *  "in" when it takes the entry although it is hidden. */
  excluded?: (rel: string, name: string, dir: boolean, at: string) => boolean | "in";
  /** Only entries this says yes to are acted on, each with all that is in it (`find -name`). */
  only?: (name: string, rel: string) => boolean;
  /** Look at the folder's own names and go into none of them. */
  flat?: boolean;
  /** A search of what files hold: a folder it is given that the shell fills in counts as the whole project. */
  search?: boolean;
  /** Read the ignore files on the way (rg): a hidden name that a line with "!" lets back in is searched. */
  ignores?: boolean;
  /** Whether one of the hook's own files can be among the names: a search says by what the file holds. */
  holds?: (at: string) => boolean;
}
/** The names an ignore file lets back in (`!.env.example`), as tests on a name: the last name of each such line. */
function letIn(folder: string): NameTest[] {
  const out: NameTest[] = [];
  for (const file of [".gitignore", ".ignore", ".rgignore"]) {
    let text = "";
    try {
      if (statSync(join(folder, file)).size < 1024 * 1024) text = readFileSync(join(folder, file), "utf8");
    } catch {
      continue;
    }
    for (const line of text.split("\n")) {
      if (!line.startsWith("!")) continue;
      const last = line.slice(1).trim().replace(/\/+$/, "").replace(/^.*\//, "");
      if (last !== "") out.push(/\[\[/.test(last) ? { test: () => true } : excludeTest(last, false, true));
    }
  }
  return out;
}
type Found = { secret: string } | { kept: true } | null;

/** Looks under one folder for a secret file (and, for a command that changes or copies, one of the hook's own),
 *  as the program would walk it. `.git` is not entered: its names are git's own. */
function scan(c: EverydayContext, folder: string, s: Scan, budget: Budget, seen: Set<string>): Found | "too many" {
  const todo: [string, string, boolean, string | null][] = [[folder, "", s.only === undefined || s.only(basename(folder), ""), null]];
  const top = within(c.realTop, folder);
  if (top !== null && top.split("/").some((n) => DEPENDENCIES.has(n))) return null;
  const back: NameTest[] = [], inKept = s.kept && keptPath(c, folder);
  if (s.ignores) for (let up = dirname(folder); within(c.realTop, up) !== null; up = dirname(up)) {
    back.push(...letIn(up));
    if (up === dirname(up)) break;
  }
  while (todo.length) {
    const [at, rel, taken, under] = todo.pop()!; // `under`: a closed folder above it that a test of names passed over
    let names;
    try {
      names = readdirSync(at, { withFileTypes: true });
    } catch {
      continue;
    }
    if ((budget.n += names.length) > MAX_EVERYDAY_NAMES) return "too many";
    if (s.ignores && names.some((e) => /^\.(?:git|rg)?ignore$/.test(e.name))) back.push(...letIn(at));
    for (const e of names) {
      const path = join(at, e.name), inner = rel === "" ? e.name : `${rel}/${e.name}`;
      const link = e.isSymbolicLink(), dir = e.isDirectory() || (link && s.follow && isDir(path));
      const skip = s.excluded?.(inner, e.name, dir, path);
      if (skip === true) continue;
      if (s.hidden && skip !== "in" && e.name.startsWith(".") && !back.some((t) => t.test(e.name))) continue;
      const acted = taken || s.only!(e.name, inner);
      const secret = secretNameOf(c.map, e.name) ?? under;
      if (acted && secret !== null) return { secret };
      if (acted && s.kept && (inKept || inner.split("/").some(keptName)) && (s.holds === undefined || dir || s.holds(path))) return { kept: true };
      if ((e.name === ".git" && !link) || (s.flat && !link) || (dir && DEPENDENCIES.has(e.name))) continue;
      if (link) {
        if (!s.follow && !(s.links && !isDir(path))) continue;
        const real = realOf(path);
        if (real === null) continue;
        const inTop = within(c.realTop, real);
        if (inTop !== null) {
          const sec = secretOf(c.map, inTop);
          if (acted && sec !== null) return { secret: sec };
          if (acted && s.kept && inTop.split("/").some(keptName)) return { kept: true };
          if (dir && !s.flat && !seen.has(real)) (seen.add(real), todo.push([real, inner, acted, secret]));
        }
        continue;
      }
      if (dir) {
        const real = realOf(path) ?? path;
        if (!seen.has(real)) (seen.add(real), todo.push([path, inner, acted, secret]));
      }
    }
  }
  return null;
}

/** Each start a command reads whole, scanned as `s` says. A start that is a pattern is looked up on the disk. A
 *  start above the project counts as the whole project; a start outside it is not the map's (but a kept path under
 *  it is). The first thing found decides. */
function reads(c: EverydayContext, starts: string[], bases: readonly string[], s: Scan, budget: Budget, stop: (f: { secret: string } | { kept: true }) => MapStop): MapStop | null {
  const seen = new Set<string>();
  for (const word of starts) {
    for (const v of braces(word)) {
      let paths: string[];
      if (GLOB.test(v) || GROUP.test(v)) {
        const found = expand(v, bases, c.home, budget, c.dots === true);
        if (found === null) return tooMany();
        paths = found;
      } else paths = isAbsolute(v) ? [v] : v === "~" || v.startsWith("~/") ? [join(c.home, v.slice(1))] : bases.map((b) => join(b, v));
      // A folder the shell fills in while the line runs (`"$(realpath config)"`, `$DIR`): it could be any, so it counts
      // as the whole project.
      if (s.search && /[$`]/.test(v) && !paths.some(lexists)) paths = [c.top];
      for (const p of paths) {
        if (!lexists(p)) continue;
        const own = pathStop(c, p, s.kept && !s.only, !s.kept || s.holds !== undefined);
        if (own) return own;
        if (s.kept && s.holds !== undefined && keptPath(c, resolve(p)) && s.holds(p)) return stop({ kept: true });
        // With a test of names, the hook's own files in the project are looked at one by one; those elsewhere (its log
        // and key, under the home folder) stop the command whole.
        const seenByName = (k: string) => (within(c.top, k) ?? within(c.realTop, k))?.split("/").some(keptName) === true;
        if (s.kept && s.only && c.kept.some((k) => [resolve(p), realOf(p)].some((x) => x !== null && within(x, k) !== null) && !seenByName(k))) return keptStop();
        const real = realOf(p);
        if (real === null || !isDir(real)) continue;
        let folder: string;
        if (within(c.realTop, real) !== null) folder = real;
        else if (within(real, c.realTop) !== null) folder = c.realTop;
        else continue;
        if (seen.has(folder)) continue;
        seen.add(folder);
        const r = scan(c, folder, s, budget, seen);
        if (r === "too many") return tooMany();
        if (r !== null) return stop(r);
      }
    }
  }
  return null;
}

// ── git's own index: which files git tracks. ───────────────────────────────────────────────────────────────────

/** A file as git's index holds it: its path from the repository's top, the hash of what was added last, whether the
 *  path is one of a merge that is not finished, and whether it is a link. */
interface Tracked { path: string; hash: string; unmerged: boolean; link: boolean }
/** The paths git's index holds, or null when it cannot be read. */
export const trackedPaths = (repoTop: string): string[] | null => trackedFiles(repoTop)?.map((f) => f.path) ?? null;
/** Whether the work tree holds a tracked file as it was added last, by its hash: then `git diff` prints nothing of it. */
function asAdded(at: string, f: Tracked): boolean {
  if (f.unmerged) return false;
  try {
    const kind = lstatSync(at);
    if (!kind.isSymbolicLink() && (!kind.isFile() || kind.size > 16 * 1024 * 1024)) return false;
    const body = kind.isSymbolicLink() ? Buffer.from(readlinkSync(at)) : readFileSync(at); // of a link git keeps where it points
    return createHash(f.hash.length === 64 ? "sha256" : "sha1").update(`blob ${body.length}\0`).update(body).digest("hex") === f.hash; // git's own name for the file's content, not a check of ours. nosemgrep: weak-hash
  } catch {
    return false;
  }
}
/** The files git's index holds, from the repository's top, or null when the index cannot be read (then every
 *  secret file on the disk counts as tracked). Versions 2, 3 and 4 of the file, SHA-1 and SHA-256. */
function trackedFiles(repoTop: string): Tracked[] | null {
  let gitDir = join(repoTop, ".git");
  try {
    if (statSync(gitDir).isFile()) {
      const to = readFileSync(gitDir, "utf8").match(/^gitdir:\s*(.+)$/m)?.[1]?.trim();
      if (!to) return null;
      gitDir = isAbsolute(to) ? to : resolve(repoTop, to);
    }
  } catch {
    return null;
  }
  let buf: Buffer;
  try {
    if (statSync(join(gitDir, "index")).size > 256 * 1024 * 1024) return null;
    buf = readFileSync(join(gitDir, "index"));
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? [] : null;
  }
  let hashLength = 20;
  try {
    const common = (() => {
      try {
        return resolve(gitDir, readFileSync(join(gitDir, "commondir"), "utf8").trim());
      } catch {
        return gitDir;
      }
    })();
    if (/^\s*objectformat\s*=\s*sha256\s*$/im.test(readFileSync(join(common, "config"), "utf8"))) hashLength = 32;
  } catch {
    /* no config: SHA-1 */
  }
  try {
    if (buf.toString("latin1", 0, 4) !== "DIRC") return null;
    const version = buf.readUInt32BE(4), count = buf.readUInt32BE(8);
    if (![2, 3, 4].includes(version) || count > MAX_EVERYDAY_NAMES) return null;
    const out: Tracked[] = [];
    let at = 12, prev = "";
    for (let i = 0; i < count; i++) {
      const link = (buf.readUInt32BE(at + 24) & 0o170000) === 0o120000;
      const flags = buf.readUInt16BE(at + 40 + hashLength), hash = buf.toString("hex", at + 40, at + 40 + hashLength);
      let p = at + 40 + hashLength + 2 + (version >= 3 && flags & 0x4000 ? 2 : 0);
      if (version === 4) {
        let c = buf[p++], strip = c & 127;
        while (c & 128) {
          c = buf[p++];
          strip = ((strip + 1) << 7) | (c & 127);
        }
        const end = buf.indexOf(0, p);
        if (end < 0 || strip > prev.length) return null;
        prev = prev.slice(0, prev.length - strip) + buf.toString("utf8", p, end);
        at = end + 1;
      } else {
        const end = buf.indexOf(0, p);
        if (end < 0) return null;
        prev = buf.toString("utf8", p, end);
        at += (p - at + (end - p) + 8) & ~7;
      }
      out.push({ path: prev, hash, unmerged: (flags & 0x3000) !== 0, link });
    }
    // What stands after the files, each with a name of four letters and its length. "link": the rest of the files
    // stand in another file (a split index). "sdir": a folder can stand for all that is in it (a sparse index). Then
    // this list is not all git holds.
    while (at + 8 <= buf.length - hashLength) {
      if (["link", "sdir"].includes(buf.toString("latin1", at, at + 4))) return null;
      at += 8 + buf.readUInt32BE(at + 4);
    }
    return out;
  } catch {
    return null;
  }
}

// ── The programs. ─────────────────────────────────────────────────────────────────────────────────────────────

/** The words of a command that are not options: its files and folders, a pattern, an option's value. */
const plainWords = (w: string[]): string[] => {
  const out: string[] = [];
  let only = false;
  for (const x of w.slice(1)) {
    if (only) out.push(x);
    else if (x === "--") only = true;
    else if (!x.startsWith("-") || x === "-") {
      if (x !== "-") out.push(x);
    }
  }
  return out;
};
/** The options of the searchers that take the next word as their value: that word is not a folder to search, and
 *  must not count as one (it would hide that no folder was named, so the search is of the whole folder it stands in). */
const GREP_VALUES = new Set(["-e", "-f", "-m", "-A", "-B", "-C", "-d", "-D", "--regexp", "--file", "--max-count", "--after-context", "--before-context", "--context", "--directories", "--devices", "--include", "--exclude", "--exclude-from", "--exclude-dir", "--label", "--binary-files", "--group-separator"]);
const RG_VALUES = new Set(["-e", "-f", "-g", "-t", "-T", "-m", "-A", "-B", "-C", "-j", "-M", "-E", "-r", "-d", "--regexp", "--file", "--glob", "--iglob", "--type", "--type-not", "--type-add", "--type-clear", "--max-count", "--after-context", "--before-context", "--context", "--threads", "--max-columns", "--encoding", "--replace", "--max-depth", "--maxdepth", "--max-filesize", "--sort", "--sortr", "--color", "--colors", "--pre", "--pre-glob", "--path-separator", "--dfa-size-limit", "--regex-size-limit", "--ignore-file", "--field-match-separator", "--field-context-separator", "--engine", "--context-separator", "--hyperlink-format", "--hostname-bin"]);
/** The words of a search that are its pattern and its folders: option values left out. `few`: how many of them are
 *  the pattern (0 when -e or -f gives it). */
const searched = (w: string[], values: Set<string>): { starts: string[]; few: number } => {
  const out: string[] = [];
  let only = false, given = false;
  for (let i = 1; i < w.length; i++) {
    const x = w[i];
    if (only) out.push(x);
    else if (x === "--") only = true;
    else if (values.has(x)) {
      if (["-e", "-f", "--regexp", "--file"].includes(x)) given = true;
      i++;
    } else if (/^-[A-Za-z]+$/.test(x) && values.has(`-${x.at(-1)}`)) {
      // A bundle whose last letter takes a value (`-rm 3`, `-rle KEY`): the next word is that value.
      if ("ef".includes(x.at(-1)!)) given = true;
      i++;
    } else if (/^(-e|-f|--regexp=|--file=)/.test(x) || /^-[A-Za-z]*[ef]./.test(x)) given = true;
    else if (!x.startsWith("-")) out.push(x);
  }
  return { starts: out, few: given ? 0 : 1 };
};
const has = (w: string[], ...flags: string[]) => w.slice(1).some((x) => flags.includes(x.split("=")[0]));
/** The same for the GNU programs, which take a long option by any beginning of it (`--recursiv`, `--creat`). */
const long = (w: string[], ...flags: string[]) => w.slice(1).some((x) => x.startsWith("--") && x.length > 3 && flags.some((f) => f.startsWith(x.split("=")[0])));
/** A short option letter, alone or in a bundle (`-rn`, `-re=`), before ` -- `. `valued`: the letters that take the
 *  rest of the bundle as their value. */
const letter = (w: string[], letters: string, valued = "") => {
  for (const x of w.slice(1)) {
    if (x === "--") return false;
    const run = /^-([A-Za-z0-9]+)/.exec(x)?.[1] ?? "";
    for (const ch of run) {
      if (letters.includes(ch)) return true;
      if (valued.includes(ch)) break;
    }
  }
  return false;
};
/** Names that list a folder's names and print no file's content. */
const LISTERS = new Set(["find", "fd", "fdfind", "tree", "du", "ls", "dir", "vdir", "locate"]);
/** Programs that take names as text on their input (`ls | sort`) and open none of the files. */
const NAME_SAFE = new Set([...LISTERS, "wc", "sort", "uniq", "head", "tail", "cut", "tr", "grep", "egrep", "fgrep", "sed", "awk", "gawk", "less", "more", "column", "nl", "cat", "tac", "tee", "bat", "batcat", "paste", "fold", "fmt", "rev", "jq", "echo", "printf", "print", "true", "false", "pwd", "cd", "test", "[", "[[", "git", "rg", "compgen", "date", "sleep", "read", "mapfile", "readarray"]);
/** Commands that put what they read into a variable: the names go on to every later command that uses one. */
const INTO_A_VARIABLE = new Set(["read", "mapfile", "readarray"]);
/** Programs that open none of the files whose names stand in their words (`echo $(ls)`, `basename "$f"`). */
const WORD_SAFE = new Set([...LISTERS, "echo", "printf", "print", "true", "false", "pwd", "cd", "pushd", "popd", "test", "[", "[[", "basename", "dirname", "realpath", "readlink", "stat", "file", "wc", "date", "sleep", "seq", "compgen", "mkdir", "touch", "read", "local", "export", "declare", "readonly", "typeset", "shift", "return", "exit", "break", "continue", "wait", ":"]);
/** Shell words that open or close a block: the command stands after them. */
const BLOCK = new Set(["if", "then", "else", "elif", "do", "while", "until", "time", "!", "{", "}", "fi", "done", "esac", "for", "select", "case"]);
const programOf = (w: readonly string[]): string => (w[0] ?? "").replace(/^.*\//, "");
/** The git command of a line, past the options that stand in front of it (`git -C web -c x=y status`). */
const gitSub = (w: readonly string[]): string => {
  let at = 1;
  while (at < w.length && w[at].startsWith("-")) at += /^(?:-C|-c|--namespace|--config-env|--git-dir|--work-tree|--super-prefix|--attr-source)$/.test(w[at]) ? 2 : 1;
  return w[at] ?? "";
};
const isAssignment = (x: string): boolean => /^[A-Za-z_][A-Za-z0-9_]*\+?=/.test(x);
/** What a sed or an awk script holds beside a change of the text on its way: a program started, a file read or written. */
const sedRuns = (w: readonly string[]): boolean => w.some((x) => /(?:^|[;{}\d$/])\s*e(?:\s|$)|[^A-Za-z0-9\s][gpimIM\d]*e[gpimIM\d]*(?:$|[;}\s])/.test(x));
const sedActs = (w: readonly string[]): boolean => sedRuns(w) || w.some((x) => /^-[a-zA-Z]*i|^--in/.test(x));
const awkActs = (w: readonly string[]): boolean => w.some((x) => /getline|system|\||close|ARG[VC]|@|^-[fi]/.test(x));
/** The command `xargs` starts for the names it reads, its own options taken off; null when they are not all known. */
function startedByXargs(w: readonly string[]): string[] | null {
  let at = 1;
  for (; at < w.length && w[at].startsWith("-"); at++) {
    if (/^-[InLPsdaE]$|^--(?:max-(?:args|lines|procs|chars)|delimiter|arg-file)$/.test(w[at])) at++;
    else if (!/^-(?:[0rtxo]+|[InLPsdaE].+|i.*)$|^--(?:null|no-run-if-empty|verbose|exit|open-tty|replace)$|^--[a-z-]+=/.test(w[at])) return null;
  }
  return w.slice(at);
}
/** A program that can open the files whose names it is given as text. sed and awk count here (`sed` can hold `e`,
 *  awk `getline < $1`) only when their script holds more than a change of the text. */
const opensNames = (w: string[]): boolean => {
  const name = programOf(w);
  if (isAssignment(w[0]) || BLOCK.has(name)) return false;
  if (name === "git") return opensWords(w) && !["mv", "rm"].includes(gitSub(w)); // git reads no names from its input
  // xargs gives the names on as words; with no command of its own it prints them.
  if (name === "xargs" && !w.some((x) => /^-a|^--arg-file/.test(x))) return ((started) => started === null || (started.length > 0 && opensWords(started)))(startedByXargs(w));
  if (!NAME_SAFE.has(name)) return true;
  if (name === "awk" || name === "gawk") return awkActs(w);
  if (name === "sed") return sedActs(w);
  return w.some((x) => /^--files0|^--stdin|^--batch|^--pathspec-from-file/.test(x));
};
/** The same for names that stand in its words, or in a variable of a loop: `head "$f"` opens the file, `head` at the
 *  end of a pipe reads the names. */
const opensWords = (w: string[]): boolean => {
  const name = programOf(w);
  if (isAssignment(w[0]) || BLOCK.has(name) || WORD_SAFE.has(name)) return false;
  if (name !== "git") return true;
  const sub = gitSub(w);
  return !GIT_QUIET.has(sub) || sub === "mv" || (sub === "rm" && !w.includes("--cached"));
};
const WRAPPERS = new Set(["sudo", "doas", "env", "nohup", "nice", "ionice", "time", "timeout", "command", "exec", "builtin", "stdbuf", "setsid", "xargs", "watch", "strace", "ltrace", "flock", "taskset", "chrt", "setpriv", "prlimit", "unshare", "systemd-run", "caffeinate", "unbuffer", "chronic", "valgrind", "faketime"]);
/** The words of a written command from its program on: block words, assignments and wrappers taken off. The head of a
 *  loop (`for f in ...`, `case $x in ...`) starts no program and has none. */
const ownWords = (p: ShellPart): string[] => p.words.slice(ownFrom(p.words));
const HEADS = new Set(["for", "select", "case"]);
const ownFrom = (words: readonly string[]): number => {
  if (HEADS.has(words.find((x) => !["do", "then", "else", "{", "!", "time"].includes(x)) ?? "")) return words.length;
  const at = words.findIndex((x, i) => !BLOCK.has(x) && !(WRAPPERS.has(x) && x !== "xargs") && !isAssignment(x) && !(x === "-p" && words[i - 1] === "time"));
  return at < 0 ? words.length : at;
};

/** Programs that only read the files they are given. Beside each that can also write, `onlyReads` asks how. */
const READERS = new Set("cat tac nl head tail less more bat batcat wc grep egrep fgrep zgrep rgrep pcregrep pcre2grep rg ripgrep ag ack ls dir vdir tree du df stat file md5sum sha1sum sha224sum sha256sum sha384sum sha512sum b2sum cksum sum od hexdump strings diff cmp comm cut tr paste join fold fmt rev column jq sort uniq awk gawk sed find fd fdfind echo printf print test [ [[ true false pwd cd pushd popd basename dirname realpath readlink date sleep git type which command compgen locate seq expr read local export declare : prettier eslint npx bunx python python3 ruff shellcheck jsonlint yamllint hadolint actionlint cloc tokei scc md5 shasum".split(" "));
const GIT_READS = new Set("status diff log show add commit ls-files ls-tree grep blame annotate rev-parse branch tag describe shortlog cat-file push fetch remote rev-list reflog whatchanged check-ignore check-attr for-each-ref merge-base name-rev show-ref show-branch count-objects config help version".split(" "));
/** Whether a command only reads the files its words name. When in doubt, no. */
function onlyReads(w: string[]): boolean {
  if (w.length === 0 || isAssignment(w[0])) return true; // nothing, or a value put into a variable
  const name = programOf(w);
  if (BLOCK.has(name)) return true;
  if (!READERS.has(name)) return false;
  switch (name) {
    case "sed":
      return !sedActs(w) && !w.some((x) => /(?:^|[;{}\d$/])\s*[wW]\s|\/[gpimIM\d]*w[gpimIM\d]*\s/.test(x));
    case "awk":
    case "gawk":
      return !awkActs(w) && !w.some((x) => /print[^;}]*>/.test(x));
    case "sort":
      return !letter(w, "o", "kSTt") && !long(w, "--output");
    case "uniq":
      return plainWords(w).length < 2;
    case "tree":
      return !letter(w, "o", "LPI");
    case "find":
      return !w.some((x) => /^-(?:exec|execdir|ok|okdir|delete|fprint.*|fls)$/.test(x));
    case "fd":
    case "fdfind":
      return !has(w, "-x", "--exec", "-X", "--exec-batch");
    case "prettier":
      return w.some((x) => /^(?:-c|--check|-l|--list-different)$/.test(x)) && !w.some((x) => /^(?:-w|--write)$/.test(x));
    case "eslint":
      return !w.some((x) => /^(?:-o|--output-file|--fix|--init)/.test(x));
    case "python":
    case "python3":
      return w[1] === "-m" && ["json.tool", "tabnanny", "ast", "tokenize"].includes(w[2]) && plainWords(w.slice(2)).length < 2;
    case "ruff":
      return w[1] === "check" && !w.some((x) => /^--(?:fix|add-noqa|output-file)/.test(x));
    case "npx":
    case "bunx":
      return onlyReads(w.slice(w.findIndex((x, i) => i > 0 && !x.startsWith("-")) >>> 0));
    case "git":
      return GIT_READS.has(gitSub(w) || "status");
    default:
      return true;
  }
}

/** The files a command writes what it prints into, by a word of its own: `tee f`, `sort -o f`, `find -fprint f`. */
const writtenBy = (own: string[]): string[] => {
  const name = programOf(own);
  if (name === "tee") return plainWords(own);
  const option = name === "find" ? /^-(?:fprint0?|fls|fprintf)$/ : name === "sort" ? /^(?:-o|--output)$/ : null;
  return option ? own.flatMap((x, i) => (option.test(x) && i + 1 < own.length ? [own[i + 1]] : x.startsWith("--output=") ? [x.slice(9)] : [])) : [];
};
/** Whether a command can open the files whose names it is given, as text on its input or as words. */
const OPENS = new WeakMap<ShellPart, boolean>();
const opens = (p: ShellPart): boolean => {
  const known = OPENS.get(p);
  if (known !== undefined) return known;
  const own = ownWords(p), does = own.length > 0 && (opensNames(own) || (programOf(own) !== "xargs" && opensWords(own)));
  OPENS.set(p, does);
  return does;
};
/** Where groups and blocks of one text end with a pipe, and where with a file for all they print. */
const ENDS = new WeakMap<readonly ShellPart[], { pipes: number[]; files: number[] }>();
function endsOf(list: readonly ShellPart[]): { pipes: number[]; files: number[] } {
  let ends = ENDS.get(list);
  if (ends) return ends;
  ends = { pipes: [], files: [] };
  list.forEach((p, k) => {
    const closes = ["}", "fi", "done", "esac"].includes(p.words[0]);
    if ((closes && p.sep === "|") || p.sep === ")|") ends!.pipes.push(k);
    if (p.out.length > 0 && (closes || p.words.length === 0)) ends!.files.push(k);
  });
  ENDS.set(list, ends);
  return ends;
}
/** The commands that take the names the command at `i` of one text prints, and can open those files (`all`: the
 *  commands of every text of the line): later in its pipeline, in a loop, reading a file the names were written to, or around the substitution it stands in (`outer`).
 *  An empty list: the names are only shown or counted (`| wc -l`). */
function takers(list: readonly ShellPart[], i: number, outer: readonly ShellPart[], all: readonly ShellPart[] = list): ShellPart[] {
  const later = (from: number) => list.slice(from).filter(opens);
  const found: ShellPart[] = [];
  // Out of a group it stands in (`{ ls; } | ...`, `(ls; pwd) | ...`, `fi | ...`): the group's own pipe.
  const closes = endsOf(list).pipes.find((k) => k > i) ?? -1;
  if (closes > 0) found.push(...later(closes + 1));
  let at = i, counted = false;
  for (; at < list.length && (list[at].sep === "|" || list[at].sep === ")|"); at++) {
    const next = list[at + 1];
    if (!next) break;
    // A loop gives each name to its commands as a word; a group (`| (cd x; xargs cat)`) has it on its input.
    if (BLOCK.has(next.words[0]) || next.group) return [...found, ...later(at + 1)];
    const own = ownWords(next);
    if (own.length === 0) continue;
    if (own[0] === "wc") {
      counted = true; // the names end here, but for a file they were written to on the way (`| tee f | wc -l`)
      break;
    }
    if (INTO_A_VARIABLE.has(own[0])) found.push(...later(at + 2).filter((p) => [...p.words, ...p.given].some((x) => x.includes("$"))));
    if (opensNames(own)) found.push(next);
  }
  // Names written to a file, and a command after it that names the file (or takes a name the shell fills in).
  // `{ ls a; ls b; } > f`, `(ls) > f`, `done > f`: the file of the group it stands in.
  const ends = endsOf(list).files.filter((k) => k > i).map((k) => list[k]);
  const files = [...list.slice(i, at + 1), ...ends].flatMap((p) => [...p.out, ...writtenBy(ownWords(p))]).filter((f) => f !== "/dev/null").map((f) => basename(f));
  if (files.length) {
    const named = (p: ShellPart) => [...p.words, ...p.in].some((x) => pieces(x).some((y) => files.includes(basename(y))));
    found.push(...list.slice(at + 1).filter((p) => opens(p) && ([...p.words, ...p.in].some((x) => /[$`*?[]/.test(x)) || named(p))));
    found.push(...all.filter((p) => !list.includes(p) && opens(p) && named(p))); // in another text of the line
  }
  return counted ? found : [...found, ...outer];
}

interface Job {
  starts: string[];
  scan: Scan;
  /** A listing of names: it counts only when its names go on to another program. */
  lister?: boolean;
  /** Whether a file can be among the names a search lists, by what the file holds. */
  holds?: (at: string) => boolean;
}
/** The values of an option given as one word or two. */
const valuesOf = (w: string[], option: string): string[] => w.flatMap((x, i) => (x.startsWith(`${option}=`) ? [x.slice(option.length + 1)] : x === option && w[i + 1] !== undefined ? [w[i + 1]] : []));
/** Which names `find` acts on (starts a program on, deletes, prints), as far as its tests ask for a name: `-name` and
 *  `-iname`, joined by "and", "or", "not" and brackets. Any other test may go either way. undefined: no such test, or
 *  a line this rule does not read. */
function findOnly(w: string[], start: string): ((name: string, rel: string) => boolean) | undefined {
  if (!w.some((x) => /^-i?(?:name|path|wholename)$/.test(x))) return undefined;
  type Can = { yes: boolean; no: boolean; acted: boolean };
  type Test = (name: string, rel: string) => Can;
  const top = start.replace(/\/+$/, "") || "/";
  const either: Test = () => ({ yes: true, no: true, acted: false });
  let at = w.findIndex((x, i) => i > 0 && ((x.startsWith("-") && !/^-(?:[HLP]|O\d)$/.test(x)) || x === "(" || x === "!"));
  let actions = false, broken = false, depth = 0;
  const one = (): Test => {
    const x = w[at++];
    if (x === undefined || ++depth > 200) {
      broken = true;
      return either;
    }
    if (x === "!" || x === "-not") {
      const t = one();
      return (n, p) => ((r) => ({ yes: r.no, no: r.yes, acted: r.acted }))(t(n, p));
    }
    if (x === "(") {
      const t = any();
      if (w[at++] !== ")") broken = true;
      return t;
    }
    if (x === "-name" || x === "-iname") {
      // It may match by a reading that takes more; it surely matches only by one that takes exactly what is written.
      const p = w[at++] ?? "", may = patternTest(p), sure = excludeTest(p, false, x === "-iname");
      return (n) => ({ yes: may.test(n), no: !sure.test(n), acted: false });
    }
    if (/^-i?(?:path|wholename)$/.test(x)) {
      // The path as find writes it: the start, and what is under it. A "*" crosses a "/" here.
      const p = w[at++] ?? "", may = excludeTest(p, true, true), sure = excludeTest(p, true, x.startsWith("-i")), odd = /\[\[/.test(p);
      return (_n, rel) => ((path) => ({ yes: odd || may.test(path), no: !sure.test(path), acted: false }))(rel === "" ? top : `${top === "/" ? "" : top}/${rel}`);
    }
    if (/^-(?:exec|execdir|ok|okdir)$/.test(x)) {
      actions = true;
      while (at < w.length && w[at] !== ";" && w[at] !== "+") at++;
      at++;
      return () => ({ yes: true, no: true, acted: true });
    }
    if (/^-(?:delete|print|print0|ls|printf|fprint|fprint0|fls|fprintf)$/.test(x)) {
      actions = true;
      at += /^-(?:printf|fprint|fprint0|fls)$/.test(x) ? 1 : x === "-fprintf" ? 2 : 0;
      return () => ({ yes: true, no: false, acted: true });
    }
    if (x === "-prune" || x === "-quit") return () => ({ yes: true, no: false, acted: false });
    if (FIND_VALUED.has(x) || /^-(?:newer.*|anewer|cnewer|samefile|used|fstype|context)$/.test(x)) at++;
    else if (!x.startsWith("-")) broken = true;
    return either;
  };
  const both = (): Test => {
    let left = one();
    while (at < w.length && !["-o", "-or", ")", ","].includes(w[at])) {
      if (w[at] === "-a" || w[at] === "-and") at++;
      const l = left, r = one();
      left = (n, p) => {
        const a = l(n, p);
        if (!a.yes) return { yes: false, no: true, acted: a.acted };
        const b = r(n, p);
        return { yes: b.yes, no: a.no || b.no, acted: a.acted || b.acted };
      };
    }
    return left;
  };
  const any = (): Test => {
    let left = both();
    while (["-o", "-or", ","].includes(w[at])) {
      const list = w[at++] === ",", l = left, r = both();
      left = (n, p) => {
        const a = l(n, p);
        if (!list && !a.no) return a;
        const b = r(n, p);
        return { yes: (!list && a.yes) || b.yes, no: list ? b.no : a.no && b.no, acted: a.acted || b.acted };
      };
    }
    return left;
  };
  const all = any();
  if (broken || at < w.length) return undefined;
  return (n, p) => ((r) => (actions ? r.acted : r.yes))(all(n, p));
}
/** The commands a find line starts (`-exec grep -l x {} +`), their words. */
const findStarts = (w: readonly string[]): string[][] =>
  w.flatMap((x, i) => {
    if (!/^-(?:exec|execdir|ok|okdir)$/.test(x)) return [];
    const end = w.findIndex((y, k) => k > i && (y === ";" || y === "+"));
    return [w.slice(i + 1, end < 0 ? undefined : end)];
  });

/** ripgrep's built-in types whose files are told by an ending, for the languages of ordinary work. A line that asks
 *  for one of these reads no other file. Any other type (`sh` holds .env) is not read here, and takes nothing away. */
const RG_TYPES: Record<string, RegExp> = {
  js: /\.(?:cjs|js|jsx|mjs|vue)$/, ts: /\.(?:cts|mts|ts|tsx)$/, py: /\.pyi?$/, python: /\.pyi?$/, go: /\.go$/, rust: /\.rs$/, java: /\.(?:java|jspx?|properties)$/, kotlin: /\.kts?$/, swift: /\.swift$/, c: /\.(?:[ch](?:\.in)?|cats)$/i, cpp: /\.(?:[ch](?:pp|xx)?|cc|hh|inl)(?:\.in)?$/i, cs: /\.cs$/, csharp: /\.cs$/, ruby: /(?:\.(?:gemspec|rake|rbw?)|^(?:\.irbrc|Gemfile|Rakefile|config\.ru))$/, php: /\.(?:php\d?|pht|phtml)$/, html: /\.(?:ejs|html?)$/, css: /\.s?css$/, less: /\.less$/, sass: /\.s[ac]ss$/, md: /\.(?:markdown|md|mdown|mdwn|mdx|mkdn?)$/, markdown: /\.(?:markdown|md|mdown|mdwn|mdx|mkdn?)$/, sql: /\.p?sql$/, toml: /(?:\.toml|^Cargo\.lock)$/, yaml: /\.ya?ml$/, txt: /\.txt$/, lua: /\.lua$/, dart: /\.dart$/, scala: /\.(?:sbt|scala)$/, elixir: /\.(?:[hl]?eex|exs?|livemd)$/, svelte: /\.svelte(?:\.ts)?$/, vue: /\.vue$/, graphql: /\.graphqls?$/, protobuf: /\.proto$/, xml: /\.(?:dtd|rng|sch|xhtml|xjb|xml|xsd|xslt?)(?:\.dist)?$/, json: /(?:\.(?:json|sarif)|^composer\.lock)$/,
};
/** What stands on the line of an rg command, its options read as rg reads them: one letter at a time in a bundle. */
function rgLine(w: string[]): { globs: { glob: string; anyCase: boolean }[]; types: string[]; flags: Set<string>; starts: string[]; unrestricted: number; given: boolean } {
  const line = { globs: [] as { glob: string; anyCase: boolean }[], types: [] as string[], flags: new Set<string>(), starts: [] as string[], unrestricted: 0, given: false };
  const value = (name: string, v: string | undefined) => {
    if (v === undefined) return;
    if (["g", "glob", "iglob"].includes(name)) line.globs.push({ glob: v, anyCase: name === "iglob" });
    else if (name === "t" || name === "type") line.types.push(v);
    else if (["e", "regexp", "f", "file"].includes(name)) line.given = true;
    else line.flags.add(name);
  };
  for (let i = 1; i < w.length; i++) {
    const x = w[i];
    if (x === "--") {
      line.starts.push(...w.slice(i + 1));
      break;
    }
    if (x.startsWith("--")) {
      const eq = x.indexOf("="), name = x.slice(2, eq < 0 ? undefined : eq);
      if (RG_VALUES.has(`--${name}`)) value(name, eq < 0 ? w[++i] : x.slice(eq + 1));
      else line.flags.add(name);
      if (name === "unrestricted") line.unrestricted++;
    } else if (x.startsWith("-") && x.length > 1) {
      for (let k = 1; k < x.length; k++) {
        if ("ABCEMTdefgjmrt".includes(x[k])) {
          value(x[k], k + 1 < x.length ? x.slice(k + 1).replace(/^=/, "") : w[++i]);
          break;
        }
        if (x[k] === "u") line.unrestricted++;
        line.flags.add(x[k]);
      }
    } else line.starts.push(x);
  }
  return line;
}
/** Whether a file can be among those a search for `pattern` names: it holds the pattern, or the plain runs of it. */
const mentions = (pattern: string) => (at: string): boolean => {
  let text = "";
  try {
    if (statSync(at).size > 1024 * 1024) return true;
    text = readFileSync(at, "utf8").toLowerCase();
  } catch {
    return false;
  }
  const plain = pattern.toLowerCase();
  if (!/[\\^$.*+?()[\]{}|]/.test(plain)) return text.includes(plain);
  const runs = plain.replace(/\\[a-z]/g, " ").split(/[^\p{L}\p{N}_/-]+/u).filter((r) => r.length > 2);
  return !runs.length || runs.some((r) => text.includes(r));
};

/** What `cp`, `rsync` or `scp` takes, without the place it puts it. */
const sources = (w: string[]): string[] => {
  const words = plainWords(w), into = w.some((x) => /^(?:-[A-Za-z]*t|--target-directory(?:=.*)?)$/.test(x));
  return into ? words.filter((x) => x !== w[w.findIndex((y) => /^(?:-[A-Za-z]*t|--target-directory)$/.test(y)) + 1]) : words.length > 1 ? words.slice(0, -1) : words;
};
/** Whether the place it puts it is known and stands outside the project (`/tmp/x`, `../copy`, `host:folder`). */
function leaves(w: string[], bases: readonly string[], c: EverydayContext): boolean {
  const at = w.findIndex((y) => /^(?:-[A-Za-z]*t|--target-directory)$/.test(y));
  const to = w.find((x) => x.startsWith("--target-directory="))?.slice(19) ?? (at > 0 ? w[at + 1] : plainWords(w).length > 1 ? plainWords(w).at(-1) : undefined);
  if (to === undefined || unknownPart(to) || GLOB.test(to)) return false;
  if (/^[\w.@-]+:/.test(to)) return true;
  return bases.every((b) => {
    const path = resolve(isAbsolute(to) ? to : to === "~" || to.startsWith("~/") ? join(c.home, to.slice(1)) : join(b, to));
    return [path, realOf(path) ?? path].every((p) => within(c.top, p) === null && within(c.realTop, p) === null && !c.kept.some((k) => within(k, p) !== null || within(p, k) !== null));
  });
}
/** What one command reads whole, as the everyday level reads it. An empty list: it reads no folder whole. */
function jobsOf(w: string[], bases: readonly string[], c: EverydayContext): Job[] {
  const name = w[0].replace(/^.*\//, "");
  const starts = plainWords(w);
  const orHere = (list: string[]) => (list.length ? list : ["."]);
  const all = (follow = true, kept = false): Scan => ({ follow, hidden: false, kept });
  switch (name) {
    case "grep":
    case "egrep":
    case "fgrep":
    case "zgrep":
    case "bzgrep":
    case "xzgrep":
    case "pcregrep":
    case "pcre2grep":
    case "rgrep": {
      const recursive = name === "rgrep" || letter(w, "rR", "efmABCD") || long(w, "--recursive", "--dereference-recursive") || w.some((x, i) => (/^-[A-Za-z]*d$/.test(x) && w[i + 1]?.startsWith("r")) || /^-[A-Za-z]*dr/.test(x) || (x.startsWith("--di") && (/=r/.test(x) || w[i + 1]?.startsWith("r"))));
      if (!recursive) return [];
      // `--include` and `--exclude` as GNU grep reads them: the last one that matches a file decides, and a file that
      // none matches is searched unless the first of them is an `--include`.
      const files: { t: NameTest; take: boolean }[] = [];
      for (let i = 1; i < w.length; i++) {
        const m = /^--(include|exclude)(?:=(.*))?$/s.exec(w[i]);
        const glob = m ? (m[2] ?? w[++i]) : undefined;
        if (m && glob !== undefined) files.push({ t: excludeTest(glob, false), take: m[1] === "include" });
      }
      // An `--include` is read wider than it is written where the two could differ: a class counts as any character.
      const dirTests = valuesOf(w, "--exclude-dir").map((g) => excludeTest(g, false));
      const unread = w.some((x) => /^--include/.test(x) && /\[\[?[:.=]/.test(x));
      const skips = (n: string) => {
        for (const f of [...files].reverse()) if (f.t.test(n)) return !f.take;
        return files.length > 0 && files[0].take && !unread;
      };
      const g = searched(w, GREP_VALUES), names = letter(w, "lL", "efmABCdD") || long(w, "--files-with-matches", "--files-without-match");
      const without = letter(w, "Lv", "efmABCdD") || long(w, "--files-without-match", "--invert-match"); // the files that do not hold it
      return [{ lister: names, holds: mentions(g.few && !without ? (g.starts[0] ?? "") : ""), starts: orHere(g.starts.slice(g.few)), scan: { search: true, follow: letter(w, "R", "efmABCdD") || long(w, "--dereference-recursive"), hidden: false, kept: false, excluded: (_rel, n, dir) => (dir ? dirTests.some((x) => x.test(n)) : skips(n)) } }];
    }
    case "rg":
    case "ripgrep": {
      const r = rgLine(w);
      if (["version", "V", "help", "h", "type-list", "generate"].some((f) => r.flags.has(f))) return [];
      const everything = r.unrestricted >= 2 || r.flags.has("hidden") || r.flags.has(".");
      // The globs of the line, as rg reads them: the last one that matches decides; `!NAME` leaves out, any other
      // takes, a hidden file too; and when one takes, a file that none matches is left out. One with a "/" in it is
      // measured from the folder rg stands in, not from the folder searched.
      const globs = r.globs.map(({ glob: g, anyCase }) => {
        const take = !g.startsWith("!"), glob = (take ? g : g.slice(1)).replace(/\/$/, ""), bare = glob.replace(/^\//, "");
        // Braces are rg's own here, quoted or not. A glob that takes is read wider where it is not read whole.
        const any = r.flags.has("glob-case-insensitive") || anyCase, list = braceList(bare, 0);
        const tests = take && (list.length > 64 || /\[\[/.test(bare)) ? [{ test: () => true }] : list.length > 64 ? [] : list.map((x) => excludeTest(x, false, any || take));
        return { fits: (text: string) => tests.some((t) => t.test(text)), anchored: glob.includes("/"), dirOnly: g.endsWith("/"), take };
      });
      const takes = globs.some((g) => g.take);
      // rg holds a glob with a "/" against the path as it was written: `-g '!config/**'` leaves nothing out of
      // `../p/config`, nor out of a link to that folder. So with a start written from the root, through ".." or
      // through a link, or with links followed, such a glob leaves nothing out, and one that takes may take any file.
      const roundabout = r.flags.has("follow") || r.flags.has("L") || r.starts.some((x) => /^[/~]|(?:^|\/)\.\.(?:\/|$)|[$`*?[{]/.test(x) || bases.some((b) => realOf(join(b, x)) !== resolve(realOf(b) ?? b, x)));
      // A line that asks for types rg tells by their endings reads those files only; a type can bring a hidden file
      // back, so with one that is not known here the hidden files count too.
      const known = r.types.length > 0 && r.types.every((t) => Object.hasOwn(RG_TYPES, t)) && !r.flags.has("type-add");
      // A config file for rg named on the line can switch hidden files on: then they count. The hook reads no
      // variable of its own environment (gate/test/no-network.test.ts), so one set before the session is not seen,
      // and the limits say so.
      const ripgrepConfig = w.some((x) => x.includes("RIPGREP_CONFIG_PATH"));
      const scanRule: Scan = {
        search: true,
        follow: r.flags.has("follow") || r.flags.has("L"),
        hidden: !everything && !ripgrepConfig && (r.types.length === 0 || known),
        ignores: true,
        kept: false,
        excluded: (rel, n, dir, at) => {
          const placed = bases.map((b) => relative(b, at));
          for (const g of [...globs].reverse()) {
            if (g.dirOnly && !dir) continue;
            if (g.anchored ? (g.take ? roundabout || [rel, ...placed].some(g.fits) : !roundabout && placed.every(g.fits)) : g.fits(n)) return g.take ? "in" : true;
          }
          if (dir) return false;
          return takes || (known && !r.types.some((t) => RG_TYPES[t].test(n)));
        },
      };
      const listed = r.flags.has("files"), few = listed || r.given ? 0 : 1;
      const names = listed || ["l", "files-with-matches", "files-without-match"].some((f) => r.flags.has(f));
      return [{ starts: orHere(r.starts.slice(few)), scan: scanRule, lister: names, holds: listed ? undefined : mentions(few && !["v", "invert-match", "files-without-match"].some((f) => r.flags.has(f)) ? (r.starts[0] ?? "") : "") }];
    }
    case "ag":
    case "ack":
    case "ack-grep":
    case "pt":
    case "sift":
    case "ugrep":
    case "ug":
      return [{ starts: orHere(starts.slice(1)), scan: { ...all(), search: true } }];
    case "find": {
      const del = w.includes("-delete");
      const lead: string[] = [];
      for (const x of w.slice(1)) {
        if (["-H", "-L", "-P"].includes(x) || /^-O\d$/.test(x)) continue;
        if (x.startsWith("-") || x === "(" || x === "!") break;
        lead.push(x);
      }
      const follow = w.includes("-L") || w.includes("-follow"), started = findStarts(w);
      // Programs that open none of the files they are named (`-exec basename {} ;`, `-exec ls -l {} +`) only list them.
      const lists = !del && started.every((x) => !opensWords(x));
      // A folder found is acted on with all that is in it only by a program that goes into folders.
      return orHere(lead).map((x) => ({ starts: [x], scan: { follow: follow || !lists, hidden: false, kept: del || started.some((y) => !onlyReads(y)), only: findOnly(w, x) }, lister: lists }));
    }
    case "fd":
    case "fdfind": {
      const exec = has(w, "-x", "--exec", "-X", "--exec-batch");
      return [{ starts: orHere(starts.slice(1)), scan: { follow: exec || has(w, "-L", "--follow"), hidden: !exec && !has(w, "-H", "--hidden") && !letter(w, "uH"), kept: exec }, lister: !exec }];
    }
    case "tree":
      return [{ starts: orHere(starts), scan: { follow: true, hidden: !letter(w, "a"), kept: false }, lister: true }];
    case "du":
      return [{ starts: orHere(starts), scan: { follow: true, hidden: false, kept: false }, lister: true }];
    case "ls":
    case "dir":
    case "vdir": {
      const whole = letter(w, "R", "ITw") || long(w, "--recursive");
      // `ls -d */` lists the folders themselves: what takes the names can read all that is in them.
      if (!whole && (letter(w, "d", "ITw") || long(w, "--directory"))) return [{ starts: orHere(starts), scan: { follow: true, hidden: false, kept: false }, lister: true }];
      return [{ starts: orHere(starts), scan: { follow: true, hidden: !letter(w, "aAf") && !long(w, "--all", "--almost-all"), kept: false, flat: !whole }, lister: true }];
    }
    case "compgen":
      return [{ starts: ["."], scan: { follow: true, hidden: false, kept: false, flat: true }, lister: true }];
    case "locate":
      return [{ starts: ["/"], scan: all(), lister: true }];
    case "tar":
    case "gtar":
    case "bsdtar": {
      const bundle = w[1] && !w[1].startsWith("-") ? w[1] : "";
      const create = /[cru]/.test(bundle) || letter(w, "cruA") || long(w, "--create", "--append", "--update", "--catenate", "--concatenate");
      if (!create) return [];
      // Where the first folder stands: an option's value (`-f out.tar`) is not one. tar reads an exclusion for the
      // folders after it, so one that stands later is not counted.
      let first = bundle ? 2 + [...bundle].filter((x) => "fbCTX".includes(x)).length : 1;
      while (first < w.length && w[first].startsWith("-")) first += w[first] !== "--" && /^-[A-Za-z]*[fbCTXgHIKLNV]$/.test(w[first]) ? 2 : 1;
      const list: string[] = [];
      let folder = bundle ? (w[2 + [...bundle].filter((x) => "fbCTX".includes(x)).indexOf("C")] ?? "") : "";
      if (!bundle.includes("C")) folder = "";
      for (let i = bundle ? 2 + [...bundle].filter((x) => "fbCTX".includes(x)).length : 1; i < w.length; i++) {
        const x = w[i], joined = /^(?:-C(?=.)|--directory=|--cd=)(.*)$/s.exec(x);
        if (joined) folder = isAbsolute(joined[1]) ? joined[1] : join(folder, joined[1]);
        else if (x === "-C" || x === "--directory" || x === "--cd") folder = isAbsolute(w[i + 1] ?? "") ? w[++i] : join(folder, w[++i] ?? "");
        else if (/^-[A-Za-z]*[fbTXgHIKLNV]$/.test(x) || x === "--file" || x === "--exclude" || x === "--exclude-from") i++;
        else if (!x.startsWith("-")) list.push(folder && !isAbsolute(x) ? join(folder, x) : x);
      }
      const top = w.slice(first).filter((x) => !x.startsWith("-")).every((x) => x === "." || x === "./");
      const read = !w.some((x) => /^--(?:anch|no-w|no-i|ig)/.test(x));
      const pats = read ? w.slice(0, first).filter((x) => x.startsWith("--exclude=")).map((x) => excludeTest(top ? x.slice(10).replace(/^\.\//, "") : x.slice(10), true)) : [];
      const fromFile = letter(w, "T") || long(w, "--files-from");
      return [{ starts: fromFile ? [...list, "."] : list, scan: { follow: /h/.test(bundle) || letter(w, "h") || long(w, "--dereference"), hidden: false, kept: false, excluded: (rel) => { const parts = rel.split("/"); return parts.some((_p, i) => pats.some((x) => x.test(parts.slice(i).join("/")))); } } }];
    }
    case "zip": {
      if (!letter(w, "rR") && !long(w, "--recurse-paths")) return [];
      const at = w.findIndex((x) => x === "-x" || x === "--exclude"), out: string[] = [];
      for (let i = at + 1; at > 0 && i < w.length && !w[i].startsWith("-"); i++) out.push(w[i]);
      // zip holds a pattern against the path it writes into the archive, and a "*" crosses a "/".
      const tests = out.map((x) => excludeTest(x, true));
      return [{ starts: starts.filter((x) => !out.includes(x)), scan: { follow: !letter(w, "y") && !has(w, "--symlinks"), hidden: false, kept: false, excluded: (_rel, _n, dir, path) => !dir && tests.length > 0 && bases.every((b) => tests.some((t) => t.test(relative(b, path)))) } }];
    }
    case "7z":
    case "7za":
    case "7zr":
    case "7zz":
      return ["a", "u"].includes(starts[0] ?? "") ? [{ starts: starts.slice(1), scan: all() }] : [];
    case "shar":
    case "mksquashfs":
    case "genisoimage":
    case "mkisofs":
    case "xorriso":
    case "xorrisofs":
      return [{ starts, scan: all() }];
    case "jar":
      return ["a", "u", "c", "cf", "cvf", "uf"].includes(w[1] ?? "") || letter(w, "cu") ? [{ starts: starts.slice(1), scan: all() }] : [];
    case "cpio":
    case "pax":
      return letter(w, "ow") || long(w, "--create") ? [{ starts: orHere(starts), scan: all() }] : [];
    case "gzip":
    case "gunzip":
    case "bzip2":
    case "xz":
    case "zstd":
    case "lz4":
      return letter(w, "r") || long(w, "--recursive") ? [{ starts, scan: all(true, true) }] : [];
    case "cp":
      // Copied out of the project, the hook's own files are read and not changed.
      return letter(w, "rRa", "tS") || long(w, "--recursive", "--archive") ? [{ starts: sources(w), scan: all(true, !leaves(w, bases, c)) }] : [];
    case "mv": {
      // The folder things are moved into is not read. It counts when what is moved could land on a file of its own
      // name there: a pattern, or a folder's inside.
      const into = starts.length > 1 && !letter(w, "t", "S") && !long(w, "--target-directory") && starts.slice(0, -1).every((x) => !/[*?[{(]|\/\.?$/.test(x));
      return [{ starts: into ? starts.slice(0, -1) : starts, scan: all(true, true) }];
    }
    case "rsync": {
      const out = leaves(w, bases, c), given = valuesOf(w, "--exclude");
      // An exclusion of a plain name, as rsync reads it: at any depth. With an `--include` beside it none is counted.
      const tests = w.some((x) => /^--(?:include|filter|files-from)|^-f/.test(x)) ? [] : given.filter((x) => !x.replace(/\/$/, "").includes("/")).map((x) => ({ t: excludeTest(x.replace(/\/$/, ""), false), dir: x.endsWith("/") }));
      const scan: Scan = { ...all(true, !out), excluded: (_rel, n, dir) => tests.some((x) => (!x.dir || dir) && x.t.test(n)) };
      return out ? [{ starts: sources(w).filter((x) => !given.includes(x)), scan }] : [{ starts: starts.filter((x) => !given.includes(x)), scan }];
    }
    case "scp":
      return leaves(w, bases, c) ? [{ starts: sources(w), scan: all() }] : [{ starts, scan: all(true, true) }];
    case "ln":
    case "rename":
    case "prename":
      return [{ starts, scan: all(true, true) }];
    // Programs that send or copy a folder that stands on their line.
    case "aws":
    case "gsutil":
    case "gcloud":
    case "rclone":
      return w.some((x) => ["cp", "sync", "mv", "rsync", "copy", "move"].includes(x)) ? [{ starts: starts.filter((x) => /[./]/.test(x) || bases.some((b) => isDir(join(b, x)))), scan: all() }] : [];
    case "kubectl":
    case "oc":
      return w.some((x) => x.startsWith("--from-file")) ? [{ starts: valuesOf(w, "--from-file").map((x) => x.replace(/^[\w.-]+=/, "")), scan: { ...all(), flat: true } }] : [];
    case "diff":
      return [{ starts, scan: all() }]; // a folder named to diff is read, with -r or without
    case "rm":
    case "rmdir":
    case "shred":
      return letter(w, "rR") || long(w, "--recursive") ? [{ starts, scan: { follow: false, hidden: false, kept: true } }] : [];
    case "chmod":
    case "chown":
    case "chgrp":
      return letter(w, "R") || long(w, "--recursive") ? [{ starts, scan: { follow: false, hidden: false, kept: true } }] : [];
    default:
      return [];
  }
}

/** git's commands that print no file's content, whatever stands after them, or only when asked (`-p`, `-v`). */
const GIT_QUIET = new Set("add am apply bisect branch check-attr check-ignore check-mailmap check-ref-format checkout cherry cherry-pick clean clone column commit commit-tree config count-objects describe fetch for-each-ref for-each-repo fsck gc hash-object help init interpret-trailers lfs ls-files ls-remote ls-tree maintenance merge merge-base mktag mktree mv name-rev notes pack-refs prune prune-packed pull push read-tree rebase remote repack rerere reset restore rev-list rev-parse revert rm shortlog show-branch show-ref sparse-checkout stage status stripspace submodule switch symbolic-ref tag update-index update-ref update-server-info var verify-commit verify-pack verify-tag version worktree write-tree".split(" "));
/** Options that make git print names or counts in place of what files hold. */
const GIT_NAMES = /^--(?:stat(?:=.*)?|shortstat|numstat|dirstat(?:=.*)?|summary|name-only|name-status|compact-summary)$/;
/** Options that may stand beside those without bringing the content back. */
const GIT_BESIDE = /^(?:--cached|--staged|-M\d*|-C\d*|--find-renames(?:=.*)?|--no-renames|--diff-filter=.*|-w|-b|-z|--merge-base|--relative|--root|--no-commit-id|-r|--exit-code|--quiet|-q|--no-color|--color(?:=\w+)?|--no-ext-diff|--ignore-submodules(?:=\w+)?)$/;

/** What a git command prints of what files hold. "work tree": what git tracks and the work tree has changed.
 *  "tracked": what git tracks, today's names of it. "history": that, and any secret file on the disk, since an old
 *  commit may hold it. "names": names alone. null: nothing. */
function gitPrints(sub: string, rest: string[], revisions: boolean): "work tree" | "tracked" | "history" | "names" | null {
  const opt = (...o: string[]) => rest.some((x) => o.includes(x.split("=")[0]) || o.some((y) => /^-[a-z]$/i.test(y) && /^-[A-Za-z]+$/.test(x) && x.includes(y[1])));
  const options = rest.filter((x) => x.startsWith("-"));
  const count = rest.map((x, i) => /^-n$|^--max-count$/.test(rest[i - 1] ?? "") ? x : (/^(?:-|-n|--max-count=)(\d+)$/.exec(x)?.[1] ?? null)).find((x) => x !== null);
  const few = count !== undefined && Number(count) <= 5, head = rest.filter((x, i) => !x.startsWith("-") && !/^(?:-o|--output|--output-directory|--prefix|--format|-n|--max-count)$/.test(rest[i - 1] ?? "")).every((x) => /^(?:HEAD|@)(?:[~^]\d*)*$/.test(x));
  if (["diff", "diff-index", "diff-files", "diff-tree"].includes(sub) && opt("--quiet")) return null; // it answers by its exit code
  const names = options.some((x) => GIT_NAMES.test(x)) && options.every((x) => GIT_NAMES.test(x) || GIT_BESIDE.test(x) || LOG_PLAIN.test(x));
  switch (sub) {
    case "show":
      // A name that is not HEAD's could be a file's own content (`git show <hash of a blob>`).
      return (names || options.some((x) => x === "-s" || x === "--no-patch")) && rest.every((x) => x.startsWith("-") || /^(?:HEAD|@)(?:[~^]\d*)*$/.test(x)) ? "names" : "tracked";
    case "log":
    case "reflog":
      // A few of the last commits are read as `git show` of each is: with the files git tracks today.
      if (few && !names && !options.every((x) => LOG_PLAIN.test(x) || /^-[SG]|^--pickaxe-(?:regex|all)$/.test(x))) return "tracked";
      // `-S TEXT` and `-G TEXT` choose the commits that touched the text; they print none of it.
      return options.every((x) => LOG_PLAIN.test(x) || /^-[SG]|^--pickaxe-(?:regex|all)$/.test(x)) ? null : names ? "names" : "history";
    case "diff":
      return names ? "names" : revisions || opt("--cached", "--staged", "--merge-base") ? "tracked" : "work tree";
    case "grep":
      if (rest.some((x) => /^-[A-Za-z]*[lL]/.test(x)) || opt("--files-with-matches", "--files-without-match", "--name-only")) return "names";
      return opt("--untracked", "--no-exclude-standard") ? "history" : "tracked";
    case "ls-files":
      return "names";
    case "blame":
    case "annotate":
      return "tracked";
    case "cat-file":
      // The kind and the size of a thing, or a commit's own lines.
      if (options.length > 0 && options.every((x) => /^-[tse]$/.test(x))) return null;
      return head && options.every((x) => x === "-p") ? null : "history";
    case "diff-tree":
    case "archive":
    case "format-patch":
      return names ? "names" : head || few ? "tracked" : "history";
    case "diff-index":
    case "diff-files":
    case "difftool":
    case "range-diff":
      return names ? "names" : "tracked";
    case "whatchanged":
    case "bundle":
    case "fast-export":
    case "request-pull":
    case "send-email":
      return names ? "names" : "history";
    case "stash":
      if (rest[0] !== "show") return null;
      return opt("-u", "--include-untracked", "--only-untracked") ? "history" : opt("-p", "--patch") ? "tracked" : null;
    case "add":
    case "stage":
    case "checkout":
    case "reset":
    case "restore":
    case "commit":
      return opt("-p", "--patch", "-i", "--interactive", "-v", "--verbose") ? "work tree" : null;
    case "status":
      return opt("-v", "--verbose") ? "work tree" : "names";
    case "ls-tree":
    case "clean":
      return "names";
    default:
      return GIT_QUIET.has(sub) ? null : "tracked"; // a command this rule does not know: one of the person's own names, or a new one
  }
}

/** What else a line says about its git commands. */
interface GitLine {
  /** The names a command prints go on to a program that can open them. */
  goesOn: boolean;
  /** One of the programs of the line can change the files whose names it is given. */
  changes: boolean;
  /** One of them goes through a folder whose name it is given (`| xargs grep -r x`). */
  whole: boolean;
  /** The paths the line gives to git before (`git add`), from the disk: they count as tracked. null: none. */
  added: string[] | null;
  /** Another git command of the line can change what git holds as added. */
  index: boolean;
}
/** For the strict level (src/map-calls.ts), which starts no program that changes a file and lets no name go on to one
 *  that opens it: a git command that reads the whole repository. `stop`: a secret file git tracks is in what it
 *  prints. `today`: it prints names and counts alone, or what differs from the last `git add` (a plain `git diff`), so
 *  git's own index says all there is to say of it, and a secret file that git does not track is not in it. When it is
 *  not `today` (an old commit, `--cached`, a submodule's own changes), a secret file on the disk stops it too. */
export function gitWholeStop(c: EverydayContext, w: string[], bases: readonly string[]): { today: boolean; stop: MapStop | null } {
  let at = 1;
  while (w[at] === "-C" || w[at] === "--no-pager") at += w[at] === "-C" ? 2 : 1;
  const sub = w[at] ?? "", rest = w.slice(at + 1), named = rest.some((x) => !x.startsWith("-"));
  const said = gitPrints(sub, rest.filter((x) => x !== "--"), named);
  const inside = rest.some((x) => x.startsWith("--submodule")) || bases.some((b) => ((top) => top !== null && lexists(join(top, ".gitmodules")))(repositoryTop(b)));
  const today = said === null || said === "names" || (said === "work tree" && sub === "diff" && !named && !inside);
  return { today, stop: gitCommandStop(c, w, bases, { n: 0 }, { goesOn: false, changes: false, whole: false, added: null, index: false }) };
}
/** A git command at the everyday level. `bases`: the folders the line could stand in. */
function gitCommandStop(c: EverydayContext, w: string[], bases: readonly string[], budget: Budget, line: GitLine): MapStop | null {
  let at = 1, dirs = [...bases];
  for (;;) {
    const x = w[at];
    if (x === "-C" && at + 1 < w.length) {
      const to = w[at + 1];
      dirs = dirs.map((d) => (isAbsolute(to) ? to : to === "~" || to.startsWith("~/") ? join(c.home, to.slice(1)) : join(d, to)));
      at += 2;
    } else if (/^alias\./i.test(x === "-c" || x === "--config-env" ? (w[at + 1] ?? "") : (x?.replace(/^(?:-c|--config-env=)/, "") ?? ""))) return notKnown("this git command gives itself a new name on its own line (-c alias...), so what it runs cannot be known. Write the git command itself.");
    else if (["-c", "--namespace", "--config-env", "--super-prefix", "--attr-source"].includes(x) && at + 1 < w.length) at += 2;
    else if (x === "--git-dir" || x === "--work-tree" || x?.startsWith("--git-dir=") || x?.startsWith("--work-tree=")) return notKnown("this git command names its repository or its work tree by an option, so what it would print cannot be placed. Run git in the project's own folder.");
    else if (x !== undefined && x.startsWith("-") && !["--", "-"].includes(x)) at++;
    else break;
  }
  const sub = w[at];
  if (sub === undefined) return null;
  const rest = w.slice(at + 1);
  const dash = rest.indexOf("--"), before = dash < 0 ? rest : rest.slice(0, dash), after = dash < 0 ? [] : rest.slice(dash + 1);
  const folders = (starts: string[], kept = false) => reads(c, starts, dirs, { follow: false, hidden: false, kept }, budget, (f) => ("secret" in f ? folderStop(f.secret) : keptStop()));
  // Outside git's own files: `--no-index` reads the folders it is given, in a repository or not.
  if (rest.includes("--no-index")) {
    const given = plainWords(["git", ...rest]), few = sub === "grep" && !rest.some((x) => /^-[A-Za-z]*[ef]/.test(x)) ? 1 : 0;
    return folders(given.length > few ? given.slice(few) : ["."]);
  }
  if (sub === "clone") {
    for (const from of plainWords(["git", ...rest]).slice(0, 1).map((x) => x.replace(/^file:\/\//, ""))) {
      for (const d of dirs) {
        const at2 = isAbsolute(from) ? from : join(d, from), source = lexists(at2) ? repositoryTop(at2) : null;
        for (const p of source === null ? [] : (trackedPaths(source) ?? [])) {
          const rel = within(c.realTop, join(realOf(source!) ?? source!, p)), secret = rel === null ? null : secretOf(c.map, rel);
          if (secret !== null) return folderStop(secret);
        }
      }
    }
    return null;
  }
  const tops = [...new Set(dirs.map((d) => repositoryTop(d)))].filter((t): t is string => t !== null);
  if (!tops.length) {
    if (line.added === null) return null; // no repository: git refuses before it prints anything
    tops.push(c.top); // the line makes one and adds files to it
  }
  // The things that change the hook's own files when they stand in the repository untracked: `git clean`, and a
  // stash that takes untracked files with it.
  if (sub === "clean" || (sub === "stash" && !["show", "list", "drop", "apply", "pop", "branch", "clear"].includes(rest[0]) && rest.some((x) => /^--(?:a|inc)/.test(x) || /^-[A-Za-z]*[ua]/.test(x)))) {
    if (sub === "clean" && !line.goesOn && (letter(["git", ...rest], "n", "e") || rest.includes("--dry-run"))) return null; // it says what it would remove
    const only = sub === "clean" ? plainWords(["git", ...rest]).filter((x, i, all) => rest[rest.indexOf(x) - 1] !== "-e" && all.length > 0) : [];
    if (only.length > 0 && !only.some((x) => /[*?[:]/.test(x))) return folders(only, true);
    for (const t of tops) {
      const real = realOf(t) ?? t;
      const folder = within(c.realTop, real) !== null ? real : within(real, c.realTop) !== null ? c.realTop : null;
      if (folder === null) continue;
      const found = scan(c, folder, { follow: false, hidden: false, kept: true }, budget, new Set());
      if (found === "too many") return tooMany();
      if (found !== null) return "kept" in found ? keptStop() : folderStop(found.secret);
    }
    return null;
  }
  // Words before ` -- ` that stand on the disk are paths; the others are commits, branches and the like.
  const onDisk = (x: string) => dirs.some((d) => lexists(isAbsolute(x) ? x : join(d, x)));
  const named = before.filter((x) => !x.startsWith("-") && !x.startsWith(":"));
  if (["show", "cat-file"].includes(sub) && after.length === 0 && named.length > 0 && named.every((x) => pathsInCommit(x).sure)) return null; // `rev:path`: its path was asked about by name
  // A path is not a limit when it is the value of an option before it (`format-patch -o out`).
  const valued = (x: string) => /^(?:-[oOSGIn]|--output|--output-directory|--prefix|--since|--until|--author|--grep)$/.test(before[before.indexOf(x) - 1] ?? "");
  const places = ["bundle", "cat-file", "fast-export", "range-diff", "request-pull", "send-email"].includes(sub) || (dash >= 0 && !["add", "stage", "rm", "ls-files", "grep", "clean", "checkout", "restore", "reset", "commit"].includes(sub))
    ? [] // `git show docs --`: a branch called docs, whatever folder has that name
    : sub === "archive" ? named.slice(1)
    : sub === "grep" ? ((s) => s.starts.slice(s.few))(searched(["grep", ...before], GREP_VALUES)) : named;
  const positional = places.filter((x) => pathsInCommit(x).paths.length === 0 && onDisk(x) && !valued(x));
  const revisions = named.some((x) => !onDisk(x));
  // `git mv A B` moves the files on the disk, as `mv A B` does.
  if (sub === "mv") {
    for (const job of jobsOf(["mv", ...plainWords(["git", ...rest])], dirs, c)) {
      const moved = reads(c, job.starts, dirs, job.scan, budget, (f) => ("secret" in f ? folderStop(f.secret) : keptStop()));
      if (moved) return moved;
    }
    return null;
  }
  // `git rm -r` takes the files off the disk, unless it only takes them out of git.
  const removes = sub === "rm" && !rest.includes("--cached") && (letter(["git", ...rest], "r") || rest.some((x) => /[*?[]/.test(x)));
  const said = removes ? "tracked" : gitPrints(sub, sub === "stash" ? rest : before, revisions);
  if (said === null || (said === "names" && !line.goesOn)) return null;
  const others = sub === "ls-files" && rest.some((x) => x === "--others" || x === "--ignored" || /^-[a-z]*[oi]/.test(x));
  const prints = said === "names" ? (sub === "status" || sub === "clean" || others ? "history" : "tracked") : said;
  // The paths it is limited to, and the ones it is told to leave out. The words of `git ls-files` are all paths.
  const words = [...after, ...before.filter((x) => x.startsWith(":") || (sub === "ls-files" && !x.startsWith("-")))];
  const excludes: { pattern: string; dirs: string[] }[] = [];
  const limits: string[] = sub === "ls-files" ? [] : [...positional];
  /** Paths given as a pattern (`'*.ts'`): git lets a "*" cross a "/". Read so that it takes more, never less. */
  const patterns: NameTest[] = [];
  if (sub === "log") for (const [i, x] of before.entries()) {
    const range = x === "-L" ? before[i + 1] : /^-L./.test(x) ? x.slice(2) : undefined, path = range?.slice(range.lastIndexOf(":") + 1);
    if (path && range!.includes(":")) limits.push(path);
  }
  let wide = before.some((x) => /^--full-d/.test(x)); // the whole of each commit that touches the paths
  for (const x of words) {
    const ex = x.match(/^:(?:\(exclude\)|!|\^)(.*)$/);
    if (ex) excludes.push({ pattern: ex[1], dirs });
    else if (x.startsWith(":") || /\[\[|\\/.test(x)) wide = true; // another of git's own forms: the whole repository
    else if (/[*?[\]]/.test(x)) patterns.push(excludeTest(x.replace(/^\.\//, ""), true, true));
    else limits.push(x);
  }
  const limited = !wide && limits.length + patterns.length > 0;
  const excluded = (abs: string) =>
    excludes.some((e) =>
      e.dirs.every((d) => { // from each folder the line could stand in
        const rel = within(resolve(d), abs);
        if (rel === null) return false;
        const p = e.pattern.replace(/^\.\//, "").replace(/\/$/, "");
        if (!/[*?[]/.test(p)) return rel === p || rel.startsWith(`${p}/`) || p === "." || p === "";
        return excludeTest(p, true).test(rel);
      }),
    );
  // The word a search asks for: a name list of `git grep -l` holds only files with it.
  const asks = sub === "grep" && !rest.some((x) => /^-[A-Za-z]*[Lv]|^--(?:files-without|invert)/.test(x)) ? mentions(before.find((x, i) => !x.startsWith("-") || before[i - 1] === "-e") ?? "") : null;
  /** Whether a path is in what the command prints, by the paths it is limited to and told to leave out. */
  const isAsked = (asGit: string, real: string, top: string) => {
    if (limited && !limits.some((x) => dirs.some((d) => ((l) => within(l, asGit) !== null || within(realOf(l) ?? l, real) !== null)(resolve(isAbsolute(x) ? x : join(d, x))))) && !patterns.some((t) => [top, ...dirs].some((d) => t.test(relative(d, asGit))))) return false;
    return !excluded(asGit) && !excluded(real);
  };
  for (const top of tops) {
    const realTopOfRepo = realOf(top) ?? top;
    // The secret files that could be in what it prints: those git tracks, and (for history) those on the disk.
    const candidates: string[] = [];
    const tracked = trackedFiles(top);
    for (const f of tracked ?? []) {
      const at2 = join(top, f.path);
      // The names go on to a program that changes files: the hook's own must not be among them.
      if (said === "names" && line.changes && f.path.split("/").some(keptName) && isAsked(resolve(at2), realOf(at2) ?? at2, top) && (asks === null || asks(at2))) return keptListStop();
      if (secretNameOf(c.map, basename(f.path)) === null && secretOf(c.map, f.path) === null) {
        // A link that git tracks, among names that go on: the program that is given it opens where it leads.
        const to = said === "names" && f.link ? within(c.realTop, realOf(at2) ?? "") : null, secret = to === null ? null : secretOf(c.map, to);
        if (secret !== null && isAsked(resolve(at2), at2, top) && !(sub === "diff" && !revisions && !line.index && asAdded(at2, f))) return listStop(secret);
        if (to !== null && line.whole && isDir(at2) && isAsked(resolve(at2), at2, top)) {
          const inside = scan(c, join(c.realTop, to), { follow: false, hidden: false, kept: false }, budget, new Set());
          if (inside !== null && inside !== "too many" && "secret" in inside) return listStop(inside.secret);
        }
        continue;
      }
      // `git diff` with no commit named prints what differs from the last `git add`: a file that does not is not in it.
      if (prints === "work tree" && ["diff", "add", "stage"].includes(sub) && !line.index && asAdded(at2, f)) continue;
      candidates.push(at2);
    }
    if (prints === "history" || tracked === null || line.added !== null) {
      const folder = within(c.realTop, realTopOfRepo) !== null ? realTopOfRepo : within(realTopOfRepo, c.realTop) !== null ? c.realTop : null;
      if (folder !== null) {
        const found: string[] = [];
        const todo = [folder];
        while (todo.length) {
          const at2 = todo.pop()!;
          let names;
          try {
            names = readdirSync(at2, { withFileTypes: true });
          } catch {
            continue;
          }
          if ((budget.n += names.length) > MAX_EVERYDAY_NAMES) return tooMany();
          for (const e of names) {
            const p = join(at2, e.name);
            if (secretNameOf(c.map, e.name) !== null) {
              if (prints === "history" || tracked === null || line.added!.some((a) => within(a, p) !== null)) found.push(p);
            }
            else if (e.isDirectory() && e.name !== ".git" && !DEPENDENCIES.has(e.name)) todo.push(p);
          }
        }
        candidates.push(...found);
      }
    }
    for (const abs of candidates) {
      // git keeps a link as the text of where it points and never reads through it: the link's own name counts,
      // in the real folder it stands in, and not the file it points at.
      const real = join(realOf(dirname(abs)) ?? dirname(abs), basename(abs));
      const rel = within(c.realTop, real) ?? within(c.top, abs);
      if (rel === null) continue;
      const secret = secretOf(c.map, rel);
      if (secret === null) continue;
      if (!isAsked(resolve(abs), real, top)) continue;
      return said === "names" ? listStop(secret) : removes ? folderStop(secret) : gitPrintStop(secret);
    }
  }
  return null;
}

// ── The command. ──────────────────────────────────────────────────────────────────────────────────────────────

const unplaced = () => notKnown("this command changes folder in a way that cannot be followed (a variable, a pattern or cd -), so the files it reaches from there cannot be known. Change folder by its plain name.");
/** One word of a line, and what the line does with it. */
interface Look {
  word: string;
  /** The shell looks a pattern in it up on the disk. False for quoted text, code and here-documents: there a sign such
   *  as `*` alone is no file's name, and only a pattern with a letter or a digit in it is looked up. */
  shell: boolean;
  /** The command only reads what its words name: one of the hook's own files among them is no matter. */
  reads: boolean;
}
/** The names in the project today that a list name with a "*" in front closes (`server.key`), folded; null when there
 *  are too many names to look through. */
function starredHere(c: EverydayContext, budget: Budget): Set<string> | null {
  const out = new Set<string>(), todo = [c.realTop];
  while (todo.length) {
    const at = todo.pop()!;
    let names;
    try {
      names = readdirSync(at, { withFileTypes: true });
    } catch {
      continue;
    }
    if ((budget.n += names.length) > MAX_EVERYDAY_NAMES) return null;
    for (const e of names) {
      if (secretNameOf(c.map, e.name)?.startsWith("*")) out.add(fold(e.name));
      if (e.isDirectory() && e.name !== ".git" && !DEPENDENCIES.has(e.name)) todo.push(join(at, e.name));
    }
  }
  return out;
}
/** The first word that names a secret file or one of the hook's own, by its text or by what it is on the disk. */
function namesStop(looks: Iterable<Look>, c: EverydayContext, bases: readonly string[], placed: boolean, budget: Budget): MapStop | null {
  let tokens = 0;
  const here = new Set(bases.flatMap(namesIn));
  const seen = new Set<string>();
  let starred: Set<string> | null | undefined;
  const from = (path: string) => (isAbsolute(path) ? [path] : path === "~" || path.startsWith("~/") ? [join(c.home, path.slice(1))] : bases.map((b) => join(b, path)));
  for (const { word, shell, reads } of looks) {
    if (isExclusionWord(word)) continue;
    for (const piece of pieces(word)) {
      if (seen.has(`${shell}${reads}${piece}`)) continue;
      seen.add(`${shell}${reads}${piece}`);
      if (++tokens > MAX_TOKENS) return notKnown("this command is too long to read for the names in it. Write it in parts.");
      const glob = GLOB.test(piece) || (shell && GROUP.test(piece)), path = piece.includes("/");
      for (const n of piece.split("/")) {
        if (n === "" || n === "." || n === ".." || GLOB.test(n) || GROUP.test(n)) continue;
        const s = secretNameOf(c.map, n);
        // A name that only ends like a secret's (`e.key` in code, `.key` of a filter) counts when a file of that name
        // stands in the project (`join("certs", "server.key")`).
        if (s !== null) {
          if (!s.startsWith("*") || path || !placed || here.has(n)) return namedStop(s);
          if (starred === undefined) starred = starredHere(c, budget);
          if (starred === null || starred.has(fold(n))) return namedStop(s);
        }
        if (!reads && keptName(n) && (!path || from(piece).some((p) => keptPath(c, resolve(p))))) return keptStop();
      }
      if (piece.length > 1024 || piece.includes("\n")) continue;
      if (glob) {
        const cut = piece.lastIndexOf("/"), last = piece.slice(cut + 1), folder = piece.slice(0, Math.max(cut, 0));
        // A sign of the text's own (`SELECT *`, `(.*)`, `/* */`) is no pattern, unless a folder of that name is there.
        if (!shell && !/[\p{L}\p{N}]/u.test(last) && (folder === "" || GLOB.test(folder) || !from(folder).some(isDir))) continue;
        if (!placed && !piece.startsWith("/") && !piece.startsWith("~")) return unplaced();
        // A hidden pattern in a folder that is not there yet, or that a variable names: it cannot be looked up.
        const variable = folder !== "" && word.includes(`$${piece}`) || (/\}$/.test(word.slice(0, word.indexOf(`/${last}`))) && piece.startsWith("/"));
        if (variable || (isAbsolute(folder) && !lexists(folder))) {
          const test = patternTest(last), itself = secretNameOf(c.map, last.replace(/[*?]/g, "x")); // `*.pem`
          if (itself !== null) return namedStop(itself);
          if (last.startsWith(".") && last !== ".*") for (const n of HIDDEN_SECRETS) if (test.test(n) && secretNameOf(c.map, n) !== null) return namedStop(secretNameOf(c.map, n)!);
        }
        const found = expand(piece, bases, c.home, budget, c.dots === true);
        if (found === null) return tooMany();
        for (const p of found) {
          const stop = pathStop(c, p, false, reads);
          if (stop) return stop;
        }
        continue;
      }
      if (!path && !here.has(piece) && piece !== "~" && piece !== "." && piece !== "..") continue;
      for (const p of from(piece)) {
        // Node and bun add ".json" to a path by themselves: `require('./config/credentials')`.
        const at = lexists(p) ? p : path && !shell && lexists(`${p}.json`) ? `${p}.json` : null;
        const stop = at === null ? null : pathStop(c, at, false, reads);
        if (stop) return stop;
      }
    }
  }
  return null;
}

/** May a tool this hook does not know be used at the everyday level? null: yes. The hook cannot know what files it
 *  touches, so it does what it does for a program: it reads what the call says. A text in the call that names a
 *  secret file or one of the hook's own stops it; a text given as a command is read as a shell command. */
export function everydayToolStop(args: Record<string, unknown>, c: EverydayContext): MapStop | null {
  const texts: string[] = [];
  const todo: [unknown, string, number][] = [[args, "", 0]];
  while (todo.length) {
    const [v, key, depth] = todo.pop()!;
    if (typeof v === "string") {
      if (/^(?:command|cmd|script|shell|bash)$/i.test(key)) {
        const stop = everydayStop(v, c);
        if (stop) return stop;
      }
      texts.push(v);
    } else if (typeof v === "object" && v !== null) {
      if (depth > 16) return notKnown("this call is nested too deep to read for the names in it.");
      for (const [k, x] of Object.entries(v)) {
        if (!Array.isArray(v)) texts.push(k);
        todo.push([x, Array.isArray(v) ? key : k, depth + 1]);
      }
    }
  }
  return namesStop(texts.map((word) => ({ word, shell: false, reads: false })), c, [c.cwd], true, { n: 0 });
}

/** The ways a line writes the folder it stands in, its home and the top of its repository, as plain names. In any
 *  other place of a word these stay a name that cannot be known (EVERYDAY_DOES_NOT). */
function placesWritten(command: string, c: EverydayContext): string {
  const top = repositoryTop(c.cwd);
  return command
    .replace(/\$\(\s*pwd(?:\s+-[LP])?\s*\)|`\s*pwd(?:\s+-[LP])?\s*`|\$\{PWD\}|\$PWD(?![A-Za-z0-9_])|(?<=^|[\s='":])~\+(?=$|[\s/'"])|\/proc\/(?:self|\$\$|\$\{?BASHPID\}?|\d+)\/cwd(?![A-Za-z0-9_])/g, ".")
    .replace(/\$\{HOME\}|\$HOME(?![A-Za-z0-9_])/g, "~")
    .replace(/\$\{OLDPWD\}|\$OLDPWD(?![A-Za-z0-9_])|(?<=^|[\s='":])~-(?=$|[\s/'"])/g, () => c.cwd)
    // A number worked out by the shell, and a new empty folder: neither names a file of the project.
    .replace(/\$\(\((?:[^()$`]|\$[A-Za-z_]|\([^()$`]*\))*\)\)/g, "0")
    .replace(/\$\(\s*mktemp\s+(?:-d|--directory)(?:\s+(?:-t(?:\s+[\w.-]+)?|--tmpdir|(?:-p\s+)?(?:\/tmp|\/var\/tmp|\$TMPDIR|\$\{TMPDIR(?::-\/tmp)?\})[\w./-]*))*\s*\)/g, "/tmp/gatecheck-a-new-folder")
    .replace(/\$\(\s*git\s+rev-parse\s+--show-toplevel\s*\)|`\s*git\s+rev-parse\s+--show-toplevel\s*`/g, (all) => (top === null ? all : relative(c.cwd, top) || "."))
    .replace(/file:\/\/(?:localhost)?(\.{1,2}(?:\/\.\.)*)(?=\/)/g, (_all, place: string) => `file://${resolve(c.cwd, place)}`);
}
/** The places of the words of a command that name no file it opens: the pattern of a search, what an exclusion names,
 *  the script of a plain `sed` or `awk`, the filter of `jq`, the name of a test. What `find` tests a name for
 *  (`-name '*.json'`) is read by `jobsOf`. */
function patternsAt(w: string[]): Set<number> {
  const name = programOf(w), out = new Set<number>();
  const values = (option: RegExp) => w.forEach((x, i) => void (i > 0 && option.test(x) && i + 1 < w.length && out.add(i + 1)));
  const first = (valued: RegExp) => w.findIndex((x, i) => i > 0 && !x.startsWith("-") && !valued.test(w[i - 1]));
  const add = (i: number) => void (i > 0 && out.add(i));
  switch (name) {
    case "find":
      values(/^-i?(?:name|path|wholename|regex)$/);
      break;
    case "grep":
    case "egrep":
    case "fgrep":
    case "zgrep":
    case "rgrep":
    case "rg": {
      const known = name === "rg" ? RG_VALUES : GREP_VALUES;
      values(/^(?:--regexp|--exclude|--exclude-dir)$/);
      w.forEach((x, i) => {
        if (/^-[A-Za-z]*e$/.test(x) && !(name === "rg" && /^-.*[rgtTfABCmjME].*e$/.test(x))) add(i + 1);
        if (/^(?:-e.|--regexp=)/.test(x)) add(i);
      });
      if (w.some((x) => /^--fi/.test(x)) || has(w, "--files", "--type-list", "--pre")) break;
      const s = searched(w, known);
      if (s.few === 1 && s.starts.length > 0) add(w.indexOf(s.starts[0], 1));
      break;
    }
    case "git": {
      const at = w.indexOf("grep");
      if (gitSub(w) !== "grep") break;
      const s = searched(w.slice(at), GREP_VALUES);
      if (s.few === 1 && s.starts.length > 0) add(w.indexOf(s.starts[0], at + 1));
      w.forEach((x, i) => void (i > at && x === "-e" && add(i + 1)));
      break;
    }
    case "sed":
    case "gsed":
      // What a script reads or writes (`r FILE`, `w FILE`) is looked at apart (EDITORS); one that starts a program is not read here.
      if (sedRuns(w)) break;
      if (w.some((x) => /^(?:-[nEriszu]*e|--expression)$/.test(x))) values(/^(?:-[nEriszu]*e|--expression)$/);
      else if (!w.some((x) => /^(?:-[nErszu]*f|--file|--expression)/.test(x))) add(first(/^(?:-l|--line-length)$/));
      break;
    case "awk":
    case "gawk":
    case "mawk":
      if (!awkActs(w) && !w.some((x) => /print[^;}]*>/.test(x))) add(first(/^(?:-F|-v|-e|-i|-l)$/));
      break;
    case "jq":
    case "yq":
    case "gojq": {
      if (w.some((x) => /^(?:-[a-zA-Z]*f|--from-file)$/.test(x))) break;
      for (let i = 1; i < w.length; i++) {
        if (/^--(?:arg|argjson|slurpfile|rawfile)$/.test(w[i])) i += 2;
        else if (/^(?:--indent|-L|--tab-size)$/.test(w[i])) i++;
        else if (!w[i].startsWith("-")) {
          if (!(name === "yq" && ["eval", "e", "eval-all", "ea"].includes(w[i]))) {
            add(i);
            break;
          }
        }
      }
      break;
    }
    case "tree":
      values(/^-[A-Za-z]*[IP]$/);
      break;
    case "tar":
    case "gtar":
    case "bsdtar":
    case "rsync":
      values(/^--exclude$/);
      break;
    case "zip":
      for (let i = w.findIndex((x) => x === "-x" || x === "--exclude") + 1; i > 0 && i < w.length && !w[i].startsWith("-"); i++) add(i);
      break;
    case "npm":
    case "pnpm":
    case "yarn":
    case "npx":
    case "bun":
    case "bunx":
    case "vitest":
    case "jest":
    case "mocha":
    case "pytest":
    case "playwright":
      values(/^(?:-t|-g|-k|--grep|--testNamePattern|--test-name-pattern)$/);
      break;
  }
  return out;
}
/** Programs that run the file named first in their words: it is read, and not changed. */
const RUNNERS = new Set(["node", "nodejs", "bun", "deno", "tsx", "ts-node", "python", "python3", "ruby", "perl", "php", "bash", "sh", "zsh", "dash", "ksh", "source", "."]);
const SHELL_NAMES = new Set(["bash", "sh", "zsh", "dash", "ksh", "eval"]);
/** Programs that hand a text of their line to a shell. */
const STARTS_A_SHELL = new Set(["su", "ssh", "script", "flock", "watch", "runuser", "at", "batch", "trap", "parallel"]);
/** The places of the words of a command that are text and never a file's name: a commit's message, the title and the
 *  text of a pull request. `said`: every word, for an `echo` whose text goes to the screen or into a file. */
function textAt(own: string[], said: boolean): Set<number> {
  const name = programOf(own), out = new Set<number>();
  if (name === "echo" || name === "printf" || name === "print") return said ? new Set(own.keys()) : out;
  const git = name === "git" && ["commit", "tag", "notes", "stash", "merge", "revert"].includes(gitSub(own));
  const hub = ["gh", "glab", "hub"].includes(name);
  if (!git && !hub) return out;
  const takes = git ? /^(?:-[a-zA-Z]*m|--message|--trailer|--author|--date)$/ : /^(?:-[tbnm]|--title|--body|--notes|--subject|--message|--description)$/;
  const joined = git ? /^(?:--message=|--trailer=|--author=|-m.)/ : /^--(?:title|body|notes|subject|message|description)=/;
  own.forEach((x, i) => {
    if (joined.test(x)) out.add(i);
    else if (takes.test(x) && i + 1 < own.length) out.add(i + 1);
  });
  return out;
}
/** Whether a command only looks at whether a file is there, and at its size and dates: it prints no line of it. */
const looksOnly = (w: readonly string[]): boolean => ["test", "[", "[[", "ls", "stat"].includes(programOf(w)) || (programOf(w) === "git" && gitSub(w) === "check-ignore");
/** A part of a word that the text does not tell: a variable that is not set in it, a substitution, `{}` of xargs. */
const UNKNOWN_PART = /\$\{[^}]*\}|\$\([^()]*\)|\$[A-Za-z_]\w*|\$[0-9@*#]|`[^`]*`|\{\}/g;
const unknownPart = (word: string): boolean => /\$[A-Za-z_0-9@*#{(]|`|\{\}/.test(word);
/** Programs whose own small language reads and writes files: `r FILE`, `w FILE`, `:r FILE`, `:e FILE`. */
const EDITORS = new Set(["sed", "gsed", "vim", "vi", "nvim", "view", "ex", "ed", "red"]);
const VIMS = new Set(["vim", "vi", "nvim", "view", "ex"]);
/** Names a pattern that starts with a dot is asked about when its folder cannot be looked at. */
const HIDDEN_SECRETS = [".env", ".env.local", ".npmrc", ".netrc", ".pgpass", ".pypirc", ".ssh", ".aws", ".gnupg"];

/** The code a command is given on its line (`node -e`, `python3 -c`, `deno eval`). */
const codeOf = (w: readonly string[]): string[] => [
  ...w.flatMap((x, i) => (/^-[a-zA-Z]*[ceEpr]$|^--(?:eval|print|run)$/.test(x) && i + 1 < w.length ? [w[i + 1]] : /^--(?:eval|print)=/.test(x) ? [x.slice(x.indexOf("=") + 1)] : [])),
  ...(w[1] === "eval" ? w.slice(2).filter((x) => !x.startsWith("-")) : []),
];
/** Whether the words after a program that has loaded .env print a variable: `env`, `printenv X`, `sh -c 'echo $X'`. */
const printsEnv = (words: readonly string[]): boolean => words.some((x) => /^(?:.*\/)?(?:env|printenv)$/.test(x) || (/\s/.test(x) && /(?:^|[;&|\s])(?:env|printenv)(?:$|[;&|\s])|\$\{?[A-Za-z_]/.test(x)));
/** Tools whose one job is to load .env for the command after them. */
const ENV_LOADERS = new Set(["dotenv", "dotenvx", "dotenv-cli", "env-cmd", "foreman", "honcho"]);
/** Whether a command loads `.env` by itself and can print what is in it: the name of the program, or null. `beside`:
 *  the texts it is given and the values set in front of it. */
function loadsEnv(w: readonly string[], beside: readonly string[]): string | null {
  const name = programOf(w), rest = w.slice(1);
  if (["npx", "bunx", "pnpx"].includes(name)) {
    const at = rest.findIndex((x) => !x.startsWith("-"));
    if (at >= 0 && !(name === "bunx" && printsEnv(rest))) return loadsEnv(rest.slice(at), beside);
  }
  if (["docker", "podman", "docker-compose"].includes(name)) {
    const compose = name === "docker-compose" ? rest : rest.slice(rest.indexOf("compose") + 1 || rest.length);
    if (compose.some((x) => x === "config" || x === "convert") && !compose.some((x) => /^(?:-q|--quiet|--no-interpolate|--services|--images|--volumes|--profiles|--networks|--models|--hash(?:=.*)?)$/.test(x))) return "docker compose config";
    const start = compose.findIndex((x) => x === "exec" || x === "run");
    return start >= 0 && printsEnv(compose.slice(start + 1)) ? "docker compose" : null;
  }
  const module = /^python[\d.]*$/.test(name) && w[1] === "-m" && ENV_LOADERS.has(w[2]) ? w.slice(2) : null;
  if (ENV_LOADERS.has(name) || module) {
    const words = module ? module.slice(1) : rest;
    const first = words.find((x, i) => !x.startsWith("-") && !/^(?:-q|--quote|-f|--file|-e|--export)$/.test(words[i - 1] ?? ""));
    return ["list", "get", "decrypt"].includes(first ?? "") || printsEnv(words) || codeOf(words).some((x) => /\benv\b|environ/i.test(x)) ? (module ? w[2] : name) : null;
  }
  if (name === "bun" && printsEnv(rest)) return "bun";
  if (!RUNNERS.has(name) && !["uv", "bunx", "poetry", "pipenv"].includes(name)) return name === "bunx" ? "bun" : null;
  const code = [...codeOf(w), ...beside.filter((x) => !isAssignment(x))].join("\n");
  if (name === "bun" && /\bprocess\s*(?:\?\.|\.|\[\s*["'`])\s*env\b|\bBun\.env\b|\bimport\.meta\.env\b/.test(code)) return "bun";
  const loads = /dotenv|loadEnvFile/i.test([...w, ...beside].join("\n")) || (name === "deno" && rest.some((x) => /^--env(?:-file)?$/.test(x)));
  return loads && /\benv\b|environ|getenv|dotenv_values|get_key|\bparsed\b|config\s*\(/i.test(code.replace(/dotenv\/config/g, "")) ? "this code" : null;
}

/** May this shell command run at the everyday level? null: yes. The map must read and `everydayHolds` must be true;
 *  the caller (src/map-calls.ts) sees to both. */
export function everydayStop(asked: string, given: EverydayContext): MapStop | null {
  const deep = () => notKnown("this command is nested too deep to read. Write it plainly.");
  if ((asked.match(/\$\(\(/g)?.length ?? 0) > 200) return deep();
  const command = placesWritten(asked, given);
  const c: EverydayContext = { ...given, dots: /dotglob|glob_?dots|globignore/i.test(command) };
  // The line read the way it would run: wrappers taken off, `bash -c`, `xargs`, variables set in the line, code handed
  // to `node -e`. And every text of it as written: the line, each substitution, each text handed to a shell.
  const opened: string[] = [], nested = new Set<string>();
  let stopped = false, commands: string[][] = [];
  const texts: { list: ShellPart[]; depth: number }[] = [];
  const read = (text: string) => shellWords(text, { opened: (f) => void opened.push(f), stopped: () => void (stopped = true), nested: (t) => void nested.add(t), unknown: true });
  try {
    commands = read(command);
    // A command given to an editor on its line (`vim '+grep! -r KEY .'`, `-c '!cat x'`) is read as a command too.
    for (const w of [...commands]) {
      if (!VIMS.has(programOf(w))) continue;
      for (const [i, x] of w.entries()) {
        const text = x.startsWith("+") ? x.slice(1) : ["-c", "--cmd"].includes(w[i - 1]) ? x : null;
        const run = text?.replace(/^[:%\s]+/, "").match(/^(?:(?:r|w)\s*)?!(.+)$|^(l?(?:grep|make))(?:add)?!?\s(.*)$/s);
        if (run) for (const t of [run[1] ?? `${run[2].replace(/^l/, "")} ${run[3]}`]) (nested.add(t), commands.push(...read(t)));
      }
    }
    texts.push({ list: shellParts(command).commands, depth: 0 });
    for (const t of nested) texts.push({ list: shellParts(t).commands, depth: 1 });
    // A shell that is given what a substitution prints (`bash -c "$(cat <<'EOF' ...)"`, `eval "$(echo ...)"`): the text
    // a `cat` or an `echo` holds there is read as commands.
    if (texts.some((t) => t.list.some((p) => SHELL_NAMES.has(programOf(ownWords(p))) && p.words.some((x) => /\$\(|`/.test(x))))) {
      for (const p of texts.slice(1).flatMap((t) => t.list)) {
        const own = ownWords(p), name = programOf(own);
        for (const t of name === "cat" ? p.given : name === "echo" || name === "printf" ? [own.slice(1).join(" ")] : []) {
          if (nested.has(t)) continue;
          nested.add(t);
          commands.push(...read(t));
          texts.push({ list: shellParts(t).commands, depth: 1 });
        }
      }
    }
  } catch {
    stopped = true;
  }
  if (stopped) return notKnown("this command could not be read to its end, so the files it names cannot be known. Write it plainly, or run it in two steps.");
  const written = texts.flatMap((t) => t.list), inOrder = commands;
  commands = [...new Map(commands.map((w) => [w.join("\0"), w])).values()]; // each command once, however often the line says it
  if (written.some((p) => p.words.some((x, i) => p.glob[i] && /\([^()\sD]*D[^()\s]*\)/.test(x)))) c.dots = true; // `cat *(D)` in zsh

  for (const w of commands) if (w[0] === "setopt" || w[0] === "zmodload" || (w[0] === "set" && w[1] === "-o" && /glob/i.test(w[2] ?? ""))) return notKnown(`"${w[0]}" changes how the shell reads the names after it, so the files this command reaches cannot be known. Write the names plainly.`);
  if (commands.some((w) => programOf(w) === "git") && written.some((p) => p.words.some((x) => /^GIT_(?:DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG\w*|EXTERNAL_DIFF)=/.test(x)))) return notKnown("this line sets where git finds its repository or its settings (GIT_DIR and the like), so what it would print cannot be placed. Run git in the project's own folder.");

  // Our own commands that take the hook out: a person runs those.
  for (const w of commands) {
    const at = w.findIndex((x) => /(?:^|\/)(?:gatecheck\.mjs|setup\.ts|project-settings\.ts)$/.test(x));
    if (at >= 0 && w.slice(at + 1).some((x) => x === "undo" || x === "--undo" || x === "--remove")) return keptStop();
  }

  // The folders a path of the line could be taken from: the shell's own, and each `cd` written out. When the line
  // starts with a `cd` that must have worked for the rest to run (`cd web && ...`), only that folder.
  let bases = [c.cwd], placed = true, first = /^\s*cd\s/.test(command);
  for (const w of inOrder) {
    if (w[0] !== "cd" && w[0] !== "pushd") continue;
    const leads = first && w === inOrder[0];
    first = false;
    const args = w.slice(1).filter((x) => !["-L", "-P", "-e", "-@", "--"].includes(x));
    const to = args[0];
    if (args.length === 1 && GLOB.test(to) && !unknownPart(to)) {
      const all = expand(to, bases, c.home, { n: 0 }, c.dots === true)?.filter(isDir);
      if (all && all.length <= 64) {
        bases = [...new Set([...bases, ...all])];
        continue;
      }
    }
    if (args.length > 1 || to === "-" || to?.startsWith("-") || (to !== undefined && (/[$`*?[{]/.test(to) || (to.startsWith("~") && to !== "~" && !to.startsWith("~/"))))) {
      placed = false;
      continue;
    }
    const next = to === undefined || to === "~" || to.startsWith("~/") ? [join(c.home, (to ?? "~").slice(1))] : isAbsolute(to) ? [to] : bases.map((b) => join(b, to));
    bases = leads && ["&&", ";", ""].includes(texts[0].list[0].sep) && next.every(canEnter) ? next : [...new Set([...bases, ...next])];
    if (bases.length > 128) return notKnown("this command changes folder too many times to follow. Write it plainly.");
  }
  // The folder a program is told to start in (`env -C certs`, `make -C web`, `npm --prefix web`) is one more.
  for (const w of commands) {
    if (programOf(w) === "git") continue; // read by its own rule
    for (const [i, x] of w.entries()) {
      const m = /^(?:-C|-D|--chdir|--cwd|--directory|--prefix)(?:=(.*))?$/s.exec(x), to = m ? (m[1] ?? w[i + 1]) : undefined;
      if (to) bases = [...new Set([...bases, ...bases.map((b) => (isAbsolute(to) ? to : join(b, to))).filter(isDir)])].slice(0, 64);
    }
  }
  // A folder reached through a link has two places: the shell goes back by its name, a program by where it leads.
  bases = [...new Set(bases.flatMap((b) => [b, realOf(b) ?? b]))];
  const budget: Budget = { n: 0 };

  // Where the names a command prints go on to. A command of the line as it runs is found among the written ones by
  // its last words; one that is not there (a variable filled in) goes on to every command that can open a name.
  const defines = written.some((p) => p.words[0] === "function" || (p.sep === "(" && p.words.length === 1));
  const filled = (x: string) => /[$`]|^[<>]\(/.test(x);
  const around: ShellPart[] = [];
  for (const { list } of texts)
    list.forEach((p, i) => {
      const own = ownWords(p), text = textAt(own, false), from = p.words.length - own.length;
      const holds = own.some((x, k) => filled(x) && !text.has(k)) || p.words.slice(0, from).some(filled) || p.given.some(filled) || p.in.some(filled);
      if (holds && own.length && (opensWords(own) || (p.given.some(filled) && opensNames(own)))) around.push(p);
      if (holds || SHELL_NAMES.has(programOf(own))) around.push(...takers(list, i, []));
    });
  const outer = [...new Set(around)];
  const goes = new Map<ShellPart, ShellPart[]>();
  for (const { list, depth } of texts) list.forEach((p, i) => void goes.set(p, takers(list, i, depth > 0 ? outer : defines ? written.filter(opens) : [], written)));
  const byWords = new Map<string, ShellPart[]>();
  for (const p of written) for (let k = 0; k < Math.min(p.words.length, 16); k++) {
    const key = p.words.slice(k).join("\0"), list = byWords.get(key);
    if (list) list.push(p);
    else byWords.set(key, [p]);
  }
  /** Where a command of the line as it runs stands among the written ones: by its last words. */
  const placesOf = (w: readonly string[]): ShellPart[] => byWords.get(w.join("\0")) ?? [];
  const running = new Map<string, string[][]>();
  for (const w of commands) if (!WRAPPERS.has(programOf(w))) for (const p of placesOf(w)) {
    const key = p.words.join("\0"), list = running.get(key);
    if (!list) running.set(key, [w]);
    else if (!list.includes(w)) list.push(w);
  }
  const flows = (w: readonly string[]): ShellPart[] => {
    const at = placesOf(w);
    return at.length ? [...new Set(at.flatMap((p) => goes.get(p)!))] : written.filter(opens);
  };
  /** The commands of the line that one written command starts (`xargs sed -i` starts `sed -i`). */
  const runs = (p: ShellPart) => running.get(p.words.join("\0")) ?? [];
  const reading = (p: ShellPart) => ((list) => (list.length ? list.every(onlyReads) : onlyReads(ownWords(p))))(runs(p));
  const allRead = commands.every((w) => WRAPPERS.has(programOf(w)) || onlyReads(w));

  // 1 and 2: the names. Every word, every piece of it, but the pattern of a plain search and a text that is no name.
  const looks: Look[] = [], seen = new Set<string>();
  /** The text a command prints is only shown, kept in a file or read again, and never taken for names or commands. */
  const plain = (p: ShellPart) => !p.out.includes("!") && goes.get(p)!.every((t) => reading(t) && !opensNames(ownWords(t)) && programOf(ownWords(t)) !== "xargs" && ![...t.words, ...t.given].some(filled) && !SHELL_NAMES.has(programOf(ownWords(t))));
  /** A text that a shell is handed is read as commands of its own; one word could be a name all the same, and what
   *  another program is given with `-c` may be read as something else, so its words are looked at too. */
  const handed = (word: string, w: readonly string[]) => nested.has(word) && /[\s;|&<>()]/.test(word) && w.some((x) => SHELL_NAMES.has(programOf([x])) || STARTS_A_SHELL.has(programOf([x])));
  for (const p of written) {
    // zsh writes `>! FILE` to force a write: to this reader the file is one more word.
    const forced = p.out.includes("!");
    const own = ownWords(p), from = p.words.length - own.length, name = programOf(own), only = (reading(p) || (["cp", "rsync", "scp"].includes(name) && leaves(own, bases, c))) && !forced;
    const loop = p.words.findIndex((x) => x === "for" || x === "select"), text = textAt(own, plain(p)), pattern = patternsAt(own);
    // The script a program like node is given is read, and not changed. With code on the line there is none.
    const script = RUNNERS.has(name) && !own.some((x) => /^-[a-zA-Z]*[ceEp]$|^--(?:eval|print)/.test(x)) ? own.findIndex((x, i) => i > 0 && !x.startsWith("-") && !/^(?:-r|--require|--import)$/.test(own[i - 1])) : -1;
    // Whether a file is there: the names of `ls -l .env` count only when they go on to a command that can open them.
    const looked = looksOnly(own) && goes.get(p)!.length === 0;
    p.words.forEach((word, i) => {
      seen.add(word);
      const k = i - from;
      if (looked && k > 0) return;
      if (handed(word, p.words) || (k >= 0 && (pattern.has(k) || text.has(k)))) return;
      looks.push({ word, shell: p.glob[i] || VIMS.has(name), reads: k < 0 || loop >= 0 ? allRead : only || k === 0 || k === script });
    });
    for (const word of p.out) (seen.add(word), looks.push({ word, shell: true, reads: false }));
    for (const word of p.in) (seen.add(word), looks.push({ word, shell: true, reads: true }));
    for (const body of p.arrays) for (const part of shellParts(body).commands) part.words.forEach((word, i) => looks.push({ word, shell: part.glob[i], reads: allRead }));
    // A here-document that only becomes a file or goes to the screen is text; a shell's own is read as commands.
    if (SHELL_NAMES.has(name) || (plain(p) && (name === "cat" || name === "tee"))) continue;
    if ((name === "git" && ["commit", "tag", "notes", "merge"].includes(gitSub(own))) || ["gh", "glab"].includes(name)) continue; // a message
    for (const word of p.given) if (!handed(word, p.words)) looks.push({ word, shell: false, reads: only });
  }
  // The same words as they are when the line runs: a variable filled in, a name `xargs` is given.
  for (const w of commands) {
    const text = textAt(w, placesOf(w).every(plain)), pattern = patternsAt(w), only = onlyReads(w) || WRAPPERS.has(programOf(w)) || (["cp", "rsync", "scp"].includes(programOf(w)) && leaves(w, bases, c));
    w.forEach((word, i) => {
      if (!seen.has(word) && !handed(word, w) && !pattern.has(i) && !text.has(i)) looks.push({ word, shell: !/\s/.test(word), reads: only });
    });
    const editor = programOf(w), sed = editor === "sed" || editor === "gsed";
    // `r FILE` and `w FILE` of a script; in sed what `s/a/b/` and `y/a/b/` change is a text, and only its flags are read.
    if (EDITORS.has(editor)) for (const x of w.slice(1)) {
      const script = sed ? x.replace(/([sy])([^\w\s\\])((?:\\.|(?!\2)[^\\])*)\2((?:\\.|(?!\2)[^\\])*)\2/gs, " ") : x;
      for (const m of script.matchAll(sed ? /(?:^|[\d$,/;{}!\s])[rRwW]\s*([^\s;}]+)/g : /(?:^|[\d$,/;{}!+:\s])[rRwWe]!?\s*([^\s;}]+)/g)) looks.push({ word: m[1], shell: false, reads: false });
    }
  }
  for (const word of opened) if (!seen.has(word)) looks.push({ word, shell: true, reads: false });
  // A word with a part that is not known from the text (`"$1"/*` in a function, `$d/*` after `read d`, `{}` of xargs,
  // `$(dirname "$f")`) is also read with each folder of the project that the line names in its place.
  const folders = new Set<string>();
  if (commands.some((w) => w.some(unknownPart)) || looks.some((x) => x.shell && unknownPart(x.word))) {
    for (const { word } of looks) for (const piece of pieces(word)) {
      if (folders.size >= 24 || piece.length > 512 || /[\n$`]/.test(piece)) continue;
      const plainOne = GLOB.test(piece) ? dirname(piece.slice(0, piece.search(/[*?[]/)) + "x") : piece;
      for (const at of [plainOne, dirname(plainOne)]) if (!["", ".", "..", "/"].includes(at) && bases.some((b) => isDir(resolve(b, at)) && within(c.realTop, realOf(resolve(b, at)) ?? "") !== null)) folders.add(at.replace(/\/+$/, ""));
    }
  }
  /** The ways to read such a word; the word itself when it is known. */
  const filledIn = (word: string): string[] => {
    if (!unknownPart(word)) return [word];
    const put = (by: string) => word.replace(UNKNOWN_PART, () => by), rest = word.replace(UNKNOWN_PART, "\0").split("\0").at(-1)!;
    return [...folders].flatMap((f) => [put(f), put(`${f}/`)]).concat(/^\/[\w.-]+/.test(rest) ? [put(".")] : []);
  };
  for (const w of commands) if (w.some(unknownPart)) for (const x of w) if (unknownPart(x) && GLOB.test(x)) for (const word of filledIn(x)) looks.push({ word, shell: true, reads: onlyReads(w) });
  for (const look of [...looks]) if (look.shell && GLOB.test(look.word) && unknownPart(look.word)) for (const word of filledIn(look.word)) looks.push({ ...look, word });
  const byName = namesStop(looks, c, bases, placed, budget);
  if (byName) return byName;
  for (const w of commands) {
    if (!["cp", "mv", "rsync", "install"].includes(programOf(w)) || leaves(w, bases, c)) continue;
    for (const x of sources(w)) {
      const from = GLOB.test(x) ? (expand(x, bases, c.home, budget, c.dots === true) ?? []) : /\/\.?$/.test(x) ? (isAbsolute(x) ? [x] : bases.map((b) => join(b, x))).flatMap((d) => namesIn(d).map((n) => join(d, n))) : [];
      if (from.some((at) => keptName(basename(at)))) return keptStop();
    }
  }

  // A program that loads .env by itself, where one stands.
  if (secretNameOf(c.map, ".env") !== null && [...bases, c.top].some((d) => namesIn(d).includes(".env"))) {
    for (const w of commands) {
      const what = loadsEnv(w, placesOf(w).flatMap((p) => [...p.given, ...p.words.filter(isAssignment)]));
      if (what) return loadsStop(what);
    }
  }

  // `npm pack` and `npm publish` take the files git does not ignore, unless package.json lists its own.
  for (const w of commands) {
    if (!["npm", "pnpm", "yarn", "bun"].includes(programOf(w)) || !["pack", "publish"].includes(plainWords(w)[0])) continue;
    for (const b of bases) {
      let lists = false;
      try {
        lists = Array.isArray((JSON.parse(readFileSync(join(b, "package.json"), "utf8")) as { files?: unknown }).files);
      } catch {
        lists = false;
      }
      const top = repositoryTop(b), secret = lists || top === null ? null : (trackedPaths(top) ?? []).filter((p) => within(resolve(b), join(top, p)) !== null).map((p) => secretOf(c.map, relative(c.realTop, realOf(dirname(join(top, p))) ?? dirname(join(top, p))) + "/" + basename(p))).find((x) => x !== null);
      if (secret) return folderStop(secret);
    }
  }

  // 3: whole folders. A listing counts only when its names go on to a program that can open them; when that program
  // can also change files, the hook's own must not be among the names.
  // The files the line gives to git before it prints (`git add`): each path as given; the whole folder for `-A`.
  let added: string[] | null = null;
  for (const w of commands) {
    if (programOf(w) !== "git") continue;
    const at = w.findIndex((x, i) => i > 0 && (x === "add" || x === "stage"));
    if (at < 0) continue;
    const paths = plainWords(w.slice(at));
    added = [...(added ?? []), ...(paths.length && !paths.some((x) => /[*?[:]/.test(x)) ? bases.flatMap((b) => paths.map((x) => resolve(isAbsolute(x) ? x : join(b, x)))) : [repositoryTop(c.cwd) ?? c.top, c.top])];
  }
  const index = commands.some((w) => programOf(w) === "git" && (!onlyReads(w) || w.some((x) => ["add", "commit", "stage"].includes(x))));
  /** The words with the braces the shell expands written out (`--include=*.{js,ts}`). In a command that is not among
   *  the written ones it is not known whether they stood in quotes: read so that it takes more and leaves out less. */
  const spread = (w: string[]): string[] => {
    if (!w.some((x) => x.includes("{"))) return w;
    const p = placesOf(w)[0];
    return w.flatMap((x, i) => {
      if (!x.includes("{") || !(p ? p.glob[p.words.length - w.length + i] : !/^(?:--exclude|!)/.test(x))) return [x];
      const list = braceList(x, 0);
      return list.length > 64 && /^(?:--exclude|!)/.test(x) ? [x] : braces(x);
    });
  };
  /** Whether one of these goes through a folder whose name it is given. */
  const whole = (to: readonly ShellPart[]): boolean => to.some((p) => runs(p).some((x) => jobsOf(x, bases, c).length > 0));
  /** Whether a command has something on its input: a pipe, a file, a here-document, or the names xargs gives it. */
  const fed = (w: readonly string[]): boolean => {
    const at = placesOf(w);
    return at.length > 0 && at.every((p) => p.in.length > 0 || p.given.length > 0 || programOf(ownWords(p)) === "xargs" || texts.some(({ list }) => ((i) => i > 0 && list[i - 1].sep.endsWith("|") && list[i - 1].sep !== "||")(list.indexOf(p))));
  };
  for (const w of commands) {
    const name = programOf(w);
    if (WRAPPERS.has(name)) continue; // the wrapped command is given on its own
    // rg with no folder on its line reads its input when it has one.
    if (name === "rg" && fed(w) && ((r) => r.starts.length <= (r.given || r.flags.has("files") ? 0 : 1))(rgLine(w))) continue;
    if (name === "git") {
      if (!placed) return unplaced();
      const to = flows(w), stop = gitCommandStop(c, w, bases, budget, { goesOn: to.length > 0, changes: to.some((p) => !reading(p)), whole: whole(to), added, index });
      if (stop) return stop;
      continue;
    }
    for (const job of jobsOf(spread(w), bases, c)) {
      const to = job.lister ? flows(w) : [];
      job.starts = job.starts.flatMap((x) => (unknownPart(x) ? [x, ...filledIn(x)] : [x]));
      if (job.lister && to.length === 0) continue;
      if (!placed && job.starts.some((x) => !x.startsWith("/") && !x.startsWith("~"))) return unplaced();
      const s: Scan = job.lister ? { ...job.scan, links: true, follow: job.scan.follow || whole(to), kept: to.some((p) => !reading(p)), holds: job.holds, flat: job.scan.flat && !whole(to) } : job.scan;
      const r = reads(c, job.starts, bases, s, budget, (f) => ("secret" in f ? (job.lister ? listStop(f.secret) : folderStop(f.secret)) : job.lister ? keptListStop() : keptStop()));
      if (r) return r;
    }
  }
  return null;
}
