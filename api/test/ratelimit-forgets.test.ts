// The rate limiter forgets. It holds a client's address in memory to count its lookups, and nothing else of the API
// does (the request log has no address: tested outside the open export). These tests show how long it holds one:
//   - an address idle for more than two minutes is gone at the next request from anyone;
//   - with no request at all, a timer takes it out, and that timer does not keep the process alive;
//   - forgetting changes no answer;
//   - the file writes nothing to a disk or a log.
// What they do not show: that nothing else on the machine (a proxy in front, the operating system) keeps addresses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { FORGET_AFTER_SECONDS, SWEEP_EVERY_MS, rateLimit } from "../src/ratelimit.ts";

/** A limiter on one route, with a clock the test moves. Requests go straight to the route: nothing is listened on.
 *  The client's address is the last entry of X-Forwarded-For, as behind our own proxy. */
function limited(perMinute: number, sweepEveryMs?: number) {
  let clock = 1_000_000;
  const limit = rateLimit({ perMinute, trustProxy: true, now: () => clock, sweepEveryMs });
  const app = new Hono();
  app.get("/look", limit, (c) => c.text("ok"));
  const look = async (address: string) => (await app.request("http://api.test/look", { headers: { "x-forwarded-for": address } })).status;
  return { limit, look, advance: (seconds: number) => (clock += seconds) };
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("an address idle for more than two minutes is forgotten at the next request from anyone; a busy one is kept", async () => {
  assert.equal(FORGET_AFTER_SECONDS, 120);
  const t = limited(5);
  for (const a of ["192.0.2.1", "192.0.2.2", "192.0.2.3"]) assert.equal(await t.look(a), 200);
  assert.equal(t.limit.held(), 3);
  t.advance(100);
  assert.equal(await t.look("192.0.2.3"), 200, "the third address asks again: its two minutes start again");
  t.advance(20);
  assert.equal(await t.look("192.0.2.9"), 200);
  assert.equal(t.limit.held(), 4, "exactly two minutes idle is not yet more than two minutes");
  t.advance(1);
  assert.equal(await t.look("192.0.2.9"), 200);
  assert.equal(t.limit.held(), 2, "the two addresses idle for 121 seconds are gone; the one that asked 21 seconds ago and the one asking now are held");
  t.advance(FORGET_AFTER_SECONDS + 1);
  assert.equal(await t.look("192.0.2.9"), 200);
  assert.equal(t.limit.held(), 1, "only the address that is asking is held");
});

test("forgetting changes no answer: a client over its budget is still refused until its minute has passed, and starts full after it was forgotten", async () => {
  const t = limited(3);
  for (let i = 0; i < 3; i++) assert.equal(await t.look("198.51.100.7"), 200);
  assert.equal(await t.look("198.51.100.7"), 429);
  t.advance(10);
  assert.equal(await t.look("203.0.113.1"), 200, "another client asks");
  assert.equal(await t.look("198.51.100.7"), 429, "the first is still held and still over its budget");
  t.advance(FORGET_AFTER_SECONDS + 1);
  assert.equal(await t.look("203.0.113.2"), 200);
  assert.equal(t.limit.held(), 1, "both earlier addresses were forgotten");
  for (let i = 0; i < 3; i++) assert.equal(await t.look("198.51.100.7"), 200, "a full budget again, as after any idle minute");
  assert.equal(await t.look("198.51.100.7"), 429);
});

test("with no request at all, the timer forgets: nothing is held once two idle minutes have passed", async () => {
  assert.equal(SWEEP_EVERY_MS, 30_000, "the timer the API runs looks every 30 seconds; this test runs one that looks every 20 ms");
  const t = limited(5, 20);
  for (const a of ["192.0.2.1", "192.0.2.2"]) assert.equal(await t.look(a), 200);
  await pause(80);
  assert.equal(t.limit.held(), 2, "the timer ran, and two minutes had not passed: both are held");
  t.advance(FORGET_AFTER_SECONDS + 1);
  await pause(80);
  assert.equal(t.limit.held(), 0, "no request came, and both addresses are gone");
});

test("the timer does not keep the process alive: a process that holds an address ends when its work is done", async () => {
  const limiter = fileURLToPath(new URL("../src/ratelimit.ts", import.meta.url));
  const code = `
    import { Hono } from "hono";
    import { rateLimit } from ${JSON.stringify(limiter)};
    const limit = rateLimit({ perMinute: 5, trustProxy: true });
    const app = new Hono();
    app.get("/look", limit, (c) => c.text("ok"));
    const res = await app.request("http://api.test/look", { headers: { "x-forwarded-for": "192.0.2.1" } });
    console.log(res.status, limit.held());
  `;
  const started = Date.now();
  const out = await new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    // The script is a file's text on the input stream, read as a module; it is started from this folder so that it
    // finds the same packages as this test.
    const p = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "--input-type=module"], { cwd: fileURLToPath(new URL(".", import.meta.url)), stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    p.stdout.on("data", (c) => (stdout += c));
    p.stderr.on("data", (c) => (stderr += c));
    // A process that the timer does keep alive is stopped here, before the timer's first look, and the test fails.
    const stop = setTimeout(() => p.kill(), SWEEP_EVERY_MS / 2);
    p.on("close", (status) => (clearTimeout(stop), resolve({ status, stdout, stderr })));
    p.stdin.end(code);
  });
  assert.deepEqual([out.status, out.stdout.trim()], [0, "200 1"], `the process ended by itself, with one address still held ${out.stderr}`);
  assert.ok(Date.now() - started < SWEEP_EVERY_MS / 2, "it ended long before the timer's first look");
});

test("the limiter's file names no file, database or log to write an address to", () => {
  const source = readFileSync(new URL("../src/ratelimit.ts", import.meta.url), "utf8");
  const imports = [...source.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ["hono", "@hono/node-server/conninfo"], "it imports the web framework's types and the socket's address, and nothing that writes");
  assert.equal(/\b(writeFile|appendFile|createWriteStream|console\.|process\.stdout|process\.stderr|db\.|\.run\()/.test(source), false);
});

test("the limiter is the only file of the API that reads a client's address", () => {
  const src = new URL("../src/", import.meta.url);
  const files = readdirSync(src).filter((f) => f.endsWith(".ts"));
  assert.ok(files.includes("ratelimit.ts") && files.length >= 4);
  // The socket's address, and the headers a proxy puts an address in.
  const reads = /getConnInfo|conninfo|remoteAddress|remote\.address|x-forwarded-for|x-real-ip|["'`]forwarded["'`]|cf-connecting-ip|clientKey\s*\(/i;
  // Code only: a line that is a comment may speak of an address (config.ts says what `trustProxy` means).
  const code = (f: string) => readFileSync(new URL(f, src), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l)).join("\n");
  assert.deepEqual(files.filter((f) => reads.test(code(f))), ["ratelimit.ts"]);
});
