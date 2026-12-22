// A rule for a whole repository: "no AI here", or "no AI here until the client approves".
//
// It is one member of the hook's config:
//   "repository": { "ai": "no", "reason": "...", "contact": "..." }
//   "repository": { "ai": "approval", "reason": "...", "contact": "...",
//                   "approval": { "by": "the client's head of engineering", "on": "2026-12-14", "until": "2027-01-31T00:00:00Z" } }
// A config without the member is decided as it always was: nothing here is looked at.
//   no        every prompt handed to the hook is stopped, and every tool call is refused.
//   approval  the same, until the config holds an approval that can be read and has not ended: who at the client
//             approved (a role, not a name), the day, and optionally the moment it ends (UTC). With one, the hook
//             decides as if the rule were not there.
// A rule that cannot be read stops everything, and so does an approval that cannot be read: a gate that fails open is
// not a gate.
//
// TWO PARTS, AND WHAT EACH DOES. The rule stops a prompt only where the coding agent hands the prompt to the hook
// before the model sees it. For Claude Code that is the `UserPromptSubmit` hook event (PROMPT_DOCS below). In the
// sessions we tested (LIVE_CHECK below) the hook alone was NOT enough: Claude Code still sent two small requests to
// the model's address, each holding the line the developer typed. With `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`
// set in the same settings (TRAFFIC_ENV) there were none. So the stop is two settings, written together by
// scripts/project-settings.ts and scripts/managed-settings.ts, and the hook says in its answer and in its log line
// whether it saw the second one. Never say "nothing is sent" of the hook alone, and never without "in the sessions
// we tested".
//
// THE PROMPT IS NEVER WRITTEN. The hook is handed the prompt's text and reads none of it: scripts/agent-hook.ts
// takes the event's name and the session's id from the input and drops the rest. No log line, no record, no reason
// and no error holds a word of it (test/repository.test.ts and test/no-network.test.ts, with a marker). Claude Code
// itself can keep a blocked prompt on the developer's disk (PROMPT_DOCS, "what a blocked prompt leaves behind").
//
// WHAT THIS DOES NOT STOP is NOT_SHOWN below. Node's own modules only, and none of them: the hook is a new process
// for every call and this is on its path.

/** The second part of the stop: the member of the settings' `env` that the live check needed beside the hook. */
export const TRAFFIC_ENV = "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC";
/** The hook event Claude Code hands a submitted prompt to, before the model sees it. */
export const PROMPT_EVENT = "UserPromptSubmit";

export interface RepositoryApproval {
  /** Who at the client approved: a role ("the client's head of engineering"), not a person's name. */
  by: string;
  /** The day the approval was given: YYYY-MM-DD. */
  on: string;
  /** Optional: the moment the approval ends, in UTC: YYYY-MM-DDTHH:MM:SSZ. From that moment on everything is stopped again. */
  until?: string;
}
export interface RepositoryRule {
  ai: "no" | "approval";
  /** Why, in the client's or the developer's own plain words. Shown to the person whose prompt is stopped. */
  reason: string;
  /** Who to ask: a role, a team's address or a ticket queue. Shown beside the reason. */
  contact: string;
  approval?: RepositoryApproval;
}

/** Why the rule stops, as a code. A log line and a record carry the code and never a text. A code is never taken
 *  away or given another meaning. */
export const STOP_CODES = ["no", "approval_missing", "approval_ended", "approval_unreadable", "rule_unreadable"] as const;
export type StopCode = (typeof STOP_CODES)[number];
export const isStopCode = (v: unknown): v is StopCode => typeof v === "string" && (STOP_CODES as readonly string[]).includes(v);
/** Each code in a few words: for a rule's label in the log ("Bash (repository rule: no AI)") and for a count. */
export const STOP_WORDS: Record<StopCode, string> = {
  no: "no AI",
  approval_missing: "no approval yet",
  approval_ended: "the approval ended",
  approval_unreadable: "an approval that cannot be read",
  rule_unreadable: "a rule that cannot be read",
};

export interface RepositoryStop {
  code: StopCode;
  /** What is shown, after "Gatecheck stopped this prompt: " or "Gatecheck refused this call: ". It is made from the
   *  rule's own words and from nothing else: never from a prompt or a call. */
  why: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** One line of at most `max` characters, from a text of the config. */
const line = (v: string, max: number) => v.replace(/\s+/g, " ").trim().slice(0, max);
/** The same, ended as a sentence. */
const sentence = (v: string, max: number) => line(v, max).replace(/([^.!?])$/, "$1.");
const words = (v: unknown, max: number): string | null => (typeof v === "string" && line(v, max) !== "" && v.length <= 4 * max ? line(v, max) : null);

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MOMENT_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z$/;
/** A calendar day as the milliseconds of its start in UTC, or null when the text is not a day that exists. */
function dayStart(text: unknown): number | null {
  const m = typeof text === "string" ? DAY.exec(text) : null;
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(ms).toISOString().slice(0, 10) === text ? ms : null;
}
/** The earliest a calendar day begins anywhere: 14 hours before it begins in UTC. An approval dated today by a
 *  developer east of Greenwich is not held up until UTC reaches that day. */
const EARLIEST_ZONE_MS = 14 * 3_600_000;

/** What is wrong with an approval, in a few words, or null when it reads. Whether it has ended is not asked here. */
export function approvalProblem(v: unknown): string | null {
  if (!isObject(v)) return "it is not an object";
  for (const key of Object.keys(v)) if (!["by", "on", "until"].includes(key)) return `it has a member this version does not know: ${line(key, 40)}`;
  if (words(v.by, 120) === null) return '"by" is missing: write who at the client approved, as a role';
  if ((v.by as string).includes("@")) return '"by" holds an address: write a role, not a name or an address';
  const on = dayStart(v.on);
  if (on === null) return '"on" is not a day written as YYYY-MM-DD';
  if (v.until !== undefined) {
    const until = typeof v.until === "string" && MOMENT_UTC.test(v.until) ? Date.parse(v.until) : NaN;
    if (Number.isNaN(until)) return '"until" is not a moment in UTC written as YYYY-MM-DDTHH:MM:SSZ';
    if (until <= on - EARLIEST_ZONE_MS) return '"until" is before the day in "on"';
  }
  return null;
}

/** What is wrong with a rule, in a few words, or null when it reads. An approval inside it is not looked at here. */
export function ruleProblem(v: unknown): string | null {
  if (!isObject(v)) return "it is not an object";
  for (const key of Object.keys(v)) if (!["ai", "reason", "contact", "approval"].includes(key) && !key.startsWith("_")) return `it has a member this version does not know: ${line(key, 40)}`;
  if (v.ai !== "no" && v.ai !== "approval") return '"ai" is neither "no" nor "approval"';
  if (words(v.reason, 500) === null) return '"reason" is missing or too long (at most 500 characters)';
  if (words(v.contact, 200) === null) return '"contact" is missing or too long (at most 200 characters)';
  if (v.ai === "no" && v.approval !== undefined) return '"ai" is "no" and an approval stands beside it: with "no" nothing is approved. Write "approval" if the client can approve';
  return null;
}

/** Where an approval stands at `at`, as a stop code, or null when it holds. `undefined` is an approval not given yet.
 *  The map of folders asks the same question of each folder, so there is one answer. */
export function approvalStop(v: unknown, at: Date): Extract<StopCode, "approval_missing" | "approval_unreadable" | "approval_ended"> | null {
  if (v === undefined) return "approval_missing";
  if (approvalProblem(v) !== null) return "approval_unreadable";
  const a = v as RepositoryApproval;
  if (at.getTime() < dayStart(a.on)! - EARLIEST_ZONE_MS) return "approval_unreadable";
  return a.until !== undefined && at.getTime() >= Date.parse(a.until) ? "approval_ended" : null;
}

/** Whether the rule stops everything at `at`, and why. null: there is no rule, or the client's approval holds.
 *  `rule` is the config's `repository` member as read; pass `undefined` only when the config has no such member. */
export function repositoryStop(rule: unknown, at: Date): RepositoryStop | null {
  if (rule === undefined) return null;
  const bad = ruleProblem(rule);
  if (bad !== null) return { code: "rule_unreadable", why: `the rules file holds a "repository" rule that cannot be read (${bad}), and a rule that cannot be read stops everything. Whoever keeps the rules file can mend it.` };
  const r = rule as RepositoryRule;
  const tail = `Reason given: ${sentence(r.reason, 500)} Who to ask: ${sentence(r.contact, 200)}`;
  if (r.ai === "no") return { code: "no", why: `no AI may be used in this repository. ${tail}` };
  if (r.approval === undefined) return { code: "approval_missing", why: `AI may be used in this repository only after the client approves, and the rules file holds no approval yet. ${tail}` };
  const problem = approvalProblem(r.approval);
  if (problem !== null) return { code: "approval_unreadable", why: `AI may be used in this repository only after the client approves, and the approval in the rules file cannot be read (${problem}). ${tail}` };
  const a = r.approval;
  if (at.getTime() < dayStart(a.on)! - EARLIEST_ZONE_MS) return { code: "approval_unreadable", why: `AI may be used in this repository only after the client approves, and the approval in the rules file is dated ${a.on}, a day that has not begun anywhere yet. ${tail}` };
  if (a.until !== undefined && at.getTime() >= Date.parse(a.until)) return { code: "approval_ended", why: `AI may be used in this repository only while the client's approval holds, and it ended at ${a.until}. ${tail}` };
  return null;
}

/** The rule in one sentence, for the command that checks a set-up. */
export function ruleSentence(rule: unknown, at: Date): string {
  if (rule === undefined) return 'no "repository" rule: the hook decides tool calls by its rules and stops no prompt';
  const stop = repositoryStop(rule, at);
  if (stop !== null) return `a "repository" rule that stops every prompt and refuses every tool call now (${STOP_WORDS[stop.code]})`;
  const a = (rule as RepositoryRule).approval!;
  return `a "repository" rule with an approval that holds now (by ${line(a.by, 120)}, on ${a.on}${a.until ? `, until ${a.until}` : ", with no end"}): the hook decides as if the rule were not there`;
}

/** Said to the person whose prompt is stopped when the hook did not see the second part of the stop. */
export const HOOK_ALONE = `The second part of this set-up was not seen by the hook (${TRAFFIC_ENV} in the settings' "env"). In the sessions we tested, Claude Code then still sent the line that was typed to the model's address, in two small requests, before this stop. To see what is missing: node gate/scripts/project-settings.ts --check <the project folder>.`;

/** The sentences of Claude Code's documentation the stop rests on, each with the page it is on. Read on
 *  14 December 2026. A sentence is given as the page shows it; a link inside one is left out. */
export const PROMPT_DOCS: { url: string; about: string; quote: string }[] = [
  { url: "https://code.claude.com/docs/en/hooks", about: "when the hook is started", quote: "Runs when a prompt is submitted, before Claude processes it." },
  { url: "https://code.claude.com/docs/en/hooks", about: "what is handed to it", quote: "In addition to the common input fields, UserPromptSubmit hooks receive the `prompt` field containing the submitted text." },
  { url: "https://code.claude.com/docs/en/hooks", about: "how a hook stops a prompt", quote: "To block a prompt, return a JSON object with `decision` set to `\"block\"`" },
  { url: "https://code.claude.com/docs/en/hooks", about: "who sees the reason", quote: "Shown to the user when `decision` is `\"block\"`. Not added to context, except when the hook blocks Code Mode output before v2.1.328" },
  { url: "https://code.claude.com/docs/en/hooks", about: "the event has no matcher", quote: "`UserPromptSubmit`, `PostToolBatch`, `Stop`, `TeammateIdle`, `TaskCreated`, `TaskCompleted`, `WorktreeCreate`, `WorktreeRemove`, `MessageDisplay` | no matcher support | always fires on every occurrence" },
  { url: "https://code.claude.com/docs/en/hooks", about: "a hook that is too slow lets the prompt through unless told otherwise", quote: "Apart from a command hook you run with `async: true`, a `UserPromptSubmit` command, HTTP, or MCP tool hook that reaches its timeout is canceled and its output, including any `additionalContext`, is discarded. The prompt still reaches Claude without that context. To block the prompt instead, set `onFailure: \"block\"`." },
  { url: "https://code.claude.com/docs/en/hooks", about: "a hook that fails, with `onFailure` set to block", quote: "With `\"block\"` set, a failure does what exit code 2 does on that event, except on `PermissionRequest`, where it denies the request. For example, a `PreToolUse` failure blocks the tool call and a `UserPromptSubmit` failure blocks the prompt." },
  { url: "https://code.claude.com/docs/en/hooks", about: "the block message and the prompt", quote: "By default the block message shown to the user ends with `Original prompt:` and the submitted prompt. To leave the prompt out of the message, print JSON with `\"suppressOriginalPrompt\": true` inside `hookSpecificOutput`, whether the hook blocks with `decision: \"block\"` or by exiting 2." },
  { url: "https://code.claude.com/docs/en/hooks", about: "what a blocked prompt leaves behind on the developer's disk", quote: "Either way, the prompt can still appear in local files such as the session transcript and your prompt history. A blocking hook isn't a way to keep a secret off disk." },
  { url: "https://code.claude.com/docs/en/hooks", about: "prompts nobody typed reach the hook too", quote: "`UserPromptSubmit` hooks don't fire only on prompts you type." },
  { url: "https://code.claude.com/docs/en/hooks", about: "the hook's environment is Claude Code's", quote: "Handlers run in the current directory with Claude Code's environment." },
  { url: "https://code.claude.com/docs/en/env-vars", about: `what ${TRAFFIC_ENV} is documented to switch off`, quote: "Set to any non-empty value, such as `1`, to disable nonessential network traffic: auto-updates, telemetry, error reporting, the `/feedback` command, Claude-drafted feedback, release notes, the PR and MR status badge checks, and availability checks such as the fast mode check." },
  { url: "https://code.claude.com/docs/en/env-vars", about: "a value of 0 does not switch it back on", quote: "**Setting it to `0` or `false` still disables this traffic**, unlike most on/off variables; unset the variable to allow it again." },
];

/** What the documentation read on that day does NOT say. Written out so that nobody takes silence for a yes. */
export const PROMPT_DOCS_DO_NOT_SAY = [
  `that ${TRAFFIC_ENV} stops the small requests that hold the typed line when a hook blocks the prompt: the variable's row lists updates, telemetry, error reporting, feedback, release notes and availability checks. That it stopped them is what the live check saw, in the sessions it ran, and nothing more`,
  "what Claude Code sends to the model's address before the first prompt of an interactive session",
] as const;

/** What was run, by whom, and what was seen. Counts of requests that reached a counter put in place of the model's
 *  address on the same machine (127.0.0.1), so no real request was made. */
export const LIVE_CHECK = {
  on: "14 December 2026",
  with: "Claude Code 2.1.318, print mode (-p), the small model, one laptop, a throwaway folder with one file, the project's own settings only (--setting-sources project,local)",
  how: "scripts/live-no-ai.sh, which a person starts: it is not part of the tests",
  again: "40 more sessions by hand on the same day and laptop, on Claude Code 2.1.318 and 2.1.346, in print mode and interactive (two prompts in each interactive session, in a terminal made by a program, with a key that is not a key): with both parts no typed line reached the counter in any of 16 sessions, and no request of any kind in the 8 of them where every kind was counted; with the hook alone the typed line went out in 3 of 4 print-mode sessions on 2.1.318 and in none of the other 12; the table is in examples/no-ai/README.md",
} as const;

/** What the live check did not show. Said wherever the stop is described, and by the command that checks a set-up. */
export const NOT_SHOWN = [
  "The editor extension, and an interactive session with a real sign-in: the interactive sessions that were run had a key that is not a key and a settings folder of their own.",
  "A prompt sent while another is running.",
  "A sub-agent started in another folder that reads this one, and any session started in another folder: a session started in the folder above this one does not load this project's settings, so nothing here stops it.",
  "Other AI tools. Codex, Cursor, Gemini CLI, Qwen Code and OpenCode are not stopped at the prompt: for them the rule refuses tool calls only, and that was never run against the real tools.",
  "What Claude Code sends to other addresses (updates, telemetry). Only the model's address was counted.",
  "Whoever can edit the project's settings file can take both parts out. Managed settings (gate/scripts/managed-settings.ts) are harder to take out; they stop an edit of the developer's own files and not an administrator.",
  "Claude Code can keep a blocked prompt on the developer's own disk (its session file, its prompt history). The hook writes none of it; it does not remove what Claude Code wrote.",
  "Any Claude Code but the two versions that were run (2.1.318 and 2.1.346).",
] as const;
