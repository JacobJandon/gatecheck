// The check of a record, by itself (src/record-check.ts, and the command scripts/check-record.ts): the half a client
// runs. It is read here on the record kept in test/fixtures/before-rules/, written by the real hook and the real
// report command and signed one way (Ed25519) with a key that was deleted; on the same record and lines signed again
// two ways (test/fixtures/before-rules-two-ways/, a throwaway key, also deleted), which is the file every test reads
// that is not about the cut-off; and on copies of it changed by hand. No test here depends on today's date: the one
// that reads the record signed one way hands its clock in, before the cut-off and after it.
//
// What is held: the kept record reads signed and unchanged, by the function and by the command; one changed
// character makes it read CHANGED, and the command then exits 1; a file that is not a record is said to be none;
// the command with nothing to read prints how it is used and exits 2; it writes nothing; and the checking half
// imports no file of the making half, so it stands without it.
//
// And the client's minute (`minute`, and `check-record.ts --line`): the one plain answer for the kept record and for
// copies of it changed by hand; each sentence the answer can hold, on made-up records; and that the page
// web/verify.html holds the same code with its types taken out, by its text and by running both on some thousands of
// made-up records.
//
// WHAT THIS DOES NOT SHOW. No record is made here: these tests have one record, made before lines named their
// rules, so the parts a newer record carries (the rules, the map of folders, a witness's receipts, the calls the
// hook did not see) are read here only as "not recorded". The tests that make records and read every part are with
// the making half, which is not in the open set. The page web/verify.html has its own tests in a browser.
// The records the minute is tried on here, but the kept one, are MADE UP and signed by nobody: they show what the
// function says of a record's numbers, not that a real hook ever wrote such numbers. The page's copy of the function
// is run here in Node, taken out of the page's text; that the browser shows what it returns is tested in a browser,
// with real signed records, by a test that is with the making half and not in the open set.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
import { ed25519 } from "@noble/curves/ed25519";
import { INVITE_LINE, MINUTE_CHANGED, MINUTE_LIMITS, MINUTE_MAX_FOLDERS, MINUTE_NOT_A_RECORD, clientReportSigningBytes, linesSentence, minute, minuteFound, minuteOf, recordFingerprint, reportKeyFingerprint, verifyClientReport, type ClientReportFile, type Minute, type MinuteFound } from "../src/record-check.ts";
import { ANSWER_WORDS, mapFingerprint } from "../src/map.ts";
import { verifyLines } from "../src/lines.ts";
import { PLAIN_ED25519_LAST_MS, readKey, verifyHybrid, type PlainKeyJson, type PlainSigJson } from "../src/hybrid.ts";
/** A moment (in seconds) before the cut-off for files signed one way: the kept record of 13 Dec 2026 is read at it. */
const KEPT_READ_AT = Math.floor(Date.parse("2026-12-17T12:00:00Z") / 1000);

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
/** The kept record and its lines as signed on 13 Dec 2026: one way, Ed25519. Read only with a clock handed in. */
const oneWay = (name: string) => readFileSync(at(`./fixtures/before-rules/${name}`), "utf8");
/** The same record and lines signed again two ways: what every other test reads, the command and the page included. */
const KEPT = at("./fixtures/before-rules-two-ways/client-report.json");
const old = (name: string) => readFileSync(at(`./fixtures/before-rules-two-ways/${name}`), "utf8");
const COMMAND = at("../scripts/check-record.ts");
const check = (args: string[]) => spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", COMMAND, ...args], { encoding: "utf8", timeout: 60_000 });

test("the kept record as signed on 13 Dec 2026 (one way) reads signed and unchanged by the checking half alone with a clock before the cut-off, and is refused after it; its lines check out against the key it names", () => {
  const record = JSON.parse(oneWay("client-report.json")) as ClientReportFile, r = record.report;
  // It was signed one way (Ed25519, 13 Dec 2026): read with a clock before the cut-off it is unchanged, and after it refused.
  const read = verifyClientReport(record, { now: KEPT_READ_AT });
  assert.deepEqual([read.verdict, read.ok, read.problems, read.unverified, read.lines, read.rules, read.sample, read.suite, read.suite_words], ["unchanged", true, [], [], "unbroken", "not-stated", false, "Ed25519", "Signed one way (Ed25519), accepted for older files until 31 Mar 2027."]);
  assert.deepEqual([verifyClientReport(record, { now: Math.floor((PLAIN_ED25519_LAST_MS + 1) / 1000) }).verdict, verifyClientReport(record, { now: Math.floor((PLAIN_ED25519_LAST_MS + 1) / 1000) }).reason], ["refused", "alg_downgrade"]);
  const key = Buffer.from((r.key as PlainKeyJson).public, "base64url");
  assert.equal(read.fingerprint, reportKeyFingerprint(key));
  assert.equal(ed25519.verify(Buffer.from((record.signature as PlainSigJson).sig, "base64url"), clientReportSigningBytes(r), key), true);
  // The lines the record was made from are kept beside it: the reader of lines finds what the record wrote down.
  assert.deepEqual({ calls: verifyLines(oneWay("calls.jsonl"), "calls", key, KEPT_READ_AT * 1000), decisions: verifyLines(oneWay("decisions.jsonl"), "decisions", key, KEPT_READ_AT * 1000) }, r.lines);
  assert.equal(linesSentence(r.lines), "lines signed as written: 7 of 7; chain unbroken");
});

test("the kept record signed two ways is the record of 13 Dec 2026 signed again: every line's body is the old line's, and the report is the old one but for its key and its lines' heads; it reads signed and unchanged with the clock before the cut-off and after it", () => {
  const was = JSON.parse(oneWay("client-report.json")) as ClientReportFile, now = JSON.parse(old("client-report.json")) as ClientReportFile;
  const body = (l: string) => l.replace(/,"seq":\d+,"prev":"[^"]*"(?:,"alg":"[^"]*")?,"sig":"[^"]*"(?:,"sig_mldsa65":"[^"]*")?\}$/, "}");
  for (const log of ["calls", "decisions"]) assert.deepEqual(old(`${log}.jsonl`).split("\n").map(body), oneWay(`${log}.jsonl`).split("\n").map(body), log);
  const { key: k1, lines: l1, ...restWas } = was.report, { key: k2, lines: l2, ...restNow } = now.report;
  assert.deepEqual(restNow, restWas);
  const strip = (l: any) => ({ ...l, head: { seq: l.head.seq } });
  assert.deepEqual([strip(l2!.calls), strip(l2!.decisions)], [strip(l1!.calls), strip(l1!.decisions)], "the same counts, and heads at the same line numbers");
  const key = readKey(now.report.key)!;
  assert.equal(key.suite, "hybrid");
  const pk = { ed25519: key.ed25519, mldsa65: key.mldsa65! };
  assert.deepEqual({ calls: verifyLines(old("calls.jsonl"), "calls", pk), decisions: verifyLines(old("decisions.jsonl"), "decisions", pk) }, now.report.lines);
  const sig = now.signature as { ed25519: string; mldsa65: string };
  assert.equal(verifyHybrid(pk, clientReportSigningBytes(now.report), { ed25519: Buffer.from(sig.ed25519, "base64url"), mldsa65: Buffer.from(sig.mldsa65, "base64url") }), null);
  for (const moment of [KEPT_READ_AT, Math.floor((PLAIN_ED25519_LAST_MS + 1) / 1000), Math.floor(Date.parse("2030-01-01T00:00:00Z") / 1000)]) {
    const read = verifyClientReport(now, { now: moment });
    assert.deepEqual([read.verdict, read.ok, read.problems, read.suite, read.suite_words], ["unchanged", true, [], "ainra-hybrid-v1", "Signed two ways: Ed25519 and ML-DSA-65. Both checked."], String(moment));
  }
});

test("a record changed after it was signed reads CHANGED, whatever was changed: a count, the moment it was made, the signature, the key it names; and a file that is no record is said to be none", () => {
  const fresh = () => JSON.parse(old("client-report.json")) as any;
  const count = fresh();
  count.report.counts.calls += 1;
  const period = fresh();
  period.report.made_at += 1;
  const sig = fresh();
  sig.signature.ed25519 = sig.signature.ed25519.slice(0, -2) + (sig.signature.ed25519.endsWith("AA") ? "AB" : "AA");
  for (const [what, file] of [["a count", count], ["the moment it was made", period], ["the signature", sig]] as const) {
    const read = verifyClientReport(file);
    assert.deepEqual([read.verdict, read.ok], ["changed", false], what);
  }
  // Signed by another key: the file then names a key that did not sign it.
  const other = fresh();
  other.report.key.ed25519 = Buffer.from(ed25519.getPublicKey(ed25519.utils.randomPrivateKey())).toString("base64url");
  assert.deepEqual([verifyClientReport(other).verdict, verifyClientReport(other).ok], ["changed", false]);
  for (const none of [null, 7, "a text", [], {}, { report: {}, signature: {} }, { report: { ...fresh().report, v: "client-report-2" }, signature: fresh().signature }])
    assert.deepEqual([verifyClientReport(none).verdict, verifyClientReport(none).ok], ["not-a-report", false], JSON.stringify(none)?.slice(0, 40));
});

test("the command check-record.ts: exit 0 and \"signed and unchanged\" for the kept record; exit 1 for a changed one; exit 2 with how it is used when it is given nothing, or a file that is not JSON; and it writes no file", () => {
  const dir = mkdtempSync(join(tmpdir(), "gate-record-check-"));
  const good = check([KEPT]);
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /^signed and unchanged\n/);
  assert.match(good.stdout, /^the record says: lines signed as written: 7 of 7; chain unbroken$/m);
  assert.match(good.stdout, /^the record says: rules in force: NOT RECORDED \(this record was made before the hook named its rules\)$/m);
  assert.match(good.stdout, /^the record says: marked calls by reason: NOT RECORDED \(this record was made before reasons were counted\)$/m);
  assert.match(good.stdout, /^the record says: prompts stopped before the model: NOT RECORDED \(this record was made before the hook stopped prompts\)$/m);
  // The same file named after --check, as the making command names it.
  assert.equal(check(["--check", KEPT]).stdout, good.stdout);

  const changed = JSON.parse(old("client-report.json"));
  changed.report.counts.calls += 1;
  const changedAt = join(dir, "changed.json");
  writeFileSync(changedAt, JSON.stringify(changed));
  const bad = check([changedAt]);
  assert.equal(bad.status, 1, bad.stdout + bad.stderr);
  assert.equal(/^signed and unchanged/m.test(bad.stdout), false);
  assert.match(bad.stdout, /CHANGED/);

  const nothing = check([]);
  assert.equal(nothing.status, 2);
  assert.match(nothing.stderr, /check-record\.ts <record\.json>/);
  const notJson = join(dir, "not-json.json");
  writeFileSync(notJson, "{ this is not JSON");
  assert.equal(check([notJson]).status, 2);
  assert.equal(check([join(dir, "not-there.json")]).status, 2);
  assert.deepEqual(readdirSync(dir).sort(), ["changed.json", "not-json.json"], "the command wrote nothing beside what the test put there");
});

test("the checking half stands without the making half: neither src/record-check.ts nor scripts/check-record.ts, nor any file they import, imports the file that makes a record, the client's page or the share", () => {
  const seen = new Set<string>();
  const walk = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/^\s*(?:import|export)\b[^"']*\bfrom\s+"(\.[^"]+)"|^\s*\}\s*from\s+"(\.[^"]+)"|\bimport\(\s*"(\.[^"]+)"\s*\)/gm)) {
      const spec = m[1] ?? m[2] ?? m[3];
      assert.equal(/client-report|client-answer|make-client-sample|share/.test(spec), false, `${file} imports ${spec}`);
      walk(fileURLToPath(new URL(spec, `file://${file}`)));
    }
  };
  walk(at("../src/record-check.ts"));
  walk(COMMAND);
  assert.ok(seen.size > 8, `the walk followed the imports (${seen.size} files)`);
});

// ── The client's minute ──────────────────────────────────────────────────────────────────────────────────────────

const KEPT_LINE = "This record is as it was signed. In the time it covers (13 December 2026, UTC), the AI was let through 3 times and refused 2 times.";

test("`--line` prints one line and nothing else: for the kept record, that it is as it was signed and how many times the AI was let through and refused; exit 0; the flag may stand before the file or after it", () => {
  for (const args of [[KEPT, "--line"], ["--line", KEPT], ["--check", KEPT, "--line"]]) {
    const r = check(args);
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, `${KEPT_LINE}\n`, ""], args.join(" "));
  }
  // The same sentence from the function, with what the check found.
  const record = JSON.parse(old("client-report.json"));
  const found = minuteFound(record, verifyClientReport(record));
  assert.deepEqual(found, { verdict: "unchanged", trouble: "none", map: null });
  assert.deepEqual(minuteOf(record, verifyClientReport(record)), { line: KEPT_LINE, accept: true, ask: [], period: "13 December 2026 (UTC)", map: null });
  // The record's counts, read here another way: 5 actions, 2 refused, none put to a person.
  assert.deepEqual([record.report.counts.calls, record.report.counts.refused, record.report.counts.asked], [5, 2, 0]);
});

test("`--line` for a record that is not as signed prints only the sentence that says so, and exits 1; for a file that is no record it says it is none, and exits 1; a file that cannot be read still exits 2", () => {
  const dir = mkdtempSync(join(tmpdir(), "gate-record-line-"));
  const changed = JSON.parse(old("client-report.json"));
  changed.report.counts.refused = 0; // it would read "never refused", if it were believed
  const changedAt = join(dir, "changed.json"), noneAt = join(dir, "none.json"), notJson = join(dir, "not-json.json");
  writeFileSync(changedAt, JSON.stringify(changed));
  writeFileSync(noneAt, JSON.stringify({ name: "something else" }));
  writeFileSync(notJson, "{ this is not JSON");
  const bad = check([changedAt, "--line"]);
  assert.deepEqual([bad.status, bad.stdout], [1, `${MINUTE_CHANGED}\n`]);
  assert.equal(MINUTE_CHANGED, "This record is NOT as it was signed. Something in it was changed after signing, so nothing it says can be trusted. Ask your developer for the file again.");
  assert.equal(/let through|refused|never/.test(bad.stdout), false, "not a count of a file that is not as signed");
  const none = check([noneAt, "--line"]);
  assert.deepEqual([none.status, none.stdout], [1, `${MINUTE_NOT_A_RECORD}\n`]);
  assert.equal(check([notJson, "--line"]).status, 2);
  assert.equal(check(["--line"]).status, 2, "--line alone names no file");
  assert.deepEqual(readdirSync(dir).sort(), ["changed.json", "none.json", "not-json.json"], "the command wrote nothing");
});

test("the whole check prints the record's own fingerprint, the one a client's reply names: 64 hex digits, the same for the same record, another when one count differs, and none for a file that is not as signed", () => {
  const record = JSON.parse(old("client-report.json"));
  const print = recordFingerprint(record.report);
  assert.match(print, /^[0-9a-f]{64}$/);
  assert.match(check([KEPT]).stdout, new RegExp(`^key fingerprint: [A-Za-z0-9_-]{43}\nrecord fingerprint: ${print}$`, "m"));
  assert.equal(recordFingerprint(JSON.parse(JSON.stringify(record.report))), print);
  const other = structuredClone(record.report);
  other.counts.calls += 1;
  assert.notEqual(recordFingerprint(other), print);
  const dir = mkdtempSync(join(tmpdir(), "gate-record-print-")), changedAt = join(dir, "changed.json");
  writeFileSync(changedAt, JSON.stringify({ ...record, report: other }));
  assert.equal(/record fingerprint/.test(check([changedAt]).stdout), false);
  // It is not a member of the record: the record's format is as it was.
  assert.equal(JSON.stringify(record).includes(print), false);
});

// A made-up record's signed part: only what `minute` reads. Signed by nobody.
const report = (counts: object, more: object = {}) => ({ v: "client-report-1", source: "hook", period: { from: "2026-12-08T09:00:00.000Z", to: "2026-12-14T17:30:00.000Z" }, counts: { calls: 44, marked: 3, allowed: 0, asked: 0, refused: 3, refused_switched_off: 0, unreadable_lines: 0, test_clock_lines: 0, ...counts }, ...more });
const AS_SIGNED: MinuteFound = { verdict: "unchanged", trouble: "none", map: null };
const said = (counts: object, more: object = {}, found: Partial<MinuteFound> = {}) => minute(report(counts, more), { ...AS_SIGNED, ...found });
const WHEN = "In the time it covers (8 December 2026 to 14 December 2026, UTC)";

test("the answer for a record with refusals says how many times the AI was let through and how many times it was refused, with the days the record covers; let through is what was neither refused nor put to a person", () => {
  assert.deepEqual(said({}), { line: `This record is as it was signed. ${WHEN}, the AI was let through 41 times and refused 3 times.`, accept: true, ask: [], period: "the time from 8 December 2026 to 14 December 2026 (UTC)", map: null });
  assert.equal(said({ calls: 2, marked: 1, refused: 1 }).line, `This record is as it was signed. ${WHEN}, the AI was let through 1 time and refused 1 time.`);
  // A call put to a person is neither: the record does not say what the person decided.
  assert.equal(said({ marked: 5, asked: 2 }).line, `This record is as it was signed. ${WHEN}, the AI was let through 39 times and refused 3 times; 2 times it had to wait for a person to decide, and the record does not say what the person decided.`);
  // Refused because the AI was switched off by its owner: said, as part of the refused.
  assert.equal(said({ refused_switched_off: 2 }).line, `This record is as it was signed. ${WHEN}, the AI was let through 41 times and refused 3 times, 2 of them because it had been switched off.`);
  assert.equal(said({ refused_switched_off: 9 }).line.includes("3 of them because it had been switched off"), true, "never more than were refused");
  // One day, and no day at all.
  assert.equal(said({}, { period: { from: "2026-12-08T09:00:00Z", to: "2026-12-08T23:59:59Z" } }).line, "This record is as it was signed. In the time it covers (8 December 2026, UTC), the AI was let through 41 times and refused 3 times.");
  assert.deepEqual([said({}, { period: null }).line, said({}, { period: null }).period], ["This record is as it was signed. In the time it covers, the AI was let through 41 times and refused 3 times.", "the time it covers"]);
  assert.equal(said({}, { period: { from: "not a time", to: 7 } }).line, said({}, { period: null }).line, "a time that cannot be read is not printed");
});

test("the answer for a record in which nothing was refused says the AI was never refused; a record with no action says it holds none; stopped messages are counted as messages, and nothing is said of what reached the AI", () => {
  assert.equal(said({ marked: 0, refused: 0 }).line, `This record is as it was signed. ${WHEN}, the AI was let through 44 times and never refused.`);
  assert.deepEqual(said({ calls: 0, marked: 0, refused: 0 }, { period: null }), { line: "This record is as it was signed. It holds no action of the AI.", accept: true, ask: [], period: "the time it covers", map: null });
  assert.equal(said({ prompts_stopped: { total: 4, with_traffic_setting: 4 } }).line, `This record is as it was signed. ${WHEN}, the AI was let through 41 times and refused 3 times. The stop in front of the AI also blocked 4 messages typed to the AI.`);
  assert.equal(said({ calls: 0, marked: 0, refused: 0, prompts_stopped: { total: 1 } }).line, `This record is as it was signed. ${WHEN}, it holds no action of the AI. The stop in front of the AI blocked 1 message typed to the AI.`);
  for (const r of [said({ prompts_stopped: { total: 4 } }), said({ calls: 0, marked: 0, refused: 0, prompts_stopped: { total: 1 } })]) assert.equal(/reached|never saw|did not see|nothing of/i.test(r.line), false, "a blocked message is counted, and no more is claimed");
});

test("the answer for a record that counts calls the stop did not see says how many, and that the record is not complete; it offers nothing to accept and gives the question to ask; a record that was not compared, or that saw every call, says nothing of it", () => {
  const unseen = { checked: true, of: 44, seen: 41, calls: 3 };
  const r = said({}, { unseen });
  assert.equal(r.line, `This record is as it was signed. ${WHEN}, the AI was let through 41 times and refused 3 times. But the stop in front of the AI did not see 3 of the AI's 44 actions, so the record is not complete.`);
  assert.deepEqual([r.accept, r.ask], [false, ["why the stop in front of your AI did not see 3 of its 44 actions"]]);
  assert.equal(said({}, { unseen: { checked: true, of: 1, seen: 0, calls: 1 } }).line.endsWith("did not see 1 of the AI's 1 action, so the record is not complete."), true);
  for (const quiet of [undefined, { checked: false }, { checked: true, of: 44, seen: 44, calls: 0 }, { checked: true, of: 44, seen: 40, calls: 3 }, { checked: true, of: "44", seen: 41, calls: 3 }, "all seen"]) {
    const q = said({}, { unseen: quiet });
    assert.equal(q.line, `This record is as it was signed. ${WHEN}, the AI was let through 41 times and refused 3 times.`, JSON.stringify(quiet));
    assert.equal(/every|all of|complete/.test(q.line), false, "never that every call was seen");
  }
});

test("the answer for a sample says first that it is a sample made from test actions and not a record of the client's code, and never offers a text that accepts it", () => {
  const r = said({ test_clock_lines: 47 }, { sample: true });
  assert.equal(r.line, `This is a sample record, made from test actions. It is not a record of your code. The sample is as it was signed. ${WHEN}, the AI was let through 41 times and refused 3 times.`);
  assert.equal(r.accept, false);
  // Only the signed member counts, and only `true`.
  for (const not of [undefined, false, "true", 1]) assert.equal(said({}, { sample: not }).line.startsWith("This record is as it was signed."), true, String(not));
});

test("the answer for a file that is not as signed is one sentence and nothing of the file: no count, no map, nothing to accept, whatever the file holds and whatever else the reader says it found", () => {
  const nothing = { line: MINUTE_CHANGED, accept: false, ask: [], period: "", map: null };
  const map = { content: { gatecheck_map: 1, folders: [], rest: { ai: "no" } }, fingerprint: "a".repeat(64) };
  for (const found of [{ verdict: "changed", trouble: "none", map: null }, { verdict: "changed", trouble: "none", map }, { verdict: "not-a-report" }, {}, null, "unchanged"]) assert.deepEqual(minute(report({}), found), nothing, JSON.stringify(found));
  for (const none of [null, undefined, 7, "a text", []]) assert.deepEqual(minute(none, AS_SIGNED), nothing, "what is no record has no answer");
  const record = JSON.parse(old("client-report.json"));
  record.report.counts.calls += 1;
  assert.deepEqual(minuteOf(record, verifyClientReport(record)), nothing);
});

const OPEN_MAP = { gatecheck_map: 1, agreed: { by: "The owner of the code", on: "2026-12-01" }, folders: [{ path: "payments/", ai: "no" }, { path: "docs/", ai: "only", may: "read" }, { path: "legal/", ai: "ask", contact: "The owner", approval: { by: "The owner", on: "2026-12-02" } }, { path: "keys/", ai: "no" }], rest: { ai: "only", may: "change" } };
const LOOSE_MAP = "which map of folders your AI worked under and when, because it was not the same for every action in this record";
const CLOSED_MAP = { gatecheck_map: 1, folders: [{ path: "src/", ai: "no" }], rest: { ai: "no" } };
const held = (content: object) => ({ content, fingerprint: mapFingerprint(content) });
const seenUnder = (content: object, parts: object[], more: object = {}) => ({ map: { seen: [{ fingerprint: mapFingerprint(content), calls: 44, parts, no_part: 0, refused_no_part: [] }], not_recorded: 0, ...more } });

test("the map in the answer: only a map the reader checked is shown, one line for each folder and one for everything else, with the three answers word for word; and the answer says the AI was never let through into a part marked “No AI on our code.” only when the record counts none let through there", () => {
  const parts = [{ entry: 0, read: 30, change: 11, refused: 0 }, { entry: 1, read: 0, change: 0, refused: 2 }, { entry: 4, read: 0, change: 0, refused: 1 }];
  const r = said({}, seenUnder(OPEN_MAP, parts), { map: held(OPEN_MAP) });
  assert.equal(r.line, `This record is as it was signed. ${WHEN}, the AI was let through 41 times and refused 3 times. By the record, the AI was never let through into a part marked “No AI on our code.” It was refused there 3 times.`);
  assert.deepEqual(r.map, {
    fingerprint: mapFingerprint(OPEN_MAP), closed: false, tied: true, more: 0,
    agreed: "The map says who on your side agreed to it: The owner of the code, on 2026-12-01.",
    lines: [
      { where: "payments/", answer: ANSWER_WORDS.no },
      { where: "docs/", answer: `${ANSWER_WORDS.only} Read.` },
      { where: "legal/", answer: `${ANSWER_WORDS.ask} An approval is written in the map.` },
      { where: "keys/", answer: ANSWER_WORDS.no },
      { where: "Everything else", answer: `${ANSWER_WORDS.only} Read and change.` },
    ],
  });
  assert.equal(r.accept, true);
  // No refusal there: the same claim, without the count.
  assert.equal(said({}, seenUnder(OPEN_MAP, [parts[0]]), { map: held(OPEN_MAP) }).line.endsWith("never let through into a part marked “No AI on our code.”"), true);
  // The record counts a call let through into a closed part: said in capitals, nothing to accept, a question.
  const into = said({}, seenUnder(OPEN_MAP, [parts[0], { entry: 4, read: 1, change: 1, refused: 0 }]), { map: held(OPEN_MAP) });
  assert.equal(into.line.endsWith("By the record, the AI WAS let through 2 times into a part marked “No AI on our code.”"), true);
  assert.deepEqual([into.accept, into.ask], [false, ["why your AI was let through into a part marked “No AI on our code.”"]]);
  // Without a map the reader checked, no folder is named and nothing is said of one, whatever the record says.
  const alone = said({}, { ...seenUnder(OPEN_MAP, parts), rules: { included: { text: JSON.stringify({ map: { content: OPEN_MAP } }) } } });
  assert.deepEqual([alone.map, alone.line], [null, `This record is as it was signed. ${WHEN}, the AI was let through 41 times and refused 3 times.`]);
  // An approval is said with its end; one that had run out by the last time the record covers is not said to hold.
  const approved = (approval: object) => {
    const waits = { gatecheck_map: 1, folders: [{ path: "legal/", ai: "ask", contact: "The owner", approval }], rest: { ai: "only", may: "change" } };
    return said({}, seenUnder(waits, []), { map: held(waits) }).map!.lines[0].answer;
  };
  const by = "The owner of the code", on = "2026-12-01";
  assert.equal(approved({ by, on, until: "2099-03-31T00:00:00Z" }), `${ANSWER_WORDS.ask} An approval is written in the map, until 31 March 2099, 00:00 UTC.`);
  assert.equal(approved({ by, on, until: "2020-05-03T12:30:00Z" }), `${ANSWER_WORDS.ask} The approval written in the map ended on 3 May 2020, 12:30 UTC.`);
  assert.equal(approved({ by, on, until: "next spring" }), `${ANSWER_WORDS.ask} An approval is written in the map.`);
  // A map with no closed part: listed, and no sentence about closed parts.
  const open = { gatecheck_map: 1, folders: [{ path: "web/", ai: "only", may: "change" }], rest: { ai: "ask", contact: "The owner" } };
  const o = said({}, seenUnder(open, []), { map: held(open) });
  assert.deepEqual([o.line, o.map!.agreed, o.map!.lines], [`This record is as it was signed. ${WHEN}, the AI was let through 41 times and refused 3 times.`, "The map does not say that anyone on your side agreed to it.", [{ where: "web/", answer: `${ANSWER_WORDS.only} Read and change.` }, { where: "Everything else", answer: ANSWER_WORDS.ask }]]);
});

test("a map that was not the one map of every action says nothing about single folders: two maps in the record, a call with no word of a map, or another map than the one the rules hold; and a map that does not read as a map is not shown at all", () => {
  const parts = [{ entry: 1, read: 0, change: 0, refused: 2 }], one = seenUnder(OPEN_MAP, parts).map;
  const loose = [
    { map: { ...one, seen: [...one.seen, { fingerprint: "b".repeat(64), calls: 3, parts: [] }] } },
    { map: { ...one, not_recorded: 2 } },
    { map: { ...one, seen: [{ ...one.seen[0], fingerprint: "c".repeat(64) }] } },
  ];
  for (const more of loose) {
    const r = said({}, more, { map: held(OPEN_MAP) });
    assert.equal(r.line, `This record is as it was signed. ${WHEN}, the AI was let through 41 times and refused 3 times. The map of folders was not the same for every action in the record, so this says nothing about single folders. It does not show that the AI was kept out of the parts marked “No AI on our code.”`);
    assert.deepEqual([r.map!.tied, r.map!.lines.length, r.accept, r.ask], [false, 5, false, [LOOSE_MAP]], "a map with a closed part that did not hold for every action, and actions let through: a question, and nothing to accept");
  }
  // Nothing let through, or no closed part in the map: no question is left.
  assert.equal(said({ calls: 3 }, loose[1], { map: held(OPEN_MAP) }).accept, true);
  const shared = { gatecheck_map: 1, folders: [{ path: "web/", ai: "only", may: "change" }], rest: { ai: "only", may: "read" } };
  assert.equal(said({}, { map: { ...seenUnder(shared, []).map, not_recorded: 2 } }, { map: held(shared) }).accept, true);
  for (const bad of [{ gatecheck_map: 1, folders: [], rest: { ai: "yes" } }, { gatecheck_map: 1, folders: [{ path: 7, ai: "no" }], rest: { ai: "no" } }, { gatecheck_map: 1, folders: "none", rest: { ai: "no" } }, { gatecheck_map: 1, folders: [{ path: "a/", ai: "toString" }], rest: { ai: "no" } }, { folders: [] }])
    assert.equal(said({}, seenUnder(bad, []), { map: held(bad) }).map, null, JSON.stringify(bad));
  // A long map: the first twenty folders, and how many more there are.
  const long = { gatecheck_map: 1, folders: Array.from({ length: 23 }, (_, i) => ({ path: `part-${i + 1}/`, ai: "only", may: "read" })), rest: { ai: "no" } };
  const l = said({}, seenUnder(long, []), { map: held(long) }).map!;
  assert.deepEqual([MINUTE_MAX_FOLDERS, l.lines.length, l.more, l.lines.at(-1)], [20, 21, 3, { where: "Everything else", answer: ANSWER_WORDS.no }]);
});

test("a map that is closed everywhere: the answer leads with “No AI on our code.” and says the record shows the AI was kept out, the map is one line and no list by folder; when the record counts a call let through or put to a person under such a map, the answer says the AI was NOT kept out and offers nothing to accept", () => {
  const parts = [{ entry: 0, read: 0, change: 0, refused: 2 }, { entry: 1, read: 0, change: 0, refused: 1 }];
  const out = said({ calls: 3, prompts_stopped: { total: 2 } }, seenUnder(CLOSED_MAP, parts), { map: held(CLOSED_MAP) });
  assert.equal(out.line, "“No AI on our code.” That is the map's answer for every part of the project. This record is as it was signed. By the record, the AI was kept out in the time it covers (8 December 2026 to 14 December 2026, UTC): it tried to act 3 times and was refused every time, and 2 messages typed to it were blocked.");
  assert.deepEqual(out.map, { fingerprint: mapFingerprint(CLOSED_MAP), closed: true, tied: true, agreed: "The map does not say that anyone on your side agreed to it.", lines: [{ where: "Every part of the project", answer: ANSWER_WORDS.no }], more: 0 });
  assert.deepEqual([out.accept, out.ask], [true, []]);
  assert.equal(/let through|may |Read|only this|Ask us/.test(out.line + JSON.stringify(out.map)), false, "no permission of an AI is listed, for a client whose answer is no");
  assert.equal(said({ calls: 1, marked: 1, refused: 1 }, seenUnder(CLOSED_MAP, [parts[1]]), { map: held(CLOSED_MAP) }).line.endsWith("it tried to act 1 time and was refused every time."), true);
  // Not kept out: one call let through, or one put to a person.
  for (const counts of [{ calls: 4 }, { calls: 4, marked: 4, asked: 1 }]) {
    const r = said(counts, seenUnder(CLOSED_MAP, parts), { map: held(CLOSED_MAP) });
    assert.match(r.line, /^“No AI on our code\.” That is the map's answer for every part of the project\. This record is as it was signed\. But by the record the AI was not kept out: in the time it covers \(8 December 2026 to 14 December 2026, UTC\), the AI was let through [01] times? and refused 3 times/);
    assert.equal(/was kept out/.test(r.line), false);
    assert.deepEqual([r.accept, r.ask], [false, ["why your AI was let through when the map says “No AI on our code.” for every part of the project"]]);
  }
  // More refused in its closed parts than in all: the record contradicts itself, and nothing is said of what the AI did.
  assert.match(said({ calls: 1, marked: 1, refused: 1 }, seenUnder(CLOSED_MAP, parts), { map: held(CLOSED_MAP) }).line, /Its counts do not add up/);
  // A closed map that was not the one map of every action does not lead with its answer: it may have been taken away.
  const loose = said({ calls: 3 }, { map: { ...seenUnder(CLOSED_MAP, parts).map, not_recorded: 1 } }, { map: held(CLOSED_MAP) });
  assert.equal(loose.line, `This record is as it was signed. ${WHEN}, the AI was let through 0 times and refused 3 times. The map of folders was not the same for every action in the record, so this says nothing about single folders.`);
  assert.equal(loose.accept, true, "nothing was let through");
  const taken = said({ calls: 5 }, { map: { ...seenUnder(CLOSED_MAP, parts).map, not_recorded: 2 } }, { map: held(CLOSED_MAP) });
  assert.match(taken.line, /^This record is as it was signed\. .*let through 2 times.* It does not show that the AI was kept out of the parts marked “No AI on our code\.”$/);
  assert.deepEqual([taken.accept, taken.ask], [false, [LOOSE_MAP]]);
});

test("the answer never reads cleaner than the record: counts that do not add up give no short answer; a replay says nothing was stopped at the time; lines that could not be read, lines made in a test, a problem another check found and a part that could not be verified are each said, and all but the last leave nothing to accept", () => {
  for (const counts of [{ marked: 4 }, { refused: 50, marked: 50 }, { asked: 42, marked: 45 }]) {
    const r = said(counts);
    assert.deepEqual([r.line, r.accept, r.ask], ["This record is as it was signed. Its counts do not add up, so this gives no short answer about what the AI did.", false, ["why the counts in this record do not add up"]], JSON.stringify(counts));
  }
  const replay = said({ marked: 5, asked: 2 }, { source: "replay" });
  assert.equal(replay.line, "This record is as it was signed. It is a replay: it shows what the stop in front of the AI would have decided on actions the AI had already done. Nothing was stopped at the time. Of 44 actions in the time it covers (8 December 2026 to 14 December 2026, UTC), 39 would be let through, 2 would wait for a person and 3 would be refused.");
  assert.deepEqual([replay.accept, replay.ask], [false, ["whether the stop was in front of your AI when it worked"]]);
  const unread = said({ unreadable_lines: 2 });
  assert.equal(unread.line, `This record is as it was signed. ${WHEN}, the AI was let through 41 times and refused 3 times. 2 lines of the developer's log could not be read and are not counted.`);
  assert.deepEqual([unread.accept, unread.ask], [false, ["why 2 lines of your log could not be read"]]);
  const test1 = said({ test_clock_lines: 1 });
  assert.equal(test1.line, `This record is as it was signed. ${WHEN}, the AI was let through 41 times and refused 3 times. 1 line of it was made in a test and is not real.`);
  assert.equal(test1.accept, false);
  const problem = said({}, {}, { trouble: "problem" });
  assert.equal(problem.line, `This record is as it was signed. ${WHEN}, the AI was let through 41 times and refused 3 times. But another check found a problem in this record. Read the detail before you rely on it.`);
  assert.deepEqual([problem.accept, problem.ask], [false, ["what the problem in this record is"]]);
  const part = said({}, {}, { trouble: "unverified" });
  assert.equal(part.line, `This record is as it was signed. ${WHEN}, the AI was let through 41 times and refused 3 times. One part of it could not be checked here, and that part does not count as a pass.`);
  assert.equal(part.accept, true, "as the page keeps its green box and the command exits 3, not 1");
});

test("what the check found is handed to the answer as it is: a break in the chain of lines is a problem; the calls the stop did not see are read from the record and are not counted twice; a record with no problem has none", () => {
  const record = JSON.parse(old("client-report.json"));
  const read = verifyClientReport(record);
  assert.equal(minuteFound(record, read).trouble, "none");
  // The same check with a problem of the lines, and with the one problem that is the unseen calls.
  assert.equal(minuteFound(record, { ...read, problems: ["the record says its call log was broken at line 5"] }).trouble, "problem");
  assert.equal(minuteFound(record, { ...read, unseen: "some-unseen", problems: ["the record says the hook did not see 1 of the agent's 4 calls"] }).trouble, "none");
  assert.equal(minuteFound(record, { ...read, unseen: "some-unseen", problems: ["the record says the hook did not see 1 of the agent's 4 calls", "another"] }).trouble, "problem");
  assert.equal(minuteFound(record, { ...read, unverified: ["a registrar this check does not know"] }).trouble, "unverified");
  assert.equal(minuteFound(record, { ...read, public_log: "test" }).trouble, "unverified");
  assert.deepEqual(minuteFound(record, { ...read, verdict: "changed" }), { verdict: "changed", trouble: "none", map: null });
  // The map is handed over only when the rules in the record give the fingerprint the record names.
  const rules = (matches: boolean) => ({ ...read, rules_in_force: { state: "recorded" as const, seen: [], not_recorded: { calls: 0, marked: 0 }, problems: [], included: { fingerprint: "f".repeat(64), text: JSON.stringify({ map: { allowed: {}, content: CLOSED_MAP }, policy: {}, tools: [] }), matches } } });
  assert.deepEqual(minuteFound(record, rules(true)).map, held(CLOSED_MAP));
  assert.equal(minuteFound(record, rules(false)).map, null);
});

test("what the record cannot show stands in four lines, in plain words: that no other AI was used, that the stop is not a locked room, that whoever changes the AI's settings can take the stop out, and that it shows only what the stop saw", () => {
  assert.deepEqual(MINUTE_LIMITS, [
    "It cannot show that no other AI was used on your code.",
    "The stop is not a locked room. It answers yes or no to what the AI asks to do, on the developer's own machine, and it does not fence that machine in.",
    "Whoever can change the AI's settings can take the stop out.",
    "It shows only what the stop saw. The developer's own machine wrote the record and signed it.",
  ]);
  const all = [...MINUTE_LIMITS, MINUTE_CHANGED, MINUTE_NOT_A_RECORD].join(" ");
  assert.equal(/\bhooks?\b|tool call|\bhash|JSON|sandbox|secure|guarantee|prevents|proof/i.test(all), false);
});

// ── The page's copy of the same code. ────────────────────────────────────────────────────────────────────────────
const PAGE_AT = at("../../web/verify.html");
const between = (text: string, what: string) => {
  const m = /\/\/ ── MINUTE: BEGIN[^\n]*\n([\s\S]*?)\n\s*\/\/ ── MINUTE: END ──/.exec(text);
  assert.ok(m, `${what} holds the two MINUTE marks`);
  return m[1];
};
/** The page's own function, taken out of the page's text and run here. The text is this repository's own file.
 *  nosemgrep: code-from-text */
const pageMinute = () => new Function(`${between(readFileSync(PAGE_AT, "utf8"), "web/verify.html")}\nreturn { minute, MINUTE_CHANGED, MINUTE_LIMITS, MINUTE_MAX_FOLDERS };`)() as { minute: (report: unknown, found: unknown) => Minute; MINUTE_CHANGED: string; MINUTE_LIMITS: string[]; MINUTE_MAX_FOLDERS: number };

test("the page web/verify.html holds the minute's code as this file's code with its types taken out and nothing else changed: the two texts are the same but for spaces, and the page's four limits and its warning are this file's", () => {
  const squeezed = (code: string) => code.replace(/\s+/g, "");
  const here = stripTypeScriptTypes(between(readFileSync(at("../src/record-check.ts"), "utf8"), "src/record-check.ts")).replace(/^export /gm, "");
  const there = between(readFileSync(PAGE_AT, "utf8"), "web/verify.html");
  assert.ok(squeezed(here).length > 5000, "the code between the marks was read");
  assert.equal(squeezed(there), squeezed(here), "change gate/src/record-check.ts first, then the page's copy, to the letter");
  const page = pageMinute();
  assert.deepEqual([page.MINUTE_CHANGED, page.MINUTE_LIMITS, page.MINUTE_MAX_FOLDERS], [MINUTE_CHANGED, MINUTE_LIMITS, MINUTE_MAX_FOLDERS]);
});

test("THE INVITATION LINE: one short plain line for a client with more than one contractor, near the end of the block \"In one minute\" of web/verify.html, there once and nowhere else in the page; it holds no link, no address, no name and no comparison, and the page gained nothing that loads or sends", () => {
  assert.equal(INVITE_LINE, "Other contractors work in your code too? You can ask each of them for the same: a map of your folders, a statement in their own name, and a record you check yourself.");
  assert.ok(INVITE_LINE.length < 180 && !INVITE_LINE.includes("\n"), "one short line");
  assert.doesNotMatch(INVITE_LINE, /https?:|www\.|@|\.(com|org|io|ai|dev|test)\b|\//i, "no link and no address");
  assert.doesNotMatch(INVITE_LINE, /Gatecheck|AINRA|Claude|Codex|Cursor|Gemini|OpenAI|Anthropic/i, "no name of a company or a product");
  assert.doesNotMatch(INVITE_LINE, /\b(better|best|unlike|than|only|first|safer|secure|guarantee|prove[sn]?|free|price|buy|sign up|refer)/i, "no comparison, no promise and nothing to buy");
  const html = readFileSync(PAGE_AT, "utf8");
  assert.equal(html.split(INVITE_LINE).length - 1, 1, "the line is in the page once");
  assert.equal(html.split('<p id="minuteOthers">' + INVITE_LINE + "</p>").length - 1, 1, "as one paragraph of its own, with no link and no script in it");
  // Where it stands: inside the block a client reads first, after the ready replies, before the block's last line.
  const block = html.slice(html.indexOf('<section id="minute"'), html.indexOf("</section>", html.indexOf('<section id="minute"')));
  const order = ['id="minuteReply"', 'id="minuteSample"', 'id="minuteOthers"', "Every count behind this answer is further down this page"].map((mark) => block.indexOf(mark));
  assert.ok(order.every((i) => i > 0) && order.join() === [...order].sort((a, b) => a - b).join(), "near the end of the block, after the replies");
  assert.ok(block.length - block.indexOf('id="minuteOthers"') < 500, "one of the block's last two lines");
  // The page as a whole still names nothing to load: no tag that fetches, no address in an attribute, one script
  // (its own, inside the file), and no call that opens a connection anywhere in that script.
  assert.equal(/<(a|link|img|iframe|object|embed|form|base|audio|video|source)\b/i.test(html), false, "no tag that links or loads");
  assert.equal(/\s(href|src|srcset|action|ping|formaction)\s*=/i.test(html.replace(/<script>[\s\S]*<\/script>/, "")), false, "no attribute that links or loads");
  assert.equal((html.match(/<script\b/g) ?? []).length, 1);
  const script = /<script>([\s\S]*)<\/script>/.exec(html)![1];
  for (const call of [/\bfetch\s*\(/, /XMLHttpRequest/, /\bWebSocket\b/, /EventSource/, /sendBeacon/, /\bimport\s*\(/, /importScripts/, /new\s+Image\b/, /\.src\s*=/, /location\.(href|assign|replace)\s*[=(]/, /window\.open\s*\(/]) assert.equal(call.test(script), false, `the page's script holds ${call}`);
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="[^"]*connect-src 'none'|<meta http-equiv="Content-Security-Policy" content="default-src 'none'/, "the page's own policy still closes every connection");
});

test("the page's copy and this file's function give the same answer, word for word, for the kept record and for 6000 made-up records from a fixed seed that between them reach every sentence the answer can hold", () => {
  const page = pageMinute();
  const record = JSON.parse(old("client-report.json"));
  assert.deepEqual(page.minute(record.report, minuteFound(record, verifyClientReport(record))), minuteOf(record, verifyClientReport(record)));
  assert.equal(page.minute(record.report, AS_SIGNED).line, KEPT_LINE);
  // A small generator with a fixed seed: the same records on every run.
  let seed = 20261215;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const pick = <T,>(of: readonly T[]): T => of[Math.floor(next() * of.length)];
  const maps = [null, held(OPEN_MAP), held(CLOSED_MAP), held({ gatecheck_map: 1, folders: [], rest: { ai: "no" } }), held({ gatecheck_map: 1, folders: [{ path: "x/", ai: "maybe" }], rest: { ai: "no" } }), held({ gatecheck_map: 1, folders: Array.from({ length: 25 }, (_, i) => ({ path: `p${i}/`, ai: i % 3 ? "only" : "no", may: "read" })), rest: { ai: "ask", contact: "x" } }), { content: "not a map", fingerprint: 7 }];
  const reached = new Map<string, number>();
  const SENTENCES: [string, RegExp][] = [
    ["not as signed", /NOT as it was signed/], ["as signed", /^This record is as it was signed\./], ["a sample", /^(“No AI on our code\.” That is the map's answer for every part of the project\. )?This is a sample record/],
    ["let through and refused", /let through \d+ times? and refused \d+ times?/], ["never refused", /and never refused/], ["switched off", /because it had been switched off/], ["put to a person", /had to wait for a person to decide/],
    ["no action", /It holds no action of the AI\./], ["no action, messages blocked", /it holds no action of the AI\. The stop in front of the AI blocked/], ["messages also blocked", /also blocked \d+ messages? typed to the AI/],
    ["closed everywhere", /^“No AI on our code\.” That is the map's answer/], ["kept out", /the AI was kept out/], ["not kept out", /the AI was not kept out/],
    ["never into a closed part", /was never let through into a part marked/], ["refused there", /It was refused there/], ["WAS let into a closed part", /the AI WAS let through/], ["not one map", /was not the same for every action/],
    ["a replay", /It is a replay/], ["counts do not add up", /Its counts do not add up/], ["calls not seen", /did not see \d+ of the AI's/], ["lines not read", /could not be read and (is|are) not counted/], ["lines made in a test", /made in a test/],
    ["a problem", /another check found a problem/], ["a part not verified", /could not be checked here/],
  ];
  for (let i = 0; i < 6000; i++) {
    const calls = pick([0, 0, 1, 2, 5, 44, 1000]), refused = pick([0, 1, 3, 3, calls]), asked = pick([0, 0, 0, 1, 2]);
    const map = pick(maps), under = map && typeof map.fingerprint === "string" ? map.fingerprint : "d".repeat(64);
    const parts = Array.from({ length: pick([0, 1, 3, 6]) }, (_, e) => ({ entry: pick([e, e + 1, 30, -1, "1"]), read: pick([0, 0, 0, 0, 1]), change: pick([0, 0, 0, 0, 2]), refused: pick([0, 0, 1]) }));
    const made = {
      v: "client-report-1",
      source: pick(["hook", "hook", "hook", "hook", "replay", 7]),
      ...(next() < 0.15 ? { sample: pick([true, true, "true"]) } : {}),
      period: pick([null, { from: "2026-12-08T09:00:00.000Z", to: "2026-12-14T17:30:00.000Z" }, { from: "2026-12-31T23:59:59.999Z", to: "2027-01-01T00:00:00.000Z" }, { from: "2026-02-03T00:00:00Z", to: "2026-02-03T05:00:00Z" }, { from: "garbage", to: 3 }, "soon"]),
      counts: pick([null, undefined]) ?? {
        calls, asked, refused, allowed: 0, marked: next() < 0.9 ? asked + refused : asked + refused + 1,
        refused_switched_off: pick([0, 0, 0, 1, 99]), unreadable_lines: pick([0, 0, 0, 0, 1, 2]), test_clock_lines: pick([0, 0, 0, 0, 1, 3]),
        ...(next() < 0.5 ? { prompts_stopped: pick([{ total: 0 }, { total: 1 }, { total: 4, with_traffic_setting: 2 }, "none", null]) } : {}),
      },
      ...(next() < 0.6 ? { unseen: pick([{ checked: false }, { checked: true, of: 44, seen: 44, calls: 0 }, { checked: true, of: 44, seen: 41, calls: 3 }, { checked: true, of: 1, seen: 0, calls: 1 }, { checked: true, of: 9, seen: 1, calls: 3 }, { checked: "true", of: 4, seen: 3, calls: 1 }, null]) } : {}),
      ...(next() < 0.8 ? { map: pick([{ seen: [{ fingerprint: under, calls, parts }], not_recorded: pick([0, 0, 0, 2]) }, { seen: [{ fingerprint: under, calls, parts }, { fingerprint: "e".repeat(64), calls: 1, parts: [] }], not_recorded: 0 }, { seen: [{ fingerprint: "not read", calls, parts }], not_recorded: 0 }, { seen: "none" }, { seen: [null, { fingerprint: 5 }, { fingerprint: under, parts: "none" }] }, null]) } : {}),
    };
    const found = { verdict: pick(["unchanged", "unchanged", "unchanged", "unchanged", "unchanged", "unchanged", "changed", "not-a-report"]), trouble: pick(["none", "none", "none", "unverified", "problem", "something else"]), map };
    const ours = minute(made, found), theirs = page.minute(made, found);
    assert.deepEqual(theirs, ours, `record ${i}: ${JSON.stringify({ made, found }).slice(0, 600)}`);
    assert.equal(ours.line.includes("\n"), false, "one line");
    assert.equal(/undefined|NaN|\[object|null/.test(ours.line + JSON.stringify(ours.ask) + ours.period), false, `record ${i}: ${ours.line}`);
    // One rule: a record is offered for acceptance when there is nothing to ask, and a sample never is.
    if (found.verdict === "unchanged") assert.equal(ours.accept, made.sample !== true && !ours.ask.length, `record ${i}: ${ours.line}`);
    // Never an offer to accept a file that is not as signed, a sample, or an answer that says "But".
    if (found.verdict !== "unchanged" || made.sample === true || /\bBut\b|WAS let through|do not add up|replay|not counted|not real/.test(ours.line)) assert.equal(ours.accept, false, `record ${i}: ${ours.line}`);
    if (ours.accept) assert.deepEqual(ours.ask, [], `record ${i}: nothing to ask of a record that can be accepted`);
    if (/kept out in the time/.test(ours.line)) assert.equal(/let through/.test(ours.line), false, `record ${i}: kept out, and let through`);
    for (const [name, re] of SENTENCES) if (re.test(ours.line)) reached.set(name, (reached.get(name) ?? 0) + 1);
  }
  for (const [name] of SENTENCES) assert.ok((reached.get(name) ?? 0) >= 3, `the made-up records reached "${name}" ${reached.get(name) ?? 0} times`);
});
