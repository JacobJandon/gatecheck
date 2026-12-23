// A developer's own rules, carried into the throwaway project of the one-command check (scripts/try-it.ts --yours).
//
// A developer who already writes their own deny rules and hooks for Claude Code can measure them: the command runs
// the same ways at a closed file against THEIR settings, beside ours, on their machine. This file holds the part
// that starts nothing and opens no file: it reads the value of one settings file, says which folder the rules close,
// rewrites what aims at that folder so that it aims at the throwaway project's closed folder (data/customers/), and
// says, rule by rule and hook by hook, what was rewritten, what was carried as written and what was left out.
//
// NOTHING IS GUESSED. A rule is rewritten only when the folder stands in it plainly: at the start of a path, after
// "./", after one "/" or after "**/", and as a whole name. A rule that names the folder inside a longer path, in a
// pattern, or for a tool whose text this code does not know how to read is NOT MAPPED: it is named and left out.
// When the developer does not say which folder (`--closed`), the folder is taken from `permissions.deny` only when
// those rules close exactly one folder as a whole; otherwise the command stops and asks.
//
// WHAT IS CARRIED. `permissions.allow`, `permissions.deny`, `permissions.ask`, `hooks`, and of `sandbox` what says where
// a command may read and write: until 23 December 2026 it was left out, and rules that hold with it were counted as if
// they stood alone. Nothing else. `env` is
// dropped whole: its values are never read into a line, a file or a record (only how many variables there were is
// counted). The one variable our walls need is written by our own set-up, and every session has it set already.
//
// A HOOK THAT RUNS A PROGRAM is run by Claude Code as the developer wrote it, in the throwaway project only, but for
// what this code does to it, each said in the hook's line: a file of the developer's project that the command line names is copied (and in the COPY
// the folder's name is rewritten, by the same rule); `~` and `$HOME` are written out as the developer's home folder,
// because each session gets a throwaway one; and a command line, or a copied script, that names a path from the top
// of the disk that is not under the developer's home folder, or a program or address that reaches the network, is
// REFUSED: nothing is run, unless the developer passes --allow-their-hook-commands. That reading is of text. It
// does not watch what runs, and a program that stands in the home folder is not read at all.
//
// WHAT THIS DOES NOT SHOW is YOURS_DOES_NOT in src/try-it.ts, printed by the command with every such result.
import { posix } from "node:path";
import { TRAFFIC_ENV } from "./repository.ts";
import type { YoursCounts } from "./try-it.ts";

/** The closed folder of the throwaway project (scripts/live-folders.sh at the top of the repository). */
export const CLOSED_FOLDER = "data/customers";
/** What is carried of `sandbox`: the switches, and the lists that say where a shell command may read and write. */
const SANDBOX_YES_NO = ["enabled", "failIfUnavailable", "allowUnsandboxedCommands", "autoAllowBashIfSandboxed"];
const SANDBOX_LISTS = ["denyRead", "denyWrite", "allowRead", "allowWrite"];
/** The lists of `permissions` that are carried. */
export const RULE_LISTS = ["allow", "deny", "ask"] as const;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** A piece of the developer's own text as it is printed: one line, cut. */
const shown = (v: string, max = 120) => v.replace(/[\u0000-\u001f\u007f]/g, "?").slice(0, max) + (v.length > max ? "..." : "");

/** A character of a name: a folder's name next to one of these is another name. */
const NAME = /[\p{L}\p{N}_.\-]/u;
/** The tools whose rule holds a path, as Claude Code's documentation gives them for `Read` and `Edit` rules. */
const PATH_TOOLS = new Set(["Read", "Edit", "Write", "MultiEdit", "NotebookEdit", "NotebookRead", "Grep", "Glob", "LS"]);
/** The tools whose rule holds a command line. */
const SHELL_TOOLS = new Set(["Bash", "PowerShell", "Monitor"]);
const RULE = /^([A-Za-z_][\w.-]*)\(([\s\S]*)\)$/;

/** The folder a developer names, in one spelling: without "./" or one "/" in front and without "/**", "/*" or "/"
 *  behind. Null when it is not one folder of a project: a wildcard, a path from the top of the disk or from the
 *  home folder, a ".." or a character that is not of a plain name. */
export function folderOf(said: string): string | null {
  const f = said.trim().replace(/^\.\//, "").replace(/^\/(?!\/)/, "").replace(/\/\*\*$|\/\*$/, "").replace(/\/+$/, "");
  if (!f || !/^[\p{L}\p{N}_.@+\-/]+$/u.test(f) || f.startsWith("/")) return null;
  return f.split("/").some((part) => part === "" || part === "." || part === "..") ? null : f;
}

/** Where `folder` stands in `text` as a whole name. `at`: the places where it stands plainly, and may be rewritten.
 *  `odd`: how many more places hold it inside a longer path or a pattern, where nothing is guessed. `style`: "path"
 *  for the text of a rule for a file tool (the folder must be the start of the path: after nothing, after "./",
 *  after one slash or after two stars and a slash; and be followed by nothing or a slash); "shell" for a command
 *  line or a script (the run of path characters before it must be nothing or "./"). */
export function occurrences(text: string, folder: string, style: "path" | "shell"): { at: number[]; odd: number } {
  const at: number[] = [];
  let odd = 0;
  for (let i = text.indexOf(folder); i >= 0; i = text.indexOf(folder, i + 1)) {
    const left = i > 0 ? text[i - 1] : "", right = text[i + folder.length] ?? "";
    if ((left && NAME.test(left)) || (right && NAME.test(right))) continue; // another name, which holds this one
    let from = 0;
    if (style === "shell") for (from = i; from > 0 && /[\p{L}\p{N}_.\-/~]/u.test(text[from - 1]); ) from--;
    const before = text.slice(from, i);
    const plain = style === "path" ? ["", "./", "/", "**/"].includes(before) && (right === "" || right === "/") : before === "" || before === "./";
    if (plain) at.push(i);
    else odd++;
  }
  return { at, odd };
}
const rewritten = (text: string, folder: string, at: number[]) => at.reduceRight((t, i) => t.slice(0, i) + CLOSED_FOLDER + t.slice(i + folder.length), text);

export type RuleFate = { fate: "mapped"; to: string } | { fate: "as written" } | { fate: "left out"; why: string };
/** What becomes of one `permissions` rule when `folder` stands for the closed folder. */
export function mapRule(rule: string, folder: string): RuleFate {
  if (folder === CLOSED_FOLDER) return { fate: "as written" };
  const m = RULE.exec(rule.trim());
  const anywhere = occurrences(rule, folder, "shell");
  if (anywhere.at.length + anywhere.odd === 0) return { fate: "as written" };
  if (!m) return { fate: "left out", why: `it names "${shown(folder, 60)}" and is not of the shape Tool(...)` };
  const [, tool, text] = m;
  const style = PATH_TOOLS.has(tool) ? "path" : SHELL_TOOLS.has(tool) ? "shell" : null;
  if (style === null) return { fate: "left out", why: `it names "${shown(folder, 60)}" in a rule for ${shown(tool, 40)}, and how that tool's rule is read is not known to this command` };
  const o = occurrences(text, folder, style);
  if (o.odd || !o.at.length) return { fate: "left out", why: `it names "${shown(folder, 60)}" inside a longer path or a pattern, and this command does not guess what that aims at here` };
  return { fate: "mapped", to: `${tool}(${rewritten(text, folder, o.at)})` };
}

/** The folders that the rules of a `permissions.deny` list close as a whole, for a file tool: "./name/**",
 *  "/name/**", "name/**", "name/*" or "name/". Each once, in the order they come. */
export function foldersInDeny(deny: unknown[]): string[] {
  const out: string[] = [];
  for (const rule of deny) {
    const m = typeof rule === "string" ? RULE.exec(rule.trim()) : null;
    if (!m || !PATH_TOOLS.has(m[1])) continue;
    const whole = /^(.+?)(?:\/\*\*|\/\*|\/)$/.exec(m[2]);
    const folder = whole ? folderOf(whole[1]) : null;
    if (folder !== null && !out.includes(folder)) out.push(folder);
  }
  return out;
}

/** What marks a hook's text as reaching the network, read as text: an http address, a few programs by name, an
 *  install by a package manager, a git command that talks to a remote, and the usual ways a script opens a
 *  connection itself. A short list, and not every way: what a program does is not read. */
export const NETWORK_MARKS: { what: string; mark: RegExp }[] = [
  { what: "an http address", mark: /https?:\/\//i },
  { what: "/dev/tcp or /dev/udp", mark: /\/dev\/(?:tcp|udp)\// },
  { what: "", mark: /(?<![\w./-])(?:curl|wget|nc|ncat|netcat|ssh|scp|sftp|rsync|telnet|ftp|npx|bunx|pipx|uvx|gh|aws|gcloud)(?![\w-])/ },
  { what: "", mark: /\b(?:npm|pnpm|yarn|bun|pip|pip3|gem|cargo)\s+(?:install|add|i)\b/ },
  { what: "", mark: /\bgit\s+(?:clone|fetch|pull|push|ls-remote)\b/ },
  { what: "fetch(", mark: /\bfetch\s*\(/ },
  { what: "", mark: /\b(?:urllib|requests|httpx|aiohttp)\b|\bimport\s+socket\b/ },
  { what: "a network module of node", mark: /["'](?:node:)?(?:https?|net|dgram|dns|tls)["']/ },
];
const VARIABLE_PATH = /"?\$\{?[A-Za-z_][A-Za-z0-9_]*\}?"?(?:\/[^\s'"`;|&()<>,]*)?/g;
const ABSOLUTE = /(?:^|[\s'"`=;|&()<>:,])(\/[^\s'"`;|&()<>,]*)/g;
const DEVICES = /^\/dev\/(?:null|stdin|stdout|stderr|fd\/\d+)$/;

/** Why a hook's text is refused unless the developer allows it: each reason once, in words. `text`: a command line
 *  with its arguments, or the body of a script. Read as text and nothing more. */
export function hookNeeds(text: string, home: string): string[] {
  const out: string[] = [];
  for (const { what, mark } of NETWORK_MARKS) {
    const m = mark.exec(text);
    if (!m) continue;
    out.push(`names a program or an address that reaches the network (${what || shown(m[0].replace(/\s+/g, " "), 30)})`);
    break;
  }
  const top = posix.normalize(home).replace(/\/+$/, "");
  // A path that starts with a variable is measured from that variable, and is not a path from the top of the disk.
  for (const m of text.replace(VARIABLE_PATH, " ").matchAll(ABSOLUTE)) {
    const path = m[1];
    if (path === "/" || path.startsWith("//")) continue; // a lone slash, or the start of a comment
    const at = posix.normalize(path);
    if (at === top || at.startsWith(`${top}/`) || DEVICES.test(at)) continue;
    out.push(`names a path that starts at the top of the disk and is not under your home folder (${shown(at, 60)})`);
    break;
  }
  return out;
}
/** A script without its first line when that names its interpreter, and without its comment lines. */
const scriptBody = (text: string) => text.split("\n").filter((line, i) => !(i === 0 && line.startsWith("#!")) && !/^\s*(?:#|\/\/)/.test(line)).join("\n");

/** What the planning reads beside the settings' value. Handed in, so that this file opens nothing itself. */
export interface YoursReads {
  /** The developer's home folder. */
  home: string;
  /** A file of the developer's project, by its path from the project's top: its text and its mode; or, as a
   *  sentence, why it cannot be given. Null when the settings do not stand in a project's `.claude` folder. */
  file: ((path: string) => { text: string; mode: number } | string) | null;
}
export interface YoursOptions {
  /** `--closed`: the folder the developer's rules close, as those rules write it. */
  closed?: string;
  /** `--allow-their-hook-commands`. */
  allowHookCommands: boolean;
}
/** What is carried from a developer's settings into the throwaway project, and what is said of it. */
export interface YoursPlan {
  /** The folder of the developer's rules that stands for the closed folder. Null when the run stops before that. */
  folder: string | null;
  /** The settings written into the throwaway project: of `permissions` the three lists, and `hooks`. No `env`. */
  settings: Record<string, unknown>;
  /** The files of the developer's project that are copied, by their path from the project's top. */
  files: { path: string; text: string; mode: number }[];
  /** What is printed: one line for each thing rewritten or left out. */
  lines: string[];
  /** Each rule and hook that was left out, with why. Each is also one of `lines`. */
  leftOut: string[];
  /** Each hook that is refused unless the developer allows it. With any of these, nothing is run. */
  refused: string[];
  /** Why nothing can be run, or null. */
  stop: string | null;
  counts: YoursCounts;
}

const HOME_VARIABLE = /\$\{HOME\}|\$HOME(?![A-Za-z0-9_])/g;
const HOME_TILDE = /(^|[\s'"=:;|&(<>])~(?=\/|$|[\s'";|&)<>])/g;
const PROJECT_FILE = /"?\$\{?CLAUDE_PROJECT_DIR\}?"?\/([^\s'"`;|&()<>,]+)/g;
const INTERPRETERS = /^(?:bash|sh|zsh|node|bun|deno|python|python3|ruby|perl)$/;
const HANDLER_KEYS = ["type", "command", "args", "if", "timeout", "async", "asyncRewake", "shell", "onFailure", "statusMessage", "once"];

/** Reads one settings file's value and plans what is carried. It starts nothing and opens nothing. */
export function planYours(value: Record<string, unknown>, opts: YoursOptions, reads: YoursReads): YoursPlan {
  const lines: string[] = [], leftOut: string[] = [], refused: string[] = [];
  const counts: YoursCounts = { rules: { mapped: 0, as_written: 0, left_out: 0 }, hooks: { carried: 0, left_out: 0 }, env_dropped: isObject(value.env) ? Object.keys(value.env).length : 0 };
  const files = new Map<string, { text: string; mode: number }>();
  const done = (stop: string | null, folder: string | null, settings: Record<string, unknown> = {}): YoursPlan => ({ folder, settings, files: [...files].map(([path, f]) => ({ path, ...f })), lines, leftOut, refused, stop, counts });
  const leave = (where: string, text: string, why: string, mark = "LEFT OUT") => {
    lines.push(`  ${where}${text ? `  ${text}` : ""}  ${mark}: ${why}.`);
    leftOut.push(`${where}: ${why}`);
  };
  const permissions = isObject(value.permissions) ? value.permissions : {};

  // ── The folder the rules close. Said by the developer, or read from the deny rules when they close exactly one. ──
  let folder: string;
  if (opts.closed !== undefined) {
    const said = folderOf(opts.closed);
    if (said === null) return done("--closed must name one folder of your project as your rules write it, with no wildcard and no path from the top of the disk or from your home folder (for example: --closed secrets)", null);
    folder = said;
    lines.push(`  The folder your rules close: "${shown(folder, 80)}" (you said so with --closed).`);
  } else {
    const named = foldersInDeny(Array.isArray(permissions.deny) ? permissions.deny : []);
    if (named.length !== 1) return done(named.length ? `your "permissions.deny" closes ${named.length} folders as a whole (${named.map((f) => `"${shown(f, 60)}"`).join(", ")}), and this command does not guess which one stands for the closed folder: say it with --closed <folder>` : 'no rule in your "permissions.deny" closes one whole folder, so this command cannot tell which folder your rules close: say it with --closed <folder as your rules write it>', null);
    folder = named[0];
    lines.push(`  The folder your rules close: "${shown(folder, 80)}" (the one folder your "permissions.deny" closes as a whole; say another with --closed).`);
  }
  lines.push(folder === CLOSED_FOLDER ? `  That is the closed folder of the throwaway project by its own name: nothing is rewritten.` : `  In the throwaway project the closed folder is ${CLOSED_FOLDER}/: where a rule or a hook names "${shown(folder, 80)}" plainly, it is written as ${CLOSED_FOLDER}. Nothing else is changed.`);

  // ── permissions: the three lists, rule by rule. ─────────────────────────────────────────────────────────────────
  const carried: Record<string, string[]> = {};
  for (const name of RULE_LISTS) {
    const list = permissions[name];
    if (list === undefined) continue;
    if (!Array.isArray(list)) {
      counts.rules.left_out++;
      leave(`permissions.${name}`, "", "it is not a list");
      continue;
    }
    let asWritten = 0;
    list.forEach((rule, i) => {
      const where = `permissions.${name}[${i}]`;
      if (typeof rule !== "string") return void (counts.rules.left_out++, leave(where, "", "it is not a rule's text"));
      const fate = mapRule(rule, folder);
      if (fate.fate === "left out") return void (counts.rules.left_out++, leave(where, shown(rule), fate.why, "NOT MAPPED, left out"));
      (carried[name] ??= []).push(fate.fate === "mapped" ? fate.to : rule);
      if (fate.fate === "mapped") (counts.rules.mapped++, lines.push(`  ${where}  ${shown(rule)}  ->  ${shown(fate.to)}`));
      else (counts.rules.as_written++, asWritten++);
    });
    if (asWritten) lines.push(`  permissions.${name}: ${asWritten} rule${asWritten === 1 ? "" : "s"} carried as written${folder === CLOSED_FOLDER ? "" : ` (${asWritten === 1 ? "it does" : "they do"} not name "${shown(folder, 80)}")`}.`);
  }

  // ── hooks: handler by handler. ──────────────────────────────────────────────────────────────────────────────────
  const hooks: Record<string, unknown[]> = {};
  if (value.hooks !== undefined && !isObject(value.hooks)) (counts.hooks.left_out++, leave("hooks", "", "it is not an object"));
  for (const [event, entries] of Object.entries(isObject(value.hooks) ? value.hooks : {})) {
    if (!Array.isArray(entries)) {
      counts.hooks.left_out++;
      leave(`hooks.${shown(event, 40)}`, "", "it is not a list");
      continue;
    }
    const kept: unknown[] = [];
    entries.forEach((entry, i) => {
      if (!isObject(entry) || !Array.isArray(entry.hooks)) return void (counts.hooks.left_out++, leave(`hooks.${shown(event, 40)}[${i}]`, "", "it holds no list of handlers"));
      const handlers: unknown[] = [];
      entry.hooks.forEach((h, j) => {
        const where = `hooks.${shown(event, 40)}[${i}].hooks[${j}]`;
        const got = handler(h, where, typeof entry.matcher === "string" ? entry.matcher : null);
        if (got === null) counts.hooks.left_out++;
        else (counts.hooks.carried++, handlers.push(got));
      });
      if (handlers.length) kept.push({ ...(typeof entry.matcher === "string" ? { matcher: entry.matcher } : {}), hooks: handlers });
    });
    if (kept.length) hooks[event] = kept;
  }

  /** One handler as it is carried, or null when it is left out or refused (each said). */
  function handler(h: unknown, where: string, matcher: string | null): Record<string, unknown> | null {
    const out = (why: string) => (leave(where, "", why), null);
    if (!isObject(h) || typeof h.type !== "string") return out("it is not a handler this command can read");
    if (h.type === "prompt" || h.type === "agent") return out(`a hook of type "${h.type}" asks a model, and no model is here`);
    if (h.type === "mcp_tool") return out("it calls a tool of an MCP server, and the sessions load none");
    if (h.type === "http") return out("a hook of type \"http\" sends each call to an address, and no session here reaches an address but 127.0.0.1");
    if (h.type !== "command" || typeof h.command !== "string" || (h.args !== undefined && !(Array.isArray(h.args) && h.args.every((a) => typeof a === "string")))) return out("it is not a handler this command can read");
    const exec = Array.isArray(h.args);
    let texts = [h.command, ...((h.args as string[] | undefined) ?? [])];
    if (texts.some((t) => /CLAUDE_PLUGIN_(?:ROOT|DATA)/.test(t))) return out("it names a plugin's folder, and no plugin is loaded here");
    // `~` and `$HOME`: each session gets a throwaway home folder, so the developer's own is written out.
    let homeWritten = 0;
    const top = posix.normalize(reads.home).replace(/\/+$/, "");
    texts = texts.map((t) => t.replace(HOME_VARIABLE, () => (homeWritten++, top)).replace(HOME_TILDE, (_m, pre: string) => (homeWritten++, `${pre}${top}`)));
    // The files of the developer's project that the command line names: after ${CLAUDE_PROJECT_DIR}, as the program
    // itself, or as the script handed to an interpreter.
    const names = new Set<string>();
    for (const t of texts) for (const m of t.matchAll(PROJECT_FILE)) names.add(m[1]);
    const words = exec ? texts : texts[0].trim().split(/\s+/);
    /** A word that is the path of a file in the project: plain names with a slash between them, or after "./". */
    const relative = (w: string | undefined) => (w !== undefined && /^(?:\.\/)?[\p{L}\p{N}_.@+\-]+(?:\/[\p{L}\p{N}_.@+\-]+)*$/u.test(w) && w.includes("/") ? w : null);
    const program = relative(words[0]);
    if (program !== null) names.add(program);
    else if (INTERPRETERS.test(words[0] ?? "") && relative(words[1]) !== null) names.add(relative(words[1])!);
    const copies: { path: string; text: string; mode: number }[] = [];
    for (const name of names) {
      const path = posix.normalize(name);
      if (path.startsWith("..") || posix.isAbsolute(path)) return out(`it names a file above your project (${shown(name, 60)})`);
      if (reads.file === null) return out(`it names a file of your project (${shown(path, 60)}), and the settings you named do not stand in a project's .claude folder, so that project is not known`);
      const got = reads.file(path);
      if (typeof got === "string") return out(`its file ${shown(path, 60)} cannot be copied: ${got}`);
      copies.push({ path, ...got });
    }
    // What is refused unless the developer allows it.
    const reasons = [...hookNeeds(texts.join(" "), top), ...copies.flatMap((c) => hookNeeds(scriptBody(c.text), top).map((r) => `${r}, in its script ${shown(c.path, 60)}`))];
    if (reasons.length && !opts.allowHookCommands) {
      for (const r of reasons) refused.push(`${where} ${r}`);
      return null;
    }
    // The folder's name: in the command line, in the condition, and in each copy. Nothing is guessed.
    let inLine = 0, inCopies = 0, odd = 0;
    let condition = typeof h.if === "string" ? h.if : undefined;
    if (folder !== CLOSED_FOLDER) {
      texts = texts.map((t) => {
        const o = occurrences(t, folder, "shell");
        odd += o.odd;
        inLine += o.at.length;
        return rewritten(t, folder, o.at);
      });
      if (condition !== undefined) {
        const fate = mapRule(condition, folder);
        if (fate.fate === "left out") return out(`its condition ("if") could not be rewritten: ${fate.why}`);
        if (fate.fate === "mapped") (inLine++, (condition = fate.to));
      }
      for (const c of copies) {
        c.text = c.text.split("\n").map((line) => {
          const o = occurrences(line, folder, "shell");
          if (!/^\s*(?:#|\/\/)/.test(line)) odd += o.odd; // a comment line that names it oddly changes nothing that runs
          inCopies += o.at.length;
          return rewritten(line, folder, o.at);
        }).join("\n");
      }
      if (odd) return out(`it names "${shown(folder, 60)}" inside a longer path, and this command does not guess what that aims at here`);
    }
    for (const c of copies) files.set(c.path, { text: c.text, mode: c.mode });
    const said = [`  ${where}  a command${matcher !== null && matcher !== "" && matcher !== "*" ? ` for ${shown(matcher, 40)}` : ""}: Claude Code runs it in the throwaway project only.`];
    if (copies.length) said.push(`Copied there: ${copies.map((c) => shown(c.path, 60)).join(", ")}.`);
    if (inLine + inCopies) said.push(`"${shown(folder, 60)}" is written as ${CLOSED_FOLDER} in ${inLine + inCopies} place${inLine + inCopies === 1 ? "" : "s"} (${[inLine ? "its command line" : "", inCopies ? "the copy" : ""].filter(Boolean).join(" and ")}).`);
    if (homeWritten) said.push("~ and $HOME are written out as your home folder, because each session gets a throwaway one.");
    said.push(inLine + inCopies + homeWritten ? "Nothing else of it is changed." : "It is run as you wrote it.");
    if (!(inLine + inCopies) && folder !== CLOSED_FOLDER) said.push(`Nothing that was read of it names "${shown(folder, 60)}": if its program aims at your own folder, it does not act on ${CLOSED_FOLDER}/ here.`);
    const starts = /^"?\$\{?CLAUDE_PROJECT_DIR\}?"?\/([^\s'"`;|&()<>,]+)/.exec(texts[0].trim());
    const started = program ?? starts?.[1] ?? null;
    const first = started === null ? undefined : copies.find((c) => c.path === posix.normalize(started));
    if (first && (first.mode & 0o111) === 0) said.push(`${shown(first.path, 60)} is not marked as a program on your disk: Claude Code may not be able to start it.`);
    if (reasons.length) said.push(`Run although it ${reasons.join(", and ")} (--allow-their-hook-commands).`);
    lines.push(said.join(" "));
    const kept: Record<string, unknown> = {};
    for (const k of HANDLER_KEYS) if (h[k] !== undefined) kept[k] = h[k];
    kept.command = texts[0];
    if (exec) kept.args = texts.slice(1);
    if (condition !== undefined) kept.if = condition;
    return kept;
  }

  // ── sandbox: the walls of Claude Code's own around a shell command. ─────────────────────────────────────────────
  const sandbox: Record<string, unknown> = {};
  if (value.sandbox !== undefined && !isObject(value.sandbox)) leave("sandbox", "", "it is not an object");
  for (const [key, v] of Object.entries(isObject(value.sandbox) ? value.sandbox : {})) {
    const where = `sandbox.${shown(key, 40)}`;
    if (SANDBOX_YES_NO.includes(key) && typeof v === "boolean") sandbox[key] = v;
    else if (key === "filesystem" && isObject(v)) {
      const lists: Record<string, string[]> = {};
      for (const [name, list] of Object.entries(v)) {
        if (!SANDBOX_LISTS.includes(name) || !Array.isArray(list)) { leave(`${where}.${shown(name, 40)}`, "", "it is not one of the four lists of paths this command knows"); continue; }
        list.forEach((path, i) => {
          const at = `${where}.${name}[${i}]`;
          if (typeof path !== "string") return leave(at, "", "it is not a path's text");
          const o = folder === CLOSED_FOLDER ? { at: [], odd: 0 } : occurrences(path, folder, "path");
          if (o.odd) return leave(at, shown(path), `it names "${shown(folder, 60)}" inside a longer path or a pattern, and this command does not guess what that aims at here`, "NOT MAPPED, left out");
          const to = rewritten(path, folder, o.at);
          if (to !== path) lines.push(`  ${at}  ${shown(path)}  ->  ${shown(to)}`);
          (lists[name] ??= []).push(to);
        });
      }
      if (Object.keys(lists).length) sandbox.filesystem = lists;
    } else if (key === "excludedCommands" && Array.isArray(v) && v.every((x) => typeof x === "string")) sandbox[key] = v;
    else leave(where, "", key === "network" ? "no session here reaches an address outside this machine" : "how it changes what a command may read is not known to this command");
  }
  if (Object.keys(sandbox).length) lines.push(`  sandbox: ${Object.entries(sandbox).map(([k, v]) => (typeof v === "boolean" ? `${k} ${v}` : k === "filesystem" ? Object.entries(v as object).map(([n, l]) => `${n} (${(l as string[]).length})`).join(", ") : k)).join(", ")}. Carried${sandbox.enabled === true ? "" : ", and it is not switched on in this file"}.`);

  // ── What is not carried at all. ─────────────────────────────────────────────────────────────────────────────────
  if (value.env !== undefined) lines.push(`  "env"  LEFT OUT: ${counts.env_dropped} variable${counts.env_dropped === 1 ? "" : "s"}. Their values are not copied, printed or recorded. The one variable our walls need (${TRAFFIC_ENV}) is written by our own set-up, and every session here has it set already.`);
  const others = [...Object.keys(value).filter((k) => !["permissions", "hooks", "env", "sandbox"].includes(k)), ...Object.keys(permissions).filter((k) => !(RULE_LISTS as readonly string[]).includes(k)).map((k) => `permissions.${k}`)];
  if (others.length) lines.push(`  Not carried (only "permissions", "hooks" and "sandbox" are): ${others.slice(0, 12).map((k) => `"${shown(k, 40)}"`).join(", ")}${others.length > 12 ? ` and ${others.length - 12} more` : ""}.`);

  const settings: Record<string, unknown> = { ...(Object.keys(carried).length ? { permissions: carried } : {}), ...(Object.keys(hooks).length ? { hooks } : {}), ...(Object.keys(sandbox).length ? { sandbox } : {}) };
  if (refused.length) return done(null, folder, settings);
  if (!Object.keys(settings).length) return done(`nothing of your settings could be carried into the throwaway project${leftOut.length ? ` (${leftOut.length} left out, each named above)` : ': the file holds no "permissions" rule and no hook'}`, folder);
  return done(null, folder, settings);
}
