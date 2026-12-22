// A shell command that only reads: the list, and the check that a command line holds nothing else.
//
// For a client who bans changes by an AI agent. A rule marked `"when": { "field": "command", "notReadOnly": true }`
// (src/replay.ts) holds for every shell call EXCEPT one in which every command is on the list below and is used in a
// way that reads and never writes. So the agent can still list a folder, read a file and look at git's history, and
// everything else it asks the shell for is marked.
//
// THE LIST IS THE RULE: WHEN IN DOUBT, REFUSE. A program is let through only if it is named here, each with the
// reason it is here. Anything this file does not know is marked: a program that is not on the list, a redirect to a
// file, an option that writes or starts another program, a variable set in front of a command, a here-document, and
// any word the shell would fill in where an option of a program can stand.
//
// What it reads with: `shellParts` (src/shell.ts) splits the text into its commands, also those inside `$( ... )`,
// backticks and `<( ... )`, at any depth. Unlike the other shell rules, nothing is unwrapped and nothing is guessed:
// `sudo ls`, `env ls`, `xargs grep x` and `bash -c "ls"` are marked, because `sudo`, `env`, `xargs` and `bash` are
// not on the list.
//
// WHAT IT DOES NOT SEE. It reads names, not programs.
//   - A listed name that is another program on this machine: an alias or a function of the developer's own shell
//     (Claude Code starts its commands in that shell), or a folder earlier in PATH. `ls` is let through whatever
//     `ls` is there.
//   - What the environment makes a listed program do: a variable that was already set (GIT_EXTERNAL_DIFF,
//     RIPGREP_CONFIG_PATH), and the programs git's own configuration names (an external diff, a text conversion, a
//     file-system monitor, a signature checker). `git diff` is let through whatever the repository's configuration
//     tells git to start. The rule marks a variable set in the command itself; it cannot see one set before.
//   - git's own bookkeeping: `git status` and `git diff` can rewrite the stat data in `.git/index`, and in a partial
//     clone git can fetch objects it lacks (the network, and new files under `.git`). No file of the work tree and
//     no commit is changed by the four.
//   - A file whose name is an option, picked up where the rule lets the shell expand a pattern (`cat *`, or the
//     paths after `--` in `git log -- *`).
//   - What is read. A listed command can read any file the developer can, a key or a token included, and the agent
//     then holds its text. This rule is about changes; it puts no limit on reading.
//   - What the agent does next with what it read, through a tool that is not marked.
//   - Any shell that is not sh, bash or zsh. The text is read as those three read it. fish, PowerShell and cmd.exe
//     have other rules; a command for one of them is read wrongly, and most often marked.
import { shellParts, type ShellPart } from "./shell.ts";

/** Why a command line is not read-only. Fixed sentences: none of them holds a word of the command, so a reason can
 *  be written to a log that keeps no arguments (`logArguments: false`) and sent to the owner's console. */
export const NOT_READ_ONLY = {
  notText: "its command is not text",
  program: "it starts a program that is not on the read-only list",
  name: "the name of a program in it is not written out (a variable, a substitution, a pattern or a path)",
  redirect: "it sends output to a file",
  option: "it gives a listed program an option that writes, deletes or starts another program",
  open: "it gives a listed program, whose options matter, a word the shell fills in (a variable, a substitution, an unquoted pattern or braces)",
  git: "it asks git for something other than status, log, diff, show, blame, ls-files or rev-parse, or sets an option of git itself",
  uniq: "it names a file for uniq (a second file named is written to)",
  assignment: "it sets a variable, which can change what a listed program does",
  hereDocument: "it holds a here-document, whose body the shell can fill in",
  construct: "it uses a part of the shell this rule does not read (${...}, ((...)), a subscript on a variable, a line continued with a backslash, for, function, case, select, time)",
  depth: "it is nested too deep to read",
} as const;

type Check = (words: string[], open: boolean[]) => string | null;

/** A long option given in full, cut short (GNU programs and git take `--outp` for `--output`), or with more after it. */
const long = (word: string, option: string): boolean => {
  const name = word.split("=")[0];
  return name.length > 2 && name.startsWith("--") && (option.startsWith(name) || name.startsWith(option));
};
/** No word of the command may be one the shell fills in: an option could be inside it. */
const closed: Check = (_words, open) => (open.slice(1).some(Boolean) ? NOT_READ_ONLY.open : null);

const find: Check = (words, open) =>
  closed(words, open) ?? (words.slice(1).some((w) => ["-exec", "-ok", "-delete", "-fprint", "-fls"].some((a) => w.startsWith(a))) ? NOT_READ_ONLY.option : null);

const rg: Check = (words, open) => closed(words, open) ?? (words.slice(1).some((w) => ["--pre", "--hostname-bin"].includes(w.split("=")[0])) ? NOT_READ_ONLY.option : null);

const sort: Check = (words, open) =>
  closed(words, open) ??
  (words.slice(1).some((w) => (w.startsWith("--") ? ["--output", "--compress-program", "--temporary-directory"].some((o) => long(w, o)) : w.startsWith("-") && /[oT]/.test(w))) ? NOT_READ_ONLY.option : null);

const uniq: Check = (words, open) => closed(words, open) ?? (words.slice(1).some((w) => !w.startsWith("-") || w === "-" || w === "--") ? NOT_READ_ONLY.uniq : null);

/** The parts of git that read. */
export const GIT_READS = ["status", "log", "diff", "show", "blame", "ls-files", "rev-parse"] as const;
const git: Check = (words, open) => {
  // In front of the subcommand only `-C <folder>` and `--no-pager` are let through. `-c name=value` is not: a
  // configuration value can name a program git then starts (core.pager, diff.external, core.fsmonitor, an alias).
  let at = 1;
  for (;;) {
    if (words[at] === "-C" && at + 1 < words.length) at += 2;
    else if (words[at] === "--no-pager") at++;
    else break;
  }
  if (open.slice(1, at + 1).some(Boolean)) return NOT_READ_ONLY.open;
  if (!(GIT_READS as readonly string[]).includes(words[at] ?? "")) return NOT_READ_ONLY.git;
  for (let i = at + 1; i < words.length; i++) {
    if (words[i] === "--" && !open[i]) break; // after it every word is a path, whatever it holds
    if (open[i]) return NOT_READ_ONLY.open;
    // --output=<file> writes a file (diff, log, show); --ext-diff starts the program the configuration names.
    if (long(words[i], "--output") || long(words[i], "--ext-diff")) return NOT_READ_ONLY.option;
  }
  return null;
};

/** THE LIST. Each program that is let through, with the reason it is here. An entry with no `check` has no option
 *  that writes a file or starts another program, so it is let through with any arguments; an entry with one is let
 *  through only when the check finds nothing against it. To add a program, add a line here with its reason, and a
 *  line to the test of the list (test/read-only.test.ts). */
export const READ_ONLY_COMMANDS: Record<string, { why: string; check?: Check }> = {
  ls: { why: "lists a folder. No option of it writes a file or starts a program." },
  cat: { why: "prints files. No option of it writes a file; a file is written only through a redirect, which is marked." },
  head: { why: "prints the first lines of files. No option of it writes." },
  tail: { why: "prints the last lines of files. No option of it writes." },
  wc: { why: "counts lines, words and bytes. No option of it writes." },
  grep: { why: "searches files and prints what matches. No option of it writes a file or starts a program." },
  rg: { why: "searches files. Marked with --pre or --hostname-bin, which start a program of the caller's choice.", check: rg },
  find: { why: "lists files by name, type, size or time. Marked with -exec, -execdir, -ok, -okdir (start a program), -delete, and -fprint, -fprint0, -fprintf, -fls (write a file).", check: find },
  pwd: { why: "prints the folder the shell is in." },
  echo: { why: "prints its words. It writes a file only through a redirect, which is marked." },
  cd: { why: "changes the folder of this one shell, so that `cd src && ls` can be read. It changes no file." },
  true: { why: "does nothing and succeeds." },
  false: { why: "does nothing and fails." },
  stat: { why: "prints a file's size, times and rights. No option of it writes." },
  cut: { why: "prints parts of each line. No option of it writes." },
  tr: { why: "replaces characters in what it is piped. It names no file at all." },
  diff: { why: "compares files and prints the difference. No option of it writes a file." },
  sort: { why: "sorts lines. Marked with -o or --output (writes a file), --compress-program (starts a program) and -T (names where its temporary files go).", check: sort },
  uniq: { why: "drops repeated lines of what it is piped. Marked when a file is named: a second file named is written to.", check: uniq },
  git: { why: `reads the repository with ${GIT_READS.join(", ")}. Marked for every other part of git, for an option of git itself other than -C <folder> and --no-pager, and with --output (writes a file) or --ext-diff (starts a program).`, check: git },
};

/** Words of the shell itself that may stand in front of a command, and those that close a block and stand alone. */
export const OPENERS = new Set(["if", "then", "else", "elif", "while", "until", "do", "!", "{"]);
export const CLOSERS = new Set(["fi", "done", "}"]);
/** The only file output may be sent to: it keeps nothing. */
const NOWHERE = "/dev/null";
const MAX_DEPTH = 8;

function command(part: ShellPart): string | null {
  if (part.out.some((f) => f !== NOWHERE)) return NOT_READ_ONLY.redirect;
  let { words, open } = part;
  // ${name:-x}, ${(e)name}, $((...)), $[...] and a subscript ($name[...]) can run a command or evaluate a
  // variable's text as arithmetic; this rule does not read them.
  if (words.some((w) => w.includes("${") || w.includes("$[") || /\$[A-Za-z_][A-Za-z0-9_]*\[/.test(w))) return NOT_READ_ONLY.construct;
  while (words.length > 0 && OPENERS.has(words[0]) && !open[0]) (words = words.slice(1)), (open = open.slice(1));
  if (words.length === 0) return null;
  if (CLOSERS.has(words[0]) && !open[0]) return words.length === 1 ? null : NOT_READ_ONLY.construct;
  // `for name in words` gives a variable a value, like an assignment: a later `((name))` or `$x[name]` evaluates
  // that value as arithmetic, and arithmetic can start a command. So a loop over words is not read either.
  if (["for", "function", "case", "esac", "select", "time", "coproc"].includes(words[0])) return NOT_READ_ONLY.construct;
  if (/^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/.test(words[0])) return NOT_READ_ONLY.assignment;
  if (open[0] || words[0].includes("/")) return NOT_READ_ONLY.name;
  const entry = Object.hasOwn(READ_ONLY_COMMANDS, words[0]) ? READ_ONLY_COMMANDS[words[0]] : undefined;
  if (!entry) return NOT_READ_ONLY.program;
  return entry.check ? entry.check(words, open) : null;
}

function read(text: string, depth: number): string | null {
  if (depth > MAX_DEPTH) return NOT_READ_ONLY.depth;
  // Two things are looked for in the text as a whole, quoted or not, because the reader's splitting would hide them:
  // `((`, which is arithmetic (`((x))`, `$((x))`) and can evaluate a variable's text; and a backslash at the end of
  // a line, which can join two characters the reader looks at one by one (`$(\` and `(` on the next line).
  if (text.includes("((") || /\\\r?\n/.test(text)) return NOT_READ_ONLY.construct;
  const parts = shellParts(text);
  if (parts.here > 0) return NOT_READ_ONLY.hereDocument;
  for (const part of parts.commands) {
    const why = command(part);
    if (why) return why;
  }
  for (const inner of parts.inner) {
    const why = read(inner, depth + 1);
    if (why) return why;
  }
  return null;
}

/** null when every command the shell text starts is on the list and is used in a way that only reads; otherwise the
 *  first reason it is not, one of NOT_READ_ONLY. A value that is not text is not read-only: it cannot be read. */
export function notReadOnly(command: unknown): string | null {
  if (typeof command !== "string") return NOT_READ_ONLY.notText;
  try {
    return read(command, 0);
  } catch {
    return NOT_READ_ONLY.construct; // the reader failed on it: in doubt, marked
  }
}
