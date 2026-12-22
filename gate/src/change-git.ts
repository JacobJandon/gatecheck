// The check on the client's repository, the part that asks git (src/change-check.ts is the part that decides).
//
// It reads a repository and changes nothing in it: no file of the work tree, no index, no branch, no object. The one
// thing it has to make (the tree of a change with the statement left out) is written into a temporary folder of its
// own, with the repository's objects only borrowed for reading.
//
// HOW GIT IS STARTED, EVERY TIME (`GIT_OFF`, `gitEnv`). Never through a shell: a file's name is an argument or a line
// of input, never a word of a command. The environment is built from nothing: of what this program was started
// with, only PATH is passed on. No settings of the system or of the user, no hooks, no pager, no external diff, no
// text conversion, no credential helper, no way to a network, no fetch of a missing object, no replaced objects, and
// path arguments are taken letter for letter (no pattern). The repository's own settings file is still read by git:
// the command-line settings below come before it.
//
// NOTHING OF THE CHANGE IS RUN. Files of the change are never checked out by this code and never started. The only
// bytes of the change that are read are: the names and modes of changed files, what each new link holds (at most
// 4096 bytes), and the statement (at most 64 KiB).
//
// WHAT IT READS FROM WHERE. The map and the list of keys from the BASE commit. The statement from the HEAD commit.
// The changed files between the two commits' one common start (the merge base) and the head; renames are not
// followed, so a moved file shows under both names. A history with no common start, or with more than one, is not
// guessed at: the check then answers Not known.
//
// What this does not do: it does not fetch. The two commits must be in the repository already, with the history
// between them (a copy made with a depth of 1 has none: the answer is then Not known, with those words).
// Node's own modules only: the check is copied into the client's repository and run with no package installed.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KEYS_FILE, STATEMENT_FILE, STATEMENT_MAX_BYTES, type ChangedFile, type CheckInput, type FileRead } from "./change-check.ts";
import { MAP_FILE } from "./map.ts";

/** Settings given to every git command, on its command line, where they come before a repository's own. */
export const GIT_OFF = [
  "core.hooksPath=/dev/null",
  "core.fsmonitor=false",
  "core.pager=cat",
  "core.attributesFile=/dev/null",
  "core.quotePath=false",
  "core.precomposeUnicode=false",
  "gc.auto=0",
  "maintenance.auto=false",
  "credential.helper=",
  "protocol.allow=never",
  "diff.renames=false",
  "submodule.recurse=false",
  "advice.detachedHead=false",
] as const;
/** The whole environment of every git command. `home` is an empty folder made for this run. */
export const gitEnv = (home: string): Record<string, string> => ({
  PATH: process.env.PATH ?? "",
  HOME: home,
  XDG_CONFIG_HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_ATTR_NOSYSTEM: "1",
  GIT_TERMINAL_PROMPT: "0",
  GIT_OPTIONAL_LOCKS: "0",
  GIT_NO_LAZY_FETCH: "1",
  GIT_NO_REPLACE_OBJECTS: "1",
  GIT_LITERAL_PATHSPECS: "1",
  GIT_ALLOW_PROTOCOL: "",
  GIT_PAGER: "cat",
  PAGER: "cat",
  LC_ALL: "C",
  TZ: "UTC",
});

/** The most of a base file that is read: 1 MiB. A map of 500 folders is far below it. */
const BASE_FILE_MAX = 1_048_576;
/** The most a link may hold to be read. */
const LINK_MAX = 4096;
/** The most links whose content is read in one change. Past it a link reads as "could not be read". */
const LINKS_MAX = 2000;
const ID = /^([0-9a-f]{40}|[0-9a-f]{64})$/;

/** A fault that is said to a person in plain words and makes the whole answer Not known. */
export class ChangeTrouble extends Error {}

interface Git {
  run(args: string[], o?: { input?: Buffer; env?: Record<string, string> }): { status: number; out: Buffer };
  must(args: string[], what: string, o?: { input?: Buffer; env?: Record<string, string> }): Buffer;
  dir: string;
  done(): void;
}
function gitIn(repo: string): Git {
  const dir = mkdtempSync(join(tmpdir(), "gatecheck-check-"));
  mkdirSync(join(dir, "home"));
  const run: Git["run"] = (args, o = {}) => {
    const r = spawnSync("git", [...GIT_OFF.flatMap((s) => ["-c", s]), ...args], { cwd: repo, env: { ...gitEnv(join(dir, "home")), ...o.env }, input: o.input, maxBuffer: 1 << 28, stdio: ["pipe", "pipe", "ignore"] });
    if (r.error && (r.error as NodeJS.ErrnoException).code === "ENOENT") throw new ChangeTrouble("git is not on this machine, or the folder given is not there.");
    return { status: r.status ?? 1, out: r.stdout ?? Buffer.alloc(0) };
  };
  return {
    dir,
    run,
    must(args, what, o) {
      const r = run(args, o);
      if (r.status !== 0) throw new ChangeTrouble(what);
      return r.out;
    },
    done: () => rmSync(dir, { recursive: true, force: true }),
  };
}

/** UTF-8 bytes as text, or null when they are not text: nothing is replaced and nothing is guessed. */
const text = (b: Buffer): string | null => {
  const s = b.toString("utf8");
  return Buffer.from(s, "utf8").equals(b) ? s : null;
};

/** One entry of a tree: `git ls-tree -z` writes "<mode> <type> <id>\t<name>" and a zero byte. */
function entries(out: Buffer): { mode: string; type: string; id: string; name: Buffer }[] {
  const list: { mode: string; type: string; id: string; name: Buffer }[] = [];
  let at = 0;
  while (at < out.length) {
    const end = out.indexOf(0, at), tab = out.indexOf(9, at);
    if (end < 0 || tab < 0 || tab > end) throw new ChangeTrouble("git listed a tree in a form this program does not read.");
    const [mode, type, id] = out.subarray(at, tab).toString("latin1").split(" ");
    list.push({ mode, type, id, name: out.subarray(tab + 1, end) });
    at = end + 1;
  }
  return list;
}

/** A commit as a person named it (an id, a branch, a tag), as its full id. A name that begins with "-" is a name. */
function commit(git: Git, name: string, what: string): string {
  const r = git.run(["rev-parse", "--verify", "--quiet", "--end-of-options", `${name}^{commit}`]);
  const id = r.out.toString("latin1").trim();
  if (r.status !== 0 || !ID.test(id)) throw new ChangeTrouble(`${what} is not a commit of this repository. On GitHub the first step must fetch the whole history (fetch-depth: 0).`);
  return id;
}

/** An ordinary file of a commit, at most `max` bytes, as text. */
function fileAt(git: Git, at: string, path: string, max: number): FileRead {
  const found = entries(git.must(["ls-tree", "-z", at, "--", path], "git could not list a commit's files."));
  if (found.length === 0) return { state: "none" };
  const e = found[0];
  if (found.length !== 1 || e.type !== "blob" || (e.mode !== "100644" && e.mode !== "100755")) return { state: "unreadable", why: "it is not an ordinary file" };
  const size = Number(git.must(["cat-file", "-s", e.id], "git could not read a file's size.").toString("latin1").trim());
  if (!Number.isSafeInteger(size) || size > max) return { state: "unreadable", why: `it is larger than ${max} bytes` };
  const content = text(git.must(["cat-file", "blob", e.id], "git could not read a file."));
  return content === null ? { state: "unreadable", why: "it is not text" } : { state: "read", text: content };
}

/** The git tree of a commit with the statement left out: what a statement speaks for. Two new trees at most (the
 *  folder `.gatecheck` without the file, and the top with that folder), written to `objects`, a folder of ours; the
 *  repository's own objects are read and never added to. A `.gatecheck` folder that held nothing else is left out
 *  whole, as git keeps no empty folder. The developer's command and the client's check both call this, so the two
 *  sides work out one value. */
export function treeWithoutStatement(repo: string, at: string): string {
  const git = gitIn(repo);
  try {
    return treeWithout(git, commit(git, at, "the commit named"));
  } finally {
    git.done();
  }
}
function treeWithout(git: Git, at: string): string {
  const whole = git.must(["rev-parse", "--verify", "--quiet", `${at}^{tree}`], "git could not name a commit's tree.").toString("latin1").trim();
  const [folder, file] = STATEMENT_FILE.split("/");
  const top = entries(git.must(["ls-tree", "-z", at], "git could not list a commit's files."));
  const held = top.find((e) => e.name.toString("latin1") === folder);
  if (!held || held.type !== "tree") return whole;
  const inside = entries(git.must(["ls-tree", "-z", held.id], "git could not list a folder."));
  const kept = inside.filter((e) => !(e.name.toString("latin1") === file && e.type !== "tree"));
  if (kept.length === inside.length) return whole;
  const store = git.must(["rev-parse", "--path-format=absolute", "--git-path", "objects"], "git could not say where its objects are.").toString("utf8").trim();
  const objects = join(git.dir, "objects");
  mkdirSync(objects, { recursive: true });
  const env = { GIT_OBJECT_DIRECTORY: objects, GIT_ALTERNATE_OBJECT_DIRECTORIES: store };
  const line = (e: { mode: string; type: string; id: string; name: Buffer }) => Buffer.concat([Buffer.from(`${e.mode} ${e.type} ${e.id}\t`, "latin1"), e.name, Buffer.from([0])]);
  const mktree = (list: Parameters<typeof line>[0][]) => git.must(["mktree", "-z"], "git could not build a tree.", { env, input: Buffer.concat(list.map(line)) }).toString("latin1").trim();
  const rest = top.filter((e) => e !== held);
  const id = mktree(kept.length ? [...rest, { ...held, id: mktree(kept) }] : rest);
  if (!ID.test(id)) throw new ChangeTrouble("git built a tree with no id.");
  return id;
}

/** For the developer's command: an ordinary file of a commit as text, and the one commit a change and the branch it
 *  will enter have in common, as a full id. Faults are a `ChangeTrouble`, in plain words. */
export function fileAtCommit(repo: string, at: string, path: string): FileRead {
  const git = gitIn(repo);
  try {
    return fileAt(git, commit(git, at, "the commit named"), path, BASE_FILE_MAX);
  } finally {
    git.done();
  }
}
export function startOfChange(repo: string, base: string, head: string): string {
  const git = gitIn(repo);
  try {
    return commonStart(git, commit(git, base, "the base (the branch the change will enter)"), commit(git, head, "the commit named"));
  } finally {
    git.done();
  }
}

/** The one common start of two commits. More than one, or none, is not guessed at. */
function commonStart(git: Git, base: string, head: string): string {
  const r = git.run(["merge-base", "--all", base, head]);
  const ids = r.out.toString("latin1").split("\n").filter((l) => l.trim() !== "");
  if (r.status !== 0 || ids.length === 0) {
    const shallow = git.run(["rev-parse", "--is-shallow-repository"]).out.toString("latin1").trim() === "true";
    throw new ChangeTrouble(shallow ? "this copy of the repository holds only part of the history, so the start of the change cannot be found. On GitHub the first step must fetch the whole history (fetch-depth: 0)." : "the change and the branch it wants to enter have no commit in common.");
  }
  if (ids.length > 1 || !ID.test(ids[0])) throw new ChangeTrouble("the change has more than one starting point (its history was merged crosswise), and the check does not choose one.");
  return ids[0];
}

/** Every file that differs between two commits: `git diff-tree -r -z --raw` writes ":<old mode> <new mode> <old id>
 *  <new id> <letter>", a zero byte, the path, a zero byte. Renames are switched off, so there is one path. */
function changedFiles(git: Git, from: string, to: string): { files: ChangedFile[]; linkIds: Map<number, string> } {
  const out = git.must(["diff-tree", "-r", "-z", "--raw", "--no-renames", "--no-ext-diff", "--no-textconv", "--full-index", "--end-of-options", from, to], "git could not compare the two commits.");
  const files: ChangedFile[] = [], linkIds = new Map<number, string>();
  let at = 0;
  while (at < out.length) {
    const end = out.indexOf(0, at), stop = end < 0 ? -1 : out.indexOf(0, end + 1);
    const head = end < 0 ? [] : out.subarray(at, end).toString("latin1").split(" ");
    if (stop < 0 || head.length !== 5 || !head[0].startsWith(":") || !/^[0-7]{6}$/.test(head[0].slice(1)) || !/^[0-7]{6}$/.test(head[1])) throw new ChangeTrouble("git listed the changed files in a form this program does not read.");
    const file: ChangedFile = { path: text(out.subarray(end + 1, stop)), oldMode: head[0].slice(1), newMode: head[1] };
    if (file.newMode === "120000") linkIds.set(files.length, head[3]);
    files.push(file);
    at = stop + 1;
  }
  return { files, linkIds };
}

/** What the check is handed, read from a repository: `base` is the branch the change wants to enter, as it is now;
 *  `head` is the end of the change. Both are commits that are already in the repository. Nothing is fetched. */
export function readChange(o: { repo: string; base: string; head: string; now: Date; workflows?: string[] }): CheckInput & { baseCommit: string | null; headCommit: string | null } {
  const git = gitIn(o.repo);
  const none: FileRead = { state: "none" };
  let base: string | null = null, head: string | null = null;
  try {
    if (git.run(["rev-parse", "--git-dir"]).status !== 0) throw new ChangeTrouble("the folder given is not a git repository.");
    base = commit(git, o.base, "the base (the branch the change wants to enter)");
    // The map and the keys are read before anything of the change is looked at.
    const map = fileAt(git, base, MAP_FILE, BASE_FILE_MAX), keys = fileAt(git, base, KEYS_FILE, BASE_FILE_MAX);
    try {
      head = commit(git, o.head, "the head (the end of the change)");
      const start = commonStart(git, base, head);
      const { files, linkIds } = changedFiles(git, start, head);
      let read = 0;
      for (const [index, id] of linkIds) {
        if (++read > LINKS_MAX) {
          files[index].linkTo = null;
          continue;
        }
        const size = Number(git.run(["cat-file", "-s", id]).out.toString("latin1").trim());
        files[index].linkTo = Number.isSafeInteger(size) && size <= LINK_MAX ? text(git.must(["cat-file", "blob", id], "git could not read a link.")) : null;
      }
      const headLinks = entries(git.must(["ls-tree", "-r", "-z", head], "git could not list the change's files.")).filter((e) => e.mode === "120000").flatMap((e) => text(e.name) ?? []);
      return { map, keys, statement: fileAt(git, head, STATEMENT_FILE, STATEMENT_MAX_BYTES), changes: files, headLinks, tree: treeWithout(git, head), start, now: o.now, workflows: o.workflows, baseCommit: base, headCommit: head };
    } catch (e) {
      if (!(e instanceof ChangeTrouble)) throw e;
      return { map, keys, statement: none, changes: null, trouble: e.message, headLinks: [], tree: null, start: null, now: o.now, workflows: o.workflows, baseCommit: base, headCommit: head };
    }
  } catch (e) {
    if (!(e instanceof ChangeTrouble)) throw e;
    // Without a base there is no map to read. That is not "no map yet": the check could not look.
    return { map: { state: "unreadable", why: `the base could not be read: ${e.message.replace(/\.$/, "")}` }, keys: none, statement: none, changes: null, trouble: e.message, headLinks: [], tree: null, start: null, now: o.now, workflows: o.workflows, baseCommit: base, headCommit: head };
  } finally {
    git.done();
  }
}
