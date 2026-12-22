// Check a signed record of what a coding agent did: the command a client, or anyone else, runs on their own machine.
// Reads files and prints; writes nothing and makes no network calls. Free, and in the open set.
//   node scripts/check-record.ts <record.json> [--chain <chain.jsonl>]
//        [--directory <directory.json> --roots <roots.json>] [--heads-index <heads-index.json>]
//        [--test-log-key <a TEST log's public key, base64url>] [--fingerprint <the key's fingerprint>]
//   node scripts/check-record.ts <record.json> --line [--fingerprint <the key's fingerprint>]
// It reads a record as the page web/verify.html does and says what it finds: whether the file is as it was signed,
// which way it was signed (two ways, Ed25519 and ML-DSA-65, both required; or one way, Ed25519, read for older
// files until 31 Mar 2027 and refused after: src/hybrid.ts), the key's fingerprint, and then, each beginning "the record says:", what the record states of itself: the calls by
// coding agent, the marked calls by reason, the prompts stopped before the model, the signed lines, the calls the
// hook did not see, the rules in force, the map of folders part by part, a witness's receipts and a registrar's.
// After the verdict it prints the plain answer of --line ("in short:"), so that what the page tells a client first is
// said here too. Beside each count it prints what that count does not show. A sample says so first ("Sample record, made from test
// calls. Not a record of your repository."), and only a record that is as signed can say it.
// Exit 0 when every check passed; 1 when one failed, or the file is not as signed, or its key is not the one named by
// --fingerprint; 3 when none failed and it is not a pass: a registrar's receipt could not be verified
// (unknown_registrar), a public-log receipt is from a log this check does not know, or the answer leaves something to
// ask the developer before the record is accepted (a replay, lines made in a test, lines that could not be read or
// are not signed, an action let through into a closed part, a map that did not hold for every action). A sample of
// ours that is as signed exits 0. 2 when the command line or a file could not be read: an option this command does not
// know, one with no value, one given twice, or a second file is an error and is never skipped.
// --fingerprint names the key's fingerprint as the developer gave it to you another way (in the contract, or on a
// call): a record signed with a key that has another one is never a pass, whatever else it says.
// --chain names the decision chain's lines, when the developer handed them over: they are then checked to the head.
// --directory and --roots name a signed directory of registrars and the root keys it is checked against, for a
// record that carries a registrar's receipts. Each receipt is checked with AINRA's SDK, in AINRA's words. Without
// them no registrar is known and every receipt reads unknown_registrar; a registrar that is not in the directory
// reads unknown_registrar too. It is printed as it is and is never a pass.
// --heads-index names the registrar's own list of logged heads, fetched whole: a file holding its answer to GET
// <url>/decision-heads. A head the registrar logged and the record does not show is a problem.
// --test-log-key names a TEST log's key (for the fake log the tests use): a receipt under it is checked against that
// key and is called a TEST log, never a public one.
// --line prints ONE line and nothing else: the plain answer the page web/verify.html shows a client first ("In one
// minute"), word for word, made by the same function (src/record-check.ts, `minute`). It is for a developer's
// monthly report to a client. The check is the same and so are the exit codes: a record that is not as signed
// prints the sentence that says so and exits 1; a record the answer calls not complete, or with a problem, exits 1
// as it does without --line; a file that is no record prints that it is none and exits 1. The line never says more
// than the record states, and it is no proof by itself: the client checks the record, not the line.
//
// WHAT THIS DOES NOT DO. It makes no record: that is the paid tool's own command, which is not in the open set and
// whose check runs the function below, so the two say the same. It does not ask a witness, a registrar or a log
// anything: it reads what the record carries and the files it is given. And it cannot show that nothing was left out
// before the record was signed, nor who holds the key: it says so at the end of every check.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Verifier } from "@ainra/sdk";
import { MINUTE_NOT_A_RECORD, minuteOf, recordFingerprint, MAP_LIMITS, mapSentences, PROMPTS_LIMITS, promptsSentence, RULES_LIMITS, rulesSentence, AGENTS_NOTICE, NO_CALL_CAN_MEAN, PUBLIC_LOG_LIMITS, REGISTRAR_LIMITS, SAMPLE_BANNER, visible, TIME_MATCH_LIMIT, UNSEEN_CAN_MEAN, UNSEEN_LIMITS, agentsSentence, reasonsSentence, commandsSentence, linesSentence, publicLogSentence, readUnseen, registrarSentence, unseenSentence, verdictWords, verifyClientReport, witnessSentence } from "../src/record-check.ts";

export const argv = process.argv.slice(2);
export const opt = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
/** Prints one line, whatever is in it: a character of a file that would move the cursor, end the line or turn the
 *  text is printed as its code, so a record cannot draw an answer of its own on the screen. */
export const say = (line: string): void => console.log(visible(line));
export const fail = (why: string): never => {
  console.error(visible(why));
  process.exit(2);
};
/** A file's text, without the byte order mark some programs put before it when they save it. */
const textOf = (at: string) => readFileSync(at, "utf8").replace(/^\ufeff/, "");
const lines = (at: string) => {
  try {
    return textOf(at).split(/\r?\n/).filter((l) => l.trim());
  } catch (e) {
    return fail(`the chain ${at} could not be read (${(e as Error).message}).`);
  }
};
const VALUED = ["check", "chain", "directory", "roots", "heads-index", "test-log-key", "fingerprint"];
/** Reads this command's own line, strictly, and gives the record's place on the disk. Whatever it does not know, or
 *  cannot use, ends the command: an option skipped in silence would be a check that was asked for and not made. */
function recordNamed(): string | undefined {
  const files: string[] = [], given = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i], name = word.slice(2);
    if (!word.startsWith("--")) {
      files.push(word);
      continue;
    }
    if (name !== "line" && !VALUED.includes(name)) fail(`${word} is not an option of this command. ${USAGE}`);
    if (given.has(name)) fail(`${word} is given twice.`);
    given.add(name);
    if (name === "line") continue;
    // A key or a fingerprint in base64url can itself begin with two hyphens: it is a value when it has their length.
    const value = argv[++i];
    if (value === undefined || value === "" || (value.startsWith("--") && !(["fingerprint", "test-log-key"].includes(name) && /^[A-Za-z0-9_-]{43}$/.test(value)))) fail(`${word} takes a value, and none is given.`);
    if (name === "check") files.push(value);
  }
  if (files.length > 1) fail(`this command checks one record at a time, and ${files.length} files are named: ${files.join(", ")}.`);
  return files[0];
}
const USAGE = "usage: check-record.ts <record.json> [--line] [--fingerprint <the key's fingerprint, as the developer gave it to you>] [--chain <chain.jsonl>] [--directory <directory.json> --roots <roots.json>] [--heads-index <heads-index.json>] [--test-log-key <a TEST log's public key, base64url>]. Exit 0: every check passed. 1: a problem, or not as signed. 2: a file or the command line could not be read. 3: no problem found and not a pass, so ask the developer first.";
export const json = (at: string, what: string): unknown => {
  try {
    return JSON.parse(textOf(at));
  } catch (e) {
    return fail(`${what} ${at} could not be read as JSON (${(e as Error).message}).`);
  }
};
/** A verifier from a signed directory of registrars and the root keys, or null when neither was named. The directory
 *  is checked against the roots by AINRA's SDK; one that does not check stops the command. */
export function directoryVerifier(): Verifier | null {
  const directoryAt = opt("directory"), rootsAt = opt("roots");
  if (!directoryAt && !rootsAt) return null;
  if (!directoryAt || !rootsAt) return fail("--directory and --roots go together: the directory is checked against the root keys.");
  const roots = json(rootsAt, "the roots file") as { root_ed25519?: unknown; root_slh?: unknown };
  const verifier = typeof roots?.root_ed25519 === "string" && typeof roots.root_slh === "string" ? Verifier.fromDirectoryB64(json(directoryAt, "the directory") as never, roots.root_ed25519, roots.root_slh) : null;
  return verifier ?? fail(`${directoryAt} does not check against the root keys in ${rootsAt}.`);
}
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
/** What a record says of the calls the hook did not see, with what each count can mean and what it is not. */
export function printUnseen(unseen: unknown, lead: string): void {
  say(`${lead}${unseenSentence(unseen)}`);
  const u = readUnseen(unseen);
  if (u.state !== "none-unseen" && u.state !== "some-unseen") return;
  if (u.calls) say(`   ${UNSEEN_CAN_MEAN}`);
  if (u.without_call) say(`   ${NO_CALL_CAN_MEAN}`);
  if (u.by_time) say(`   ${TIME_MATCH_LIMIT}`);
  for (const limit of UNSEEN_LIMITS) say(`   ${limit}`);
}

/** What a record says of the rules its lines were decided under, with the limits of a fingerprint beside it. */
export function printRules(rules: unknown, lead: string): void {
  say(`${lead}${rulesSentence(rules)}`);
  if (typeof rules === "object" && rules !== null && Array.isArray((rules as { seen?: unknown }).seen) && (rules as { seen: unknown[] }).seen.length) for (const limit of RULES_LIMITS) say(`   ${limit}`);
}

/** What a record says of the map of folders, part by part, with what a count does not show beside it. */
export function printMap(report: { map?: unknown; rules?: unknown }, lead: string): void {
  const lines = mapSentences(report.map, report.rules);
  lines.forEach((line, i) => say(`${i === 0 ? lead : ""}${line}`));
  if (lines.length > 1) for (const limit of MAP_LIMITS) say(`   ${limit}`);
}

/** What a record says of the prompts the hook stopped, with what a count does not show beside it when there is one. */
export function printPrompts(counts: unknown, lead: string): void {
  say(`${lead}${promptsSentence(counts)}`);
  const total = (counts as { prompts_stopped?: { total?: unknown } } | undefined)?.prompts_stopped?.total;
  if (typeof total === "number" && total > 0) for (const limit of PROMPTS_LIMITS) say(`   ${limit}`);
}

/** Reads the record at `checkAt` as the client's page does, prints what it finds, and ends the process with the
 *  exit code the head of this file names. */
export function checkRecord(checkAt: string): never {
  recordNamed(); // a command line with anything in it that would be skipped ends here
  let file: unknown, text = "";
  try {
    text = textOf(checkAt);
    file = JSON.parse(text);
  } catch (e) {
    fail(`${checkAt} could not be read as JSON (${(e as Error).message}).`);
  }
  const chainAt = opt("chain"), indexAt = opt("heads-index"), testKeyText = opt("test-log-key"), typed = opt("fingerprint")?.trim();
  const verifier = directoryVerifier();
  // A TEST log's key, named by the person running the check. A receipt under it is called a test log.
  const testKey = testKeyText === undefined ? null : /^[A-Za-z0-9_-]{43}$/.test(testKeyText) ? Buffer.from(testKeyText, "base64url") : fail("--test-log-key takes a TEST log's public key: 32 bytes, base64url.");
  const r = verifyClientReport(file, { text, ...(chainAt ? { chain: lines(chainAt) } : {}), verifier, ...(indexAt ? { headsIndex: json(indexAt, "the registrar's list of heads") } : {}), ...(testKey ? { logKeys: { test: [testKey] } } : {}) });
  // The one decision, for the answer, for the exit code and for the page: a problem, or another key than the one
  // named, is 1; something not verified, or something to ask before the record is accepted, is 3 and never 0.
  const answer = r.verdict === "unchanged" ? minuteOf(file, r, typed) : null, otherKey = typed !== undefined && typed !== r.fingerprint;
  const exit = r.verdict !== "unchanged" || r.problems.length || otherKey ? 1 : r.unverified.length || answer!.ask.length ? 3 : 0;
  if (argv.includes("--line")) {
    // The one plain answer, alone on one line. The exit code is the one the whole check ends with, below.
    say(r.verdict === "not-a-report" ? MINUTE_NOT_A_RECORD : r.verdict === "refused" ? `REFUSED: ${r.suite_words}` : (answer ?? minuteOf(file, r)).line);
    process.exit(exit);
  }
  if (r.fingerprint && otherKey) say("NOT THE KEY YOU NAMED: the key's fingerprint does not match the one given with --fingerprint");
  say(r.verdict === "unchanged" ? "signed and unchanged" : r.verdict === "changed" ? "CHANGED: this file does not match its signature" : r.verdict === "refused" ? "REFUSED: the way this file is signed is not accepted" : "not a client report");
  if (r.sample) say(SAMPLE_BANNER); // a sample says so first; only a record that is as signed can say it
  if (answer) say(`in short: ${answer.line}`); // what the page tells a client first, by the same function
  if (r.fingerprint) say(`key fingerprint: ${r.fingerprint}`);
  // Which way it was signed (src/hybrid.ts), in Gatecheck's own words, with AINRA's reason code when it is not accepted.
  const suiteLine = r.suite_words ? `signed: ${r.suite_words}${r.reason ? ` (AINRA's reason code: ${r.reason})` : ""}` : null;
  if (suiteLine && r.verdict !== "unchanged") say(suiteLine);
  // The record's own fingerprint: what a client names in a reply ("I checked the record ..."), so that the developer
  // can tell which record was checked. Only a record that is as signed has one worth naming.
  if (r.verdict === "unchanged") say(`record fingerprint: ${recordFingerprint((file as { report: unknown }).report)}`);
  if (r.verdict === "unchanged") say(`decision chain: ${r.chain === "none" ? "no records (no marked call carried a passport)" : r.chain === "head-signed" ? "head signed by the same key; lines not given" : r.chain === "lines-checked" ? "lines checked to the signed head" : "FAILS"}`);
  if (suiteLine && r.verdict === "unchanged") say(suiteLine);
  if (r.verdict === "unchanged") {
    // Counts only, by the coding agent each line names. Which of the four hooks have run for real is said beside it.
    const counts = (file as { report: { counts?: { by_agent?: { agent?: unknown }[] } } }).report.counts;
    say(`the record says: ${agentsSentence(counts)}`);
    say(`the record says: ${reasonsSentence(counts)}`);
    printPrompts(counts, "the record says: ");
    const commands = commandsSentence((file as { report: unknown }).report);
    if (commands) say(`the record says: ${commands}`);
    if (Array.isArray(counts?.by_agent) && counts.by_agent.some((a) => ["codex", "cursor", "gemini", "qwen", "opencode"].includes(String(a?.agent)))) say(`   ${AGENTS_NOTICE}`);
  }
  if (r.verdict === "unchanged") say(`the record says: ${linesSentence((file as { report: { lines?: unknown } }).report.lines)}`);
  if (r.verdict === "unchanged") printUnseen((file as { report: { unseen?: unknown } }).report.unseen, "the record says: ");
  if (r.verdict === "unchanged") printRules((file as { report: { rules?: unknown } }).report.rules, "the record says: ");
  if (r.verdict === "unchanged") printMap((file as { report: { map?: unknown; rules?: unknown } }).report, "the record says: ");
  if (r.verdict === "unchanged") say(`the record says: ${witnessSentence((file as { report: { witness?: unknown } }).report.witness, r.witness_heads!)}`);
  if (r.verdict === "unchanged") say(`the record says: ${registrarSentence((file as { report: { registrar_heads?: unknown } }).report.registrar_heads, r.registrar_heads!)}`);
  const logged = r.registrar_heads;
  if (logged?.last) {
    // Checked here, with AINRA's SDK, whatever the record says of itself. Each limit is printed beside its claim.
    const verdicts = [...new Set(logged.heads.map((h) => h.verdict))];
    say(`registrar receipts, checked here with AINRA's SDK${verifier ? ` against the directory given (epoch ${verifier.epoch})` : ", with no directory given"}: ${logged.heads.length} receipt${logged.heads.length === 1 ? "" : "s"}; ${verdicts.map((v) => verdictWords(v, logged.directory)).join("; ")}`);
    say(`   this does not show: ${lower(REGISTRAR_LIMITS.directory)}`);
    say(`   this does not show: ${lower(REGISTRAR_LIMITS.cosigned)}`);
    say(`   this does not show: ${lower(REGISTRAR_LIMITS.independent)}`);
    say(`logged at registrar ${logged.last.registrar}, leaf ${logged.last.leaf_index}, in a log of size ${logged.last.log_size}: the decision log's head at signed line number ${logged.last.seq}; ${logged.heads.every((h) => h.included) ? "each receipt's proof places its statement under the root the receipt names (our reading of the proof, not AINRA's check)" : "a receipt's proof does NOT place its statement under the root it names"}`);
    say(`   this does not show: ${lower(REGISTRAR_LIMITS.after)}`);
    say(`   this does not show: ${lower(REGISTRAR_LIMITS.calls)}`);
    say(`   this does not show: ${lower(REGISTRAR_LIMITS.time)}`);
    say(`   this does not show: ${lower(REGISTRAR_LIMITS.format)}`);
    say(`   what the registrar learned: for each head a digest, a line number and a time, with the developer's public key, never a line. So it sees how busy the developer is.`);
  }
  if (logged?.index) {
    const x = logged.index;
    say(`the registrar's own list (registrar ${x.registrar}, a log of size ${x.log_size}): ${x.heads.length} head${x.heads.length === 1 ? "" : "s"} for this key${x.heads.length ? `, the last at signed line number ${x.heads[x.heads.length - 1].seq}` : ""}; ${x.problems.length ? "it does NOT agree with the report's receipts" : "every one is in the report"}${x.not_counted ? `; ${x.not_counted} row${x.not_counted === 1 ? "" : "s"} naming this key not counted: not signed by it` : ""}${x.elsewhere ? `; ${x.elsewhere} of the report's receipts are from another registrar, and this list says nothing of them` : ""}`);
    for (const n of x.notes) say(`note: ${n}`);
    say("   this does not show: that the list is the one the registrar gives everyone. No outside witness cosigns any AINRA log today.");
  } else if (logged?.last) say(`   this does not show: ${lower(REGISTRAR_LIMITS.dropped)}`);
  const filed = r.public_log_heads;
  if (r.verdict === "unchanged" && filed && filed.state !== "not-stated") {
    // Checked here, whatever the record says of itself. Each limit is printed beside the claim.
    say(`checked here: ${publicLogSentence(filed, (file as { report: { public_log?: unknown } }).report.public_log)}`);
    if (filed.heads.some((h) => h.signer === "test")) say("   a TEST log is not a public log: its key was given to this check by hand, and anyone can make one.");
    if (filed.heads.length) for (const limit of Object.values(PUBLIC_LOG_LIMITS)) say(`   this does not show: ${lower(limit)}`);
  }
  for (const p of r.problems) say(`problem: ${p}`);
  for (const u of r.unverified) say(`not verified: ${u}`);
  for (const what of answer?.ask ?? []) say(`ask before you accept it: ${what}`);
  if (r.verdict !== "unchanged") process.exit(exit); // what the check shows is said only of a record that is as signed
  say("This shows the record was not changed after signing, and which key signed it. It does not show that nothing was left out, nor who holds the key.");
  say("Signed lines do not show that the log was not rewritten by someone who holds the key, nor that its last lines were not deleted (unless you were given the last line's number and digest earlier).");
  say("A witness's receipts cover the log only up to the last witnessed head, as it stood when the witness signed. They do not show that the witness's times are true, nor that every receipt the witness gave is in the record: this check does not ask the witness. Today the witness runs in test mode on one machine only.");
  process.exit(exit);
}

// Run as a command (and not loaded by the making command for its own check): the record is the first argument.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const at = recordNamed();
  if (!at) fail(USAGE);
  checkRecord(at!);
}
