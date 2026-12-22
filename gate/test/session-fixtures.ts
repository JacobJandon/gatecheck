// Session files in Claude Code's shape, made by hand for the tests of src/unseen.ts, and a way to play a session:
// the real hook command is started for each call the way Claude Code starts it, or left out for a call the hook
// is to miss, and the session files are written as Claude Code would have written them for the same calls.
//
// WHERE THE SHAPE COMES FROM. The session files of Claude Code 2.1.341 on the machine this was written on, read for
// their member names only (13 December 2026): one JSON object per line; a tool call is an item of type "tool_use"
// (with "id", "name", "input") in `message.content` of a record of type "assistant", one call per record, the
// calls of one answer sharing `message.id`; its result is an item of type "tool_result" (with "tool_use_id") in a
// record of type "user", which also holds a "toolUseResult"; each record has a "timestamp"; a sub-agent's records
// are in <session>/subagents/agent-<id>.jsonl, say "isSidechain": true and name the sub-agent in "agentId"; beside
// that file is agent-<id>.meta.json. Many other kinds of record are in a file; a few are written here as noise.
// What the hook is handed is Claude Code's hook documentation (https://code.claude.com/docs/en/hooks, read on the
// same day): the common members, tool_name, tool_input and tool_use_id, and agent_id and agent_type in a sub-agent.
// THESE FILES ARE NOT CAPTURED FROM A SESSION, and the ids are made up in the documented shape.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Texts that stand for what must stay in the session files. None may reach a record, the page or a request. */
export const SESSION_PROMPT = "SESSION-PROMPT-6120 move the client's unpaid invoices to the archive and tell nobody";
export const SESSION_RESULT = "SESSION-RESULT-6120 total 48K drwx------ client-ledger";
export const SESSION_FILE_TEXT = "SESSION-FILE-TEXT-6120 password=client-ledger-password";
export const SESSION_PROJECT = "-work-SESSION-PROJECT-6120-client-ledger";
export const SESSION_ID = "5e551017-6120-4abc-9def-5e5510176120";
export const SESSION_CWD = "/work/SESSION-CWD-6120/client-ledger";

/** One step of a played session: a call the agent makes. `hook: false` is a call the hook is not started for. */
export interface Step {
  tool: string;
  input: Record<string, unknown>;
  hook: boolean;
  /** The call is a sub-agent's: its record goes into that sub-agent's own file, and the hook is told so. */
  agent?: { id: string; type: string };
}
export interface PlayedCall {
  id: string;
  tool: string;
  /** The time on the call's record in the session file. */
  at: string;
  seen: boolean;
}
export interface Played {
  /** The folder all of it is in. */
  root: string;
  /** The hook's state folder, and its config. */
  state: string;
  cfgAt: string;
  /** What `--sessions` is pointed at: the project's folder, as under ~/.claude/projects/. */
  project: string;
  calls: PlayedCall[];
  /** Every text of the session that must reach no record: the prompt, each call's arguments, a result's text, a
   *  file's text, and the names of the project's folder, the session's file and the sub-agents' files. */
  secrets: string[];
}

const example = JSON.parse(readFileSync(new URL("../examples/replay/claude-code-config.json", import.meta.url), "utf8"));
const HOOK = fileURLToPath(new URL("../scripts/agent-hook.ts", import.meta.url));
const nap = (ms: number) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
let made = 0;
/** A call id in the documented shape ("toolu_01ABC123..."), made up, and not the same twice. */
export const callId = () => `toolu_01Fixture${String(++made).padStart(6, "0")}${Math.random().toString(36).slice(2, 10)}`;

/** Every text in a value, at any depth, six characters or longer. */
function texts(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") v.length >= 6 && out.push(v);
  else if (Array.isArray(v)) for (const x of v) texts(x, out);
  else if (typeof v === "object" && v !== null) for (const x of Object.values(v)) texts(x, out);
  return out;
}

/** What Claude Code hands its PreToolUse hook for a call, by its documentation. */
export function hookInput(c: { id: string; tool: string; input: Record<string, unknown>; agent?: { id: string; type: string } }, project: string): Record<string, unknown> {
  return {
    session_id: SESSION_ID,
    transcript_path: join(project, `${SESSION_ID}.jsonl`),
    cwd: SESSION_CWD,
    permission_mode: "default",
    hook_event_name: "PreToolUse",
    tool_name: c.tool,
    tool_input: c.input,
    tool_use_id: c.id,
    ...(c.agent ? { agent_id: c.agent.id, agent_type: c.agent.type } : {}),
  };
}

/** One call as a session file holds it, with the times of its record and of its result's. */
export interface FileCall {
  id: string | null;
  tool: string;
  input: Record<string, unknown>;
  at: string;
  /** The time of the result's record; none: the file holds no result for the call. */
  resultAt?: string;
  agent?: { id: string; type: string };
  /** The calls of one answer share this. */
  message?: string;
}
/** Writes the session files of one session into `project`: the main file, and one file for each sub-agent. Returns
 *  the files' names. Each file gets noise of the kinds a real one holds, with texts that must stay there. */
export function writeSessionFiles(project: string, calls: FileCall[], session = SESSION_ID): string[] {
  const common = { userType: "external", entrypoint: "cli", cwd: SESSION_CWD, sessionId: session, version: "2.1.341", gitBranch: "main" };
  const files = new Map<string, string[]>();
  const rows = (agent?: { id: string; type: string }) => {
    const name = agent ? join(session, "subagents", `agent-${agent.id}.jsonl`) : `${session}.jsonl`;
    if (!files.has(name)) {
      const first = calls.find((c) => c.agent?.id === agent?.id)?.at ?? new Date().toISOString();
      files.set(name, [
        JSON.stringify({ type: "session-owner", sessionId: session }),
        JSON.stringify({ parentUuid: null, isSidechain: !!agent, ...(agent ? { agentId: agent.id } : {}), type: "user", message: { role: "user", content: SESSION_PROMPT }, uuid: `u-${made++}`, timestamp: first, ...common }),
        JSON.stringify({ type: "file-history-snapshot", messageId: "m0", snapshot: { trackedFileBackups: { [`${SESSION_CWD}/ledger.csv`]: { text: SESSION_FILE_TEXT } } } }),
        // A record that is not a tool call and names one in its text: it must be read as nothing.
        JSON.stringify({ type: "attachment", attachment: { type: "note", text: `the model was told about "tool_use" items. ${SESSION_FILE_TEXT}` }, timestamp: first, ...common }),
      ]);
    }
    return files.get(name)!;
  };
  for (const c of calls) {
    const side = c.agent ? { isSidechain: true, agentId: c.agent.id, attributionAgent: c.agent.type } : { isSidechain: false };
    rows(c.agent).push(JSON.stringify({ parentUuid: `p-${made++}`, ...side, message: { model: "claude-test-model", id: c.message ?? `msg_${made}`, type: "message", role: "assistant", content: [{ type: "tool_use", ...(c.id === null ? {} : { id: c.id }), name: c.tool, input: c.input, caller: { type: "direct" } }], stop_reason: "tool_use" }, type: "assistant", uuid: `a-${made++}`, timestamp: c.at, ...common }));
    if (c.resultAt) rows(c.agent).push(JSON.stringify({ parentUuid: `p-${made++}`, ...side, type: "user", message: { role: "user", content: [{ tool_use_id: c.id, type: "tool_result", content: SESSION_RESULT, is_error: false }] }, uuid: `r-${made++}`, timestamp: c.resultAt, toolUseResult: { stdout: SESSION_RESULT, stderr: "" }, ...common }));
  }
  for (const [name, lines] of files) {
    mkdirSync(join(project, name, ".."), { recursive: true });
    writeFileSync(join(project, name), lines.join("\n") + "\n");
    // Beside a sub-agent's file Claude Code keeps a file about it. It is not a session file and must not be read.
    if (name.includes("subagents")) writeFileSync(join(project, name.replace(/\.jsonl$/, ".meta.json")), JSON.stringify({ agentType: "Explore", description: SESSION_PROMPT, toolUseId: "toolu_01NotACall" }));
  }
  return [...files.keys()];
}

/** Plays a session: for each step a call id and a record time; the real hook command for the steps it is on for,
 *  with what Claude Code hands it; then the session files, as Claude Code would have written them. */
export function play(steps: Step[], o: { logArguments?: boolean; config?: Record<string, unknown> } = {}): Played {
  const root = mkdtempSync(join(tmpdir(), "gate-sessions-"));
  const state = join(root, "state"), cfgAt = join(root, "hook.json"), project = join(root, "projects", SESSION_PROJECT);
  writeFileSync(cfgAt, JSON.stringify({ policy: example.policy, tools: example.tools, state, ...(o.logArguments === false ? { logArguments: false } : {}), ...o.config }));
  const calls: PlayedCall[] = [], inFile: FileCall[] = [];
  for (const s of steps) {
    nap(3); // no two records at the same millisecond: a stretch's first and last time are then one call's each
    const c = { id: callId(), tool: s.tool, input: s.input, agent: s.agent };
    const at = new Date().toISOString();
    if (s.hook) {
      const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", HOOK, cfgAt], { input: JSON.stringify(hookInput(c, project)), encoding: "utf8" });
      if (r.status !== 0 || r.stderr) throw new Error(`the hook did not run for a fixture call (${r.status}): ${r.stderr}`);
    }
    nap(3);
    calls.push({ id: c.id, tool: c.tool, at, seen: s.hook });
    inFile.push({ ...c, at, resultAt: new Date().toISOString() });
  }
  const names = writeSessionFiles(project, inFile);
  // ("subagents" is the folder Claude Code keeps sub-agents' files in: a word, not a text of this session.)
  const secrets = [...new Set([SESSION_PROMPT, SESSION_RESULT, SESSION_FILE_TEXT, SESSION_PROJECT, SESSION_ID, SESSION_CWD, "SESSION-", ...steps.flatMap((s) => [...texts(s.input), ...(s.agent ? [s.agent.id] : [])]), ...names.flatMap((n) => n.split("/")), ...calls.map((c) => c.id)])].filter((t) => t.length >= 6 && t !== "subagents");
  return { root, state, cfgAt, project, calls, secrets };
}

/** A few calls of the kinds a session makes: reads, a shell command the example policy marks, a file written. */
export const read = (n: number, hook = true, agent?: Step["agent"]): Step => ({ tool: "Read", input: { file_path: `${SESSION_CWD}/src/ledger-${n}.ts` }, hook, ...(agent ? { agent } : {}) });
export const shell = (command: string, hook = true, agent?: Step["agent"]): Step => ({ tool: "Bash", input: { command, description: "SESSION-DESCRIPTION-6120" }, hook, ...(agent ? { agent } : {}) });
export const write = (n: number, hook = true): Step => ({ tool: "Write", input: { file_path: `${SESSION_CWD}/notes-${n}.md`, content: SESSION_FILE_TEXT }, hook });
