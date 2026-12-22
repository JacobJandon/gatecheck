// The calls the hook never saw (src/unseen.ts): the hook's call log compared with Claude Code's own session files.
// In the tests that play a session, the REAL hook command is started for each call the way Claude Code starts it
// (the call as JSON on its input, with the call's id as Claude Code's documentation gives it), or is not started for
// a call the hook is to miss; the session files are then written for the same calls, and the real command that
// makes a record, with its --sessions, makes the record.
//
// WHAT THIS DOES NOT SHOW. The session files are fixtures: built by hand in the shape of Claude Code 2.1.341's own
// files and of its hook documentation (test/session-fixtures.ts says where each member comes from), not captured
// from a session. That the id Claude Code hands the hook is the id its session file holds for the same call is
// what the documentation gives, and is not shown by a fixture. Nothing here stops a developer from deleting or
// editing the session files: the comparison raises the bar and is not proof.
// SINCE 15 DECEMBER 2026 the tests of this file that make a record are in the file of the same name ending
// -record.test.ts, word for word. They need the half that makes a record, which is not in the open set. What the
// words above say of a made record is held there, and here only what needs no record made.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ed25519 } from "@noble/curves/ed25519";
import { clientReportSigningBytes, loadOrCreateReportKey } from "../src/record-check.ts";
import { readSessionFolder } from "../src/unseen.ts";
import { callId, hookInput, play, read, writeSessionFiles, type FileCall, type Played } from "./session-fixtures.ts";
import { hybridSigJson } from "../src/hybrid.ts";

type Json = Record<string, any>;
const HOOK = fileURLToPath(new URL("../scripts/agent-hook.ts", import.meta.url));
const run = (args: string[], input = "") => spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", ...args], { encoding: "utf8", input });
const SUB = { id: "a61f20c3d9e4b7a05", type: "Explore" };
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
function resigned(p: Played, report: Json, change: (r: Json) => void): Json {
  const next = structuredClone(report);
  change(next);
  const key = loadOrCreateReportKey(join(p.state, "client-report-key.json"));
  return { report: next, signature: hybridSigJson(key.secret, clientReportSigningBytes(next)) };
}


// ── the comparison itself, on lines and files written here ──────────────────────────────────────────────────────
const T0 = Date.UTC(2026, 11, 8, 14, 0, 0);
const at = (ms: number) => new Date(T0 + ms).toISOString();
/** A line of the hook's call log as an older hook wrote it (no call id), or with one. */
const hookLine = (ms: number, name: string, more: Json = {}) => JSON.stringify({ at: at(ms), caller: "coding agent (main session)", session: "s1", coding_agent: "claude-code", ...more, request: { jsonrpc: "2.0", method: "tools/call", params: { name, arguments: {} } } });
const fileCall = (ms: number, tool: string, lasts: number | null, more: Partial<FileCall> = {}): FileCall => ({ id: callId(), tool, input: { file_path: "/x" }, at: at(ms), ...(lasts === null ? {} : { resultAt: at(ms + lasts) }), ...more });
function sessionOf(calls: FileCall[]) {
  const project = join(mkdtempSync(join(tmpdir(), "gate-unseen-")), "project");
  writeSessionFiles(project, calls);
  return readSessionFolder(project);
}
const TO = T0 + 3_600_000;

test("the hook keeps the call's id only when it is an id: letters, digits, `-` and `_`, at most 128; anything else that arrives in its place is not written into the log", () => {
  const p = play([read(1)]);
  const ids = ["toolu_01A-b_9", "x".repeat(128), "x".repeat(129), "rm -rf SESSION-ID-TEXT", "toolu_01\nnext", "", 42, null, { id: "toolu_01Object" }];
  for (const id of ids) {
    const r = run([HOOK, p.cfgAt], JSON.stringify({ ...hookInput({ id: "unused", tool: "Read", input: { file_path: "/x" } }, p.project), tool_use_id: id }));
    assert.deepEqual([r.status, r.stderr], [0, ""]);
  }
  const lines = readFileSync(join(p.state, "calls.jsonl"), "utf8").split("\n").filter(Boolean).slice(1).map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.call_id), ["toolu_01A-b_9", "x".repeat(128), undefined, undefined, undefined, undefined, undefined, undefined, undefined]);
  assert.equal(readFileSync(join(p.state, "calls.jsonl"), "utf8").includes("SESSION-ID-TEXT"), false);
  // Of the other four agents' adapters, Codex's, Cursor's and Qwen Code's keep the id too (Codex's and Qwen Code's
  // pages list the member among their PreToolUse input's fields, Cursor's shows one in its preToolUse example);
  // Gemini CLI's keeps none. Nothing
  // is compared with Codex's or Cursor's: the comparison leaves out every line that names another agent.
  for (const agent of ["codex", "cursor", "gemini", "qwen"]) {
    const f = JSON.parse(readFileSync(new URL(`./fixtures/agents/${agent}.json`, import.meta.url), "utf8"));
    const r = run([HOOK, p.cfgAt, "--agent", agent], JSON.stringify({ ...f.base, ...f.unmarked[0].input, tool_use_id: "toolu_01Other" }));
    assert.equal(r.status, 0, `${agent}: ${r.stderr}`);
  }
  const others = readFileSync(join(p.state, "calls.jsonl"), "utf8").split("\n").filter(Boolean).slice(-4).map((l) => JSON.parse(l));
  assert.deepEqual(others.map((l) => [l.coding_agent, l.call_id]), [["codex", "toolu_01Other"], ["cursor", "toolu_01Other"], ["gemini", undefined], ["qwen", "toolu_01Other"]]);
});
