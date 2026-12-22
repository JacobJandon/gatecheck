// The witness (src/witness.ts): a log's key files its head, the witness signs a receipt, and a head that would rewrite
// one it already signed is refused and kept as a record. The requests here are built with the libraries alone, not
// with the Gate's client, so the two cannot agree on a mistake; web/test runs the Gate's client against this service.
// Everything here goes through `setup()` (helpers.ts) and asks nothing of the API but the witness's own routes and
// tables. What is the API's own about the witness (where its key is kept) is in witness-app.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ed25519 } from "@noble/curves/ed25519";
import { canonicalize } from "@ainra/sdk";
import { setup } from "./helpers.ts";

const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const digestOf = (s: string) => createHash("sha256").update(s).digest("base64url");
const thumbprint = (x: string) => createHash("sha256").update(JSON.stringify({ crv: "Ed25519", kty: "OKP", x })).digest("base64url");

/** A developer's machine: its log key, and heads signed with it as the hook signs them. */
function machine() {
  const secret = ed25519.utils.randomPrivateKey();
  const key = b64u(ed25519.getPublicKey(secret));
  const head = (log: string, seq: number, line: string, signer: Uint8Array = secret) => {
    const body = { log, seq, digest: digestOf(line), key };
    return { ...body, sig: b64u(ed25519.sign(new TextEncoder().encode("WITNESS_HEAD_REQUEST_V1\n" + canonicalize({ digest: body.digest, key, log, seq })), signer)) };
  };
  return { secret, key, fingerprint: thumbprint(key), head };
}
/** A receipt checked as anyone would: the witness's published key over the tag and the receipt without its sig. */
function receiptChecks(receipt: any, witnessPublic: string): boolean {
  const { sig, ...body } = receipt;
  return ed25519.verify(Buffer.from(sig, "base64url"), new TextEncoder().encode("WITNESS_HEAD_V1\n" + canonicalize(body)), Buffer.from(witnessPublic, "base64url"));
}

test("receipt round trip: a head filed by its key gets a receipt that checks under the witness's published key, and is listed", async () => {
  const t = setup();
  const m = machine();
  const published = (await t.call("GET", "/v1/witness/key")).json;
  assert.equal(published.alg, "Ed25519");
  assert.equal(Buffer.from(published.public, "base64url").length, 32);
  assert.equal(published.fingerprint, thumbprint(published.public));
  assert.equal(published.mode, "dev");
  assert.match(published.notice.join(" "), /never sees a line, a command, a path or a prompt/);
  assert.match(published.notice.join(" "), /Lines written after it are not covered/);
  assert.match(published.notice.join(" "), /runs in test mode/);

  const filed = await t.call("POST", "/v1/witness/heads", m.head("calls", 49, "line 49"));
  assert.equal(filed.status, 200, JSON.stringify(filed.json));
  assert.deepEqual(Object.keys(filed.json).sort(), ["digest", "key_fingerprint", "log", "seq", "sig", "witness", "witnessed_at"]);
  assert.deepEqual(
    { ...filed.json, sig: "" },
    { log: "calls", seq: 49, digest: digestOf("line 49"), key_fingerprint: m.fingerprint, witnessed_at: t.now(), witness: published.fingerprint, sig: "" },
  );
  assert.ok(receiptChecks(filed.json, published.public));
  // Any change to a receipt, and it no longer checks; nor does it under another key.
  assert.equal(receiptChecks({ ...filed.json, seq: 50 }, published.public), false);
  assert.equal(receiptChecks({ ...filed.json, witnessed_at: filed.json.witnessed_at - 86400 }, published.public), false);
  assert.equal(receiptChecks(filed.json, m.key), false);

  // Both logs in one request, as the hook sends them. The answer names the witness's key.
  t.advance(120);
  const both = await t.call("POST", "/v1/witness/heads", { heads: [m.head("calls", 99, "line 99"), m.head("decisions", 12, "decision 12")] });
  assert.equal(both.status, 200, JSON.stringify(both.json));
  assert.deepEqual(both.json.witness, { alg: "Ed25519", public: published.public, fingerprint: published.fingerprint });
  assert.deepEqual(both.json.results.map((r: any) => [r.receipt.log, r.receipt.seq, r.receipt.witnessed_at, receiptChecks(r.receipt, published.public)]), [["calls", 99, t.now(), true], ["decisions", 12, t.now(), true]]);

  // The same head again: the receipt it already has, with its first time. Nothing new is signed.
  t.advance(60);
  const again = await t.call("POST", "/v1/witness/heads", m.head("calls", 99, "line 99"));
  assert.equal(again.status, 200);
  assert.deepEqual(again.json, both.json.results[0].receipt);
  const earlier = await t.call("POST", "/v1/witness/heads", m.head("calls", 49, "line 49"));
  assert.deepEqual([earlier.status, earlier.json], [200, filed.json], "an earlier head filed again exactly as it was signed is not a rewrite");

  const list = await t.call("GET", `/v1/witness/heads?key_fingerprint=${m.fingerprint}`);
  assert.equal(list.status, 200);
  assert.deepEqual(list.json.receipts, [filed.json, both.json.results[0].receipt, both.json.results[1].receipt]);
  assert.deepEqual([list.json.receipts_total, list.json.refusals_total, list.json.refusals], [3, 0, []]);
  assert.equal(list.json.witness.fingerprint, published.fingerprint);
  // Another key's list is its own, and a fingerprint that is not one is refused.
  assert.deepEqual((await t.call("GET", `/v1/witness/heads?key_fingerprint=${machine().fingerprint}`)).json.receipts, []);
  assert.equal((await t.call("GET", "/v1/witness/heads?key_fingerprint=abc")).status, 400);
  assert.equal((await t.call("GET", "/v1/witness/heads")).status, 400);
});

test("a head filed with another key's signature is refused: nobody files heads for a key they do not hold", async () => {
  const t = setup();
  const m = machine(), other = machine();
  // The victim's key named, the attacker's key signing.
  const forged = await t.call("POST", "/v1/witness/heads", m.head("calls", 7, "line 7", other.secret));
  assert.equal(forged.status, 403, JSON.stringify(forged.json));
  assert.match(forged.json.error, /is not signed by the key it names/);
  // A genuine request with one member changed afterwards: the signature no longer covers it.
  const real = m.head("calls", 7, "line 7");
  for (const edit of [{ seq: 8 }, { log: "decisions" }, { digest: digestOf("another line") }, { key: other.key }]) {
    assert.equal((await t.call("POST", "/v1/witness/heads", { ...real, ...edit })).status, 403, JSON.stringify(edit));
  }
  // A signature made for something else under the same key does not pass as a head request.
  const body = { log: "calls", seq: 7, digest: digestOf("line 7"), key: m.key };
  const untagged = b64u(ed25519.sign(new TextEncoder().encode(canonicalize({ digest: body.digest, key: body.key, log: body.log, seq: body.seq })), m.secret));
  assert.equal((await t.call("POST", "/v1/witness/heads", { ...body, sig: untagged })).status, 403);
  // One bad head in a request of two, and neither is witnessed.
  assert.equal((await t.call("POST", "/v1/witness/heads", { heads: [real, m.head("decisions", 1, "d", other.secret)] })).status, 403);
  assert.equal(t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM witness_heads")!.n, 0, "nothing was witnessed");
  assert.equal((await t.call("POST", "/v1/witness/heads", real)).status, 200, "and the key's holder still files its head");
});

test("a lower line number, or the same number with another digest, is refused with 409 and kept as a record", async () => {
  const t = setup();
  const m = machine();
  const first = (await t.call("POST", "/v1/witness/heads", m.head("calls", 100, "line 100"))).json;
  t.advance(30);

  const rewritten = await t.call("POST", "/v1/witness/heads", m.head("calls", 100, "line 100, rewritten"));
  assert.equal(rewritten.status, 409, JSON.stringify(rewritten.json));
  assert.match(rewritten.json.error, /already signed line number 100 of this key's calls log with another digest/);
  assert.deepEqual(rewritten.json.refusal, { log: "calls", seq: 100, digest: digestOf("line 100, rewritten"), key_fingerprint: m.fingerprint, refused_at: t.now(), reason: "same_seq_other_digest", last: { seq: 100, digest: first.digest, witnessed_at: first.witnessed_at } });
  assert.equal("sig" in rewritten.json.refusal, false, "a refusal is a record, not a receipt: nothing is signed for it");

  const cut = await t.call("POST", "/v1/witness/heads", m.head("calls", 60, "line 60"));
  assert.equal(cut.status, 409);
  assert.match(cut.json.error, /a head never goes back to 60/);
  assert.equal(cut.json.refusal.reason, "lower_seq");

  // The other log of the same key, and the same log of another key, are chains of their own.
  assert.equal((await t.call("POST", "/v1/witness/heads", m.head("decisions", 3, "decision 3"))).status, 200);
  assert.equal((await t.call("POST", "/v1/witness/heads", machine().head("calls", 60, "line 60"))).status, 200);
  // In a request of two, the good head is witnessed, the other refused, and the answer is 409.
  const mixed = await t.call("POST", "/v1/witness/heads", { heads: [m.head("calls", 99, "line 99"), m.head("decisions", 4, "decision 4")] });
  assert.equal(mixed.status, 409);
  assert.deepEqual(mixed.json.results.map((r: any) => (r.receipt ? "receipt" : r.refusal.reason)), ["lower_seq", "receipt"]);
  // The log goes on past the old head: that is witnessed.
  assert.equal((await t.call("POST", "/v1/witness/heads", m.head("calls", 101, "line 101"))).status, 200);

  const list = (await t.call("GET", `/v1/witness/heads?key_fingerprint=${m.fingerprint}`)).json;
  assert.deepEqual(list.receipts.map((r: any) => [r.log, r.seq]), [["calls", 100], ["decisions", 3], ["decisions", 4], ["calls", 101]]);
  assert.deepEqual(list.refusals.map((r: any) => [r.log, r.seq, r.reason, r.last.seq]), [["calls", 100, "same_seq_other_digest", 100], ["calls", 60, "lower_seq", 100], ["calls", 99, "lower_seq", 100]]);
  assert.equal(list.refusals_total, 3);

  // Append-only: the database refuses to change or drop a receipt or a refusal.
  assert.throws(() => t.db.run("UPDATE witness_heads SET digest = ? WHERE seq = 100", digestOf("x")), /append-only/);
  assert.throws(() => t.db.run("DELETE FROM witness_heads"), /append-only/);
  assert.throws(() => t.db.run("UPDATE witness_refusals SET reason = 'lower_seq'"), /append-only/);
  assert.throws(() => t.db.run("DELETE FROM witness_refusals"), /append-only/);
  assert.equal(t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM witness_heads")!.n, 5);
});

test("the witness takes digests only: a request that carries anything else is refused, and nothing but numbers, digests and times is kept", async () => {
  const t = setup();
  const m = machine();
  const head = m.head("calls", 5, "line 5");
  for (const extra of [{ line: '{"request":{"params":{"arguments":{"command":"rm -rf build"}}}}' }, { command: "rm -rf build" }, { prev: "x" }]) {
    const r = await t.call("POST", "/v1/witness/heads", { ...head, ...extra });
    assert.equal(r.status, 400, JSON.stringify(extra));
    assert.match(r.json.error, /and nothing else/);
  }
  assert.equal((await t.call("POST", "/v1/witness/heads", { heads: [head], note: "rm -rf build" })).status, 400);
  for (const bad of [{ ...head, digest: "rm -rf build" }, { ...head, digest: head.digest + "A" }, { ...head, seq: -1 }, { ...head, seq: 1.5 }, { ...head, seq: "5" }, { ...head, log: "prompts" }, { ...head, key: "short" }, { ...head, sig: "short" }, {}, [head], { heads: [] }, { heads: Array(5).fill(head) }]) {
    assert.equal((await t.call("POST", "/v1/witness/heads", bad)).status, 400, JSON.stringify(bad).slice(0, 80));
  }
  assert.equal((await t.call("POST", "/v1/witness/heads", "{")).status, 400);
  assert.equal((await t.call("POST", "/v1/witness/heads", JSON.stringify({ ...head, digest: "A".repeat(9000) }))).status, 413);
  assert.equal(t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM witness_heads")!.n, 0);
  assert.equal((await t.call("POST", "/v1/witness/heads", head)).status, 200);
  const row = t.db.get<Record<string, unknown>>("SELECT * FROM witness_heads")!;
  assert.deepEqual(Object.keys(row).sort(), ["digest", "id", "key_fingerprint", "log", "seq", "sig", "witness", "witnessed_at"], "what the witness keeps");
  assert.equal(JSON.stringify(t.db.all("SELECT * FROM witness_heads")).includes("rm -rf"), false);
});

test("heads are rate-limited per key; another key is unaffected; the next hour resets it", async () => {
  const t = setup();
  // A small quota for the test, on the same routes: the app's own is 600 heads per key per hour.
  const { Hono } = await import("hono");
  const { witnessRoutes, witnessSigner } = await import("../src/witness.ts");
  const app = new Hono();
  witnessRoutes(app, { db: t.db, now: t.now, signer: witnessSigner(ed25519.utils.randomPrivateKey()), mode: "dev", lookups: async (_c, next) => next(), perKeyPerHour: 5, perClientPerMinute: 1000 });
  const post = async (body: unknown) => {
    const res = await app.request("http://witness.test/v1/witness/heads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as any, retry: res.headers.get("retry-after") };
  };
  const busy = machine(), quiet = machine();
  for (let i = 0; i < 5; i++) assert.equal((await post(busy.head("calls", i, `line ${i}`))).status, 200);
  const over = await post(busy.head("calls", 5, "line 5"));
  assert.equal(over.status, 429);
  assert.match(over.json.error, /this key filed 5 heads this hour/);
  assert.ok(Number(over.retry) > 0 && Number(over.retry) <= 3600);
  assert.equal((await post({ heads: [busy.head("calls", 5, "line 5"), busy.head("decisions", 0, "d")] })).status, 429, "two heads in one request count as two");
  assert.equal((await post(quiet.head("calls", 0, "line 0"))).status, 200, "another key has its own quota");
  t.advance(3600);
  assert.equal((await post(busy.head("calls", 5, "line 5"))).status, 200, "a new hour");

  // The app's own routes also limit by client address, like its other open doors.
  const m = machine();
  let limited = 0;
  for (let i = 0; i < 70; i++) if ((await t.call("POST", "/v1/witness/heads", m.head("calls", i, `l${i}`))).status === 429) limited++;
  assert.equal(limited, 10, "60 a minute from one address, then 429");
});

test("the witness by itself (witness-alone.ts): the same routes on a loopback port, a key of its own, the clock it is given, and nothing else of the API", async () => {
  const { startWitnessAlone } = await import("../src/witness-alone.ts");
  let clock = 1_796_115_600;
  const w = await startWitnessAlone({ now: () => clock }), other = await startWitnessAlone();
  try {
    assert.match(w.headsUrl, /^http:\/\/127\.0\.0\.1:\d+\/v1\/witness\/heads$/, "loopback only, on a port the system picked");
    const base = w.headsUrl.replace(/\/v1\/witness\/heads$/, "");
    const get = async (path: string) => {
      const res = await fetch(base + path);
      return { status: res.status, json: (await res.json()) as any };
    };
    const post = async (body: unknown) => {
      const res = await fetch(w.headsUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: res.status, json: (await res.json()) as any };
    };
    const published = (await get("/v1/witness/key")).json;
    assert.equal(published.fingerprint, w.fingerprint);
    assert.equal(published.fingerprint, thumbprint(published.public));
    assert.notEqual(other.fingerprint, w.fingerprint, "each start has a key of its own");
    assert.equal(published.mode, "dev");
    assert.match(published.notice.join(" "), /runs in test mode\. Do not rely on its receipts\./);

    const m = machine();
    const filed = await post(m.head("calls", 3, "line 3"));
    assert.equal(filed.status, 200, JSON.stringify(filed.json));
    assert.equal(filed.json.witnessed_at, clock, "the clock it was given");
    assert.ok(receiptChecks(filed.json, published.public));
    clock += 47;
    const rewrite = await post(m.head("calls", 3, "another line 3"));
    assert.equal(rewrite.status, 409, "the same refusals as in the app");
    assert.equal(rewrite.json.refusal.reason, "same_seq_other_digest");
    const extra = await post({ ...m.head("calls", 4, "line 4"), command: "rm -rf build" });
    assert.equal(extra.status, 400, "a refusal of the routes reads as it does in the app");
    assert.match(extra.json.error, /carries "command"/);
    const list = (await get(`/v1/witness/heads?key_fingerprint=${m.fingerprint}`)).json;
    assert.deepEqual([list.receipts, list.refusals_total], [[filed.json], 1]);
    // Nothing else of the API answers here.
    for (const path of ["/v1/prices", "/v1/stats", "/verify.html", "/"]) assert.equal((await get(path)).status, 404, path);
  } finally {
    await w.close();
    await other.close();
  }
});
