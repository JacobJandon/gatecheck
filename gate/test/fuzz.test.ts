// A small fuzz of the two readers a client relies on: the reader of signed lines (src/lines.ts) and the check of a
// record (src/record-check.ts). It takes the two logs and the record kept in test/fixtures/before-rules/ (written
// by the real hook and report command, signed with a key that was deleted), changes them in small ways, and holds
// the readers to two things: they do not throw, and they never read a changed text as the one that was signed.
//
// The changes: of a log, 600 drawn from a fixed seed (a character changed, taken out or put in; a line dropped,
// doubled or moved; the text cut short); of the record, every value in it changed once, every member taken out once,
// and 600 changes of single characters of the file drawn from the same seed. A fixed seed, so every run tries the
// same changes and a failure can be run again.
//
// WHAT THIS DOES NOT SHOW. It is not guided by coverage and it runs for seconds, not hours: a fuzzer that learns
// which inputs reach new code would try far more. It starts from three files. It does not fuzz the hook's reading
// of a call, the witness server, or the page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyClientReport, type ClientReportFile } from "../src/record-check.ts";
import { verifyLines, type LineLog } from "../src/lines.ts";
import { type PlainKeyJson } from "../src/hybrid.ts";

const old = (name: string) => readFileSync(new URL(`./fixtures/before-rules/${name}`, import.meta.url), "utf8");
const record = JSON.parse(old("client-report.json")) as ClientReportFile;
const key = Buffer.from((record.report.key as PlainKeyJson).public, "base64url");
/** The kept record and its lines were signed one way (Ed25519, 13 Dec 2026): they are read with a clock before the
 *  cut-off for that (src/hybrid.ts), so that this file reads them the same on every day. */
const READ_AT_MS = Date.parse("2026-12-17T12:00:00Z"), at = { now: READ_AT_MS / 1000 };

/** A generator with a fixed seed (mulberry32): the same numbers on every run. Not for keys. */
function seeded(seed: number): (below: number) => number {
  let a = seed >>> 0;
  return (below) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * below);
  };
}
const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_{}[]":,. \\\n\té\u0000';

/** One small change to a text: a character changed, taken out or put in. */
function changeCharacter(text: string, pick: (below: number) => number): string {
  const at = pick(text.length), c = ALPHABET[pick(ALPHABET.length)];
  const kind = pick(3);
  return kind === 0 ? text.slice(0, at) + c + text.slice(at + 1) : kind === 1 ? text.slice(0, at) + text.slice(at + 1) : text.slice(0, at) + c + text.slice(at);
}
/** One small change to a log: a character, or a line dropped, doubled or moved, or the text cut short. */
function changeLog(text: string, pick: (below: number) => number): string {
  const kind = pick(7);
  if (kind < 3) return changeCharacter(text, pick);
  if (kind === 6) return text.slice(0, pick(text.length));
  const lines = text.split("\n").filter(Boolean), i = pick(lines.length);
  if (kind === 3) lines.splice(i, 1);
  else if (kind === 4) lines.splice(i, 0, lines[i]);
  else lines.splice(pick(lines.length), 0, lines.splice(i, 1)[0]);
  return lines.join("\n") + "\n";
}
const written = (text: string) => text.split("\n").filter((l) => l.trim());

for (const log of ["calls", "decisions"] as LineLog[]) {
  test(`a fuzz of the reader of signed lines (${log}): 600 small changes to a signed log, from a fixed seed; the reader never throws, and it reads the whole chain as verified up to the same head only when the lines are the ones that were signed`, () => {
    const text = old(`${log}.jsonl`), whole = verifyLines(text, log, key, READ_AT_MS), pick = seeded(log === "calls" ? 20261213 : 31216202);
    assert.ok(whole.head && whole.break === null && whole.verified === whole.lines && whole.lines >= 2, "the log as it was kept checks out");
    let same = 0, caught = 0;
    for (let n = 0; n < 600; n++) {
      const changed = changeLog(text, pick);
      const read = verifyLines(changed, log, key, READ_AT_MS); // a throw fails the test
      const reads_whole = read.break === null && read.unsigned === 0 && read.verified === whole.verified && read.lines === whole.lines && read.head?.hash === whole.head.hash && read.head.seq === whole.head.seq;
      if (reads_whole) {
        assert.deepEqual(written(changed), written(text), `change ${n}: a text that reads as the whole signed chain is not the one that was signed`);
        same++;
      } else caught++;
    }
    assert.ok(caught > 500, `${caught} of 600 changes were read as changed, ${same} left the lines as they were (an empty line put in or taken out)`);
  });
}

test("a fuzz of the check of a record: every value changed once, every member taken out once, and 600 single characters of the file changed, from a fixed seed; the check never throws, and never reads a record whose signed part differs as unchanged", () => {
  assert.equal(verifyClientReport(record, at).verdict, "unchanged", "the record as it was kept checks out");
  const copy = () => JSON.parse(old("client-report.json"));
  // Every place in the signed part: the path to each value and to each member.
  const places: (string | number)[][] = [];
  const walk = (v: unknown, path: (string | number)[]) => {
    if (path.length) places.push(path);
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, [...path, i]));
    else if (typeof v === "object" && v !== null) for (const [k, x] of Object.entries(v)) walk(x, [...path, k]);
  };
  walk(record.report, []);
  assert.ok(places.length > 50, `${places.length} places`);
  const holder = (root: any, path: (string | number)[]) => path.slice(0, -1).reduce((o, k) => o[k], root);
  let tried = 0;
  for (const path of places) {
    const last = path.at(-1)!;
    // The value changed: a number by one, a text by one character, true for false, anything else for null or a number.
    const a = copy(), at = holder(a.report, path), v = at[last];
    at[last] = typeof v === "number" ? v + 1 : typeof v === "string" ? v + "x" : typeof v === "boolean" ? !v : v === null ? 0 : null;
    assert.notEqual(verifyClientReport(a, at).verdict, "unchanged", `changed at ${path.join(".")}`);
    // The member taken out.
    const b = copy(), from = holder(b.report, path);
    if (Array.isArray(from)) from.splice(last as number, 1);
    else delete from[last];
    assert.notEqual(verifyClientReport(b, at).verdict, "unchanged", `taken out at ${path.join(".")}`);
    tried += 2;
  }
  // Single characters of the file. A change that leaves no JSON is not a record; one that leaves JSON is checked.
  const text = old("client-report.json"), pick = seeded(13122026);
  let parsed = 0, unchanged = 0;
  for (let n = 0; n < 600; n++) {
    let file: unknown;
    try {
      file = JSON.parse(changeCharacter(text, pick));
    } catch {
      continue;
    }
    parsed++;
    const read = verifyClientReport(file, at); // a throw fails the test
    if (read.verdict === "unchanged") {
      assert.deepEqual((file as ClientReportFile).report, record.report, `change ${n}: a record that reads unchanged does not hold what was signed`);
      unchanged++;
    }
  }
  assert.ok(tried > 100 && parsed > 20, `${tried} changes by place, ${parsed} of 600 changes of a character still JSON (${unchanged} of them outside the signed part or of no effect)`);
});
