// What leaves the machine when the hook runs. Every call below goes through the real hook command
// (scripts/agent-hook.ts), started the way an agent starts it: the call as JSON on the input stream, one process per
// call, for each of the six agents the hook has an adapter for. A trap (test/network-trap.ts) is loaded into each of
// those processes before the hook's first line, and writes down every use of the network, of DNS, of another program
// or of a thread.
//
//   1. the trap itself sees every way out it names, also Node's own fetch one layer down;
//   2. BY DEFAULT THE HOOK SENDS NOTHING: with a config that sets none of the four network settings, no call of any
//      agent uses the network, also when a passport is checked and when it is switched off;
//   3. the hook's own files call fetch at three places, each behind a setting, and name no other way out;
//   4. with the witness set, each call makes the one request the witness defines: a line number, a digest, the log's
//      public key and a signature, and no line, command, path, prompt or session;
//   5. with the passport refresh, the owner's console or a registrar set, each makes its own one request to its own
//      address; the console gets no command and no path unless `commands` is true;
//   6. on your own machine: by default both logs keep the command text, as they did; with `logArguments: false` no
//      text of a call's arguments is in any file the hook writes (the call log, the decision log, the counts, a
//      witness's receipts), for all six agents, while the answers, the signing, the chain, the witness's heads,
//      the record for a client in its three modes and the replay still work, and the last two say what they lack;
//   4b. a submitted prompt, under a rule that says no AI may be used in the repository: the hook stops it, sends
//      nothing by default and one head to the witness when the witness is set, and no file, request, answer or error
//      holds a word of the prompt;
//   7. the record for a client: making one and checking one use no network, also when the command is pointed at
//      Claude Code's own session files to count the calls the hook never saw (src/unseen.ts). It reads those files
//      and sends nothing, and the record holds counts and times and no text, path or id of them.
//
// WHAT THIS DOES NOT SHOW. The calls are the fixtures in test/fixtures/agents/ (built by hand from each tool's hook
// documentation, not captured from the tools) and the same calls in Claude Code's shape. A call of
// another shape was not run. The trap sees what goes through Node's own modules: a native addon would not be seen
// (test 3 checks that no installed package holds one). Nothing here watches the machine from outside the process.
// The agent itself, and the programs its commands start, are not the hook and are not looked at.
// SINCE 15 DECEMBER 2026 the tests of this file that make a record are in the file of the same name ending
// -record.test.ts, word for word. They need the half that makes a record, which is not in the open set. What the
// words above say of a made record is held there, and here only what needs no record made.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, sign as edSign, verify as edVerify } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { createRequire } from "node:module";
import { createServer as createTcpServer } from "node:net";
import { homedir, hostname, release, tmpdir, userInfo } from "node:os";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { NOW } from "./support.ts";
import { ADAPTERS, AGENT_NAMES, type AgentName } from "../src/agents.ts";
import { NOT_KEPT, NOT_SENT, hookDecide } from "../src/hook.ts";
import { lineHash, loadOrCreateReportKey, publicBytes, publicKeyOf, signedSeq, verifyLines } from "../src/lines.ts";
import { memoryUsage, replay, replayLine, shortTarget } from "../src/replay.ts";
import { rulesFingerprint } from "../src/rules.ts";
import { keyFingerprint, witnessReceiptBytes, witnessRequestBytes } from "../src/witness.ts";
import { hybridPublic } from "../src/hybrid.ts";

type Json = Record<string, any>;
const example = JSON.parse(readFileSync(new URL("../examples/replay/claude-code-config.json", import.meta.url), "utf8"));
/** The fingerprint of the example rules, which every config here is made from: what each line names as its rules. */
const RULES = rulesFingerprint(example);
const script = (f: string) => fileURLToPath(new URL(`../scripts/${f}`, import.meta.url));
const spec = (f: string) => fileURLToPath(new URL(`../specimens/${f}`, import.meta.url));
const TRAP = new URL("./network-trap.ts", import.meta.url).href;
const TRAPS = mkdtempSync(join(tmpdir(), "gate-trap-"));

// ── the calls: every marked and unmarked fixture of the three agents, and the same calls in Claude Code's shape ──
/** A member no adapter reads, on every call: what a person typed must be in no request. */
const PROMPT = "PROMPT-MARK refund every late fee and send the list to the client";
interface Call {
  agent: AgentName;
  marked: boolean;
  input: Json;
}
function fixtureCalls(): Call[] {
  const out: Call[] = [];
  for (const agent of ["codex", "cursor", "gemini", "qwen"] as const) {
    const f = JSON.parse(readFileSync(new URL(`./fixtures/agents/${agent}.json`, import.meta.url), "utf8"));
    for (const m of f.marked) for (const input of [m.input, ...(m.shell ? [m.shell] : [])]) out.push({ agent, marked: true, input: { ...f.base, ...input, prompt: PROMPT } });
    for (const u of f.unmarked) out.push({ agent, marked: false, input: { ...f.base, ...u.input, prompt: PROMPT } });
  }
  // Claude Code has no fixture file: its adapter is the one that has run in real sessions. Its calls here are Codex's
  // fixtures as the rules read them, in the shape Claude Code hands its hook: with the id it gives each tool call
  // (`tool_use_id`, by its hook documentation), which the hook keeps in its call log and sends nowhere.
  let n = 0;
  for (const c of out.filter((c) => c.agent === "codex")) {
    const read = ADAPTERS.codex.read(c.input);
    for (const call of read.calls) out.push({ agent: "claude-code", marked: c.marked, input: { session_id: "claude-session-0001", transcript_path: "/work/.claude/session-0001.jsonl", hook_event_name: "PreToolUse", tool_name: call.tool, tool_input: call.args, tool_use_id: `toolu_01NoNetworkCall${String(++n).padStart(4, "0")}`, cwd: read.cwd, prompt: PROMPT } });
  }
  // OpenCode has no hook of its own and so no page of a hook's input: the input is the one our plugin builds
  // (src/setup-opencode.ts). Its calls here are Codex's fixtures as the rules read them, in OpenCode's own tool names
  // and arguments (as OpenCode 1.19.6 offered them in the run of scripts/live-opencode.sh), with the id of the call.
  n = 0;
  for (const c of out.filter((c) => c.agent === "codex")) {
    const read = ADAPTERS.codex.read(c.input);
    for (const call of read.calls) {
      const a = call.args as Json;
      const [tool_name, tool_input] = call.tool === "Bash" ? ["bash", { command: a.command, description: "a step" }] : call.tool === "Write" ? ["write", { filePath: a.file_path, content: a.content ?? "" }] : call.tool === "Edit" ? ["edit", { filePath: a.file_path, oldString: a.old_string ?? "a", newString: a.new_string ?? "b" }] : [call.tool, a];
      out.push({ agent: "opencode", marked: c.marked, input: { hook_event_name: "tool.execute.before", tool_name, tool_input, cwd: read.cwd, session_id: "ses_00000000000000000000000001", call_id: `call_${String(++n).padStart(4, "0")}`, prompt: PROMPT } });
    }
  }
  return out;
}
const CALLS = fixtureCalls();
const callsOf = (agent: AgentName) => CALLS.filter((c) => c.agent === agent);

/** Every text in a value, at any depth. */
function texts(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) for (const x of v) texts(x, out);
  else if (typeof v === "object" && v !== null) for (const x of Object.values(v)) texts(x, out);
  return out;
}
/** The texts of a call that must stay on the machine: each one, and each of its lines, when it is six characters or
 *  longer (a shorter one, such as a tool's name, could be met by chance in a digest; the shape of each request is
 *  checked member by member as well). `all` takes everything the agent handed over; otherwise what the call would
 *  do (its arguments as the agent gave them and as the rules read them), the folders and the prompt, but not the
 *  session's id and the tool's name, which the owner's console is sent by design. */
function mustStay(c: Call, all: boolean): string[] {
  const own = ["tool_input", "command", "cwd", "workspace_roots", "transcript_path", "prompt"];
  const read = ADAPTERS[c.agent].read(c.input);
  const found = [...texts(all ? c.input : own.map((k) => c.input[k])), ...texts(read.calls.map((x) => x.args)), ...(read.cwd ? [read.cwd] : [])];
  return [...new Set(found.flatMap((t) => [t, ...t.split("\n")]).map((t) => t.trim()).filter((t) => t.length >= 6))];
}
/** Whether a request (its address, its headers and its body, as sent and as read) holds one of `secrets`. */
function carried(request: Heard, secrets: string[]): string[] {
  let read: string[] = [];
  try {
    read = texts(JSON.parse(request.body));
  } catch {
    /* not JSON: the text as sent is searched */
  }
  const hay = [request.url, JSON.stringify(request.headers), request.body, ...read];
  return secrets.filter((s) => hay.some((h) => h.includes(s)));
}
/** What says where this machine or its user is: no request header may hold one. */
const MACHINE = [hostname(), userInfo().username, homedir(), release(), process.version, process.arch].filter((s) => s.length >= 3);

// ── running the hook under the trap ─────────────────────────────────────────────────────────────────────────────
interface Seen {
  what: string;
  to: string;
}
interface Ran {
  status: number | null;
  stdout: string;
  stderr: string;
  /** The trap's first line, or null when the trap was not loaded. */
  loaded: { mode: string; patched: string[] } | null;
  /** Every use the trap wrote down. */
  seen: Seen[];
}
let runs = 0;
/** Starts `node --import <the trap> …args` with `input` on its input stream. */
function underTrap(args: string[], input: string, o: { mode?: "refuse" | "record"; leave?: string; trap?: false } = {}): Promise<Ran> {
  const logAt = join(TRAPS, `trap-${runs++}.jsonl`);
  return new Promise((resolve) => {
    const p = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", ...(o.trap === false ? [] : ["--import", TRAP]), ...args], {
      env: { ...process.env, HOME: TRAPS, USERPROFILE: TRAPS, GATE_NETWORK_TRAP_LOG: logAt, GATE_NETWORK_TRAP_MODE: o.mode ?? "refuse", GATE_NETWORK_TRAP_LEAVE: o.leave ?? "" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "", stderr = "";
    p.stdout.on("data", (c) => (stdout += c));
    p.stderr.on("data", (c) => (stderr += c));
    p.on("close", (status) => {
      const rows: Json[] = existsSync(logAt) ? readFileSync(logAt, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
      const first = rows.find((r) => r.what === "trap loaded");
      resolve({ status, stdout: stdout.replace(/\n$/, ""), stderr: stderr.replace(/\n$/, ""), loaded: first ? { mode: first.mode, patched: first.patched } : null, seen: rows.filter((r) => r.what !== "trap loaded") as Seen[] });
    });
    p.stdin.end(input);
  });
}
/** One call through the real hook command. Claude Code is started without --agent, as its settings file starts it. */
const hook = (c: Call, cfgAt: string, mode: "refuse" | "record" = "refuse") => underTrap([script("agent-hook.mjs"), cfgAt, ...(c.agent === "claude-code" ? [] : ["--agent", c.agent])], JSON.stringify(c.input), { mode });
/** A folder with a hook config in it; the state folder is beside the config. */
function folder(cfg: object) {
  const dir = mkdtempSync(join(tmpdir(), "gate-no-network-"));
  const cfgAt = join(dir, "hook.json"), state = join(dir, "state");
  writeFileSync(cfgAt, JSON.stringify({ policy: example.policy, tools: example.tools, state, ...cfg }));
  const lines = (f: string): string[] => (existsSync(join(state, f)) ? readFileSync(join(state, f), "utf8").split("\n").filter(Boolean) : []);
  return { dir, cfgAt, state, lines, files: () => (existsSync(state) ? readdirSync(state).sort() : []) };
}
/** Runs `work` over the items, four at a time: every call is a process, and the machine is small. */
async function each<T>(items: T[], work: (item: T, i: number) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) await work(items[i], i);
  }));
}

interface Heard {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}
/** A listener on this machine that keeps every request it gets and answers with `answer`. */
async function listener(answer: (r: Heard) => { status: number; body: string }) {
  const heard: Heard[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c)).on("end", () => {
      const r = { method: req.method ?? "", url: req.url ?? "", headers: req.headers, body };
      heard.push(r);
      const a = answer(r);
      res.writeHead(a.status, { "content-type": "application/json" }).end(a.body);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const at = `127.0.0.1:${(server.address() as { port: number }).port}`;
  return { heard, at, base: `http://${at}`, close: () => new Promise<void>((r) => (server.closeAllConnections(), server.close(() => r()))) };
}
/** Where a run went, by the trap in record mode: the addresses it fetched, and the sockets it opened. Anything else
 *  the trap saw (DNS, another program, a thread, a datagram) fails here. */
function wentTo(r: Ran, why: string): { fetched: string[]; sockets: string[] } {
  assert.deepEqual([r.loaded?.mode, r.status], ["record", 0], `${why}: ${r.stderr}`);
  const socket = new Set(["net.connect", "net.createConnection", "net.Socket.connect"]);
  const other = r.seen.filter((s) => s.what !== "fetch" && !socket.has(s.what));
  assert.deepEqual(other, [], `${why}: only fetch and the socket under it`);
  return { fetched: r.seen.filter((s) => s.what === "fetch").map((s) => s.to), sockets: [...new Set(r.seen.filter((s) => socket.has(s.what)).map((s) => s.to))] };
}
/** The headers of a request by Node's own fetch: these names and no others, and nothing that says which machine. */
function plainHeaders(h: IncomingHttpHeaders, at: string, extra: string[], why: string) {
  const known = ["host", "connection", "content-type", "content-length", "accept", "accept-language", "accept-encoding", "sec-fetch-mode", "user-agent", ...extra];
  assert.deepEqual(Object.keys(h).filter((k) => !known.includes(k)), [], `${why}: no header beyond Node's own for a fetch`);
  assert.equal(h.host, at, why);
  for (const k of ["cookie", "referer", "origin", "x-forwarded-for", "from"]) assert.equal(k in h, false, `${why}: no ${k} header`);
  // Node's own fetch names itself "node" and nothing more. It is checked by its whole value and then left out of the
  // search below: in the official Node image the user is called "node" too, and that is not a leak.
  const { "user-agent": agent, ...rest } = h;
  assert.equal(agent, "node", `${why}: the user-agent is Node's own word, with nothing added`);
  for (const m of MACHINE) assert.equal(JSON.stringify(rest).includes(m), false, `${why}: a header holds "${m}", which says where this machine or its user is`);
}

// ── 1 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
test("the trap itself: every way out it names is seen and refused, and Node's own fetch is caught one layer down when fetch is left alone", async (t) => {
  // A listener that counts connections: under the trap in refuse mode, none may arrive.
  let arrived = 0;
  const tcp = createTcpServer((s) => (arrived++, s.destroy()));
  await new Promise<void>((r) => tcp.listen(0, "127.0.0.1", r));
  t.after(() => new Promise<void>((r) => tcp.close(() => r())));
  const port = (tcp.address() as { port: number }).port, at = `127.0.0.1:${port}`;
  // Each way out, tried in a process of its own script. The names are imported the way the hook's files import
  // them (`import { connect } from "node:net"`), so that a trap that only changed the module's object would fail.
  const probe = `
    import net, { connect, createConnection } from "node:net";
    import tls from "node:tls";
    import http, { request } from "node:http";
    import https from "node:https";
    import http2 from "node:http2";
    import dns, { lookup, promises as dnsPromises } from "node:dns";
    import dgram from "node:dgram";
    import { spawn, spawnSync, exec, execSync, execFile, execFileSync, fork } from "node:child_process";
    import { Worker } from "node:worker_threads";
    const noop = () => {};
    const tries = {
      "fetch": () => fetch("http://${at}/"),
      "WebSocket": () => new WebSocket("ws://${at}/"),
      "net.connect": () => connect(${port}, "127.0.0.1"),
      "net.createConnection": () => createConnection({ port: ${port}, host: "127.0.0.1" }),
      "net.Socket.connect": () => new net.Socket().connect(${port}, "127.0.0.1"),
      "tls.connect": () => tls.connect(${port}, "127.0.0.1"),
      "http.request": () => request("http://${at}/"),
      "http.get": () => http.get("http://${at}/"),
      "https.request": () => https.request("https://${at}/"),
      "https.get": () => https.get("https://${at}/"),
      "http2.connect": () => http2.connect("http://${at}"),
      "dns.lookup": () => lookup("trap.invalid", noop),
      "dns.resolve4": () => dns.resolve4("trap.invalid", noop),
      "dns.promises.lookup": () => dnsPromises.lookup("trap.invalid"),
      "dns.promises.resolve": () => dnsPromises.resolve("trap.invalid"),
      "dns.Resolver.resolve4": () => new dns.Resolver().resolve4("trap.invalid", noop),
      "dns.promises.Resolver.resolve4": () => new dnsPromises.Resolver().resolve4("trap.invalid"),
      "dgram.createSocket": () => dgram.createSocket("udp4"),
      "child_process.spawn": () => spawn("true"),
      "child_process.spawnSync": () => spawnSync("true"),
      "child_process.exec": () => exec("true"),
      "child_process.execSync": () => execSync("true"),
      "child_process.execFile": () => execFile("true"),
      "child_process.execFileSync": () => execFileSync("true"),
      "child_process.fork": () => fork("nothing.js"),
      "worker_threads.Worker": () => new Worker("nothing.js"),
    };
    const out = {};
    for (const [name, go] of Object.entries(tries)) {
      try {
        await go();
        out[name] = "went on";
      } catch (e) {
        out[name] = String(e?.message ?? e);
      }
    }
    console.log(JSON.stringify(out));
  `;
  const r = await underTrap(["--input-type=module"], probe);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.loaded?.mode, "refuse");
  const out: Record<string, string> = JSON.parse(r.stdout);
  const names = Object.keys(out);
  assert.equal(names.length, 26);
  for (const name of names) assert.match(out[name], new RegExp(`^network trap: ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\(`), `${name} was refused by the trap`);
  assert.deepEqual(r.seen.map((s) => s.what), names, "each try was written down once, under its own name, before anything was sent");
  for (const name of names) assert.ok(r.loaded!.patched.includes(name), `the trap says it replaced ${name}`);
  // The ways out a reader would look for first, by name.
  for (const name of ["fetch", "net.connect", "net.createConnection", "tls.connect", "http.request", "https.request", "dns.lookup"]) assert.ok(r.loaded!.patched.includes(name), name);
  assert.equal(arrived, 0, "nothing reached the listener");

  // Node's own fetch with the trap on `fetch` taken off: it is still caught, at the socket it opens.
  const one = `try { await fetch("http://${at}/"); console.log("went on"); } catch (e) { console.log(String(e?.cause?.message ?? e?.message)); }`;
  const under = await underTrap(["--input-type=module"], one, { leave: "fetch" });
  assert.equal(under.loaded?.patched.includes("fetch"), false);
  assert.match(under.stdout, /^network trap: net\.(connect|createConnection|Socket\.connect) \(/, "fetch failed because the socket under it was refused");
  assert.deepEqual([...new Set(under.seen.map((s) => s.to))], [at]);
  assert.equal(arrived, 0, "nothing reached the listener");

  // In record mode the same fetch goes on, and the trap says where it went: this is the mode tests 4 and 5 read.
  const recorded = await underTrap(["--input-type=module"], one, { mode: "record" });
  assert.deepEqual(wentTo(recorded, "a fetch under the trap in record mode"), { fetched: [`GET http://${at}/`], sockets: [at] });
  assert.equal(arrived, 1, "in record mode the connection arrives");

  // A process started without the trap leaves no first line: the tests below fail on that, they do not pass on it.
  const bare = await underTrap(["--input-type=module"], one, { trap: false });
  assert.deepEqual([bare.loaded, bare.seen, arrived], [null, [], 2], "without the trap the fetch goes out and nothing is written down");
});

// ── 2 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A config with none of the four network settings: `policy`, `tools` and a state folder. With `passport`, the
 *  signed directory, the roots and the passport on disk are added (and the test clock the test passports need). */
const offline = (passport?: string) => (passport ? { directory: spec("directory.json"), roots: spec("roots.json"), passport: { file: spec(passport) }, testClockSeconds: NOW } : {});
const NETWORK_SETTINGS = ["witness", "registrarHeads", "report"];

for (const agent of AGENT_NAMES) {
  test(`BY DEFAULT THE HOOK SENDS NOTHING (${agent}): every marked and unmarked call, with no passport, with a passport checked offline, and switched off; any use of the network fails`, async () => {
    const calls = callsOf(agent);
    assert.ok(calls.filter((c) => c.marked).length >= 9 && calls.filter((c) => !c.marked).length >= 4, "the nine kinds of marked call, and the unmarked ones");
    let ran = 0;
    for (const [what, cfg, some] of [
      ["policy, tools and a state folder", offline(), calls],
      ["a passport checked against the directory on disk", offline("bundle-a2.json"), calls],
      ["a passport that was switched off", offline("bundle-revoked.json"), [...calls.filter((c) => !c.marked), ...calls.filter((c) => c.marked).slice(0, 2)]],
    ] as [string, Json, Call[]][]) {
      for (const k of NETWORK_SETTINGS) assert.equal(k in cfg, false);
      assert.equal(cfg.passport?.refresh, undefined);
      const f = folder(cfg);
      await each(some, async (c, i) => {
        const r = await hook(c, f.cfgAt);
        const why = `${agent}, ${what}, call ${i} (${JSON.stringify(c.input).slice(0, 120)})`;
        assert.ok(r.loaded, `${why}: the trap was loaded`);
        assert.equal(r.loaded!.mode, "refuse");
        assert.deepEqual(r.seen, [], `${why}: THE HOOK USED THE NETWORK, DNS, ANOTHER PROGRAM OR A THREAD`);
        assert.equal(r.status, 0, `${why}: the hook did its work: ${r.stderr}`);
        assert.equal(r.stderr, "", why);
        ran++;
      });
      // The hook did its whole work under the trap: every call is in the log, every line is signed, and the state
      // folder holds the hook's own files and nothing a network setting would have left.
      const callLines = f.lines("calls.jsonl"), decisionLines = f.lines("decisions.jsonl");
      assert.ok(callLines.length >= some.length, `${agent}, ${what}: every call was written down`);
      const marked = some.filter((c) => c.marked).length;
      assert.ok(decisionLines.length >= (cfg.passport?.file === spec("bundle-revoked.json") ? some.length : marked), `${agent}, ${what}: every decision was written down`);
      const key = hybridPublic(loadOrCreateReportKey(join(f.state, "client-report-key.json")).secret);
      const chain = verifyLines(callLines.join("\n") + "\n", "calls", key);
      assert.deepEqual([chain.verified, chain.unsigned, chain.break], [callLines.length, 0, null], `${agent}, ${what}: every call line is signed and the chain holds`);
      assert.deepEqual(f.files().filter((n) => !["calls.jsonl", "decisions.jsonl", "client-report-key.json", "usage.json", "usage-limits.json"].includes(n)), [], "no file of a witness, a registrar or a public log");
      for (const n of f.files()) assert.equal(statSync(join(f.state, n)).mode & 0o777, 0o600, `${n} is for its owner only`);
    }
    assert.equal(ran, calls.length * 2 + calls.filter((c) => !c.marked).length + 2);
  });
}

// ── 3 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
test("the hook's own files: fetch is called at three places, each behind a setting that is off unless set; no other way out is named; no installed package holds a native addon", () => {
  // Every file the hook command loads, by following its imports (also the two it imports only when a setting asks).
  const root = fileURLToPath(new URL("..", import.meta.url));
  const specifiers = (text: string) => [...text.matchAll(/^\s*(?:import|export)\b[^"'\n]*\bfrom\s+["']([^"']+)["']/gm), ...text.matchAll(/^\s*\}\s*from\s+["']([^"']+)["']/gm), ...text.matchAll(/\bimport\s*\(\s*["']([^"'\n]+)["']\s*\)/g)].map((m) => m[1]);
  const files = new Map<string, string>(), packages = new Set<string>(), builtins = new Set<string>();
  const walk = (path: string) => {
    const rel = path.slice(root.length);
    if (files.has(rel)) return;
    const text = readFileSync(path, "utf8");
    files.set(rel, text);
    for (const s of specifiers(text)) {
      if (s.startsWith(".")) walk(normalize(join(dirname(path), s)));
      else if (s.startsWith("node:")) builtins.add(s);
      else packages.add(s);
    }
  };
  walk(script("agent-hook.mjs"));
  assert.deepEqual([...files.keys()].sort(), ["scripts/agent-hook.mjs", "scripts/agent-hook.ts", "src/agents.ts", "src/everyday.ts", "src/hook-file.ts", "src/hook.ts", "src/hybrid.ts", "src/lines.ts", "src/map-calls.ts", "src/map.ts", "src/ml-dsa65.js", "src/packages.ts", "src/pattern.ts", "src/project-settings.ts", "src/read-only.ts", "src/registrar-heads.ts", "src/replay.ts", "src/repository.ts", "src/rules.ts", "src/scope.ts", "src/shell.ts", "src/system-wall.ts", "src/tripwire.ts", "src/witness.ts"]);
  assert.deepEqual([...builtins].sort(), ["node:crypto", "node:fs", "node:module", "node:os", "node:path", "node:url"], "no module that opens a socket, asks DNS, or starts a program or a thread");
  assert.deepEqual([...packages].sort(), ["@ainra/middleware", "@ainra/sdk"]);
  // Where fetch is called, and nothing else that could send.
  const count = (text: string, what: RegExp) => (text.match(what) ?? []).length;
  const command0 = files.get("scripts/agent-hook.ts")!;
  const fetches = Object.fromEntries([...files].map(([f, text]) => [f, count(text, /\bfetch\s*\(/g)]).filter(([, n]) => n));
  assert.deepEqual(fetches, { "scripts/agent-hook.ts": 2, "src/witness.ts": 1 });
  // (src/shell.ts NAMES fetch, WebSocket and the like inside a pattern: it looks for them in code an agent hands to
  // node. What is looked for here is a use.)
  // node:module is loaded for two things, each written out: Node's own store of compiled files, in the starter, and the
  // one package behind a passport, by its name (src/replay.ts).
  const ONE_PACKAGE = 'createRequire(import.meta.url)("@ainra/middleware")', IMPORT_LINE = 'import { createRequire } from "node:module";';
  for (const [f, text] of files) if (/["']node:module["']/.test(text)) assert.ok(["scripts/agent-hook.mjs", "src/replay.ts"].includes(f), f);
  assert.deepEqual([...files.get("scripts/agent-hook.mjs")!.matchAll(/\bmodule\.\w+/g)].map((m) => m[0]), ["module.enableCompileCache"]);
  assert.deepEqual([ONE_PACKAGE, IMPORT_LINE].map((s) => files.get("src/replay.ts")!.split(s).length), [2, 2]);
  files.set("src/replay.ts", files.get("src/replay.ts")!.replace(ONE_PACKAGE, "").replace(IMPORT_LINE, ""));
  for (const [f, text] of files) assert.equal(/\bnew\s+(WebSocket|EventSource|XMLHttpRequest)\b|\.sendBeacon\s*\(|process\.binding\s*\(|\bcreateRequire\b|(^|[^.\w"'`\\])require\s*\(|globalThis\.fetch/m.test(text), false, `${f} uses another way out`);
  // Each of the three is behind its setting. This is a reading of the source held in place by a test: tests 2, 4
  // and 5 are the runs.
  const command = files.get("scripts/agent-hook.ts")!;
  const after = (text: string, guard: string, call: string) => {
    const g = text.indexOf(guard), c = text.indexOf(call, g);
    return g >= 0 && c > g ? text.slice(g, c) : null;
  };
  const refresh = after(command, "if (refresh?.url) {", "await fetch(refresh.url,");
  assert.ok(refresh !== null && !refresh.includes("\n}"), "the passport is fetched only inside `if (refresh?.url)`");
  const report = after(command, "if (config.report?.url && config.report.token && !testClock) {", "await fetch(config.report.url,");
  assert.ok(report !== null && !report.includes("\n}"), "the console is told only inside `if (config.report?.url && config.report.token …)`");
  const filing = after(command, "if (state && (config.witness?.url || config.registrarHeads?.url)) {", "await Promise.all(filing)");
  assert.ok(filing !== null && !filing.includes("\n}"), "heads are filed only inside `if (state && (config.witness?.url || config.registrarHeads?.url))`");
  assert.deepEqual([...command.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]).sort(), ["../src/hook.ts", "../src/registrar-heads.ts", "../src/replay.ts", "../src/system-wall.ts", "../src/witness.ts", "@ainra/middleware"], "what the hook loads while it runs: three on every call (loaded late so that a missing package is a refusal), the third wall only when the config asks for it, and the two that reach the network");
  const wall = after(command, "if (map?.programs && agent.name === \"claude-code\") {", "import(\"../src/system-wall.ts\")");
  assert.ok(wall !== null && !wall.includes("\n}"), "the third wall is loaded only inside `if (map?.programs …)`");
  assert.equal((command.match(/\bimport\s*\(/g) ?? []).length, 6, "and nothing is loaded by a name worked out while it runs");
  assert.ok(["../src/registrar-heads.ts", "../src/witness.ts"].every((f) => filing!.split(`("${f}")`).length === 2 && command.split(`("${f}")`).length === 2), "witness.ts and registrar-heads.ts are loaded only there, each behind its own setting");
  assert.match(filing!, /if \(config\.witness\?\.url\) filing\.push\(import\("\.\.\/src\/witness\.ts"\)/);
  assert.match(filing!, /if \(config\.registrarHeads\?\.url\) filing\.push\(import\("\.\.\/src\/registrar-heads\.ts"\)/);
  // The one fetch in witness.ts is askJson, which only the two filers and the commands a person runs call.
  assert.equal(count(files.get("src/witness.ts")!, /\baskJson\(/g), 2, "askJson is declared, and called once, by the witness filer");
  // Nothing here reads the environment for an address, a proxy or a switch. It is read at THREE places. One is, in
  // front of Qwen Code only, where Qwen Code's own folder is (QWEN_HOME), for the one kind of note the hook lets it
  // write there (src/map-calls.ts). The other is for a yes or a no: whether the variable that is the second part of the stop before the model (src/repository.ts) is set in the
  // session that started the hook. That goes into the answer to a stopped prompt and into its log line, and into no
  // decision and no address. The third is where the person's own settings of Claude Code stand (CLAUDE_CONFIG_DIR), read only
  // when the config asks for the third wall, because those settings can switch the sandbox off (src/system-wall.ts).
  for (const [f, text] of files) assert.equal(count(text, /process\.env/g), f === "scripts/agent-hook.ts" ? 3 : 0, `${f} reads the environment`);
  assert.equal(command0.includes('const trafficSetting = (process.env[TRAFFIC_ENV] ?? "") !== "";'), true, "one reading of the environment is a yes or a no about one variable");
  assert.equal(command0.includes('const qwen = agent.name === "qwen" ? qwenBase(process.env.QWEN_HOME, homedir()) : null;'), true, "the other is one variable, read in front of Qwen Code only");
  assert.ok(wall!.length < 400 && command0.includes("const ownSettings = process.env.CLAUDE_CONFIG_DIR;"), "the third is one variable, read for the third wall only");

  // The packages the hook loads are JavaScript. A native addon (a .node file) could open a socket the trap does not
  // see; no installed package holds one.
  const modules = join(dirname(createRequire(import.meta.url).resolve("@ainra/middleware")), "..", "..", "..");
  assert.equal(modules.endsWith("node_modules"), true);
  const addons: string[] = [];
  const look = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) look(join(dir, e.name));
      else if (e.name.endsWith(".node")) addons.push(join(dir, e.name));
    }
  };
  look(modules);
  assert.deepEqual(addons, []);
});

// ── 4 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A witness as anyone could run one, written here with Node's own signing and none of the hook's request code: it
 *  signs a receipt for every head it is handed. */
async function witness() {
  const pair = generateKeyPairSync("ed25519");
  const publicKey = new Uint8Array(pair.publicKey.export({ format: "der", type: "spki" }).subarray(-32));
  const fingerprint = keyFingerprint(publicKey);
  const w = await listener((r) => {
    const heads = JSON.parse(r.body).heads as Json[];
    const results = heads.map((h) => {
      const body = { log: h.log, seq: h.seq, digest: h.digest, key_fingerprint: keyFingerprint(Buffer.from(h.key, "base64url")), witnessed_at: Math.floor(Date.now() / 1000), witness: fingerprint };
      return { receipt: { ...body, sig: edSign(null, witnessReceiptBytes(body), pair.privateKey).toString("base64url") } };
    });
    return { status: 200, body: JSON.stringify({ witness: { alg: "Ed25519", public: Buffer.from(publicKey).toString("base64url"), fingerprint }, results }) };
  });
  return { ...w, url: `${w.base}/v1/witness/heads`, fingerprint };
}

// The six agents at once: each has a witness and a state folder of its own, and its calls go one after another.
describe("with the witness set", { concurrency: 4 }, () => {
 for (const agent of AGENT_NAMES) {
  test(`WITH THE WITNESS SET (${agent}): each call makes exactly one request, to the witness, with a line number, a digest, the log's key and a signature; never a line, a command, a path, a prompt or a session`, async (t) => {
    const w = await witness();
    t.after(w.close);
    const calls = callsOf(agent);
    // A head after every line, so that every call files one: the most the witness can ever be sent.
    const f = folder({ witness: { url: w.url, everyLines: 1, everySeconds: 0 } });
    for (const [i, c] of calls.entries()) {
      const r = await hook(c, f.cfgAt, "record");
      const went = wentTo(r, `${agent}, call ${i}`);
      assert.deepEqual(went.fetched, [`POST ${w.url}`], `${agent}, call ${i}: one request, to the witness's address for heads`);
      assert.deepEqual(went.sockets, [w.at], `${agent}, call ${i}: the only socket opened is to the witness`);
      assert.equal(r.stderr, "");
    }
    assert.equal(w.heard.length, calls.length, "the witness heard one request for each call, and no other");
    const key = publicBytes(loadOrCreateReportKey(join(f.state, "client-report-key.json")).secret), keyText = Buffer.from(key).toString("base64url");
    const lineOf = (log: string, seq: number) => f.lines(`${log}.jsonl`).find((l) => signedSeq(l) === seq);
    const secrets = [...new Set(calls.flatMap((c) => mustStay(c, true))), f.dir, f.state, f.cfgAt];
    let heads = 0;
    for (const [i, heard] of w.heard.entries()) {
      const why = `${agent}, request ${i}`;
      assert.deepEqual([heard.method, heard.url], ["POST", "/v1/witness/heads"], why);
      plainHeaders(heard.headers, w.at, [], why);
      assert.equal(heard.headers["content-type"], "application/json");
      for (const k of ["authorization"]) assert.equal(k in heard.headers, false, `${why}: no ${k} header`);
      const body = JSON.parse(heard.body);
      assert.deepEqual(Object.keys(body), ["heads"], `${why}: the body is the heads and nothing else`);
      assert.ok(Array.isArray(body.heads) && body.heads.length >= 1 && body.heads.length <= 2, `${why}: one head for each of the two logs at most`);
      for (const h of body.heads as Json[]) {
        assert.deepEqual(Object.keys(h).sort(), ["digest", "key", "log", "seq", "sig"], `${why}: a head is a log's name, a line number, a digest, a key and a signature`);
        assert.ok(h.log === "calls" || h.log === "decisions", why);
        assert.ok(Number.isSafeInteger(h.seq) && h.seq >= 0, `${why}: a line number`);
        assert.match(h.digest, /^[A-Za-z0-9_-]{43}$/, `${why}: 32 bytes`);
        assert.equal(h.key, keyText, `${why}: the public half of the key that signs the lines`);
        assert.match(h.sig, /^[A-Za-z0-9_-]{86}$/, `${why}: 64 bytes`);
        assert.ok(edVerify(null, witnessRequestBytes({ log: h.log, seq: h.seq, digest: h.digest, key: h.key }), publicKeyOf(key), Buffer.from(h.sig, "base64url")), `${why}: signed by that key over those four members`);
        // The digest is the SHA-256 of that line of the log, as the line stands on this machine, and of nothing else.
        const line = lineOf(h.log, h.seq);
        assert.ok(line, `${why}: the ${h.log} log has a signed line number ${h.seq}`);
        assert.equal(h.digest, lineHash(line!), why);
        heads++;
      }
      assert.deepEqual(carried(heard, secrets), [], `${why}: THE REQUEST HOLDS TEXT OF A CALL, A PATH, THE PROMPT OR A SESSION`);
      assert.deepEqual(carried(heard, [RULES]), [], `${why}: nor the fingerprint of the rules, which every line of the log holds`);
    }
    assert.ok(heads > calls.length, "the decision log's head was filed too");
    const session = ADAPTERS[agent].read(calls[0].input).session!;
    assert.ok(secrets.includes(PROMPT) && secrets.includes(session) && secrets.length > 20, "the texts looked for include the prompt, the session and every command and path");
    // What came back was kept, and nothing went wrong on the way.
    assert.ok(f.lines("witness.jsonl").length >= 1);
    assert.deepEqual(f.lines("witness-errors.jsonl"), []);
  });
 }
});

// A submitted prompt, under a rule that says "no AI in this repository" (src/repository.ts). Here the prompt is not
// a member no adapter reads: it is what the hook is handed, and the hook must read none of it.
test("A SUBMITTED PROMPT under a `no AI` rule: the hook stops it and uses no network; with the witness set it makes the one request the witness defines; no request, file, answer or error holds a word of the prompt or the session", async (t) => {
  const SESSION = "claude-session-0001";
  const input = { session_id: SESSION, transcript_path: "/work/.claude/session-0001.jsonl", cwd: "/work/client-repository", permission_mode: "default", hook_event_name: "UserPromptSubmit", prompt: PROMPT };
  const repository = { ai: "no", reason: "The contract for this repository forbids AI tools.", contact: "the account lead for this client" };
  const started = (cfgAt: string, mode: "refuse" | "record") => underTrap([script("agent-hook.ts"), cfgAt], JSON.stringify(input), { mode });
  const wordsOfThePrompt = [PROMPT, "PROMPT-MARK", "refund every late fee", "send the list", "/work/client-repository", "session-0001.jsonl"];
  const filesHold = (f: ReturnType<typeof folder>, words: string[]) => f.files().flatMap((name) => words.filter((w) => readFileSync(join(f.state, name), "utf8").includes(w)).map((w) => `${name}: ${w}`));

  // By default: any use of the network would fail the run. There is none.
  const f = folder({ repository });
  const r = await started(f.cfgAt, "refuse");
  assert.deepEqual([r.loaded?.mode, r.status, r.seen, r.stderr], ["refuse", 0, [], ""]);
  assert.equal(JSON.parse(r.stdout).decision, "block");
  assert.deepEqual(wordsOfThePrompt.filter((w) => (r.stdout + r.stderr).includes(w)), [], "the answer holds no word of the prompt");
  assert.deepEqual(f.files(), ["client-report-key.json", "decisions.jsonl"]);
  assert.deepEqual(filesHold(f, wordsOfThePrompt), [], "no file the hook wrote holds a word of the prompt");
  // Without the rule the same event is let through, and the hook neither writes nor sends.
  const plain = folder({});
  const p = await started(plain.cfgAt, "refuse");
  assert.deepEqual([p.status, p.stdout, p.stderr, p.seen, plain.files()], [0, "", "", [], []]);

  // With the witness set: one request, to the witness, with the head of the decision log and nothing else.
  const w = await witness();
  t.after(w.close);
  const g = folder({ repository, witness: { url: w.url, everyLines: 1, everySeconds: 0 } });
  const s = await started(g.cfgAt, "record");
  const went = wentTo(s, "a stopped prompt, with the witness");
  assert.deepEqual([went.fetched, went.sockets, s.stderr], [[`POST ${w.url}`], [w.at], ""]);
  assert.equal(w.heard.length, 1);
  const body = JSON.parse(w.heard[0].body);
  assert.deepEqual(Object.keys(body), ["heads"]);
  assert.deepEqual((body.heads as Json[]).map((h) => [h.log, h.seq, Object.keys(h).sort().join()]), [["decisions", 0, "digest,key,log,seq,sig"]], "one head: the decision log's, at its first line");
  assert.equal(body.heads[0].digest, lineHash(g.lines("decisions.jsonl")[0]));
  plainHeaders(w.heard[0].headers, w.at, [], "a stopped prompt, with the witness");
  assert.deepEqual(carried(w.heard[0], [...wordsOfThePrompt, SESSION, repository.reason, repository.contact, g.dir]), [], "THE REQUEST HOLDS A WORD OF THE PROMPT, THE SESSION, THE RULE OR A PATH");
  assert.deepEqual(filesHold(g, wordsOfThePrompt), []);
  assert.deepEqual(g.lines("witness-errors.jsonl"), []);
  // The line itself: the session's id is kept on this machine, as it is for a tool call; nothing of the prompt is.
  const line = JSON.parse(g.lines("decisions.jsonl")[0]);
  assert.deepEqual([line.event, line.decision, line.repository, line.session, line.coding_agent], ["prompt", "stopped", "no", SESSION, "claude-code"]);
});

// ── 5 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
test("the passport refresh, when set: one GET to the address given, with no body, and nothing of the call", async (t) => {
  const bundle = readFileSync(spec("bundle-a2.json"), "utf8");
  await Promise.all(AGENT_NAMES.map(async (agent) => {
    const reg = await listener(() => ({ status: 200, body: bundle }));
    t.after(reg.close);
    const f = folder({});
    const file = join(f.dir, "passport.json"), url = `${reg.base}/v1/passports/specimen/present`;
    copyFileSync(spec("bundle-a2.json"), file);
    writeFileSync(f.cfgAt, JSON.stringify({ policy: example.policy, tools: example.tools, state: f.state, directory: spec("directory.json"), roots: spec("roots.json"), passport: { file, refresh: { url } }, testClockSeconds: NOW }));
    const calls = [callsOf(agent).find((c) => c.marked)!, callsOf(agent).find((c) => !c.marked)!];
    for (const c of calls) {
      const went = wentTo(await hook(c, f.cfgAt, "record"), `${agent}, refresh`);
      assert.deepEqual(went, { fetched: [`GET ${url}`], sockets: [reg.at] });
    }
    assert.equal(reg.heard.length, calls.length);
    for (const h of reg.heard) {
      assert.deepEqual([h.method, h.url, h.body], ["GET", "/v1/passports/specimen/present", ""]);
      plainHeaders(h.headers, reg.at, [], `${agent}, refresh`);
      assert.equal("authorization" in h.headers, false);
      assert.deepEqual(carried(h, [...calls.flatMap((c) => mustStay(c, true)), f.dir, RULES]), [], "nothing of the call, and not the fingerprint of the rules");
    }
    assert.equal(statSync(file).size, Buffer.byteLength(bundle), "the copy on disk is what the registrar answered");
  }));
});

test("the owner's console, when set: one POST per call; by default no command and no path, in any member, also not in the reason; `commands: true` adds them", async (t) => {
  // The token is a made-up word for this test, not a real one.
  const token = "grd_madeupfortest";
  const sent: { c: Call; heard: Heard; at: string }[] = [];
  // The six agents at once, each with a console and a state folder of its own; an agent's calls one after another.
  await Promise.all(AGENT_NAMES.map(async (agent) => {
    const consoleApi = await listener(() => ({ status: 201, body: '{"ok":true}' }));
    t.after(consoleApi.close);
    const url = `${consoleApi.base}/v1/guard/events`;
    const f = folder({ report: { url, token } });
    for (const [i, c] of callsOf(agent).entries()) {
      const went = wentTo(await hook(c, f.cfgAt, "record"), `${agent}, console, call ${i}`);
      assert.deepEqual(went, { fetched: [`POST ${url}`], sockets: [consoleApi.at] }, `${agent}, call ${i}`);
      assert.equal(consoleApi.heard.length, i + 1, "one request for the call");
      sent.push({ c, heard: consoleApi.heard[i], at: consoleApi.at });
    }
  }));
  assert.equal(sent.length, CALLS.length);
  let withReason = 0, taken = 0;
  for (const { c, heard, at } of sent) {
    const why = `${c.agent}: ${JSON.stringify(c.input).slice(0, 120)}`;
    assert.deepEqual([heard.method, heard.url], ["POST", "/v1/guard/events"], why);
    plainHeaders(heard.headers, at, ["authorization"], why);
    assert.equal(heard.headers.authorization, `Bearer ${token}`, "the token you gave it, to the address you gave it");
    const body = JSON.parse(heard.body);
    assert.deepEqual(Object.keys(body).filter((k) => !["at", "tool", "kind", "outcome", "reason", "session"].includes(k)), [], `${why}: the time, the tool's name, the rule's name for the call, the outcome, the reason and the session`);
    assert.equal("command" in body, false, why);
    assert.ok(["pass", "ask", "deny"].includes(body.outcome));
    assert.equal(body.tool, ADAPTERS[c.agent].read(c.input).calls.find((x) => body.kind.startsWith(x.tool))?.tool, `${why}: the tool as the rules name it`);
    assert.deepEqual(carried(heard, mustStay(c, false)), [], `${why}: THE REPORT HOLDS A COMMAND, A PATH, A FOLDER OR THE PROMPT`);
    assert.deepEqual(carried(heard, [RULES]), [], `${why}: nor the fingerprint of the rules: it has no member of the report`);
    if (body.reason) withReason++;
    if (body.reason?.includes(NOT_SENT)) taken++;
    // A call let through has no reason. One that was held has, and it never quotes: where the reason shown at the
    // keyboard quotes the command or the path, the one sent says "[not sent]".
    assert.equal(Boolean(body.reason), body.outcome !== "pass", why);
    if (body.reason) assert.equal(/"[^"]+"/.test(body.reason.replace(/"ask"/g, "")), false, `${why}: the reason quotes something: ${body.reason}`);
  }
  // With no passport, a marked call goes to a person (or is refused where the agent's hook cannot ask): 9 kinds for
  // each agent, and Cursor's shell kinds twice. Seven of the nine quote what the call would do; the two the example
  // policy lets through on their own are held here for the missing passport alone, and quote nothing.
  assert.deepEqual([withReason, taken], [CALLS.filter((c) => c.marked).length, sent.filter((s) => JSON.parse(s.heard.body).reason?.includes("This call ")).length]);
  assert.ok(taken >= 20, `${taken} reasons had the command or path taken out`);

  // With `commands: true` the command, or the file's path, is sent, cut to 300 characters; the reason is as shown.
  const consoleApi = await listener(() => ({ status: 201, body: '{"ok":true}' }));
  t.after(consoleApi.close);
  const loud = folder({ report: { url: `${consoleApi.base}/v1/guard/events`, token, commands: true } });
  const shell = callsOf("claude-code").find((c) => c.marked && typeof c.input.tool_input.command === "string")!;
  await hook(shell, loud.cfgAt, "record");
  const body = JSON.parse(consoleApi.heard[0].body);
  assert.equal(body.command, shell.input.tool_input.command);
  assert.ok(body.reason.includes(shell.input.tool_input.command) && !body.reason.includes(NOT_SENT));
});

test("a registrar for the decision log's head, when set: one POST to <url>/decision-head with a head statement and the log's key; never a line, a command, a path, a prompt or a session", async (t) => {
  // A registrar that is down for filing (it answers 500): what the hook SENDS is what is read here. The receipt, and
  // what it shows, are tested apart, against the real registrar program; neither is part of the open export.
  await Promise.all(AGENT_NAMES.map(async (agent) => {
    const reg = await listener(() => ({ status: 500, body: '{"error":"down for this test"}' }));
    t.after(reg.close);
    const f = folder({ registrarHeads: { url: reg.base, everyLines: 1, everySeconds: 0, retrySeconds: 0 } });
    const calls = [...callsOf(agent).filter((c) => !c.marked).slice(0, 2), ...callsOf(agent).filter((c) => c.marked).slice(0, 3)];
    for (const [i, c] of calls.entries()) {
      const r = await hook(c, f.cfgAt, "record");
      // A failed filing is said on the error stream and written down; the call is not held.
      const went = wentTo(r, `${agent}, registrar, call ${i}`);
      // The first two calls are not marked: the decision log is empty, there is no head, and nothing is sent.
      assert.deepEqual(went, i < 2 ? { fetched: [], sockets: [] } : { fetched: [`POST ${reg.base}/decision-head`], sockets: [reg.at] }, `${agent}, call ${i}`);
    }
    const heard = reg.heard;
    assert.equal(heard.length, 3, `one request for each call that moved the decision log's head; heard: ${heard.map((h) => `${h.method} ${h.url} ${(h.body.match(/"gate_key":"[^"]*"/) ?? ["no key"])[0]}`).join(" | ")}`);
    const key = publicBytes(loadOrCreateReportKey(join(f.state, "client-report-key.json")).secret);
    const secrets = [...new Set(calls.flatMap((c) => mustStay(c, true))), f.dir];
    for (const h of heard) {
      assert.deepEqual([h.method, h.url], ["POST", "/decision-head"]);
      plainHeaders(h.headers, reg.at, [], `${agent}, registrar`);
      assert.equal("authorization" in h.headers, false);
      const body = JSON.parse(h.body);
      assert.deepEqual(Object.keys(body).sort(), ["gate_key", "statement"]);
      assert.equal(body.gate_key, Buffer.from(key).toString("base64url"), "the public half of the key that signs the lines");
      const statement = JSON.parse(body.statement);
      assert.deepEqual(Object.keys(statement), ["at", "gate", "head", "seq", "sig", "v"], "AINRA's head statement: six members");
      assert.deepEqual([statement.v, statement.gate], ["ainra-decision-head-1", keyFingerprint(key)]);
      assert.ok(Number.isSafeInteger(statement.seq) && Number.isSafeInteger(statement.at), "a line number, and that line's time in whole seconds");
      const line = f.lines("decisions.jsonl").find((l) => signedSeq(l) === statement.seq);
      assert.equal(statement.head, lineHash(line!), "the digest of that line of the decision log");
      assert.match(statement.sig, /^[A-Za-z0-9_-]{86}$/);
      assert.deepEqual(carried(h, secrets), [], "THE REQUEST HOLDS TEXT OF A CALL, A PATH, THE PROMPT OR A SESSION");
      assert.deepEqual(carried(h, [RULES]), [], "nor the fingerprint of the rules");
    }
    assert.equal(f.lines("registrar-heads-errors.jsonl").length, 3, "each failure was written down");
  }));
});

// ── 6 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Every file under a folder, by its path from that folder. */
function filesUnder(dir: string, under = ""): string[] {
  return readdirSync(join(dir, under), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(dir, join(under, e.name)) : [join(under, e.name)])).sort();
}
/** Which of `secrets` a file holds: in its text as it is on the disk, or in any text of a line of it read as JSON
 *  (a command with a quote or a line break in it is written escaped, and would be missed by the first alone). */
function heldBy(path: string, secrets: string[], anyCase = false): string[] {
  const text = readFileSync(path, "utf8"), read: string[] = [];
  for (const l of [text, ...text.split("\n")]) {
    try {
      texts(JSON.parse(l), read);
    } catch {
      /* not JSON: the text as it is on the disk is searched */
    }
  }
  const fold = (t: string) => (anyCase ? t.toLowerCase() : t), hay = [text, ...read].map(fold);
  return secrets.filter((s) => hay.some((h) => h.includes(fold(s))));
}
const unsigned = (l: string): Json => {
  const { seq: _s, prev: _p, alg: _al, sig: _g, sig_mldsa65: _gm, ...line } = JSON.parse(l);
  return line;
};
const chainOf = (f: ReturnType<typeof folder>, log: "calls" | "decisions") => {
  const lines = f.lines(`${log}.jsonl`), chain = verifyLines(lines.join("\n") + "\n", log, hybridPublic(loadOrCreateReportKey(join(f.state, "client-report-key.json")).secret));
  return [lines.length > 0, chain.verified === lines.length, chain.unsigned, chain.break];
};

test("on your own machine, by default: the call log and the decision log keep the command text, each line as it was before `logArguments` reached the decision log; the folder and its files are for their owner only", async () => {
  const shell = callsOf("claude-code").find((c) => c.marked && typeof c.input.tool_input.command === "string")!;
  const quiet = callsOf("claude-code").find((c) => !c.marked && typeof c.input.tool_input.command === "string")!;
  const command = shell.input.tool_input.command as string;
  // Not set, and set to true, are the same.
  for (const kept of [folder({}), folder({ logArguments: true })]) {
    for (const c of [shell, quiet]) assert.deepEqual((await hook(c, kept.cfgAt)).seen, [], "nothing leaves");
    // Both commands are in the call log, as the agent gave them, and a line has the members it always had.
    const calls = kept.lines("calls.jsonl").map(unsigned);
    assert.deepEqual(calls.map((l) => l.request.params.arguments.command), [command, quiet.input.tool_input.command]);
    // (and, since the hook keeps it, the id Claude Code gave the call: src/unseen.ts counts with it; and, since
    // the fingerprint of the rules the call was decided under: a hash of the config's `policy` and
    // `tools`, src/rules.ts, and no text of the call)
    for (const l of calls) assert.deepEqual(Object.keys(l), ["at", "caller", "session", "call_id", "coding_agent", "rules", "request"]);
    for (const l of calls) assert.equal(l.rules, RULES);
    assert.deepEqual(calls.map((l) => l.call_id), [shell.input.tool_use_id, quiet.input.tool_use_id]);
    // The decision line of the marked call is the replay's own line (`replayLine`) for the decision the hook's own
    // function makes on that call, with the agent's name after it: worked out here again, and compared whole.
    const decisions = kept.lines("decisions.jsonl").map(unsigned);
    assert.equal(decisions.length, 1, "the call that was not marked has no decision line");
    const at = new Date(decisions[0].at);
    const again = hookDecide({ policy: example.policy, tools: example.tools }, { tool: "Bash", args: shell.input.tool_input, at, passport: undefined, verifier: null, usage: memoryUsage(), limitsUsage: memoryUsage(), callerLabel: "coding agent (main session)" });
    assert.deepEqual(decisions[0], { ...JSON.parse(replayLine({ line: 0, at: at.toISOString(), ...again.decision! })), coding_agent: "claude-code", rules: RULES });
    assert.deepEqual(Object.keys(decisions[0]), ["line", "at", "tool", "agent", "passport", "action", "decision", "limits_alone", "summary", "fingerprint", "coding_agent", "rules"]);
    assert.equal(decisions[0].action.target, command);
    assert.ok(decisions[0].summary.includes(`"${command}"`) && !decisions[0].summary.includes(NOT_KEPT));
    assert.equal("arguments_kept" in decisions[0], false);
    // The state folder and every file in it are for their owner only.
    assert.deepEqual(kept.files(), ["calls.jsonl", "client-report-key.json", "decisions.jsonl"], "and, once a marked call is let through, two files of counts");
    for (const n of kept.files()) assert.equal(statSync(join(kept.state, n)).mode & 0o777, 0o600, n);
    assert.equal(statSync(kept.state).mode & 0o777, 0o700);
  }
});

// The six agents at once: each has a witness and two state folders of its own, and its calls go one after another.
describe("with logArguments false", { concurrency: 4 }, () => {
 for (const agent of AGENT_NAMES) {
  test(`WITH logArguments SET TO FALSE (${agent}): no command, no path and no other text of a call's arguments is in any file the hook writes: the call log, the decision log, the counts, a witness's receipts; the answers are the same and every line is signed`, async (t) => {
    const w = await witness();
    t.after(w.close);
    const calls = callsOf(agent);
    // Every fixture call, twice: with the setting off and a witness that is sent a head after every line (so that the
    // folder holds every kind of file the hook writes), and with nothing set, to compare.
    const bare = folder({ logArguments: false, witness: { url: w.url, everyLines: 1, everySeconds: 0 } }), kept = folder({});
    for (const [i, c] of calls.entries()) {
      const r = await hook(c, bare.cfgAt, "record");
      assert.deepEqual(wentTo(r, `${agent}, call ${i}`).fetched, [`POST ${w.url}`], `${agent}, call ${i}`);
      const k = await hook(c, kept.cfgAt);
      assert.deepEqual([r.status, r.stdout, r.stderr], [k.status, k.stdout, k.stderr], `${agent}, call ${i}: the answer to the agent is the same. The setting changes what is kept, not what is decided`);
    }
    // What is looked for: every text of every call's arguments, as the agent gave them and as the rules read them,
    // each of their lines, the folders and the prompt. Not the session's id and the tool's name: a line keeps those.
    const secrets = [...new Set(calls.flatMap((c) => mustStay(c, false)))];
    assert.ok(secrets.includes(PROMPT) && secrets.length >= 12, "the texts looked for include the prompt and every command and path");
    // The search finds them where they are: with nothing set, the two logs hold the commands and the paths.
    const found = new Set(["calls.jsonl", "decisions.jsonl"].flatMap((n) => heldBy(join(kept.state, n), secrets)));
    assert.ok(found.size >= 10, `with the arguments kept, the logs hold ${found.size} of the texts looked for`);
    // EVERY file under the state folder, whatever its name.
    const files = filesUnder(bare.state);
    for (const n of ["calls.jsonl", "decisions.jsonl", "client-report-key.json", "usage-limits.json", "witness.jsonl"]) assert.ok(files.includes(n), `the state folder holds ${n}: ${files.join(", ")}`);
    for (const n of files) {
      assert.deepEqual(heldBy(join(bare.state, n), secrets), [], `${agent}: ${n} HOLDS A COMMAND, A PATH, A FOLDER OR THE PROMPT`);
      assert.equal(statSync(join(bare.state, n)).mode & 0o777, 0o600, `${n} is for its owner only`);
    }
    // A line of the call log: the time, who called, the session, the agent, the tool's name, and no argument.
    const callLines = bare.lines("calls.jsonl").map(unsigned), keptCalls = kept.lines("calls.jsonl").map(unsigned);
    assert.ok(callLines.length >= calls.length);
    assert.deepEqual(callLines.map((l) => l.request.params.name), keptCalls.map((l) => l.request.params.name), "the same calls, by the same names");
    for (const l of callLines) {
      assert.deepEqual(Object.keys(l).filter((k) => !["at", "caller", "session", "call_id", "coding_agent", "rules", "agent_tool", "arguments_kept", "request"].includes(k)), []);
      assert.equal(l.rules, RULES, "the rules' fingerprint stays with the setting off: it is a hash of the rules, not a text of the call");
      assert.deepEqual([l.arguments_kept, l.request.params.arguments, Object.keys(l.request.params)], [false, {}, ["name", "arguments"]]);
    }
    // The call's id is kept with the setting off too: it is an id the agent made up for the call, not a text of
    // the call's arguments. Claude Code's adapter keeps one, Codex's too, and Cursor's where the
    // input has one (its preToolUse calls; a beforeShellExecution call has none), and Qwen Code's. Gemini CLI's keeps none.
    // OpenCode's keeps the one our plugin hands it.
    assert.deepEqual(callLines.map((l) => l.call_id), agent === "gemini" ? callLines.map(() => undefined) : calls.map((c) => (agent === "opencode" ? c.input.call_id : c.input.tool_use_id)));
    if (agent === "codex") assert.ok(callLines.length > 0 && callLines.every((l) => l.call_id === "call-0001"), "every Codex call here carries the fixture's id");
    if (agent === "cursor") assert.ok(callLines.some((l) => l.call_id) && callLines.some((l) => !l.call_id), "Cursor's calls here are of both kinds");
    // A line of the decision log: the tool with your rule's name for the kind of call, the outcome, the time, who
    // called and the passport's state. The same decisions as with the arguments kept, in the same order.
    const lines = bare.lines("decisions.jsonl").map(unsigned), full = kept.lines("decisions.jsonl").map(unsigned);
    assert.ok(lines.length >= calls.filter((c) => c.marked).length && lines.length === full.length);
    let taken = 0;
    for (const [i, d] of lines.entries()) {
      const was = full[i], why = `${agent}, decision ${i} (${d.tool})`;
      assert.deepEqual(Object.keys(d).filter((k) => !["line", "at", "tool", "agent", "passport", "action", "decision", "limits_alone", "summary", "arguments_kept", "coding_agent", "rules", "enforced"].includes(k)), [], why);
      assert.deepEqual([d.rules, was.rules], [RULES, RULES], `${why}: the same rules' fingerprint with the arguments kept and without`);
      assert.deepEqual([d.tool, d.agent, d.passport, d.decision, d.limits_alone, d.coding_agent, d.enforced], [was.tool, was.agent, was.passport, was.decision, was.limits_alone, was.coding_agent, was.enforced], `${why}: the same decision`);
      assert.deepEqual([d.arguments_kept, "fingerprint" in d, "fingerprint" in was], [false, false, true], `${why}: the line says its arguments were not kept, and carries no hash taken over them`);
      // The action keeps your rule's own words and numbers; what the call would delete or change is left out.
      assert.equal(typeof was.action.target, "string", why);
      assert.deepEqual(Object.keys(d.action).filter((k) => !["kind", "amountCents", "label", "ruleDecision"].includes(k)), [], why);
      assert.deepEqual(d.action, { kind: was.action.kind, amountCents: was.action.amountCents, ...(was.action.label ? { label: was.action.label } : {}), ...(was.action.ruleDecision ? { ruleDecision: was.action.ruleDecision } : {}) }, why);
      // The reason is the one that was shown, with the command or the path replaced by "[not kept]".
      const quoted = `"${shortTarget(was.action.target)}"`;
      assert.equal(d.summary, was.summary.split(quoted).join(NOT_KEPT), why);
      if (was.summary.includes(quoted)) taken++;
      assert.equal(/"[^"]+"/.test(d.summary), false, `${why}: the reason quotes something: ${d.summary}`);
    }
    // Of the nine kinds of marked call, six quote what the call would do. The others are held for the missing
    // passport alone (the example policy lets them through on their own), and their reason quotes nothing.
    assert.ok(taken >= 6 && taken === full.filter((d) => d.summary.includes("This call ")).length, `${taken} reasons had the command or the path taken out`);
    // Signing, the chain and the witness work as they did: every line of both logs is signed and the chain holds,
    // and each head the witness was sent, and signed a receipt for, is the digest of a line as it is kept here.
    assert.deepEqual([chainOf(bare, "calls"), chainOf(bare, "decisions")], [[true, true, 0, null], [true, true, 0, null]]);
    let heads = 0;
    for (const heard of w.heard) {
      for (const h of JSON.parse(heard.body).heads as Json[]) {
        assert.equal(h.digest, lineHash(bare.lines(`${h.log}.jsonl`).find((l) => signedSeq(l) === h.seq)!), `${agent}: the head is of the line without its arguments`);
        heads++;
      }
      assert.deepEqual(carried(heard, secrets), []);
    }
    assert.ok(heads > calls.length && bare.lines("witness.jsonl").length >= 1, "both logs' heads were filed, and receipts were kept");
    assert.deepEqual(bare.lines("witness-errors.jsonl"), []);
  });
 }
});

test("WITH `logArguments: false`, a payment and a trade: no merchant, instrument or category is in any file the hook writes; the amount in cents and the side stay, and are said to", async () => {
  // Two tools of a made-up server, marked as a payment and as a trade, and a passport that verifies offline (so that
  // a call can be allowed on its own, and the counts are written). The names and amounts are invented.
  const tools = [
    { tool: "mcp__bank__pay", kind: "payment", amount: { field: "amount_cents", unit: "cents" }, merchant: { field: "merchant" }, category: { field: "category" } },
    { tool: "mcp__broker__order", kind: "trade", amount: { field: "notional_usd", unit: "dollars" }, side: { field: "side" }, instrument: { field: "symbol" } },
  ];
  const policy = { mode: "auto", perActionLimitCents: 100_000, dailyLimitCents: 500_000, allowedInstruments: ["ACME"], blockedCategories: ["wagering-and-lotteries"], minTier: "L0" };
  const inputs = [
    { tool_name: "mcp__bank__pay", tool_input: { amount_cents: 1250, merchant: "Harbour Lane Stationers", category: "office-supplies-retail" } },
    { tool_name: "mcp__bank__pay", tool_input: { amount_cents: 900, merchant: "Lucky Seven Parlour", category: "Wagering-And-Lotteries" } },
    { tool_name: "mcp__broker__order", tool_input: { notional_usd: 40, side: "sell", symbol: "zeta-holdings" } },
  ].map((i) => ({ agent: "claude-code" as const, marked: true, input: { session_id: "claude-session-0002", hook_event_name: "PreToolUse", cwd: "/work/ledger-repo", ...i } }));
  const names = ["Harbour Lane Stationers", "office-supplies-retail", "Lucky Seven Parlour", "wagering-and-lotteries", "zeta-holdings", "/work/ledger-repo"];
  const cfg = { policy, tools, ...offline("bundle-a2.json") };
  const bare = folder({ ...cfg, logArguments: false }), kept = folder(cfg);
  for (const f of [bare, kept]) for (const c of inputs) {
    const r = await hook(c, f.cfgAt);
    assert.deepEqual([r.seen, r.status], [[], 0], r.stderr);
  }
  const lines = bare.lines("decisions.jsonl").map(unsigned), full = kept.lines("decisions.jsonl").map(unsigned);
  assert.deepEqual(lines.map((d) => d.decision), ["allow", "refuse", "refuse"], lines.map((d) => d.summary).join(" | "));
  assert.deepEqual(lines.map((d) => d.decision), full.map((d) => d.decision));
  // With the arguments kept, the names are in the action and in the reason, in the case the reason gives them.
  assert.deepEqual(full.map((d) => [d.action.merchant ?? d.action.instrument, d.action.category]), [["Harbour Lane Stationers", "office-supplies-retail"], ["Lucky Seven Parlour", "Wagering-And-Lotteries"], ["zeta-holdings", undefined]]);
  assert.match(full[0].summary, /may pay Harbour Lane Stationers for \$12\.50 on its own/);
  assert.equal(full[1].summary, "Refused: wagering-and-lotteries is a blocked category.");
  assert.match(full[2].summary, /ZETA-HOLDINGS: not on the allowed list \(ACME\)/);
  // Without: the kind, the amount in cents and the side, which are numbers and one of two words the limits count
  // with, and no name. The reason says "[not kept]" where a name was.
  assert.deepEqual(lines.map((d) => d.action), [{ kind: "payment", amountCents: 1250 }, { kind: "payment", amountCents: 900 }, { kind: "trade", amountCents: 4000, side: "sell" }]);
  assert.match(lines[0].summary, /may pay \[not kept\] for \$12\.50 on its own/);
  assert.equal(lines[1].summary, "Refused: [not kept] is a blocked category.");
  assert.equal(lines[2].summary, "Refused: [not kept]: not on the allowed list (ACME).");
  for (const d of lines) assert.deepEqual([d.arguments_kept, "fingerprint" in d], [false, false]);
  // No file under the state folder holds one of the names, in any case of its letters; with the arguments kept
  // the two logs hold all of them but the folder, which no line ever held.
  const files = filesUnder(bare.state);
  assert.ok(files.includes("usage.json") && files.includes("usage-limits.json"), files.join(", "));
  for (const n of files) assert.deepEqual(heldBy(join(bare.state, n), names, true), [], `${n} HOLDS A MERCHANT, AN INSTRUMENT OR A CATEGORY`);
  assert.deepEqual([...new Set(["calls.jsonl", "decisions.jsonl"].flatMap((n) => heldBy(join(kept.state, n), names, true)))].sort(), names.slice(0, 5).sort());
  // The counts hold a time and an amount in cents for each call that was let through, under the passport's name.
  const usage = JSON.parse(readFileSync(join(bare.state, "usage.json"), "utf8"));
  assert.deepEqual(Object.values(usage).flat().map((e: any) => Object.keys(e).sort().join()), ["at,cents"]);
  assert.deepEqual(Object.values(usage).flat().map((e: any) => e.cents), [1250]);
});

test("CHECKING A RECORD uses no network: the checking command, on the record kept in test/fixtures/before-rules-two-ways/, under the trap: no use of the network, of DNS, of another program or of a thread; it reads signed and unchanged, and it writes no file", async () => {
  const kept = fileURLToPath(new URL("./fixtures/before-rules-two-ways/client-report.json", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "gate-check-trap-"));
  const copy = join(dir, "record.json");
  writeFileSync(copy, readFileSync(kept));
  const checked = await underTrap([script("check-record.ts"), copy], "");
  assert.deepEqual([checked.loaded?.mode, checked.seen, checked.status], ["refuse", [], 0], checked.stderr);
  assert.match(checked.stdout, /^signed and unchanged\n/);
  // The folder holds the record, and whatever the trap itself was told to write there: nothing the command wrote.
  assert.deepEqual(readdirSync(dir), ["record.json"]);
  // A changed copy is checked the same way, and is said to be changed.
  const changed = JSON.parse(readFileSync(kept, "utf8"));
  changed.report.counts.calls += 1;
  writeFileSync(copy, JSON.stringify(changed));
  const bad = await underTrap([script("check-record.ts"), copy], "");
  assert.deepEqual([bad.loaded?.mode, bad.seen, bad.status], ["refuse", [], 1], bad.stderr);
});
