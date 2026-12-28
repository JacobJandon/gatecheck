// The Gate in front of a coding agent, live: one decision for one tool call, before the call runs.
// It is called by the agent's own "before a tool runs" hook (scripts/agent-hook.ts). What each agent hands its hook,
// and what it reads back, is in src/agents.ts: one adapter for each of Claude Code, Codex, Cursor and Gemini CLI.
// Everything here is the one copy all four go through. The decision is the same function the replay uses, so the
// two cannot disagree.
//   - An agent whose passport was switched off is refused EVERY call, marked or not.
//   - A call you marked is decided by your policy: allowed, sent to the person at the keyboard, or refused.
//   - A call you did not mark is let through untouched, and the agent's own permission rules still apply to it.
//   - In a repository whose rule says "no AI" (src/repository.ts), every call is refused, marked or not: the second
//     layer under the stop of the prompt itself, for a session that was open before the rule was there.
//   - In a project with a map of folders (src/map.ts), a call must pass the map AND your rules: the map is asked
//     which paths the call touches (src/map-calls.ts), and a call that reaches a closed folder, or whose files
//     cannot be known, is refused before your rules are tried. The off switch and the repository's rule come first.
//   - In a project with markers in its closed folders (src/tripwire.ts, `setup.ts --tripwire`), a call that carries
//     the marker of a folder the map closes at that moment is refused before the map is asked, with the map's code
//     `tripwire`, whatever folder it names: closed content reached the AI by a way the hook does not see.
// The passport is checked offline, against a signed directory on this machine. Nothing is asked of anyone at the
// moment of the call.
import { randomBytes } from "node:crypto";
import { appendFileSync, closeSync, existsSync, linkSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { homedir, uptime } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import type { Verifier } from "@ainra/middleware";
import { SIGNED_END_MAX, lastLine, lineHash, lineSigner, loadOrCreateReportKey, signedSeq, type LineLog } from "./lines.ts";
import type { MapCode } from "./map.ts";
import { mapCall, type LoadedMap } from "./map-calls.ts";
import { armedMarkers, markerHit, type TripwireSet } from "./tripwire.ts";
import { repositoryStop, type StopCode } from "./repository.ts";
import { decideToolCall, identityFromPassport, policyFault, replayLine, ruleFinder, shortTarget, type MoneyAction, type ReplayConfig, type ReplayDecision, type ReplayIdentity, type ToolDecision, type UsageStore } from "./replay.ts";
import type { ShellOptions } from "./shell.ts";

/** A path as a config may write it: `~` and `~/…` are the home folder of whoever runs the hook. Any other path, and
 *  a path of another person's home (`~name/…`), is given back as it is. */
export const fromHome = (path: string): string => (path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path);

export interface HookConfig extends ReplayConfig {
  /** A rule for the whole repository: `{ "ai": "no" | "approval", "reason", "contact", "approval"? }`
   *  (src/repository.ts). "no": every prompt handed to the hook is stopped and every tool call refused. "approval":
   *  the same until an approval that can be read, and has not ended, stands in the rule. A rule that cannot be read
   *  stops everything. Absent: nothing changes. It is typed as unknown because it is read as it stands in the file. */
  repository?: unknown;
  /** The map of folders for this project (src/map.ts): the path of the file `gatecheck-map.json`, or
   *  `{ "file": path, "commands": [...], "tools": [...], "level": "strict" | "everyday" }`. The project's top
   *  folder is the folder the map file stands in; a path that does not start at the root is taken from this config's
   *  folder. `commands`: exact shell command lines you let through unread (a program one starts can read any
   *  folder). `tools`: tools you let through by name (an MCP tool, for one). `level`: how a shell command is read
   *  (src/everyday.ts); "strict" when absent, and always while the map closes, limits or waits on a folder. The map file is read anew for every call. With a map, a call must pass
   *  the map and the rules below. A map that is missing, cannot be read or is not valid refuses every call and stops
   *  every prompt handed to the hook; so does a map that opens no folder today. Absent: nothing changes. */
  map?: unknown;
  /** The signed directory and the root keys to check a passport against. Without them nothing can be verified. */
  directory?: string;
  roots?: string;
  freshness?: "F1" | "F2" | "F3";
  /** Where this agent's passport bundle is kept, and where a newer copy can be fetched from (your own registrar's
   *  API). If the fetch fails the copy on disk is used, and it stops verifying when its status is too old. */
  passport?: { file: string; refresh?: { url: string; timeoutMs?: number } };
  /** true: every call needs a passport that verifies, and a call without one is refused. false (the default): only a
   *  switched-off passport refuses every call, and the rest is decided call by call. */
  requirePassport?: boolean;
  /** A folder for the Gate's own files: usage counts, a line per call (the replay's input), a line per decision.
   *  `~/…` is under the home folder of whoever runs the hook (`fromHome`): the set-up writes it that way, so that
   *  the config, which stands in the project, does not carry that folder's name. */
  state?: string;
  /** false: neither log keeps a text taken from a call's arguments. A line of the call log then holds the time, the
   *  tool's name and who called, and no argument; a line of the decision log holds the tool, your rule's name for
   *  the kind of call, the outcome and the time, and not the command or the path (`decisionLine`). Each such line
   *  says `"arguments_kept": false`. Default true: a replay of the call log needs the arguments, so with false a
   *  replay shows less, and says so. Test: test/no-network.test.ts, "`logArguments: false`". */
  logArguments?: boolean;
  /** The key file that signs each line as it is written (and your client reports). Default: client-report-key.json
   *  in the state folder, made on the first call, for its owner only. It is never printed. `~/…` as for `state`. */
  reportKey?: string;
  /** File the heads of the two logs (the last signed line's number and digest, never a line) with a witness outside
   *  this machine, so a later rewrite or cut of the log shows against the witness's receipt. Off unless set; it needs
   *  `state`. `url` is the witness's address for heads in full (`…/v1/witness/heads`). The heads are filed after the
   *  lines are written, once `everyLines` lines (default 50) or `everySeconds` seconds (default 300) have passed. One
   *  request, given up after `timeoutMs` (default 1500); after a failure it is not tried again for `retrySeconds`
   *  (default 60). It never changes a decision. See src/witness.ts for what a receipt does not show. */
  witness?: { url: string; everyLines?: number; everySeconds?: number; timeoutMs?: number; retrySeconds?: number };
  /** Log the head of the decision log (never a line) at an AINRA registrar, in AINRA's own decision-head format
   *  (D-081), so a later rewrite or cut of that log shows against the registrar's receipt, and the registrar's own
   *  list shows a receipt left out of a report. Off unless set; it needs `state`. `url` is the registrar's address,
   *  or an API in front of one (`https://<api>/v1`): the head goes to `<url>/decision-head`. You may name any
   *  registrar. Filed like `witness`, with the same members and defaults: after the lines are written, when due, one
   *  request with a time limit, never changing a decision. Only the decision log's head is logged (a registrar keeps
   *  one row of heads for a key). See src/registrar-heads.ts for what a receipt does not show. */
  registrarHeads?: { url: string; everyLines?: number; everySeconds?: number; timeoutMs?: number; retrySeconds?: number };
  /** Report each decision to the owner's console (the API of your own registrar), so the owner sees the calls beside
   *  the off switch. Off unless set. It never changes a decision: a report that fails is dropped. By default the report
   *  carries the tool's name, the kind of call (your rule's own name for it), the outcome, the time, the session's id
   *  and the reason, and NOT the command or the file's path: the reason is sent with them taken out of it
   *  (`reportBody`). `commands: true` adds the first 300 characters of the command or the file path, and leaves the
   *  reason as it was shown. Test: test/no-network.test.ts, "the owner's console". */
  report?: { url: string; token: string; commands?: boolean; timeoutMs?: number };
  /** FOR A DRY RUN WITH THE SPECIMEN PASSPORTS ONLY: decide as if the time were this (seconds since 1970). Whoever
   *  sets it can make an old passport verify, so every reason and every log line of such a run says TEST CLOCK. */
  testClockSeconds?: number;
}

export type HookOutcome = "pass" | "ask" | "deny";

export interface HookResult {
  outcome: HookOutcome;
  /** For "ask" this is shown to the person; for "deny" to the agent. */
  reason: string | null;
  identity: ReplayIdentity;
  /** Present when the call was one you marked. */
  decision: ToolDecision | null;
  /** Present, and true, when your policy sends the call to a person and the agent's hook cannot put a call to one:
   *  the outcome is then "deny" (see `withoutAsk`). */
  noAsk?: true;
  /** Present when the call was refused by the repository's rule (src/repository.ts): why, as a code. */
  repository?: StopCode;
  /** Present when the config names a map and the call got as far as the map: what the map said of it, as numbers
   *  and a code, never a path. `fingerprint`: the map's own (null when the file gave nothing to take one of).
   *  `read` and `change`: the parts of the map the call touches when the map lets it through (0: the rest, n: entry
   *  n of its folders). `refused`: why the map refused it, and `entry` the part that did, when one part did. */
  map?: MapSaid;
}
export interface MapSaid {
  fingerprint: string | null;
  read: number[];
  change: number[];
  refused?: MapCode;
  entry?: number;
  /** Only when the project has markers (src/tripwire.ts, `setup.ts --tripwire`): how many were armed for this call,
   *  that is, stood in a part the map closed at that moment. 0 is said: a record must not read "no marker came back"
   *  where none was there to come back. */
  tripwires?: number;
}

/** One decision on one call. No files, no network: everything it needs is passed in. `file` is how a script file
 *  that a shell command starts gets read (see `diskFiles`); without it script files are not followed. */
export function hookDecide(
  config: HookConfig,
  call: {
    tool: string;
    args: Record<string, unknown>;
    at: Date;
    passport: unknown;
    verifier: Verifier | null;
    usage: UsageStore;
    limitsUsage?: UsageStore;
    callerLabel?: string;
    file?: ShellOptions["file"];
    /** For a config with a `map`: the map as loaded for this call (src/map-calls.ts, `loadMap`), the folder the
     *  agent works in, and what an agent never changes beside the map's own list (the hook's config and state). The
     *  one part of a decision that looks at the disk: it asks where a path leads. A config with a `map` and no map
     *  handed in refuses the call. */
    map?: { map: LoadedMap; cwd: string; kept?: readonly string[]; home?: string; qwen?: string; instructions?: readonly string[]; denied?: () => readonly string[]; tripwires?: TripwireSet | null };
    /** The call as the agent handed it, whole, for the markers: a marker anywhere in it counts, also in a part the
     *  adapter does not hand the rules (a patch's text). Never written anywhere. */
    raw?: unknown;
  },
): HookResult {
  const identity = identityFromPassport(call.verifier, call.passport, Math.floor(call.at.getTime() / 1000));
  // The repository's rule comes before everything else: where no AI may be used, no call is weighed.
  const stop = "repository" in config ? repositoryStop(config.repository ?? null, call.at) : null;
  if (stop) return { outcome: "deny", reason: `Gatecheck refused this call: ${stop.why}`, identity, decision: null, repository: stop.code };
  if (identity.reason === "revoked")
    return { outcome: "deny", reason: `Gatecheck: this agent's passport${identity.sub ? ` (${identity.sub})` : ""} was switched off by its owner. Every call is refused until the owner switches it on again.`, identity, decision: null };
  // A rules file with a fault decides nothing: the hook answers a thrown error with a refusal that carries the sentence.
  const fault = policyFault(config.policy) ?? (config.requirePassport !== undefined && typeof config.requirePassport !== "boolean" ? '"requirePassport" must be true or false.' : null);
  if (fault) throw new Error(fault);
  if (config.requirePassport && !identity.verified)
    return { outcome: "deny", reason: `Gatecheck: this agent has no passport that verifies (${identity.reason ?? "none"}). This machine's policy refuses every call without one.`, identity, decision: null };
  // The map: an added wall. A call the map refuses is not weighed by the rules; one it lets through still is.
  let map: MapSaid | undefined;
  if ("map" in config) {
    // The markers first (src/tripwire.ts): a call that carries the marker of a folder the map closes now is refused,
    // whatever it names, because closed content reached the AI by a way the hook does not see. Only a project with
    // markers says how many were armed.
    const armed = call.map?.tripwires ? armedMarkers(call.map.tripwires, call.map.map.value, call.at) : null;
    const counted = armed ? { tripwires: armed.length } : {};
    const hit = armed ? markerHit([call.args, call.raw], armed) : null;
    if (hit) {
      const where = hit.folder === "" ? "the project's top folder" : `"${hit.folder.replace(/\s+/g, " ").slice(0, 120)}"`;
      map = { fingerprint: call.map!.map.fingerprint, read: [], change: [], refused: "tripwire", entry: hit.entry, ...counted };
      return { outcome: "deny", reason: `Gatecheck refused this call: it carries the marker that the set-up put into ${where}, a folder the map closes. So content of that folder reached the AI by a way the hook does not see (a file named with @ in a prompt, a program that opened it, a copy), and came back in this call. A person looks at how it got there. Write nothing that uses that folder's content.`, identity, decision: null, map };
    }
    const said = call.map ? mapCall(call.tool, call.args, { ...call.map, at: call.at }) : { stop: { code: "map_unreadable" as const, why: "this config names a map of folders and the hook was not handed one, and a map that cannot be read closes every folder." }, read: [], change: [] };
    map = { fingerprint: call.map?.map.fingerprint ?? null, read: said.read, change: said.change, ...(said.stop ? { refused: said.stop.code } : {}), ...(said.entry !== undefined ? { entry: said.entry } : {}), ...counted };
    if (said.stop) return { outcome: "deny", reason: `Gatecheck refused this call: ${said.stop.why}`, identity, decision: null, map };
  }
  const withMap = map ? { map } : {};
  const rule = ruleFinder(config.tools).find(call.tool, call.args, call.file ? { file: call.file } : undefined, call.at);
  if (!rule) return { outcome: "pass", reason: null, identity, decision: null, ...withMap };
  const decision = decideToolCall(config.policy, rule, { args: call.args, passport: call.passport, at: call.at, usage: call.usage, limitsUsage: call.limitsUsage, verifier: call.verifier, callerLabel: call.callerLabel, shell: call.file ? { file: call.file } : undefined });
  const d = decision.decision.decision;
  return { outcome: d === "allow" ? "pass" : d === "review" ? "ask" : "deny", reason: d === "allow" ? null : `Gatecheck (${decision.tool}): ${decision.decision.summary}`, identity, decision, ...withMap };
}

/** Reads a script file a command is about to start, as it is on disk now: a regular file of text, at most 256 KiB,
 *  looked for from the folder the agent works in. Anything else (no such file, a folder, a program, too big) is null
 *  and the file is not followed. The file is read at the moment of the check; a process that changes it between the
 *  check and the run is not seen. */
export function diskFiles(cwd: string): NonNullable<ShellOptions["file"]> {
  return (path) => {
    try {
      const full = path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : isAbsolute(path) ? path : join(cwd, path);
      const st = statSync(full);
      if (!st.isFile() || st.size > 262_144) return null;
      const bytes = readFileSync(full);
      return bytes.subarray(0, 1024).includes(0) ? null : bytes.toString("utf8");
    } catch {
      return null;
    }
  };
}

/** For an agent whose hook cannot put a call to the person at the keyboard (src/agents.ts, `noAsk`): a call your
 *  policy sends to a person is refused instead, and the reason says why. Any other result is returned as it is. */
export function withoutAsk(r: HookResult, agent: string, why: string): HookResult {
  if (r.outcome !== "ask") return r;
  return { ...r, outcome: "deny", noAsk: true, reason: `${r.reason ?? "Gatecheck: your policy asks a person to confirm this call."} REFUSED here instead of asked: ${why}. If you want it done, a person runs it, outside ${agent}.` };
}

/** Of several results for one tool call (a patch that touches several files), the strictest: a refusal before a
 *  question, a question before a pass; of equals, the first. */
export function strictest(results: HookResult[]): HookResult {
  const rank = { pass: 0, ask: 1, deny: 2 } as const;
  return results.reduce((a, b) => (rank[b.outcome] > rank[a.outcome] ? b : a));
}

/** Usage kept in a file, because a hook is a new process for every call. Two calls at the same instant can lose one
 *  count: it is a counter for limits per hour and per day, not a ledger. */
export function fileUsage(path: string): UsageStore {
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const load = (): Record<string, { at: number; cents: number }[]> => {
    try {
      const v = JSON.parse(readFileSync(path, "utf8"));
      return v && typeof v === "object" && !Array.isArray(v) ? v : {};
    } catch {
      return {};
    }
  };
  return {
    get(id, at) {
      const list = (load()[id] ?? []).filter((e) => at.getTime() - e.at < 25 * 3_600_000);
      return { usedTodayCents: list.filter((e) => day(new Date(e.at)) === day(at)).reduce((n, e) => n + e.cents, 0), actionsLastHour: list.filter((e) => at.getTime() - e.at < 3_600_000).length };
    },
    add(id, at, cents) {
      const all = load();
      all[id] = [...(all[id] ?? []).filter((e) => at.getTime() - e.at < 25 * 3_600_000), { at: at.getTime(), cents }];
      writeAtomic(path, JSON.stringify(all));
    },
  };
}

export function writeAtomic(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  renameSync(tmp, path);
}

/** Appends one line, creating the file for its owner only. */
export function appendLine(path: string, line: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  if (!existsSync(path)) writeFileSync(path, "", { mode: 0o600 });
  appendFileSync(path, line + "\n");
}

/** The number the next signed line takes: one more than the last signed line's, wherever that line is. */
function nextSeq(path: string, last: Buffer): number {
  const tail = signedSeq(last.subarray(Math.max(0, last.length - SIGNED_END_MAX)).toString("latin1"));
  if (tail !== null) return tail + 1;
  // The last line is not signed (it was written before lines were signed, or by something else). Look back for the
  // last one that is. This reads the whole file, once: the line written now is signed, so the next call finds it.
  const lines = readFileSync(path, "utf8").split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const seq = signedSeq(lines[i]);
    if (seq !== null) return seq + 1;
  }
  return 0;
}

const pause = (ms: number) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Whether a process of this number runs, on this machine as this process sees it. */
const runs = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM"; // somebody else's: it runs
  }
};
/** Runs `work` while holding a lock file, so two calls at the same instant (a coding agent starts several tools at
 *  once) do not both write after the same line. The lock holds the number of the process that made it, and it is taken
 *  over only when that process is gone. A hook can be slow and alive: on a busy laptop, or on one that slept with it.
 *  Until 24 December 2026 a lock older than two seconds was taken from it, both wrote after the same line, and the
 *  chain read as if a line had been removed. `work` gets a question to ask before it writes: is the lock still ours?
 *  A lock that stays busy for `waitMs` is given up on, and the caller writes its lines unsigned. */
function withLock<T>(lockAt: string, work: (ours: () => boolean) => T, waitMs = 10_000): T {
  const me = `${process.pid} ${randomBytes(8).toString("hex")}\n`, deadline = performance.now() + waitMs;
  let seen = "", since = 0;
  for (;;) {
    try {
      const fd = openSync(lockAt, "wx", 0o600);
      try {
        writeSync(fd, me);
      } finally {
        closeSync(fd);
      }
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
    let held: string, made: number;
    try {
      held = readFileSync(lockAt, "utf8");
      made = statSync(lockAt).mtimeMs;
    } catch {
      continue; // released in between
    }
    if (held !== seen) (seen = held), (since = performance.now());
    const pid = Number(/^(\d+) /.exec(held)?.[1] ?? 0);
    // Gone: the process has ended, or the machine was started anew since. A number can be given to another process
    // later, so a lock of ten minutes is taken too, once it was watched for two seconds of a machine that is awake (its
    // holder has then had the time to finish). One that names nobody was left by an older version, or is being made now.
    const gone = pid === 0 ? Date.now() - made > 2000
      : !runs(pid) || made < Date.now() - uptime() * 1000 - 2000 || (Date.now() - made > 600_000 && performance.now() - since > 2000);
    if (gone) {
      // Take it away under a name of our own; of two processes doing this, one gets it. If what was taken turns out to be
      // another lock (made between the look and the take), it is put back.
      const mine = `${lockAt}.${process.pid}`;
      try {
        renameSync(lockAt, mine);
        if (readFileSync(mine, "utf8") !== held) {
          try {
            linkSync(mine, lockAt);
          } catch {
            /* someone holds it again */
          }
        }
        unlinkSync(mine);
      } catch {
        /* another process took it first */
      }
      continue;
    }
    if (performance.now() > deadline) throw new Error("the log's lock stayed busy");
    pause(5);
  }
  const ours = () => {
    try {
      return readFileSync(lockAt, "utf8") === me;
    } catch {
      return false;
    }
  };
  try {
    return work(ours);
  } finally {
    if (ours()) unlinkSync(lockAt);
  }
}

/** Appends the lines of one call, each signed as it is written (see lines.ts): its number, the digest of the line
 *  before it in its file, and a signature by the key in `keyAt`, which is made on first use. If a line cannot be
 *  signed (the key file is not a key, the lock stays busy) it is still written, unsigned: a log line is never lost,
 *  and a report counts it as unsigned. Returns why lines went unsigned, or null when all were signed. */
export function appendSignedLines(entries: { path: string; log: LineLog; line: string }[], o: { keyAt: string; lockAt: string; waitMs?: number }): string | null {
  let written = 0;
  try {
    mkdirSync(dirname(o.lockAt), { recursive: true, mode: 0o700 });
    withLock(o.lockAt, (ours) => {
      const sign = lineSigner(loadOrCreateReportKey(o.keyAt).secret);
      for (const e of entries) {
        mkdirSync(dirname(e.path), { recursive: true, mode: 0o700 });
        let text: string | undefined;
        for (let again = 0; ; again++) {
          const last = lastLine(e.path);
          const line = sign(e.log, (text ??= e.line), last ? nextSeq(e.path, last.line) : 0, last ? lineHash(last.line) : "");
          if (!last && !existsSync(e.path)) writeFileSync(e.path, "", { mode: 0o600 });
          if (!ours()) throw new Error("the log's lock was taken away");
          // A hook that gave up on the lock writes its line unsigned, and may have done so while this one signed: then
          // the line before ours is another one now, and ours is made anew.
          const now = lastLine(e.path), same = last === null || now === null ? last === now : now.open === last.open && now.line.equals(last.line);
          if (again < 5 && !same) continue;
          appendFileSync(e.path, `${last?.open ? "\n" : ""}${line}\n`);
          break;
        }
        written++;
      }
    }, o.waitMs);
    return null;
  } catch (err) {
    for (const e of entries.slice(written)) appendLine(e.path, e.line);
    return (err as Error).message;
  }
}

/** A reason as it may leave the machine: every value the decision took from the call's arguments is taken out of
 *  it. A reason quotes what the call would delete or change ("rm -rf build", a file's path); for a payment or a
 *  trade it can name the merchant, the instrument or the category. Each is replaced by NOT_SENT, the longest first. */
export const NOT_SENT = "[not sent]";
export function reasonWithoutArguments(reason: string, r: HookResult): string {
  return withoutArguments(reason, r.decision?.action, NOT_SENT);
}
function withoutArguments(text: string, a: MoneyAction | null | undefined, mark: string): string {
  if (!a) return text;
  const quoted = (t: string) => [`"${shortTarget(t)}"`, `"${t}"`, shortTarget(t), t];
  const taken = [...(a.target ? quoted(a.target) : []), a.merchant, a.instrument, a.instrument?.toUpperCase(), a.category, a.category?.toLowerCase()];
  return taken.filter((v): v is string => typeof v === "string" && v !== "").sort((x, y) => y.length - x.length).reduce((out, v) => out.split(v).join(mark), text);
}

/** What stands in a line of the decision log where the command or the path was, with `logArguments: false`. The
 *  style is NOT_SENT's; the word is another one because a log line is sent nowhere: it is a file on this machine. */
export const NOT_KEPT = "[not kept]";
/** One line of the decision log, for a call your rules marked. With `keepArguments` it is the replay's own line
 *  (`replayLine`), as it always was. Without (`logArguments: false`) no text the decision took from the call's
 *  arguments is in it:
 *    - `action` keeps the kind, your rule's label and outcome, and an amount in cents (a number the limits count
 *      with; 0 for a call that deletes or changes something). The target (the command, or the file's path), the
 *      merchant, the instrument and the category are left out;
 *    - `summary` is the reason with each of those replaced by NOT_KEPT;
 *    - `fingerprint` is left out: its two SHA-256 values are taken over the command, and someone who holds your
 *      config and guesses a short command could confirm the guess with them. The line is still signed and chained
 *      like every other (lines.ts);
 *    - `arguments_kept` is false, so that a reader of the log can tell why the line holds less.
 *  The tool, the rule's name for the kind of call, who called, the passport's state, the outcome and the time stay. */
export function decisionLine(d: ReplayDecision, keepArguments: boolean): Record<string, unknown> {
  const line = JSON.parse(replayLine(d)) as Record<string, unknown>;
  if (keepArguments) return line;
  const { fingerprint: _hashesOfTheCommand, ...kept } = line;
  let action: Record<string, unknown> | null = null;
  if (d.action) {
    const { target: _t, merchant: _m, instrument: _i, category: _c, ...numbersAndLabels } = d.action;
    action = numbersAndLabels;
  }
  return { ...kept, action, summary: withoutArguments(d.decision.summary, d.action, NOT_KEPT), arguments_kept: false };
}

/** What the hook tells the owner's console about one call. Pure, so it can be tested: the command or the file's path
 *  leaves the machine only when `commands` is true, and then cut to 300 characters. Without it, the reason is sent
 *  with the command or path taken out of it (`reasonWithoutArguments`). */
export function reportBody(
  r: HookResult,
  call: { tool: string; args: Record<string, unknown>; at: Date; session?: string },
  commands: boolean,
): { at: string; tool: string; kind: string; outcome: HookOutcome; reason?: string; command?: string; session?: string } {
  // A call that carried a marker carries closed content: its command or path never leaves the machine.
  if (r.map?.refused === "tripwire") commands = false;
  const text = typeof call.args.command === "string" ? call.args.command : typeof call.args.file_path === "string" ? call.args.file_path : "";
  const reason = r.reason ? (commands ? r.reason : reasonWithoutArguments(r.reason, r)) : "";
  return {
    at: call.at.toISOString(),
    tool: call.tool.slice(0, 80),
    kind: (r.decision?.tool ?? call.tool).slice(0, 120),
    outcome: r.outcome,
    ...(reason ? { reason: reason.slice(0, 300) } : {}),
    ...(commands && text ? { command: text.slice(0, 300) } : {}),
    ...(call.session ? { session: call.session.slice(0, 80) } : {}),
  };
}
