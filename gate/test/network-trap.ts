// A trap for every way a Node process reaches the network or starts another program. It is loaded into a child
// process before anything else (`node --import <this file> …`), by test/no-network.test.ts and
// the test of the page for a client, and is used nowhere else.
//
// Each use of a trapped function is written down as one JSON line in the file GATE_NETWORK_TRAP_LOG names, at the
// moment of the call and before anything is sent. Then, by GATE_NETWORK_TRAP_MODE:
//   refuse (the default)  the call throws. Nothing leaves the process.
//   record                the call goes on as it would have. The test reads where it went.
// The first line of the file says the trap was loaded and what it replaced. A test that finds no such line fails:
// a trap that was not loaded has seen nothing.
//
// What is trapped:
//   fetch, WebSocket, EventSource                    the globals
//   net.connect, net.createConnection                and net.Socket.prototype.connect, which every TCP or pipe
//                                                    connection made from JavaScript goes through, also those of
//                                                    tls, http, https, http2 and of Node's own fetch
//   tls.connect, http.request, http.get, https.request, https.get, http2.connect
//   dns.lookup, dns.lookupService, dns.resolve*, dns.reverse   on the module, on dns.promises, and on both Resolver
//                                                    classes
//   dgram.createSocket and dgram.Socket.prototype.bind, connect, send
//   child_process.spawn, spawnSync, exec, execSync, execFile, execFileSync, fork   (a process could hand the work to
//                                                    another program, such as curl)
//   worker_threads.Worker
// What is NOT trapped, so a test that passes here does not rule it out: a native addon that opens a socket itself,
// and code that reaches Node's internal bindings without going through the modules above. The test checks beside
// this that no installed package holds a native addon.
//
// GATE_NETWORK_TRAP_LEAVE names trapped functions to leave as they are (a list with commas). It is for the trap's
// own test: with `fetch` left alone, a real fetch must still be caught one layer down.
import { appendFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import child_process from "node:child_process";
import dgram from "node:dgram";
import dns from "node:dns";
import http from "node:http";
import http2 from "node:http2";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import worker_threads from "node:worker_threads";

const logAt = process.env.GATE_NETWORK_TRAP_LOG;
if (!logAt) throw new Error("network trap: GATE_NETWORK_TRAP_LOG is not set");
const refuse = process.env.GATE_NETWORK_TRAP_MODE !== "record";
const leave = new Set((process.env.GATE_NETWORK_TRAP_LEAVE ?? "").split(",").filter(Boolean));
const patched: string[] = [];

type Fn = (this: unknown, ...args: any[]) => unknown;
type Holder = Record<string, any>;
const short = (v: unknown) => String(v).slice(0, 300);

/** Writes the use down, then throws (refuse) or returns (record). */
function seen(what: string, to: string): void {
  appendFileSync(logAt!, JSON.stringify({ what, to }) + "\n");
  if (refuse) throw new Error(`network trap: ${what} (${to}) was called, and this run allows no network use`);
}
/** Replaces `holder[name]` with a function that writes the use down first. */
function trap(holder: Holder | undefined, name: string, what: string, to: (args: any[], self: unknown) => string): void {
  const original = holder?.[name] as Fn | undefined;
  if (typeof original !== "function" || leave.has(what)) return;
  holder![name] = function (this: unknown, ...args: any[]) {
    seen(what, to(args, this));
    return original.apply(this, args);
  };
  patched.push(what);
}

/** Where a socket is asked to go: "host:port", or a pipe's path. */
function socketTarget(args: any[]): string {
  let a = args[0];
  if (Array.isArray(a)) a = a[0]; // net.connect hands Socket.prototype.connect its arguments as one list
  if (typeof a === "object" && a !== null) return short(a.path ?? `${a.host ?? "localhost"}:${a.port}`);
  if (typeof a === "number" || /^\d+$/.test(String(a))) return short(`${typeof args[1] === "string" ? args[1] : "localhost"}:${a}`);
  return short(a);
}
/** Where an http(s) request is asked to go: its address, or its host and path. */
function requestTarget(args: any[]): string {
  const a = args[0];
  if (typeof a === "string" || a instanceof URL) return short(a);
  if (typeof a === "object" && a !== null) return short(`${a.method ?? "GET"} ${a.host ?? a.hostname ?? "localhost"}:${a.port ?? ""}${a.path ?? "/"}`);
  return short(a);
}
const first = (args: any[]) => short(typeof args[0] === "object" && args[0] !== null ? JSON.stringify(args[0]) : args[0]);

// The globals. A trapped constructor is a Proxy, so the class keeps its statics and its name.
if (!leave.has("fetch") && typeof globalThis.fetch === "function") {
  const original = globalThis.fetch;
  globalThis.fetch = async function (...args: Parameters<typeof fetch>) {
    const [input, init] = args;
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    seen("fetch", `${method} ${short(input instanceof Request ? input.url : input)}`);
    return original.apply(globalThis, args);
  } as typeof fetch;
  patched.push("fetch");
}
for (const name of ["WebSocket", "EventSource"]) {
  const original = (globalThis as Holder)[name];
  if (typeof original !== "function" || leave.has(name)) continue;
  (globalThis as Holder)[name] = new Proxy(original, { construct: (target, args) => (seen(name, first(args)), Reflect.construct(target, args)) });
  patched.push(name);
}

trap(net, "connect", "net.connect", socketTarget);
trap(net, "createConnection", "net.createConnection", socketTarget);
trap(net.Socket.prototype, "connect", "net.Socket.connect", socketTarget);
trap(tls, "connect", "tls.connect", socketTarget);
trap(http, "request", "http.request", requestTarget);
trap(http, "get", "http.get", requestTarget);
trap(https, "request", "https.request", requestTarget);
trap(https, "get", "https.get", requestTarget);
trap(http2, "connect", "http2.connect", first);

const asksDns = (name: string) => /^(lookup|lookupService|reverse|resolve\w*)$/.test(name);
for (const [holder, label] of [[dns, "dns"], [dns.promises, "dns.promises"], [dns.Resolver?.prototype, "dns.Resolver"], [dns.promises?.Resolver?.prototype, "dns.promises.Resolver"]] as [Holder | undefined, string][]) {
  if (!holder) continue;
  for (const name of Object.getOwnPropertyNames(holder)) if (asksDns(name)) trap(holder, name, `${label}.${name}`, first);
}

trap(dgram, "createSocket", "dgram.createSocket", first);
for (const name of ["bind", "connect", "send"]) trap(dgram.Socket.prototype, name, `dgram.Socket.${name}`, () => "a datagram socket");

for (const name of ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"]) trap(child_process, name, `child_process.${name}`, first);

if (!leave.has("worker_threads.Worker")) {
  (worker_threads as Holder).Worker = new Proxy(worker_threads.Worker, { construct: (target, args) => (seen("worker_threads.Worker", first(args)), Reflect.construct(target, args)) });
  patched.push("worker_threads.Worker");
}

// `import { connect } from "node:net"` reads the module's names when it is linked: this makes them the trapped ones.
syncBuiltinESMExports();
appendFileSync(logAt, JSON.stringify({ what: "trap loaded", mode: refuse ? "refuse" : "record", patched }) + "\n");
