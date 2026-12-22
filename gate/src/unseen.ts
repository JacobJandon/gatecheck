// The calls the hook never saw. Whoever can edit a coding agent's settings can take the hook out, and a log with no
// lines for an hour then looks the same as an hour in which the agent did nothing. This file compares two things
// that are both on the developer's machine: the hook's own call log (calls.jsonl), and the session files Claude Code
// keeps of its own accord (~/.claude/projects/<project>/*.jsonl, and each sub-agent's file under
// <session>/subagents/). It counts
//   - the calls in the session files that have a line in the hook's log;
//   - THE CALLS IN THE SESSION FILES THAT HAVE NO LINE, with the first and last time of each stretch without one;
//   - the lines of the hook's log that have no call in the session files.
// Counts and times only. Nothing else of a session file is kept: of each record this reads its type, its time, and
// of a tool call its id and its tool's name; of a tool's result the id of the call it answers and the record's time.
// A call's arguments, a prompt, a file's text, a result's text and the files' names and paths are never kept, and
// none of them can reach a record (test/unseen.test.ts). It reads files and makes no network call.
//
// HOW A CALL IS MATCHED TO A LINE.
// By the call's id. Claude Code's hook documentation (https://code.claude.com/docs/en/hooks, "PreToolUse input",
// read on 13 December 2026) says: "In addition to the common input fields, PreToolUse hooks receive tool_name,
// tool_input, and tool_use_id", and its example gives "tool_use_id": "toolu_01ABC123...". A session file holds each
// tool call as an item of type "tool_use" with an "id" of the same shape. The hook writes that id into its call
// line as "call_id" (scripts/agent-hook.ts), also with `logArguments: false`: it is an id, not an argument. A line
// and a call with the same id are the same call. The page does not say in so many words that the two ids are the
// same one; it says of another event's id that it "names no tool call in the transcript". In the one real run
// made (README, "Calls the hook never saw": Claude Code 2.1.318, print mode, 13 December 2026) they were the same.
// By time and tool name, for a line that carries no id (one written before the hook kept ids). Such a line is
// matched to a call of the same tool whose record in the session file was written at or before the line (two
// seconds of slack), and whose result was written at or after it; a call with no result in the files is given one
// minute. Of several such calls the one that ended first is taken. HOW THIS CAN MIS-MATCH: two calls of the same
// tool that overlap in time (calls made side by side, or a sub-agent beside the main session) cannot be told apart,
// so when one of them was not seen the count is right and the unseen one's time can be the other's; a line that a
// session outside the given folder wrote at the same moment for the same tool makes an unseen call count as seen;
// and a clock that was changed between the two writes breaks the match either way. A line made with a test clock
// has no real time and is matched by its id or not at all. The record says how many calls were matched each way.
//
// WHAT A MISMATCH CAN MEAN is UNSEEN_CAN_MEAN and NO_CALL_CAN_MEAN below. The record cannot tell the causes apart,
// and this file does not guess.
//
// WHAT THIS IS NOT. It is not proof. The session files are on the developer's machine, and whoever can take the
// hook out can delete or edit them too, or point this at a folder that holds only some of them. It raises the bar:
// to hide a stretch one now has to change a second set of files, written by another program, in step with the
// first. It covers Claude Code only. The hooks for Codex, Cursor and Gemini CLI have no such check: their session
// files are not read, and lines of the hook's log that name one of them are counted and left out of the comparison.
import { closeSync, openSync, readSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { isAgentName } from "./agents.ts";

/** The one agent whose session files are read. */
export const UNSEEN_AGENT = "claude-code";
/** The most stretches a record lists. The calls of the others are still in the count. */
export const MAX_STRETCHES = 50;
/** A line with no id may be this much earlier than its call's record, and this much later than its result. */
const SLACK_MS = 2000;
/** How long a call with no result in the files is taken to have lasted, when a line with no id is matched to it. */
const NO_RESULT_MS = 60_000;

export const UNSEEN_CAN_MEAN =
  "A call with no line can mean: the hook was not in the agent's settings at that time (not yet put in, taken out, or all hooks switched off); the hook's entry in the settings matched only some tools; the hook was started and stopped before it wrote its line (it failed, or the agent's time limit for a hook ran out); the hook had no state folder, or wrote to another one; lines were taken out of the hook's log afterwards; the session files are of another project or another machine than the hook's log; or Claude Code turned the call down before any hook runs (its documentation says a call that names a tool it does not know, or whose input it does not accept, starts no hook). The record cannot tell these apart.";
export const NO_CALL_CAN_MEAN =
  "A line with no call can mean: the session files given are not all of them (another folder, a sub-agent's file missing, files that are no longer on the machine); Claude Code had not yet written the call into its file when the record was made (its documentation says the file is written a little after the fact); the hook was started by hand or by a test, not by a session; or a session file was edited. The record cannot tell these apart, and for those lines the comparison is not complete.";
export const UNSEEN_LIMITS = [
  "This is not proof. The session files are on the developer's machine: whoever can take the hook out can delete or edit them too, or compare with only some of them.",
  "It covers Claude Code only. Calls of Codex, Cursor, Gemini CLI, Qwen Code and OpenCode are not compared with anything.",
];
export const TIME_MATCH_LIMIT =
  "A call matched by time and tool name, not by its id, can be matched wrongly: two calls of the same tool that overlap in time cannot be told apart, and a line written by another session at the same moment makes a call count as seen.";
/** Added to what a record does not prove when it carries a comparison. */
export const UNSEEN_NOTICE =
  "That the hook saw every call. The count of calls it did not see comes from a comparison made on the developer's machine with Claude Code's own session files. Whoever can take the hook out can delete or edit those files too, so the count raises the bar and is not proof. Calls of Codex, Cursor, Gemini CLI, Qwen Code and OpenCode were not compared.";

/** One tool call as a session file holds it: nothing but its id, its tool's name and two times. */
export interface SessionCall {
  id: string | null;
  name: string;
  /** The time of the record that holds the call. */
  ms: number;
  /** The time of the record that holds the call's result, when the files hold one. */
  end: number | null;
}
/** What was read from the session files. No path, no file name and no text of a record is in it. */
export interface SessionRead {
  /** Files read. */
  files: number;
  /** Of those, files that hold at least one tool call. */
  withCalls: number;
  /** Of those, files of a sub-agent: a call's record there says it is off the main conversation. */
  subAgents: number;
  /** Each tool call once: a call id that is met again (a resumed session repeats its history) is not counted again. */
  calls: SessionCall[];
  /** Lines that name a tool call and could not be read, and tool calls with no name or no time. Counted, never guessed. */
  unreadable: number;
}

/** The record's member. `checked: false` says that no session files were compared, and holds nothing else. */
export interface ReportUnseen {
  checked: boolean;
  agent?: typeof UNSEEN_AGENT;
  /** The window compared: the calls of the session files whose record's time is from `from` to `to`. */
  from?: string;
  to?: string;
  /** The session files read, by count. Never a name, a path or a text. */
  session_files?: { read: number; with_calls: number; sub_agents: number };
  /** The agent's calls in the window, by its own session files. */
  of?: number;
  /** Of those, calls that have a line in the hook's log. */
  seen?: number;
  /** Of those, calls that have NO line in the hook's log. `seen + calls` is `of`. */
  calls?: number;
  /** Each run of calls with no line that no seen call interrupts, in time order: its first and last call's time. */
  stretches?: { from: string; to: string; calls: number }[];
  /** Stretches left out of the list above, when there are more than MAX_STRETCHES. Absent otherwise. */
  stretches_not_listed?: number;
  /** How the seen calls were matched: by the call's id, or (a line that carries none) by time and tool name. */
  matched_by?: { id: number; time_and_tool: number };
  /** Lines of the hook's log, in the window, that have no call in the session files. */
  hook_lines_without_call?: number;
  /** Lines of the hook's log that name another coding agent. Not compared. */
  other_agents_lines?: number;
  /** Of the session files: lines that name a tool call and could not be read, and calls with no name or no time. */
  session_lines_unreadable?: number;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const timeOf = (v: unknown): number | null => {
  const ms = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isNaN(ms) ? null : ms;
};
const WANTED = '"tool_use'; // a tool call's item ("tool_use") and a result's ("tool_use_id") both hold it

/** Collects the tool calls of session files, one file at a time. Give `file` the lines of one file. */
export function sessionReader(): { file(lines: Iterable<string>): void; done(): SessionRead } {
  const byId = new Map<string, SessionCall>(), noId: SessionCall[] = [], results = new Map<string, number>();
  let files = 0, withCalls = 0, subAgents = 0, unreadable = 0;
  return {
    file(lines) {
      files++;
      let calls = 0, side = false;
      for (const raw of lines) {
        if (!raw.includes(WANTED)) continue; // most lines of a session file are not tool calls and are not parsed
        let r: unknown;
        try {
          r = JSON.parse(raw);
        } catch {
          unreadable++;
          continue;
        }
        if (!isObject(r) || !isObject(r.message) || !Array.isArray(r.message.content)) continue;
        const ms = timeOf(r.timestamp);
        for (const c of r.message.content) {
          if (!isObject(c)) continue;
          if (r.type === "assistant" && c.type === "tool_use") {
            // Of the call: its id and its tool's name. Its input is never looked at.
            if (typeof c.name !== "string" || !c.name || ms === null) {
              unreadable++;
              continue;
            }
            calls++;
            if (r.isSidechain === true || typeof r.agentId === "string") side = true;
            const id = typeof c.id === "string" && c.id ? c.id : null;
            const known = id === null ? undefined : byId.get(id);
            if (known) known.ms = Math.min(known.ms, ms); // the same call again: a resumed session repeats its history
            else if (id === null) noId.push({ id, name: c.name, ms, end: null });
            else byId.set(id, { id, name: c.name, ms, end: null });
          } else if (r.type === "user" && c.type === "tool_result" && typeof c.tool_use_id === "string" && ms !== null) {
            // Of the result: which call it answers, and when. Its content is never looked at.
            results.set(c.tool_use_id, Math.min(results.get(c.tool_use_id) ?? ms, ms));
          }
        }
      }
      if (calls) withCalls++;
      if (calls && side) subAgents++;
    },
    done() {
      for (const [id, end] of results) {
        const c = byId.get(id);
        if (c) c.end = Math.max(end, c.ms);
      }
      return { files, withCalls, subAgents, calls: [...byId.values(), ...noId], unreadable };
    },
  };
}

/** The lines of a file that can hold a tool call or a result, read a piece at a time: a session file can be larger
 *  than one string may be, and most of its lines are not looked at. */
export function* sessionLines(path: string): Generator<string> {
  const fd = openSync(path, "r");
  try {
    const chunk = Buffer.allocUnsafe(1 << 20);
    let parts: Buffer[] = [];
    const whole = function* (last: Buffer): Generator<string> {
      const line = parts.length ? Buffer.concat([...parts, last]) : last;
      parts = [];
      if (!line.includes(WANTED)) return;
      let text: string;
      try {
        text = line.toString("utf8");
      } catch {
        text = WANTED; // a line too long to be one string: it is counted as not readable
      }
      yield text;
    };
    for (;;) {
      const n = readSync(fd, chunk, 0, chunk.length, null);
      if (n === 0) break;
      const got = chunk.subarray(0, n);
      let from = 0;
      for (let nl = got.indexOf(10, from); nl >= 0; nl = got.indexOf(10, from)) {
        yield* whole(got.subarray(from, nl));
        from = nl + 1;
      }
      if (from < n) parts.push(Buffer.from(got.subarray(from))); // a copy: the next read writes over `chunk`
    }
    yield* whole(Buffer.alloc(0));
  } finally {
    closeSync(fd);
  }
}

/** Reads Claude Code's session files: one file, or every .jsonl file under a folder (sub-agents' files too). */
export function readSessionFolder(at: string): SessionRead {
  let files: string[];
  try {
    const under = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).flatMap((e) => (e.isDirectory() ? under(join(dir, e.name)) : e.isFile() && e.name.endsWith(".jsonl") ? [join(dir, e.name)] : []));
    files = statSync(at).isDirectory() ? under(at) : [at];
  } catch (e) {
    throw new Error(`The session files at ${at} could not be read (${(e as Error).message}).`);
  }
  const reader = sessionReader();
  for (const f of files) reader.file(sessionLines(f));
  return reader.done();
}

interface HookLine { ms: number; name: string; id: string | null; testClock: boolean; matched: boolean }

/** Compares the hook's call log with what was read from the session files. `to` is the end of the window, in
 *  milliseconds; `from` its start. Without `from` the window starts at the first call the hook saw: the earliest of
 *  its lines' times and of the calls matched to them (a call's record is written before the hook is started for
 *  it). With no line at all it starts at the first call of the session files. */
export function compareUnseen(callLog: string, sessions: SessionRead, o: { from?: number; to: number }): ReportUnseen {
  const lines: HookLine[] = [];
  let otherAgents = 0;
  for (const raw of callLog.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    let e: unknown;
    try {
      e = JSON.parse(raw);
    } catch {
      continue; // a line that cannot be read is counted by the record (`unreadable_lines`), not here
    }
    const req = isObject(e) && isObject(e.request) ? e.request : null, params = req && isObject(req.params) ? req.params : null;
    const ms = isObject(e) ? timeOf(e.at) : null;
    if (!isObject(e) || !req || req.method !== "tools/call" || !params || typeof params.name !== "string" || !params.name || ms === null) continue;
    // A line that names another agent is not Claude Code's. A line that names none (written before lines named
    // their agent) is tried: it can only ever match a call that is in Claude Code's files.
    if (isAgentName(e.coding_agent) && e.coding_agent !== UNSEEN_AGENT) {
      otherAgents++;
      continue;
    }
    lines.push({ ms, name: params.name, id: typeof e.call_id === "string" && e.call_id ? e.call_id : null, testClock: e.test_clock === true, matched: false });
  }

  // 1. By id: a line and a call with the same id are the same call.
  const seen = new Map<SessionCall, "id" | "time">();
  const byId = new Map(sessions.calls.flatMap((c) => (c.id === null ? [] : [[c.id, c] as const])));
  for (const l of lines) {
    const c = l.id === null ? undefined : byId.get(l.id);
    if (!c) continue;
    l.matched = true;
    if (!seen.has(c)) seen.set(c, "id");
  }
  // 2. By time and tool name: only a line that carries no id, and only a call no line has matched. Lines in time
  //    order; of the calls of that tool that were under way at the line's time, the one that ended first.
  const endOf = (c: SessionCall) => (c.end ?? c.ms + NO_RESULT_MS) + SLACK_MS;
  const open = new Map<string, HookLine[]>();
  for (const l of lines) if (!l.matched && l.id === null && !l.testClock) open.set(l.name, [...(open.get(l.name) ?? []), l]);
  for (const [name, group] of open) {
    const candidates = sessions.calls.filter((c) => c.name === name && !seen.has(c)).sort((a, b) => a.ms - b.ms);
    let next = 0, under: SessionCall[] = [];
    for (const l of group.sort((a, b) => a.ms - b.ms)) {
      while (next < candidates.length && candidates[next].ms - SLACK_MS <= l.ms) under.push(candidates[next++]);
      under = under.filter((c) => endOf(c) >= l.ms);
      if (!under.length) continue;
      const c = under.reduce((a, b) => (endOf(b) < endOf(a) ? b : a));
      under.splice(under.indexOf(c), 1);
      seen.set(c, "time");
      l.matched = true;
    }
  }

  // The window, and the calls in it in time order.
  const least = (a: number[]) => a.reduce((x, y) => Math.min(x, y), Infinity); // not Math.min(...a): a long log has more lines than a call takes arguments
  const first = least([...lines.filter((l) => !l.testClock).map((l) => l.ms), ...[...seen.keys()].map((c) => c.ms)]);
  const to = o.to, from = o.from ?? Math.min(Number.isFinite(first) ? first : least(sessions.calls.map((c) => c.ms)), to);
  const within = sessions.calls.filter((c) => c.ms >= from && c.ms <= to).sort((a, b) => a.ms - b.ms);
  const stretches: { from: string; to: string; calls: number }[] = [];
  let run: SessionCall[] = [];
  const close = () => {
    if (run.length) stretches.push({ from: new Date(run[0].ms).toISOString(), to: new Date(run[run.length - 1].ms).toISOString(), calls: run.length });
    run = [];
  };
  const by = { id: 0, time_and_tool: 0 };
  for (const c of within) {
    const how = seen.get(c);
    if (how === undefined) run.push(c);
    else (close(), by[how === "id" ? "id" : "time_and_tool"]++);
  }
  close();
  const unseen = stretches.reduce((n, s) => n + s.calls, 0);
  return {
    checked: true,
    agent: UNSEEN_AGENT,
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    session_files: { read: sessions.files, with_calls: sessions.withCalls, sub_agents: sessions.subAgents },
    of: within.length,
    seen: within.length - unseen,
    calls: unseen,
    stretches: stretches.slice(0, MAX_STRETCHES),
    ...(stretches.length > MAX_STRETCHES ? { stretches_not_listed: stretches.length - MAX_STRETCHES } : {}),
    matched_by: by,
    hook_lines_without_call: lines.filter((l) => !l.matched && !l.testClock && l.ms >= from && l.ms <= to).length,
    other_agents_lines: otherAgents,
    session_lines_unreadable: sessions.unreadable,
  };
}

const count = (v: unknown): number | null => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : null);
const clock = (v: unknown) => (timeOf(v) === null ? "a time not given" : new Date(timeOf(v)!).toISOString());

/** What a record's `unseen` member says, read as its receiver reads it. "not-stated": the record has no such member
 *  (it was made before this comparison existed). "not-checked": it says no session files were compared, or the
 *  member cannot be read (`malformed`): one that says it was checked and whose counts are not counts, or do not
 *  add up, is not believed. Neither is ever read as "every call was seen". */
export function readUnseen(unseen: unknown): { state: "not-stated" | "not-checked" | "none-unseen" | "some-unseen"; /** The member is there, does not say `"checked": false`, and cannot be read. */ malformed: boolean; of: number; seen: number; calls: number; without_call: number; by_time: number; other_agents: number; unreadable: number; files: { read: number; with_calls: number; sub_agents: number }; from: string; to: string; stretches: { from: string; to: string; calls: number }[]; stretches_not_listed: number } {
  const none = { of: 0, seen: 0, calls: 0, without_call: 0, by_time: 0, other_agents: 0, unreadable: 0, files: { read: 0, with_calls: 0, sub_agents: 0 }, from: "", to: "", stretches: [], stretches_not_listed: 0 };
  if (unseen === undefined) return { state: "not-stated", malformed: false, ...none };
  if (!isObject(unseen)) return { state: "not-checked", malformed: true, ...none };
  const of = count(unseen.of), calls = count(unseen.calls), seen = count(unseen.seen);
  if (unseen.checked !== true || of === null || calls === null || seen === null || seen + calls !== of) return { state: "not-checked", malformed: unseen.checked !== false, ...none };
  const files = isObject(unseen.session_files) ? unseen.session_files : {}, by = isObject(unseen.matched_by) ? unseen.matched_by : {};
  const stretches = (Array.isArray(unseen.stretches) ? unseen.stretches : []).filter(isObject).map((s) => ({ from: typeof s.from === "string" ? s.from : "", to: typeof s.to === "string" ? s.to : "", calls: count(s.calls) ?? 0 }));
  return {
    state: calls ? "some-unseen" : "none-unseen",
    malformed: false,
    of, seen, calls,
    without_call: count(unseen.hook_lines_without_call) ?? 0,
    by_time: count(by.time_and_tool) ?? 0,
    other_agents: count(unseen.other_agents_lines) ?? 0,
    unreadable: count(unseen.session_lines_unreadable) ?? 0,
    files: { read: count(files.read) ?? 0, with_calls: count(files.with_calls) ?? 0, sub_agents: count(files.sub_agents) ?? 0 },
    from: typeof unseen.from === "string" ? unseen.from : "",
    to: typeof unseen.to === "string" ? unseen.to : "",
    stretches,
    stretches_not_listed: count(unseen.stretches_not_listed) ?? 0,
  };
}

/** A record's `unseen` member in one sentence, for the command line. Never "all seen" for a record that does not say. */
export function unseenSentence(unseen: unknown): string {
  const u = readUnseen(unseen);
  if (u.state === "not-stated") return "calls the hook did not see: not stated (this record was made before the hook's log was compared with the agent's session files)";
  if (u.malformed) return "calls the hook did not see: NOT CHECKED (what this record says of it cannot be read)";
  if (u.state === "not-checked") return "calls the hook did not see: NOT CHECKED (no session files were compared when the record was made; a record made with Claude Code's own session files says it)";
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const all = u.stretches.length + u.stretches_not_listed;
  const where = all === 1 && u.stretches.length ? ` between ${clock(u.stretches[0].from)} and ${clock(u.stretches[0].to)}` : u.stretches.length ? `, in ${all} stretches: ${u.stretches.slice(0, 5).map((s) => `${clock(s.from)} to ${clock(s.to)} (${s.calls})`).join("; ")}${all > 5 ? "; and more, in the record" : ""}` : "";
  return (
    (u.of ? `the hook saw ${u.seen} of the agent's ${plural(u.of, "call", "calls")}` : "calls the hook did not see: nothing to compare, the session files hold no call of the agent in the window") +
    ` (Claude Code's session files, ${clock(u.from)} to ${clock(u.to)}; ${plural(u.files.read, "file", "files")} read, ${u.files.sub_agents} of a sub-agent)` +
    (u.calls ? `; it did NOT see ${plural(u.calls, "call", "calls")}${where}` : "") +
    (u.by_time ? `; ${u.by_time} of the seen matched by time and tool name, not by id` : "") +
    (u.without_call ? `; ${plural(u.without_call, "line", "lines")} of the hook's log ${u.without_call === 1 ? "has" : "have"} no call in those files` : "") +
    (u.other_agents ? `; ${plural(u.other_agents, "line", "lines")} of another AI tool not compared` : "") +
    (u.unreadable ? `; ${plural(u.unreadable, "line", "lines")} of the session files could not be read` : "")
  );
}
