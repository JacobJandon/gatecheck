// The Gate as a "before a tool runs" hook of a coding agent. One process per call. A set-up names
// scripts/agent-hook.mjs, which starts this file (and says why it stands in front). Started by itself it works the same:
//   node scripts/agent-hook.ts <hook-config.json> [--agent claude-code|codex|cursor|gemini|qwen|opencode]
// The call arrives as JSON on the input stream. --agent says which agent started the hook, and so how the call is
// read and how the answer is written (src/agents.ts); without it the agent is Claude Code. It must be there for the
// other five: a call of Codex's read as Claude Code's could be answered "ask", which Codex does not hold. Anything
// else on the command line (a flag it does not know, a second path, --agent twice) refuses every call, so that a
// mistyped --agent is not quietly read as Claude Code. ONLY the Claude Code adapter has run in a real session. The
// Codex adapter ran once against Codex 0.177.4, the Gemini CLI adapter once against Gemini CLI 0.73.0, the Qwen Code
// adapter once against Qwen Code 0.30.3, and the OpenCode adapter once against OpenCode 1.19.6 (through our plugin,
// src/setup-opencode.ts), each non-interactive, with a stand-in for the model (src/agents.ts says what got through).
// Cursor: written from documentation, never run against the tool.
// In Claude Code's settings file:
//   { "hooks": { "PreToolUse": [ { "matcher": "*", "hooks": [ { "type": "command",
//       "command": "node /path/to/gate/scripts/agent-hook.mjs /path/to/hook-config.json", "timeout": 20 } ] } ] } }
// For the other five: README, "The same hook for Codex, Cursor, Gemini CLI, Qwen Code and OpenCode".
// What it answers: no opinion, "ask" (the person at the keyboard confirms) or "deny", in the agent's own form. Only
// Claude Code's hook can put a call to a person; for the other five a call your policy sends to a person is refused.
// If it cannot do its work (no config, a config that does not parse, a call it cannot read, an agent it does not
// know) it refuses the call and exits 2: a gate that fails open is not a gate. To take it out, remove the hook from
// the settings file.
// The check itself is offline. It makes a network call only if YOUR config asks for one: `passport.refresh` fetches a
// newer passport, `report` tells the owner's console what was decided (without the command, unless you ask for it),
// `witness` files the heads of the two logs (a line number and a digest each, never a line) with a witness, and
// `registrarHeads` logs the decision log's head (the same three things and the line's time) at an AINRA registrar.
// With none of the four set it sends nothing: test/no-network.test.ts runs this file for all four agents with every
// way to the network trapped, and then with each setting on, reading what was sent. What that test does not show is
// said at its top, and in docs/what-we-collect.md.
// With a `state` folder it writes a line for every call and one for every decision, each signed as it is written
// (src/lines.ts) with the key in <state>/client-report-key.json, which it makes on its first call and never prints.
// Each line names the agent it came from ("coding_agent"), so one state folder can serve all four.
// Each line also names the rules it was decided under ("rules"): the SHA-256 of the canonical form of this config's
// `policy` and `tools` (src/rules.ts), and of nothing else in it. It is a hash of the rules, not of the call, so it is
// written with `logArguments: false` too. The config is read anew for every call, so a change to the rules shows from
// the next call on as another fingerprint. It shows which rules were loaded for the lines that were written, not that
// the hook was started for every call.
// A SUBMITTED PROMPT. For Claude Code the same command also answers the `UserPromptSubmit` event, which hands a
// prompt to a hook before the model sees it:
//   { "hooks": { "UserPromptSubmit": [ { "hooks": [ { "type": "command", "command": "node", "args": [...], ... } ] } ] } }
// With no `repository` rule in the config (src/repository.ts) it answers nothing and writes nothing: the prompt goes
// on. With a rule that stops, it answers `decision: "block"` with the rule's reason and contact, and with a `state`
// folder writes ONE signed line into decisions.jsonl: the time, `"event": "prompt"`, `"decision": "stopped"`, why as
// a code, whether this process saw the second part of the stop in its environment (`"traffic_setting"`), the
// session's id, the agent and the rules' fingerprint. NOTHING OF THE PROMPT IS READ OR WRITTEN: the event's name and
// the session's id are taken from the input and the rest is dropped; no reason, no error and no line holds a word of
// it. The hook alone does not keep the typed line from the model's address: see src/repository.ts for the two parts
// and for what was run. scripts/project-settings.ts and scripts/managed-settings.ts write both parts together. Any
// other event, and a prompt event of another agent, is refused as before. A stopped prompt is not reported to the
// owner's console (`report`): that report is made for tool calls.
// A MAP OF FOLDERS. With a `map` in the config (src/map.ts, src/map-calls.ts) the map file is read anew for every
// call, and a tool call must pass the map and the rules. A call the map refuses is answered "deny" with the map's own
// words, which can name a folder of the map and never the path, the command or the pattern that was asked about.
// With a `state` folder, the line of the call log says what the map said of the call, as numbers and a code:
//   "map": { "fingerprint": "<the map's own>", "read": [0, 3], "change": [], "refused": "folder_no", "entry": 1 }
// (0 is the map's `rest`, n is entry n of its folders), and a refused call has a line in the decision log with
// `"map": "<code>"`. A map that cannot be read, and a map that opens no folder today, also stop a prompt handed to
// the hook, like a rule for the whole repository; that line says `"map": "<code>"` where the other says
// `"repository"`. The hook's own config, its state folder and its key are never changed by an agent under a map.
// MARKERS IN CLOSED FOLDERS. Where `setup.ts --tripwire` put them (src/tripwire.ts), the hook reads
// `.gatecheck/tripwires.json` beside the map for every call: the SHA-256 of each marker, never a marker. A call whose
// input, read whole as the agent handed it, holds the marker of a folder the map closes at that moment is refused with
// the map's code `tripwire`. Its call line keeps NO argument ("arguments_kept": false), whatever `logArguments` says,
// and the owner's console gets no command or path of it: a call that carries a marker carries closed content. Each
// call line under such a map says how many markers were armed ("map": { ..., "tripwires": n }). A tripwires file that
// cannot be read arms nothing, and the hook says so on its error stream; it refuses nothing for that.
// See README, "In front of a coding agent".
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { Verifier as PassportVerifier } from "@ainra/middleware";
import { ADAPTERS, isAgentName, type AgentAdapter, type AgentCall, type HookAnswer } from "../src/agents.ts";
import { HOOK_ALONE, STOP_WORDS, TRAFFIC_ENV, repositoryStop } from "../src/repository.ts";
import type { HookConfig } from "../src/hook.ts";
import { MAP_CODE_WORDS, writtenTwice, type ProjectMap } from "../src/map.ts";
import { QWEN_INSTRUCTIONS, denyRulesAt, loadMap, mapLogSummary, mapWholeStop, qwenBase } from "../src/map-calls.ts";
import { isMissing } from "../src/packages.ts";
import { loadTripwires } from "../src/tripwire.ts";
import { rulesFingerprint } from "../src/rules.ts";

const argv = process.argv.slice(2);
const agentAt = argv.indexOf("--agent");
const agentName = agentAt >= 0 ? argv[agentAt + 1] : "claude-code";
const adapter: AgentAdapter | null = isAgentName(agentName) ? ADAPTERS[agentName] : null;
const end = (a: HookAnswer): never => {
  if (a.stdout) console.log(a.stdout);
  if (a.stderr) console.error(a.stderr);
  process.exit(a.exit);
};
// Exit code 2 refuses the call in all four agents; an agent the hook knows also gets the refusal in its own form.
// Once the input is known to be a submitted prompt, the refusal is written in the form that stops a prompt.
let onPrompt = false;
const refuse = (why: string): never => end(onPrompt && adapter?.prompt ? adapter.prompt.refuse(why) : adapter ? adapter.refuse(why) : { stdout: "", stderr: `Gatecheck refused this call: ${why}`, exit: 2 });
// Anything that goes wrong before the answer is written refuses the call with exit code 2: a hook that fails any
// other way is let through by the agent (src/agents.ts). After the answer is written, nothing may change it.
let answered = false;
process.on("uncaughtException", (e) => {
  if (!answered) refuse(`the hook failed (${(e as Error)?.message ?? e}).`);
  console.error(`Gatecheck: the hook failed after it had answered (${(e as Error)?.message ?? e}). The answer stands.`);
  process.exit(0);
});
if (!adapter) refuse(`--agent names an agent the hook does not know (${String(agentName).slice(0, 40)}). It knows ${Object.keys(ADAPTERS).join(", ")}.`);
const agent = adapter!;
// The command line is one config path and, at most once, --agent with its name. Anything else refuses the call: a
// mistyped flag must not leave the hook reading another agent's calls as Claude Code's.
const rest = argv.filter((_a, i) => agentAt < 0 || (i !== agentAt && i !== agentAt + 1));
const stray = rest.find((a) => a.startsWith("-"));
if (stray !== undefined) refuse(`the hook was started with something it does not know (${stray.slice(0, 40)}). It takes a config file and --agent ${Object.keys(ADAPTERS).join("|")}.`);
if (rest.length > 1) refuse(`the hook was started with more than a config file and --agent (${rest[1].slice(0, 40)}).`);
const configAt = rest[0];
if (!configAt) refuse("the hook was started without a config file.");
// What the agent hands over is read before the config, so that a config that cannot be read stops a submitted
// prompt in the form that stops a prompt. A parse error's own words are never printed: they quote the input.
let input: unknown;
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch {
  refuse("the call handed to the hook was not JSON.");
}
if (typeof input !== "object" || input === null || Array.isArray(input)) refuse("the call handed to the hook was not a JSON object.");
// Is this a prompt the agent hands over before the model sees it? Only the event's name is looked at. From here on
// nothing of the prompt is read: its session's id is taken, and the input is let go.
onPrompt = adapter!.prompt !== undefined && (input as Record<string, unknown>).hook_event_name === adapter!.prompt.event;
const promptSession = onPrompt ? adapter!.prompt!.session(input as Record<string, unknown>) : undefined;
if (onPrompt) input = undefined;
// What decides is loaded here and not at the top, so that a part that cannot be loaded is answered as a refusal in the
// agent's own form. None of it needs an installed package: a passport does, and it is loaded where one is configured.
const notLoaded = (e: unknown): never => refuse(isMissing(e) ? "its packages are not installed, so nothing was checked. A person runs npm ci in the folder Gatecheck is in." : "a part of the hook could not be loaded, so nothing was checked.");
const { appendSignedLines, decisionLine, diskFiles, fileUsage, fromHome, hookDecide, reportBody, strictest, withoutAsk, writeAtomic } = await import("../src/hook.ts").catch(notLoaded);
const { memoryUsage } = await import("../src/replay.ts").catch(notLoaded);
let config: HookConfig;
/** Why a file could not be read, without its path: the agent hands a refusal's words to its model. */
const whyNot = (e: unknown): string => (e as NodeJS.ErrnoException).code ?? (e as Error).message;
try {
  const text = readFileSync(configAt!, "utf8");
  config = JSON.parse(text);
  const twice = writtenTwice(text);
  if (twice !== null) throw new Error(twice);
  if (typeof config?.state === "string") config.state = fromHome(config.state);
  if (typeof config?.reportKey === "string") config.reportKey = fromHome(config.reportKey);
} catch (e) {
  refuse(`its config could not be read (${whyNot(e)}).`);
}
if (!config!?.policy || !Array.isArray(config!.tools)) refuse('its config needs "policy" and "tools".');
config = config!;
// The fingerprint of the rules as they were just read: `policy` and `tools`, in their canonical form. A config whose
// rules cannot be spelled that way gets none, and its lines then say nothing of their rules: the decision is not held up.
// The map of folders, read as it stands on disk now. What cannot be read is kept as a reason, and closes everything.
const map = "map" in config ? loadMap(config.map, configAt!) : null;
// The markers in the closed folders, when the set-up put any there: their hashes, from beside the map.
const tripwires = map ? loadTripwires(map.top) : null;
if (tripwires?.problem) console.error(`Gatecheck: the markers' file (.gatecheck/tripwires.json) could not be read (${tripwires.problem}), so no marker is armed. Run the set-up again to write it anew.`);
let rules: string | undefined;
try {
  rules = rulesFingerprint(config, map ? (map.value ?? null) : undefined);
} catch {
  rules = undefined;
}

// The clock is the machine's. Only the config can replace it, for a dry run with the specimen passports, and then
// every reason and every log line says so. Nothing in the environment can.
const testClock = typeof config.testClockSeconds === "number" && Number.isFinite(config.testClockSeconds);
const at = testClock ? new Date(config.testClockSeconds! * 1000) : new Date();
const state = config.state;

/** Files the logs' heads when a filing is due: with a witness, at an AINRA registrar, or both at once. It comes after
 *  the answer and cannot change it. One that is down or slow costs this call at most its timeout, and then is left
 *  alone for `retrySeconds`. Both go through the one filing path (src/witness.ts). */
async function fileHeads(): Promise<void> {
  if (state && (config.witness?.url || config.registrarHeads?.url)) {
    const keyAt = config.reportKey ?? join(state, "client-report-key.json");
    const filing: Promise<{ errors: string[]; file: string }>[] = [];
    try {
      if (config.witness?.url) filing.push(import("../src/witness.ts").then(async ({ witnessIfDue }) => ({ errors: (await witnessIfDue(state, config.witness!, keyAt)).errors, file: "witness-errors.jsonl" })));
      if (config.registrarHeads?.url) filing.push(import("../src/registrar-heads.ts").then(async ({ registrarHeadsIfDue }) => ({ errors: (await registrarHeadsIfDue(state, config.registrarHeads!, keyAt)).errors, file: "registrar-heads-errors.jsonl" })));
      for (const run of await Promise.all(filing)) for (const error of run.errors) console.error(`Gatecheck: ${error}. The call was not held; see ${run.file} in the state folder.`);
    } catch (e) {
      console.error(`Gatecheck: filing the heads failed (${(e as Error).message}). The call was not held.`);
    }
  }
}

// A submitted prompt. No rule for the repository, or a client's approval that holds: no answer, and nothing is
// written. A rule that stops: the block with the rule's own words, and one signed line that holds no word of the
// prompt. Whether the second part of the stop is on is read from this process's own environment, which is Claude
// Code's (src/repository.ts, PROMPT_DOCS): the answer and the line both say what was seen.
if (onPrompt) {
  // The repository's rule first; then the map, which stops a prompt only when it closes the whole project.
  const byRule = "repository" in config ? repositoryStop(config.repository ?? null, at) : null;
  const byMap = !byRule && map ? mapWholeStop(map, at) : null;
  const stop = byRule ?? byMap;
  if (!stop) end(agent.prompt!.pass);
  const trafficSetting = (process.env[TRAFFIC_ENV] ?? "") !== "";
  const reason = `${testClock ? "[TEST CLOCK: not a real decision] " : ""}${stop!.why}${trafficSetting ? "" : ` ${HOOK_ALONE}`}`;
  if (state) {
    const line = JSON.stringify({ ...(testClock ? { test_clock: true } : {}), at: at.toISOString(), event: "prompt", decision: "stopped", ...(byRule ? { repository: byRule.code } : { map: byMap!.code }), traffic_setting: trafficSetting, ...(promptSession ? { session: promptSession } : {}), coding_agent: agent.name, ...(rules ? { rules } : {}) });
    const unsigned = appendSignedLines([{ path: join(state, "decisions.jsonl"), log: "decisions", line }], { keyAt: config.reportKey ?? join(state, "client-report-key.json"), lockAt: join(state, "lines.lock") });
    if (unsigned) console.error(`Gatecheck: this prompt's log line was written unsigned (${unsigned}).`);
  }
  const answer = agent.prompt!.block(reason);
  answered = true;
  if (answer.stdout) console.log(answer.stdout);
  await fileHeads();
  process.exit(0);
}

// The agent's own shape ends here: from this line on there is a tool name the rules know, its arguments, and a folder.
let call: AgentCall;
try {
  call = agent.read(input as Record<string, unknown>);
} catch (e) {
  refuse((e as Error).message);
}
call = call!;

let verifier: PassportVerifier | null = null;
if (config.directory && config.roots) {
  // AINRA's own check of a passport: the one part here that comes from an installed package.
  const { Verifier } = await import("@ainra/middleware").catch(notLoaded);
  try {
    const roots = JSON.parse(readFileSync(config.roots, "utf8"));
    verifier = Verifier.fromDirectoryB64(JSON.parse(readFileSync(config.directory, "utf8")), roots.root_ed25519, roots.root_slh, config.freshness) ?? null;
  } catch (e) {
    refuse(`the directory or the roots could not be read (${whyNot(e)}).`);
  }
  if (!verifier) refuse("the directory does not verify against those roots.");
}

let passport: unknown;
let refreshed: "fetched" | "kept the copy on disk" | "not asked" = "not asked";
if (config.passport?.file) {
  const refresh = config.passport.refresh;
  if (refresh?.url) {
    refreshed = "kept the copy on disk";
    try {
      const res = await fetch(refresh.url, { signal: AbortSignal.timeout(refresh.timeoutMs ?? 1500), headers: { connection: "close" } });
      if (res.ok) {
        const text = await res.text();
        JSON.parse(text);
        writeAtomic(config.passport.file, text);
        refreshed = "fetched";
      }
    } catch {
      /* the registrar could not be reached: the copy on disk is used, and it goes stale on its own */
    }
  }
  try {
    passport = JSON.parse(readFileSync(config.passport.file, "utf8"));
  } catch {
    passport = undefined;
  }
}

// Claude Code says which kind of subagent made the call; for the other five the label is the agent's name.
const callerLabel = `coding agent (${call.kind ?? (agent.name === "claude-code" ? "main session" : agent.label)})`;
const file = diskFiles(call.cwd ?? process.cwd());
// What an agent never changes under a map, beside the map's own list: this config, the state folder, the key, and
// Gatecheck's folder in the home folder, which holds the files that start the hook for Qwen Code (src/setup-qwen.ts).
const kept = [configAt!, join(homedir(), ".gatecheck"), ...(state ? [state] : []), ...(config.reportKey ? [config.reportKey] : [])];
const usage = state ? fileUsage(join(state, "usage.json")) : memoryUsage(), limitsUsage = state ? fileUsage(join(state, "usage-limits.json")) : undefined;
// In front of Qwen Code, and of no other agent: its own notes about this project (src/map-calls.ts, `isQwenNote`).
const qwen = agent.name === "qwen" ? qwenBase(process.env.QWEN_HOME, homedir()) : null;
// The third wall (src/system-wall.ts), loaded only when the config asks for it, and only in front of Claude Code.
let wall: ((command: string) => string | null) | null = null;
if (map?.programs && agent.name === "claude-code") {
  const { mayCallGit, wallGap } = await import("../src/system-wall.ts").catch(notLoaded);
  // Where the person's own settings of Claude Code stand, when not in ~/.claude: they can switch the sandbox off too.
  const ownSettings = process.env.CLAUDE_CONFIG_DIR;
  wall = (command) => (mayCallGit(command) ? "it may call git, which runs outside the sandbox and keeps old copies of closed files" : wallGap(map.value as ProjectMap, at, { top: map.top, configAt: resolve(configAt!), state: state ?? null, ...(ownSettings ? { configDir: ownSettings } : {}) }));
}
let results;
try {
  // One decision for each call the rules are tried on: one, but for a patch that touches several files.
  results = call.calls.map((c) => {
    const r = hookDecide(config, { tool: c.tool, args: c.args, at, passport, verifier, file, usage, limitsUsage, callerLabel, raw: input, ...(map ? { map: { map, cwd: call.cwd ?? process.cwd(), kept, tripwires, ...(agent.name === "qwen" ? { instructions: QWEN_INSTRUCTIONS } : {}), ...(qwen !== null ? { qwen } : {}), ...(agent.name === "claude-code" ? { denied: () => denyRulesAt(map.top), ...(wall !== null ? { wall } : {}) } : {}) } } : {}) });
    return agent.noAsk ? withoutAsk(r, agent.label, agent.noAsk) : r;
  });
} catch (e) {
  refuse(`the decision could not be made (${(e as Error).message}).`);
}
results = results!;
if (testClock) for (const r of results) if (r.reason) r.reason = `[TEST CLOCK: not a real decision] ${r.reason}`;
const result = strictest(results);
const decided = call.calls[results.indexOf(result)];
const session = call.session;
if (state) {
  // One line for each call, and one for each decision when there is one. Each is signed as it is written, with the
  // key the client report uses: its number, the digest of the line before it, a signature (src/lines.ts). Each names
  // the agent it came from. The call is written as the rules read it, so a replay of this log decides the same;
  // "agent_tool" keeps the agent's own name for the tool where that differs, and "call_id" the id Claude Code,
  // Codex or Cursor gave the call. Claude Code's own session file holds it too (src/unseen.ts counts the calls
  // there that have no line here); for Codex and for Cursor nothing is compared with it yet.
  // With `logArguments: false` neither line holds a text of the call's arguments, and each says
  // "arguments_kept": false (src/hook.ts, `decisionLine`). "rules" is the fingerprint of the rules this call was
  // decided under; it is no text of the call, and stays either way.
  const marks = { ...(testClock ? { test_clock: true } : {}) }, from = { coding_agent: agent.name, ...(rules ? { rules } : {}) }, keep = config.logArguments !== false;
  // A call that carried a marker keeps no argument: what it carries is closed content (src/tripwire.ts).
  const lines: Parameters<typeof appendSignedLines>[0] = call.calls.map((c, i) => {
    const withArgs = keep && results[i].map?.refused !== "tripwire";
    return {
      path: join(state, "calls.jsonl"),
      log: "calls" as const,
      line: JSON.stringify({ at: at.toISOString(), ...marks, caller: callerLabel, ...(session ? { session } : {}), ...(call.id ? { call_id: call.id } : {}), ...from, ...(call.named !== c.tool ? { agent_tool: call.named } : {}), ...(withArgs ? {} : { arguments_kept: false }), ...(results[i].map ? { map: results[i].map } : {}), request: { jsonrpc: "2.0", method: "tools/call", params: { name: c.tool, arguments: withArgs ? c.args : {} } } }),
    };
  });
  results.forEach((r, i) => {
    // "enforced" is there only when the answer differs from the policy's decision: a call the policy sends to a
    // person, refused because this agent's hook cannot ask one. The policy's own decision stays as it was made.
    if (r.decision) lines.push({ path: join(state, "decisions.jsonl"), log: "decisions", line: JSON.stringify({ ...marks, ...decisionLine({ line: 0, at: at.toISOString(), ...r.decision }, keep), ...from, ...(r.noAsk ? { enforced: "refuse" } : {}) }) });
    // A call refused whole: for a passport, by the repository's rule, or by the map. The last two say so in the
    // tool's label and in a member of their own, as a code. For the repository's rule the reason stands in
    // "summary". For the map the summary is the code's words and the number of the entry, AND NOTHING OF THE
    // REASON GIVEN TO THE AGENT: that reason names a folder of the map, and a folder's name tells where the path
    // that was asked about lies. A line carries codes and numbers, never a path and never a folder's name.
    else if (r.outcome === "deny")
      lines.push({ path: join(state, "decisions.jsonl"), log: "decisions", line: JSON.stringify({ ...marks, at: at.toISOString(), tool: r.repository ? `${call.calls[i].tool} (repository rule: ${STOP_WORDS[r.repository]})` : r.map?.refused ? `${call.calls[i].tool} (map: ${MAP_CODE_WORDS[r.map.refused]})` : call.calls[i].tool, ...(r.repository ? { repository: r.repository } : {}), ...(r.map?.refused ? { map: r.map.refused } : {}), agent: r.identity.sub ?? "unidentified", passport: r.identity.presented ? `failed: ${r.identity.reason}` : "none", decision: "refuse", summary: r.map?.refused ? mapLogSummary(r.map.refused, r.map.entry) : r.reason, passport_copy: refreshed, ...from }) });
  });
  const unsigned = appendSignedLines(lines, { keyAt: config.reportKey ?? join(state, "client-report-key.json"), lockAt: join(state, "lines.lock") });
  if (unsigned) console.error(`Gatecheck: this call's log lines were written unsigned (${unsigned}).`);
}
const answer = agent.answer(result);
answered = true;
if (answer.stdout) console.log(answer.stdout);
// The decision is made and printed. Filing the logs' heads comes after it and cannot change it.
await fileHeads();
// The decision is made and printed. Telling the owner's console comes after it and cannot change it.
if (config.report?.url && config.report.token && !testClock) {
  try {
    await fetch(config.report.url, {
      method: "POST",
      signal: AbortSignal.timeout(config.report.timeoutMs ?? 800),
      headers: { "content-type": "application/json", authorization: `Bearer ${config.report.token}`, connection: "close" },
      body: JSON.stringify(reportBody(result, { tool: decided.tool, args: decided.args, at, session }, config.report.commands === true)),
    });
  } catch {
    /* the console could not be reached: the call log on this machine still has the line */
  }
}
