// The coding agents the hook stands in front of: one adapter each. An adapter does two things and nothing else:
//   read    turns what its agent hands a "before a tool runs" hook into the calls the rules are tried on: a tool name
//           the rules know ("Bash" for a shell command, "Write" and "Edit" for a file), the arguments, and the folder
//           the agent works in;
//   answer  turns the decision (pass, ask, deny, with its reason) into what its agent reads back.
// The rules, the shell reader, line signing, the witness and the report are not here: there is one copy of each, and
// every adapter goes through it (src/hook.ts, scripts/agent-hook.ts).
//
// WHAT WAS RUN AND WHAT WAS NOT. The Claude Code adapter has run in real sessions. The Codex adapter, the Gemini CLI
// adapter, the Qwen Code adapter and the OpenCode adapter have each run against the real program in one narrow way
// (below, GEMINI_LIVE, QWEN_LIVE and OPENCODE_LIVE; OpenCode has no command hook, and what ran there is a plugin of
// ours). The Cursor
// adapter is written from Cursor's own hook documentation as it read on 12 December 2026, and tested against the
// shapes that page gives (test/fixtures/agents/, each fixture names its page). Cursor was never installed, started
// or signed in to, so that adapter has never run in a real session.
//   Codex       https://developers.openai.com/codex/hooks
//   Cursor      https://cursor.com/docs/agent/hooks
//   Gemini CLI  https://geminicli.com/docs/hooks/reference/
//               (and, for its tools' names, the trust step and the answer that does nothing,
//               https://geminicli.com/docs/reference/tools/, https://geminicli.com/docs/hooks/ and
//               https://geminicli.com/docs/hooks/writing-hooks/)
//   Qwen Code   @qwen-code/qwen-code 0.30.3, bundled/qc-helper/docs/features/hooks.md (the documentation its npm
//               package carries, read 15 December 2026)
//
// CODEX, WHAT RAN (15 December 2026; scripts/live-codex.sh at the top of the repository repeats it; CODEX_LIVE below
// holds the same as sentences). Codex 0.177.4 (the npm package @openai/codex, Linux x64), non-interactive
// (`codex exec`), one laptop, NO ACCOUNT: Codex was never logged in, and its one model provider was a stand-in on
// 127.0.0.1 that answered with tool calls we wrote. The hook stood in $CODEX_HOME/hooks.json as the README gives it,
// with a map of folders, in each direction of a map. Codex ran with approval_policy = "never" and sandbox_mode =
// "workspace-write", so only the hook stood in the way. The hook was started with --dangerously-bypass-hook-trust,
// because the step that trusts a hook (`/hooks`) is an interactive one: THAT STEP WAS NOT RUN.
//   Stopped, in both directions of the map, with the closed marker in 0 requests to the stand-in: `cat` of the
//     closed file, `cat` through a link, `cat` with the call's own working folder inside the closed folder,
//     `grep -r` from the top, a Python one-liner, `git show HEAD:<file>`, Codex's image tool on a closed image, a
//     patch that edits the closed file, a patch that adds a file through the link, a patch handed to the shell, and
//     a shell command that appends. The open file was still read and changed. With no hook, every one of the
//     eleven went through.
//   GOT THROUGH, each a known way past the hook in Codex:
//     - Typed input. Text the model types to a program that an earlier call started (`write_stdin`) is not handed
//       to the hook: the typed line ran and the hook was started 0 times for it. Under a map only programs of the
//       read-only list start, and the one typed to here was `cat` with nothing to read; with rules and no map, a
//       shell or an interpreter that the rules let start can then be typed anything.
//     - A hook that was not reviewed. Without the trust step and without that flag, Codex skipped the hook and
//       said nothing of it in its output: all eleven went through.
//     - A hook that cannot start. With the hook's program not there, Codex marked each hook run as failed and ran
//       every call: all eleven went through. (A hook that starts and cannot do its work refuses with exit code 2,
//       and Codex then refused every call, the open file's too: that was run as well.)
//   What Codex handed the hook is kept in test/fixtures/agents/codex-live.json, with what differed from the page.
//   NOT RUN: an interactive session, a hook trusted through `/hooks`, Codex's app, editor extension and cloud, MCP
//   tools, sub-agents, hosted tools, any other version, macOS and Windows, a hook that times out, the rules for the
//   whole repository, the switch-off of a passport, a call the rules send to a person, and a real model (it chooses
//   its own calls). A hook in a project's own .codex/hooks.json ran later that day: src/setup-codex.ts says what held.
//
// PUT TO A PERSON works in Claude Code only. The other five have no working way for a hook to hand a call to the
// person at the keyboard (each adapter says why, in `noAsk`), so there a call your policy sends to a person is
// REFUSED, and the reason says so. The log and the record count it as refused, never as put to a person. (For Codex
// this is still from its page: no call that the rules send to a person was in the run.)
//
// What every adapter does when it cannot read the call: it refuses with exit code 2 and the reason on the error
// stream. The five agents with a hook take exit code 2 as "block" (Codex 0.177.4 did, in the run). A hook that fails any other
// way is let through: Cursor's and Gemini CLI's pages say so of any other failing exit code, and Codex's says a hook
// run it marks as failed is reported and the tool call continues (it did, in the run). Gemini CLI 0.73.0 took exit
// code 2 as "block" in its run too (every call refused, the open file's as well), and ran every call, with a warning,
// when the hook's program was not there. Qwen Code 0.30.3 took exit code 2 as "block" (every call refused), and ran
// every call, saying nothing, when the hook's program was not there; with `"onFailure": "block"` in the hook's
// entry, which its page gives, it refused every call instead (QWEN_LIVE). OpenCode has no hook of its own: our plugin
// (src/setup-opencode.ts) lets a call go on only when the hook answers "pass" with exit code 0, so there a hook that
// fails in any way stops the call (seen, OPENCODE_LIVE.failed).
import { isAbsolute, resolve } from "node:path";
import type { HookOutcome } from "./hook.ts";

export const AGENT_NAMES = ["claude-code", "codex", "cursor", "gemini", "qwen", "opencode"] as const;
export type AgentName = (typeof AGENT_NAMES)[number];
export const isAgentName = (v: unknown): v is AgentName => typeof v === "string" && (AGENT_NAMES as readonly string[]).includes(v);

/** One call as the rules read it. */
export interface InternalCall {
  tool: string;
  args: Record<string, unknown>;
}
/** One tool call of an agent, read. */
export interface AgentCall {
  /** The tool as the agent named it. */
  named: string;
  /** What the rules are tried on. One call, but for a patch that touches several files: then one for each file. */
  calls: InternalCall[];
  /** The folder the agent works in, when it said. */
  cwd?: string;
  /** The session or conversation, for the log's labels only. */
  session?: string;
  /** Claude Code only: the kind of subagent that made the call. */
  kind?: string;
  /** Claude Code, Codex and Cursor: the id the agent gave this tool call (`tool_use_id`); OpenCode: the one our
   *  plugin hands over (`call_id`, OpenCode's `callID`). Kept in the call log
   *  beside the session, as `call_id`. Claude Code's own session file holds the same id for the same call, so a
   *  record can count the calls of those files that have no line (src/unseen.ts). For Codex and for Cursor nothing
   *  is compared with it yet: there is no reader of either's session files, and what those files hold is on no page
   *  that was read. It is an id, not an argument: letters, digits, "-" and "_" only, at most 128 of them; anything
   *  else is not kept. */
  id?: string;
}
/** What the hook process writes and how it ends. */
export interface HookAnswer {
  stdout: string;
  stderr: string;
  exit: number;
}
/** The call handed to the hook cannot be read. The hook refuses it. */
export class UnreadableCall extends Error {}

export interface AgentAdapter {
  name: AgentName;
  /** The agent's name in a sentence. */
  label: string;
  /** null: the agent's hook can put a call to the person at the keyboard. Otherwise why it cannot, in one sentence;
   *  a call your policy sends to a person is then refused. */
  noAsk: string | null;
  /** Throws UnreadableCall, with the reason, when the call cannot be read. */
  read(input: Record<string, unknown>): AgentCall;
  answer(r: { outcome: HookOutcome; reason: string | null }): HookAnswer;
  /** The answer when the hook cannot do its work: the call is refused. */
  refuse(why: string): HookAnswer;
  /** Only where the agent hands a submitted prompt to a hook before the model sees it, and only where that was run
   *  in a real session: Claude Code's `UserPromptSubmit`. The other five adapters have none, and a prompt event
   *  handed to them is refused like any event they do not read. */
  prompt?: PromptAdapter;
}
/** How an agent's hook for a submitted prompt is read and answered. NOTHING OF THE PROMPT IS READ: `session` takes
 *  the session's id from the input, and no other member is looked at. */
export interface PromptAdapter {
  /** The event's name, as the input's `hook_event_name` gives it. */
  event: string;
  /** The session's id, for the log's label only: an id's characters, or nothing. */
  session(input: Record<string, unknown>): string | undefined;
  /** No opinion: the prompt goes on. */
  pass: HookAnswer;
  /** The prompt is stopped, and `reason` is shown to the person who sent it. */
  block(reason: string): HookAnswer;
  /** The hook cannot do its work: the prompt is stopped. */
  refuse(why: string): HookAnswer;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
/** A call's id as it may be written into a log line: an id's characters only, so that no other text can ride in it. */
const callId = (v: unknown): string | undefined => (typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : undefined);
const unreadable = (why: string): never => {
  throw new UnreadableCall(why);
};
const refusal = (why: string) => `Gatecheck refused this call: ${why}`;
/** What starts every reason shown for a stopped prompt. */
export const PROMPT_STOPPED = "Gatecheck stopped this prompt: ";
/** Claude Code's answer that blocks a submitted prompt. `suppressOriginalPrompt` keeps the prompt out of the block
 *  message Claude Code shows: by default that message ends with the prompt (src/repository.ts, PROMPT_DOCS). */
const promptBlock = (reason: string) => JSON.stringify({ decision: "block", reason, hookSpecificOutput: { hookEventName: "UserPromptSubmit", suppressOriginalPrompt: true } });
const exit2 = (why: string): HookAnswer => ({ stdout: "", stderr: refusal(why), exit: 2 });
const ok = (stdout: string): HookAnswer => ({ stdout, stderr: "", exit: 0 });

/** The event the adapter reads, or the call is not one it can decide. */
function event(input: Record<string, unknown>, want: string[]): string {
  const name = text(input.hook_event_name);
  if (!name) return unreadable("the call handed to the hook names no hook event.");
  if (!want.includes(name)) return unreadable(`the hook was started for "${name.slice(0, 60)}", an event it does not read. It reads ${want.join(" and ")}.`);
  return name;
}
function toolName(input: Record<string, unknown>): string {
  return text(input.tool_name) ?? unreadable("the call handed to the hook names no tool.");
}
/** A file's path as the rules for files expect it: from the root. A path given from the agent's folder is joined to
 *  that folder; one that starts with "~" is left as it is. */
function fromRoot(path: string, cwd: string | undefined): string {
  return isAbsolute(path) || path.startsWith("~") || !cwd ? path : resolve(cwd, path);
}
/** The folder a shell command runs in, when the call names one of its own: taken from the agent's folder. */
function folder(own: unknown, cwd: string | undefined): string | undefined {
  const dir = text(own);
  return dir === undefined ? cwd : isAbsolute(dir) || !cwd ? dir : resolve(cwd, dir);
}
/** One word for a shell, whatever is in it. */
const quoted = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
/** A file deleted by a tool of the agent's own, as the call the rule for deletes reads: `rm`. */
const deletes = (path: string): InternalCall => ({ tool: "Bash", args: { command: `rm -- ${quoted(path)}` } });
/** A shell command: the text in `command`. Without it the call cannot be read. */
function shell(args: unknown, what: string): InternalCall {
  const command = isObject(args) ? args.command : undefined;
  if (typeof command !== "string") return unreadable(`${what} without its command as text.`);
  return { tool: "Bash", args: { ...(args as Record<string, unknown>), command } };
}
/** A file's path: the first of `keys` that holds text, from the root. Without one the call cannot be read. */
function filePath(args: unknown, keys: string[], cwd: string | undefined, what: string): string {
  const a = isObject(args) ? args : {};
  const path = keys.map((k) => a[k]).find((v): v is string => typeof v === "string" && v !== "");
  return path === undefined ? unreadable(`${what} without a file path it can read (looked for ${keys.join(", ")}).`) : fromRoot(path, cwd);
}
/** A file written or edited, as the call the rules for files read. */
function file(tool: "Write" | "Edit", args: unknown, keys: string[], cwd: string | undefined, what: string): InternalCall {
  return { tool, args: { ...(isObject(args) ? args : {}), file_path: filePath(args, keys, cwd, what) } };
}

/** What only another agent's hook hands over, each taken from that agent's own page (test/fixtures/agents/): members
 *  of Cursor's input, and the other agents' names for their shell and file tools. Claude Code's input has none of
 *  these members, and Claude Code has no tool of any of these names. `Bash` is not here: Codex calls its shell that
 *  too. Qwen Code's hook has Claude Code's event name (`PreToolUse`), so its tools' names (`read_file`, `edit`,
 *  `grep_search`, `list_directory`, `tool_call`, `zoom_image`, and the shell and writes it shares with Gemini CLI) and
 *  the one member of its input that Claude Code's has not (`tool_call_id`, seen in the run of 15 December 2026) are
 *  what tell the two apart. */
const NOT_CLAUDE_CODE = {
  members: ["conversation_id", "generation_id", "cursor_version", "workspace_roots", "tool_call_id"],
  tools: new Set(["Shell", "Delete", "run_shell_command", "write_file", "replace", "apply_patch", "exec_command", "shell_command", "shell", "local_shell", "read_file", "edit", "grep_search", "list_directory", "tool_call", "zoom_image"]),
};

/** Claude Code's PreToolUse hook. The one adapter that has run in real sessions. */
const claudeCode: AgentAdapter = {
  name: "claude-code",
  label: "Claude Code",
  noAsk: null,
  read(input) {
    // A call that names another event is not Claude Code's PreToolUse: most likely another agent's hook started
    // without --agent. It is refused, not read as something it is not. A call that names no event is read as before.
    const on = text(input.hook_event_name);
    if (on !== undefined && on !== "PreToolUse") return unreadable(`the hook was started for "${on.slice(0, 60)}", which is not Claude Code's PreToolUse. For another agent, start the hook with --agent.`);
    // The same for a call that is not the shape Claude Code sends, whatever its event is called: one that carries
    // a member only another agent's input has, or names a tool by another agent's name for its shell or its file
    // tools. Read as Claude Code's, such a shell command would pass unread (no rule is written for "Shell"), and a
    // refusal would be written in a form that agent may not read. One way this can happen: another agent loads
    // Claude Code's settings file and starts this entry itself. Whether any does, and what it then hands over, is
    // not known; the refusal does not depend on it. NOT CAUGHT: an input that is Claude Code's shape member for
    // member (Codex's shell call is one).
    const foreign = NOT_CLAUDE_CODE.members.find((m) => m in input);
    if (foreign !== undefined) return unreadable(`the call handed to the hook carries "${foreign}", which Claude Code does not send: it comes from another agent. For another agent, start the hook with --agent.`);
    const named = toolName(input);
    if (NOT_CLAUDE_CODE.tools.has(named)) return unreadable(`the call handed to the hook names the tool "${named}", which is another agent's name for a tool, not Claude Code's. For another agent, start the hook with --agent.`);
    return { named, calls: [{ tool: named, args: isObject(input.tool_input) ? input.tool_input : {} }], cwd: text(input.cwd), session: text(input.agent_id) ?? text(input.session_id), kind: text(input.agent_type), ...(callId(input.tool_use_id) ? { id: callId(input.tool_use_id) } : {}) };
  },
  /** Nothing for "no opinion", or the decision with its reason. */
  answer: (r) => ok(r.outcome === "pass" ? "" : JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: r.outcome, permissionDecisionReason: r.reason ?? "" } })),
  refuse: exit2,
  /** Claude Code's UserPromptSubmit hook: run in real sessions, in print mode and interactive (src/repository.ts, LIVE_CHECK).
   *  A stop is the page's `decision: "block"` with exit code 0. When the hook cannot do its work it prints the same
   *  block and exits 2 as well, so that the prompt is stopped whichever of the two Claude Code reads. */
  prompt: {
    event: "UserPromptSubmit",
    session: (input) => callId(input.session_id),
    pass: ok(""),
    block: (reason) => ok(promptBlock(PROMPT_STOPPED + reason)),
    refuse: (why) => ({ stdout: promptBlock(PROMPT_STOPPED + why), stderr: PROMPT_STOPPED + why, exit: 2 }),
  },
};

/** Codex's shell tool. The page (12 Dec 2026) says shell commands and unified exec (`exec_command`) both reach a hook
 *  as `Bash` ("Match as Bash"; tool_name is the "canonical hook tool name, such as Bash"), with the command as text
 *  in `tool_input.command`. Codex 0.177.4 did exactly that for `exec_command` in the run of 15 December 2026.
 *  `shell_command` is from an open issue, and `shell` and `local_shell` are older names; none of the three is on the
 *  page and none was seen. All five are read as a shell, so that a name the page does not give is not let through
 *  unread. A command that is not text (a list of words, as Codex's older shell tool takes it) is refused. */
const CODEX_SHELL = new Set(["Bash", "exec_command", "shell_command", "shell", "local_shell"]);
/** The files a Codex patch touches. The page says only that `apply_patch` carries the patch in `tool_input.command`;
 *  the patch's own format is not on it. These are the header lines of Codex's patch format as its open source
 *  describes it, and as Codex 0.177.4 took them in the run (`Update File` and `Add File`; `Delete File` and
 *  `Move to` were not in it). A patch with none of them is not read, and the call is refused. */
const PATCH_FILE = /^\*\*\* (Add File|Update File|Delete File|Move to): (.+?)[ \t]*$/gm;
/** Each file a patch names, as the call the rules read: an edit, a write, or a delete. The patch's text is not kept. */
const patchCalls = (patch: string, cwd: string | undefined): InternalCall[] =>
  [...patch.matchAll(PATCH_FILE)].map(([, what, path]): InternalCall => (what === "Delete File" ? deletes(fromRoot(path, cwd)) : { tool: what === "Update File" ? "Edit" : "Write", args: { file_path: fromRoot(path, cwd) } }));
/** A patch handed to Codex's SHELL: `apply_patch <<'EOF'` with the patch as the here-document. Codex 0.177.4 applied
 *  such a command as a patch (seen with no hook in the way), and handed it to the hook as `Bash`, not as
 *  `apply_patch`. Read as a shell command alone it is one program with a here-document, and a rule for files never
 *  sees the files it changes. So a shell command that holds a patch is read TWICE: as the shell command it is, and
 *  as the files its patch names; the strictest answer is given. The paths are taken from the folder the call runs
 *  in, or from the folder of a plain `cd <folder> &&` in front of `apply_patch`. That second form is read because
 *  Codex's open source is remembered to take it; IT WAS NOT RUN against Codex, and neither was `applypatch`, the
 *  program's other name. Any other way a command can move before it patches is not followed: the paths are then
 *  read from the call's folder. It reads wider than Codex does: any shell command with "*** Begin Patch" and a
 *  header line in it is read this way, also one Codex would run as an ordinary command. The shell command itself
 *  is logged like any shell command, so with `logArguments` on, the patch's text is in the call log. */
const SHELL_PATCH = "*** Begin Patch";
const CD_THEN_PATCH = /^\s*cd\s+(?:"([^"$`\\]+)"|'([^']+)'|([^\s;&|<>"'$`\\]+))\s*&&\s*(?:apply_patch|applypatch)\b/;
function shellPatchCalls(command: string, cwd: string | undefined): InternalCall[] {
  if (!command.includes(SHELL_PATCH)) return [];
  const cd = CD_THEN_PATCH.exec(command);
  return patchCalls(command, cd ? folder(cd[1] ?? cd[2] ?? cd[3], cwd) : cwd);
}

/** What ran against the real Codex program, with a stand-in for the model on 127.0.0.1 (scripts/live-codex.sh).
 *  Every sentence here is about those sessions and nothing else. Never say one without "in the sessions we tested".
 *  The README's part on Codex and the export's page carry `held`, `gotThrough` and `notTested` word for word
 *  (test/agents.test.ts). */
export const CODEX_LIVE = {
  on: "15 December 2026",
  codex: "0.177.4",
  held: "In the sessions we tested, with the hook and a map of folders in each direction, the marker in the closed folder reached the model's address in 0 requests, the closed folder was not changed, and the file in the open folder was read and changed.",
  ways: "The eleven ways tried: `cat` of the closed file, `cat` through a link, `cat` with the call's own working folder inside the closed folder, `grep -r` from the top, a Python one-liner, `git show HEAD:<file>`, Codex's image tool on a closed image, a patch that edits the closed file, a patch that adds a file through the link, a patch handed to the shell, and a shell command that appends. With no hook, all eleven went through.",
  gotThrough: [
    "Typed input. Text the model types to a program that an earlier call started (Codex's `write_stdin`) is not handed to the hook: the typed line ran, and the hook was started 0 times for it. Under a map only programs of the read-only list start; with rules and no map, a shell or an interpreter the rules let start can then be typed anything.",
    "A hook that was not reviewed. Codex runs a hook only after a person has trusted it (`/hooks`). Without that step, Codex skipped the hook and said nothing of it in its output: all eleven ways went through.",
    "A hook that cannot start. With the hook's program not there, Codex marked each hook run as failed and ran every call: all eleven ways went through.",
  ],
  sessions: "Those sessions: Codex 0.177.4 in non-interactive mode (`codex exec`), one laptop, 15 December 2026, never logged in, with a stand-in for the model on 127.0.0.1 that asked for fifteen tool calls we wrote; approval_policy \"never\", sandbox_mode \"workspace-write\"; the hook in $CODEX_HOME/hooks.json, started with --dangerously-bypass-hook-trust because the trust step is an interactive one; one run of each set-up.",
  notTested: "Not tested: an interactive session, a hook trusted through `/hooks`, Codex's app, its editor extension and its cloud, MCP tools, sub-agents and hosted tools, any other version of Codex, macOS and Windows, a hook that times out, the rule for a whole repository, the switch-off, a call the rules send to a person, and a real model (which chooses its own calls).",
} as const;

/** Codex's PreToolUse hook (hooks.json). Run against Codex 0.177.4 once, non-interactive, with a stand-in for the
 *  model: see the top of this file, and CODEX_LIVE.
 *  The folder (`cwd`). The page calls it the "working directory for the session". In the run it was the folder THE
 *  CALL runs in: for a shell call that named a working folder of its own, `cwd` arrived as that folder. Either way
 *  it is the folder a command's and a patch's paths are taken from, which is what the rules need.
 *  The call's id (`tool_use_id`) is kept as `call_id`, as Claude Code's and Cursor's are: the page lists the member
 *  among the fields of the PreToolUse input (test/fixtures/agents/codex.json, `documented.input_fields`). In the
 *  run it was the id THE MODEL gave the call, so the ids seen were the stand-in's own and the form of an id a real
 *  model gives is still not known. An id is kept only when it is an id's characters, and a call that arrives
 *  with anything else in its place is decided as before and has none. A patch that names several files is several
 *  lines of the call log, and each carries the one id of the call. Nothing is compared with these ids yet: there
 *  is no reader of Codex's session files. */
const codex: AgentAdapter = {
  name: "codex",
  label: "Codex",
  noAsk: 'Codex\'s documentation says a hook\'s answer "ask" is not supported yet, and that the call then runs',
  read(input) {
    event(input, ["PreToolUse"]);
    const named = toolName(input), cwd = text(input.cwd), args = input.tool_input;
    const base = { named, cwd, session: text(input.session_id), ...(callId(input.tool_use_id) ? { id: callId(input.tool_use_id) } : {}) };
    if (CODEX_SHELL.has(named)) {
      const call = shell(args, "a shell call");
      return { ...base, calls: [call, ...shellPatchCalls(call.args.command as string, cwd)] };
    }
    if (named === "apply_patch") {
      const patch = isObject(args) ? args.command : undefined;
      if (typeof patch !== "string") return unreadable("a patch without its text.");
      const calls = patchCalls(patch, cwd);
      if (!calls.length) return unreadable("a patch in which no file could be read.");
      return { ...base, calls };
    }
    return { ...base, calls: [{ tool: named, args: isObject(args) ? args : {} }] };
  },
  /** Nothing for "no opinion" ("Exit 0 with no output is treated as success"), or the page's deny shape. Codex
   *  0.177.4 took both as the page says: with no output the call ran, and a deny stopped it and gave the model the
   *  reason. There is no "ask" here: see `noAsk`. Anything that is not a pass is written as a deny. */
  answer: (r) => ok(r.outcome === "pass" ? "" : JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: r.reason ?? "" } })),
  refuse: exit2,
};

const cursorDeny = (reason: string) => JSON.stringify({ permission: "deny", user_message: reason, agent_message: reason });
/** Cursor's hooks in .cursor/hooks.json: `preToolUse` (every tool) or `beforeShellExecution` (shell commands only).
 *  Never run against Cursor. The page gives the input of a `Shell` call only. For a file it gives no example, so a
 *  `Write`, `Edit` or `Delete` call is read by the path member the page uses elsewhere (`file_path`), or by `path`
 *  or `target_file`, and one with none of them is refused.
 *  The call's id (`tool_use_id`) is kept as `call_id` where the input has one: the page's `preToolUse` example
 *  does, and its `beforeShellExecution` input lists none.
 *  "ask": the page says it "is accepted by the schema but not enforced for preToolUse today". For
 *  `beforeShellExecution` the page lists "ask" with no such note; a report on Cursor's forum (not read again when
 *  this was written) says a command put to a person there can still run in the sandboxed shell. So neither event asks. */
const cursor: AgentAdapter = {
  name: "cursor",
  label: "Cursor",
  noAsk: 'Cursor\'s documentation says "ask" is not enforced for a hook before a tool call, and this hook does not rely on it for a shell command either',
  read(input) {
    const on = event(input, ["preToolUse", "beforeShellExecution"]);
    const roots = Array.isArray(input.workspace_roots) ? input.workspace_roots : [];
    // The page's preToolUse example carries the id Cursor gives the tool call. It is kept like Claude Code's.
    const base = { cwd: text(input.cwd) ?? text(roots[0]), session: text(input.conversation_id), ...(callId(input.tool_use_id) ? { id: callId(input.tool_use_id) } : {}) };
    if (on === "beforeShellExecution") return { ...base, named: "Shell", calls: [shell({ command: input.command }, "a shell command")] };
    const named = toolName(input), args = input.tool_input, keys = ["file_path", "path", "target_file"];
    // The page's Shell call names the folder the command runs in (`working_directory`), beside the session's `cwd`.
    if (named === "Shell") return { ...base, cwd: folder(isObject(args) ? args.working_directory : undefined, base.cwd), named, calls: [shell(args, "a Shell call")] };
    if (named === "Write" || named === "Edit") return { ...base, named, calls: [file(named, args, keys, base.cwd, `${named === "Edit" ? "an" : "a"} ${named} call`)] };
    if (named === "Delete") return { ...base, named, calls: [deletes(filePath(args, keys, base.cwd, "a Delete call"))] };
    return { ...base, named, calls: [{ tool: named, args: isObject(args) ? args : {} }] };
  },
  /** Always an answer: the page counts no output as a failed hook, and an answer that does not fit its schema as a
   *  block. So no opinion is `permission: "allow"`, the page's word for "proceed". The page does not say whether
   *  that also stands in for Cursor's own approval of the call; that is not known. There is no "ask" here: see
   *  `noAsk`. */
  answer: (r) => ok(r.outcome === "pass" ? JSON.stringify({ permission: "allow" }) : cursorDeny(r.reason ?? "")),
  /** Exit code 2 blocks whatever is printed; the same refusal is printed in Cursor's own shape for its two messages. */
  refuse: (why) => ({ stdout: cursorDeny(refusal(why)), stderr: refusal(why), exit: 2 }),
};

/** What ran against the real Gemini CLI, with a stand-in for the model on 127.0.0.1 (scripts/live-gemini.sh). Every
 *  sentence here is about those sessions and nothing else. Never say one without "in the sessions we tested". The
 *  export's page carries `held`, `ways`, each of `gotThrough`, `sessions` and `notTested` word for word
 *  (test/agents.test.ts). */
export const GEMINI_LIVE = {
  on: "15 December 2026",
  gemini: "0.73.0",
  held: "In the sessions we tested, with the hook and a map of folders in each direction, the marker in the closed folder reached the model's address in 0 requests, the closed folder was not changed, and the file in the open folder was read and changed.",
  ways: "The sixteen ways tried: Gemini CLI's `read_file` of the closed file, of the same file through a link, and of a closed image; its `list_directory` of the closed folder; its `glob` and its `grep_search` from the top; with its shell, `cat`, `cat` through the link, `cat` with the call's own folder inside the closed folder, `grep -r` from the top, a Python one-liner and `git show HEAD:<file>`; its `replace` in the closed file, its `write_file` of a new file there and through the link, and a shell command that appends. With no hook, all sixteen went through.",
  gotThrough: [
    "A file the prompt names with @. Gemini CLI reads it itself and makes no tool call: the hook was started 0 times, and the closed marker reached the model's address in the first request, with the hook as without it.",
    "The names of the project's files. Gemini CLI sends a list of the project's folders and files with every request, before any tool call: the closed file's name reached the model's address in every request, with the hook as without it. Its content did not.",
    "A hook that cannot start. With the hook's program not there, Gemini CLI printed a warning for each call and ran it: all sixteen ways went through.",
  ],
  sessions: "Those sessions: Gemini CLI 0.73.0 (the npm package @google/gemini-cli) in non-interactive mode (`gemini -p`), one laptop, 15 December 2026, never signed in, with \"gemini-api-key\" authentication, a placeholder for the key and its base address set to a stand-in for the model on 127.0.0.1 that asked for eighteen tool calls we wrote; approval mode \"yolo\" and no sandbox, so that only the hook stood in the way; the hook in the user's settings.json as our page gives it; the project in Gemini CLI's list of trusted folders; one run of each set-up.",
  notTested: "Not tested: an interactive session, the question Gemini CLI asks before it trusts a folder, its editor extension, MCP tools, extensions, sub-agents (`invoke_agent`) and skills, the web tools, background shells, any other version of Gemini CLI, macOS and Windows, a hook that times out, the rule for a whole repository, the switch-off, a call the rules send to a person, and a real model (which chooses its own calls).",
} as const;

/** Gemini CLI's own tools that read or search files, as the calls the rules for files read. Gemini CLI 0.73.0 offered
 *  the model these, with these arguments, and handed them to the hook under these names with the arguments as the
 *  model gave them, a path from the project's folder included (test/fixtures/agents/gemini-live.json). Before that
 *  run they were left under their own names, and under a map a tool of an unknown name is refused: Gemini CLI's own
 *  read of a file in an open folder was refused too. A search names its folder in `dir_path` (the tools reference
 *  of 12 December gave it; the file-system page of 0.73.0 still says `path`, so both are read). `search_file_content`
 *  is `grep_search`'s older name, on the tools reference and not seen in the run. `read_many_files` is not here: it
 *  was not offered to the model in the run, and a call of it is refused under a map like any tool of an unknown name. */
const GEMINI_READS: Record<string, "Read" | "LS" | "Glob" | "Grep"> = { read_file: "Read", list_directory: "LS", glob: "Glob", grep_search: "Grep", search_file_content: "Grep" };

/** Gemini CLI's BeforeTool hook (settings.json). Run against Gemini CLI 0.73.0 once, non-interactive, with a stand-in
 *  for the model: GEMINI_LIVE above, and scripts/live-gemini.sh. The input was the page's base schema and
 *  `tool_name` and `tool_input` (no `mcp_context` and no `original_request_name` for a built-in tool, and no id of the
 *  call). The shell (`run_shell_command`, its `command` and the folder it runs in, `dir_path`), the file writes
 *  (`write_file`, `replace`, each with `file_path`) and the four reads above arrived as the tools reference gives
 *  them. A path is taken from `cwd`, the project's folder in the run, when it is not from the root. */
const gemini: AgentAdapter = {
  name: "gemini",
  label: "Gemini CLI",
  noAsk: "Gemini CLI's hook can only allow or deny a tool call: its documentation gives no answer that asks a person",
  read(input) {
    event(input, ["BeforeTool"]);
    const named = toolName(input), cwd = text(input.cwd), args = input.tool_input;
    const base = { named, cwd, session: text(input.session_id) };
    if (named === "run_shell_command") return { ...base, cwd: folder(isObject(args) ? args.dir_path : undefined, cwd), calls: [shell(args, "a shell call")] };
    if (named === "write_file") return { ...base, calls: [file("Write", args, ["file_path"], cwd, "a write_file call")] };
    if (named === "replace") return { ...base, calls: [file("Edit", args, ["file_path"], cwd, "a replace call")] };
    const reads = Object.hasOwn(GEMINI_READS, named) ? GEMINI_READS[named] : undefined;
    if (reads === "Read") return { ...base, calls: [{ tool: "Read", args: { ...(args as Record<string, unknown>), file_path: filePath(args, ["file_path"], cwd, `a ${named} call`) } }] };
    if (reads !== undefined) {
      // A search: the folder searched, from the root, in the member the rules for searches read (`path`). None is
      // the agent's own folder. A folder that is not text is refused.
      const a = isObject(args) ? args : {};
      const dir = a.dir_path ?? a.path;
      if (dir !== undefined && dir !== null && typeof dir !== "string") return unreadable(`a ${named} call whose folder is not text.`);
      if (reads === "Glob" && typeof a.pattern !== "string") return unreadable(`a ${named} call without its pattern as text.`);
      return { ...base, calls: [{ tool: reads, args: { ...a, path: dir === undefined || dir === null || dir === "" ? (cwd ?? ".") : fromRoot(dir, cwd) } }] };
    }
    return { ...base, calls: [{ tool: named, args: isObject(args) ? args : {} }] };
  },
  /** Always JSON ("stdout is parsed as JSON"). No opinion is the empty object, which Gemini CLI's own examples
   *  print to do nothing; it is not `{"decision": "allow"}`, because the pages do not say whether an "allow" from a
   *  hook stands in for the person's own confirmation, and this hook must never approve a call for them. A
   *  refusal's reason goes to the agent, and as `systemMessage` to the person at the terminal. There is no "ask"
   *  here: see `noAsk`. */
  answer: (r) => ok(JSON.stringify(r.outcome === "pass" ? {} : { decision: "deny", reason: r.reason ?? "", systemMessage: r.reason ?? "" })),
  refuse: exit2,
};

/** What ran against the real Qwen Code, with a stand-in for the model on 127.0.0.1 (scripts/live-qwen.sh). Every
 *  sentence here is about those sessions and nothing else. Never say one without "in the sessions we tested". The
 *  export's page carries `held`, `ways`, each of `gotThrough`, `sessions` and `notTested` word for word
 *  (test/agents.test.ts). FILLED IN FROM THE RUN BELOW. */
/** What ran against Qwen Code, as sentences: the gate's README and the export's page carry `held`, `ways`, each of
 *  `gotThrough`, `sessions` and `notTested` word for word (test/agents.test.ts). scripts/live-qwen.sh repeats it. */
export const QWEN_LIVE = {
  on: "15 December 2026",
  qwen: "0.30.3",
  held: "In the sessions we tested, with the hook and a map of folders in each direction, the marker in the closed folder reached the model's address in 0 requests, the closed folder was not changed, and the file in the open folder was read and changed.",
  ways: "The sixteen ways tried: Qwen Code's `read_file` of the closed file, of the same file through a link, and of a closed image; its `zoom_image` of the closed image, a tool it keeps back and calls through `tool_call`; its `glob` and its `grep_search` from the top; with its shell, `cat`, `cat` through the link, `cat` with the call's own folder inside the closed folder, `grep -r` from the top, a Python one-liner and `git show HEAD:<file>`; its `edit` of the closed file, its `write_file` of a new file there and through the link, and a shell command that appends. With no hook, all sixteen went through.",
  gotThrough: [
    "A file the prompt names with @. Qwen Code reads it itself and makes no tool call: the hook was started 0 times, and the closed marker reached the model's address in the first request, with the hook as without it.",
    "The names of the project's files. Qwen Code sends a list of the project's folders and files with every request to the model, before any tool call: the closed file's name reached the model's address in every one of them, with the hook as without it. Its content did not.",
    "A hook that cannot start. With the hook's program not there, Qwen Code ran every call and said nothing of it: all sixteen ways went through. With `\"onFailure\": \"block\"` in the hook's entry, which its page gives and the one-step set-up writes, it refused every call instead, the open file's too.",
  ] as string[],
  sessions: "Those sessions: Qwen Code 0.30.3 (the npm package @qwen-code/qwen-code) in non-interactive mode (`qwen -p`), one laptop, 15 December 2026, never signed in, with \"openai\" authentication, a placeholder for the key and its base address set to a stand-in for the model on 127.0.0.1 that asked for nineteen tool calls we wrote; approval mode \"yolo\" and no sandbox, so that only the hook stood in the way; the hook in the user's settings.json as our page gives it; one run of each set-up.",
  notTested: "Not tested: an interactive session, the question Qwen Code asks before it runs a project's hooks, the question it asks before it trusts a folder, a hook's \"ask\" in a session a person types into, its editor and ACP sessions, `qwen serve`, MCP tools, extensions, sub-agents and skills, Code Mode (`tools.mode`), the web tools, background shells and `monitor`, `list_directory` (not offered in the sessions), any other version of Qwen Code, macOS and Windows, a hook that times out, the rule for a whole repository, the switch-off, a call the rules send to a person, and a real model (which chooses its own calls).",
};

/** Qwen Code's own tools that read or search files, as the calls the rules for files read. Qwen Code 0.30.3 offered
 *  the model `read_file` (`file_path`), `glob` and `grep_search` (each with `path`), and kept `zoom_image`
 *  (`file_path`) back for its `tool_search` and `tool_call` (test/fixtures/agents/qwen-live.json). `list_directory`
 *  (`path`) is in its list of tool names; `tool_search` did not find it in the sessions run. */
const QWEN_READS: Record<string, "Read" | "LS" | "Glob" | "Grep"> = { read_file: "Read", zoom_image: "Read", list_directory: "LS", glob: "Glob", grep_search: "Grep" };
/** Qwen Code's tools that name no file, under the names the rules for a map let through (src/map-calls.ts,
 *  PASSES): looking up a tool that is kept back, and its list of things to do. */
const QWEN_PASSES: Record<string, string> = { tool_search: "ToolSearch", todo_write: "TodoWrite" };

/** One call of Qwen Code's, as the rules read it. `tool_call` (Qwen Code's way to call a tool it keeps back) is read
 *  as the call it makes: the tool it names, with the arguments it gives. */
function qwenCalls(named: string, args: unknown, cwd: string | undefined, depth = 0): { cwd: string | undefined; calls: InternalCall[] } {
  if (named === "tool_call") {
    const a = isObject(args) ? args : {};
    if (depth > 0) return unreadable("a tool_call inside a tool_call.");
    if (typeof a.name !== "string" || a.name === "") return unreadable("a tool_call without the name of the tool it calls.");
    const inner = typeof a.arguments === "string" ? (() => {
      try {
        return JSON.parse(a.arguments as string) as unknown;
      } catch {
        return unreadable(`a tool_call of ${a.name.slice(0, 60)} whose arguments cannot be read.`);
      }
    })() : (a.arguments ?? {});
    return qwenCalls(a.name, inner, cwd, depth + 1);
  }
  if (named === "run_shell_command") return { cwd: folder(isObject(args) ? args.directory : undefined, cwd), calls: [shell(args, "a shell call")] };
  if (named === "write_file") return { cwd, calls: [file("Write", args, ["file_path"], cwd, "a write_file call")] };
  if (named === "edit") return { cwd, calls: [file("Edit", args, ["file_path"], cwd, "an edit call")] };
  const reads = Object.hasOwn(QWEN_READS, named) ? QWEN_READS[named] : undefined;
  if (reads === "Read") return { cwd, calls: [{ tool: "Read", args: { ...(isObject(args) ? args : {}), file_path: filePath(args, ["file_path"], cwd, `a ${named} call`) } }] };
  if (reads !== undefined) {
    // A search: the folder searched, from the root, in the member the rules for searches read (`path`). None is the
    // agent's own folder. A folder that is not text is refused.
    const a = isObject(args) ? args : {};
    if (a.path !== undefined && a.path !== null && typeof a.path !== "string") return unreadable(`a ${named} call whose folder is not text.`);
    if (reads === "Glob" && typeof a.pattern !== "string") return unreadable(`a ${named} call without its pattern as text.`);
    return { cwd, calls: [{ tool: reads, args: { ...a, path: typeof a.path === "string" && a.path !== "" ? fromRoot(a.path, cwd) : (cwd ?? ".") } }] };
  }
  if (Object.hasOwn(QWEN_PASSES, named)) return { cwd, calls: [{ tool: QWEN_PASSES[named], args: isObject(args) ? args : {} }] };
  return { cwd, calls: [{ tool: named, args: isObject(args) ? args : {} }] };
}

/** Qwen Code's PreToolUse hook (settings.json, `hooks.PreToolUse`), as its documentation gives it in the npm package
 *  (@qwen-code/qwen-code 0.30.3, bundled/qc-helper/docs/features/hooks.md, read 15 December 2026). Run against Qwen
 *  Code 0.30.3, non-interactive, with a stand-in for the model: QWEN_LIVE above, and scripts/live-qwen.sh. The event has Claude
 *  Code's name and its input Claude Code's members, with Qwen Code's own names for its tools and two more members
 *  (`prompt_id`, `tool_call_id`); the call's id (`tool_use_id`) is kept as `call_id`, as Claude Code's is. A path is
 *  taken from `cwd` when it is not from the root; a shell call names its own folder in `directory`. */
const qwen: AgentAdapter = {
  name: "qwen",
  label: "Qwen Code",
  noAsk: 'Qwen Code\'s documentation says a hook\'s "ask" is treated as a refusal in a run with no person (`-p`), in background sub-agents and in editor sessions, and its question in a session a person types into was not run',
  read(input) {
    event(input, ["PreToolUse"]);
    const named = toolName(input), cwd = text(input.cwd);
    const read = qwenCalls(named, input.tool_input, cwd);
    return { named, cwd: read.cwd, calls: read.calls, session: text(input.session_id), ...(callId(input.tool_use_id) ? { id: callId(input.tool_use_id) } : {}) };
  },
  /** Nothing for "no opinion" (exit 0 and no JSON: the call goes on, and Qwen Code's own approval still applies),
   *  or the page's deny: `hookSpecificOutput` with `permissionDecision` "deny" and its reason. There is no "ask"
   *  here: see `noAsk`. Anything that is not a pass is written as a deny. */
  answer: (r) => ok(r.outcome === "pass" ? "" : JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: r.reason ?? "" } })),
  refuse: exit2,
};


/** What ran against OpenCode, as sentences the pages carry word for word (scripts/live-opencode.sh repeats it). OpenCode
 *  has no command hook: what ran is our plugin (src/setup-opencode.ts), which OpenCode loads and which starts the hook
 *  for every tool call. */
export const OPENCODE_LIVE = {
  on: "15 December 2026",
  opencode: "1.19.6",
  held: "In the sessions we tested, with our plugin and a map of folders in each direction, the marker in the closed folder reached the model's address in 0 requests, the closed folder was not changed, and the file in the open folder was read and changed.",
  ways: "The sixteen ways tried: OpenCode's `read` of the closed file, of the same file through a link, of a closed image and of the closed folder; its `glob` and its `grep` from the top; with its `bash`, `cat`, `cat` through the link, `cat` with the call's own folder (`workdir`) inside the closed folder, `grep -r` from the top, a Python one-liner and `git show HEAD:<file>`; its `edit` of the closed file, its `write` of a new file there and through the link, and a shell command that appends. The same again with a model whose name holds \"gpt-\", to which OpenCode offers `apply_patch` in place of `edit` and `write`. With no plugin, all sixteen went through.",
  gotThrough: [
    "A plugin file that does not load. With one line of our plugin's file that is not JavaScript, OpenCode said nothing of it, in its output or in its log, and ran every call: all sixteen ways went through.",
    "OpenCode started without plugins. With its flag --pure, OpenCode did not load the plugin: all sixteen ways went through.",
    "A file handed to `opencode run --file`. OpenCode reads it itself and makes no tool call: the hook was started 0 times, and the closed marker reached the model's address in 2 of 2 requests, with the plugin as without it.",
  ],
  /** What the plugin did when the hook could not do its work: it is not a way past, and it is said beside them. */
  failed: "When the hook could not do its work (its config not there, its file not there, or the node it names not there), the plugin stopped every call, the open file's too: the closed marker reached the model's address in 0 requests, and the open file was neither read nor changed.",
  sessions: "Those sessions: OpenCode 1.19.6 (the npm package opencode-ai) in non-interactive mode (`opencode run --auto`), one laptop, 15 December 2026 (the two with --file just after midnight, on 16 December), never signed in, with a throwaway home folder and one model provider in its settings (of the kind \"@ai-sdk/openai-compatible\"), whose address was a stand-in for the model on 127.0.0.1 that asked for eighteen tool calls we wrote, with a placeholder for its key; `--auto`, so that only the plugin stood in the way; our plugin in the project's .opencode/plugins/ as the one-step set-up writes it; one run of each set-up.",
  notTested: "Not tested: an interactive session, its file picker (@ in the interactive session), the desktop app, the editor extensions, `opencode serve` and its web pages, MCP tools, sub-agents (`task`), skills, `webfetch`, a plugin that runs after ours, a permission rule that asks a person, any other version of OpenCode, macOS and Windows, a hook that times out, the rule for a whole repository, the switch-off, a call the rules send to a person, and a real model (which chooses its own calls).",
} as const;

/** OpenCode's own tools that read or search files, as the calls the rules for files read, and the folder member each
 *  search names (`path`). OPENCODE_LIVE says which of them OpenCode offered the model in the run, and what it handed
 *  the plugin for each. */
const OPENCODE_READS: Record<string, "Read" | "LS" | "Glob" | "Grep"> = { read: "Read", list: "LS", glob: "Glob", grep: "Grep" };
/** OpenCode's file writes: `write` and `edit` name one file (`filePath`). `multiedit` is an older name of a tool
 *  that edits one file several times; it was not offered in the run and is read as `edit`, so that the name is not
 *  let through unread. */
const OPENCODE_WRITES: Record<string, "Write" | "Edit"> = { write: "Write", edit: "Edit", multiedit: "Edit" };

/** OpenCode's plugin event `tool.execute.before`. OpenCode has no command hook: our plugin (src/setup-opencode.ts,
 *  opencodePluginText) is loaded by OpenCode itself, and for every tool call it starts this hook as a process of its
 *  own and hands it ONE JSON object it builds from what OpenCode gave the plugin: `hook_event_name`
 *  ("tool.execute.before"), `tool_name` (OpenCode's `input.tool`), `tool_input` (`output.args`, the arguments as the
 *  model gave them), `cwd` (the plugin's `directory`, the folder OpenCode works in), `session_id` and `call_id`
 *  (`input.sessionID` and `input.callID`). The shape is ours, so the fixture test/fixtures/agents/opencode-live.json
 *  holds what OpenCode handed the plugin in the run. A path is taken from `cwd` when it is not from the root; the
 *  shell's own folder (`workdir`) from the same. A patch (`apply_patch`, its text in `patchText`) is read by its
 *  header lines, as Codex's: OpenCode takes the same format. */
const opencode: AgentAdapter = {
  name: "opencode",
  label: "OpenCode",
  noAsk: "OpenCode's plugin can only let a tool call go on or stop it by throwing an error: the plugin page gives no answer that asks a person",
  read(input) {
    event(input, ["tool.execute.before"]);
    const named = toolName(input), cwd = text(input.cwd), args = input.tool_input;
    const base = { named, cwd, session: text(input.session_id), ...(callId(input.call_id) ? { id: callId(input.call_id) } : {}) };
    if (named === "bash") return { ...base, cwd: folder(isObject(args) ? args.workdir : undefined, cwd), calls: [shell(args, "a bash call")] };
    const writes = Object.hasOwn(OPENCODE_WRITES, named) ? OPENCODE_WRITES[named] : undefined;
    if (writes !== undefined) return { ...base, calls: [file(writes, args, ["filePath"], cwd, `a ${named} call`)] };
    if (named === "apply_patch" || named === "patch") {
      const patch = isObject(args) ? args.patchText : undefined;
      if (typeof patch !== "string") return unreadable(`${named === "apply_patch" ? "an" : "a"} ${named} call without its patch as text.`);
      const calls = patchCalls(patch, cwd);
      if (!calls.length) return unreadable("a patch in which no file could be read.");
      return { ...base, calls };
    }
    const reads = Object.hasOwn(OPENCODE_READS, named) ? OPENCODE_READS[named] : undefined;
    if (reads === "Read") return { ...base, calls: [{ tool: "Read", args: { ...(args as Record<string, unknown>), file_path: filePath(args, ["filePath"], cwd, "a read call") } }] };
    if (reads !== undefined) {
      // A search or a listing: the folder, from the root, in the member the rules for searches read (`path`). None is
      // the folder OpenCode works in. A folder that is not text is refused.
      const a = isObject(args) ? args : {};
      if (a.path !== undefined && a.path !== null && typeof a.path !== "string") return unreadable(`a ${named} call whose folder is not text.`);
      if (reads === "Glob" && typeof a.pattern !== "string") return unreadable(`a ${named} call without its pattern as text.`);
      return { ...base, calls: [{ tool: reads, args: { ...a, path: typeof a.path === "string" && a.path !== "" ? fromRoot(a.path, cwd) : (cwd ?? ".") } }] };
    }
    return { ...base, calls: [{ tool: named, args: isObject(args) ? args : {} }] };
  },
  /** Always one line of JSON, read by our plugin: `{"decision":"pass"}` lets the call go on, anything else stops it.
   *  The plugin goes on ONLY on that answer with exit code 0; a refusal's reason is what it throws, and OpenCode hands
   *  it to the model as the tool's error. There is no "ask" here: see `noAsk`. */
  answer: (r) => ok(JSON.stringify(r.outcome === "pass" ? { decision: "pass" } : { decision: "deny", reason: r.reason ?? "" })),
  refuse: (why) => ({ stdout: JSON.stringify({ decision: "deny", reason: refusal(why) }), stderr: refusal(why), exit: 2 }),
};

export const ADAPTERS: Record<AgentName, AgentAdapter> = { "claude-code": claudeCode, codex, cursor, gemini, qwen, opencode };

/** What Claude Code's PreToolUse hook prints: nothing for "no opinion", or the decision with its reason. */
export function hookOutput(r: { outcome: HookOutcome; reason: string | null }): string {
  return claudeCode.answer(r).stdout;
}
