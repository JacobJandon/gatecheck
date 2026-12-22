// The record for a client, the half that READS one: everything a client, or anyone else, needs to check a record on
// their own machine, offline, without trusting the developer or us. This half is free and in the open set.
//
// It holds what a record is (its shape, its domain tag, the bytes that are signed), every sentence a record or a
// reader says about what the signature shows and does not show, the reading of each part of a record into plain
// words, and `verifyClientReport`, which is the same check the page web/verify.html runs in a browser.
// It also holds the client's minute (`minute`, at the end of this file): the one plain answer a client reads first,
// and that `check-record.ts --line` prints for a developer's monthly report. The page holds the same code without
// its types, and a test fails when the two differ.
//
// WHAT THIS HALF DOES NOT DO. It makes no record. It reads no log of a hook, signs nothing and holds no key but the
// public key a record carries. Making a record from the hook's files is the other half, which is part of the paid
// tool and is not in the open set. A record made there is read here: the format is one, and this half was cut out
// of the one file both were in on 15 December 2026, without changing a member of a record or a word of a sentence.
//
// What a record holds, and why each part is there, is told where it is declared below (`ClientReport`). In short:
// times, tool names, the developer's own rule labels, outcomes and counts; the command text of a marked call only in
// "commands" mode; never a prompt, a file's content, a path or a URL. Receipts of a witness, a registrar or a public
// log are checked here as far as a reader can check them: a registrar the standard's check does not know reads
// unknown_registrar and is shown as it is, never as a pass.
import { canonicalize, jwkThumbprintEd25519, type Verifier } from "@ainra/sdk";
import { HYBRID_SUITE, PLAIN_KEY_ALG, checkEnvelope, readKey, type HybridKeyJson, type HybridSigJson, type PlainKeyJson, type PlainSigJson, type SuiteReason } from "./hybrid.ts";
import { verifyDecisionChainToHead, verifyHeadStatement } from "./decisions.ts";
import { type LineChain } from "./lines.ts";
import { ANSWER_WORDS, isMapCode, mapFingerprint, mapProblem, type ProjectMap } from "./map.ts";
import { NOT_READ_ONLY } from "./read-only.ts";
import { TRAFFIC_ENV } from "./repository.ts";
import { OUTSIDE_SCOPE } from "./scope.ts";
import { readPublicLog, type LogKeys, type PublicLogReading, type ReportPublicLog } from "./public-log.ts";
import { readRegistrarHeads, type RegistrarReading, type ReportRegistrarHeads } from "./registrar-heads.ts";
import { fingerprintOfCanonical, isRulesFingerprint, readRules, type ReportRules, type RulesReading } from "./rules.ts";
import { readUnseen, type ReportUnseen } from "./unseen.ts";
import { readWitness, type ReportWitness, type WitnessReading } from "./witness.ts";
export { CLIENT_REPORT_KEY_V, loadOrCreateReportKey } from "./lines.ts";
export { CUTOFF_WORDS, HYBRID_SUITE, PLAIN_ED25519_ACCEPTED_UNTIL, SUITE_WORDS, readKey } from "./hybrid.ts";
export type { LineChain } from "./lines.ts";
export { NO_CALL_CAN_MEAN, TIME_MATCH_LIMIT, UNSEEN_CAN_MEAN, UNSEEN_LIMITS, UNSEEN_NOTICE, readUnseen, unseenSentence } from "./unseen.ts";
export type { ReportUnseen, SessionRead } from "./unseen.ts";
export { RULES_LIMITS, RULES_NOTICE, rulesFingerprint, rulesSentence } from "./rules.ts";
export type { ReportRules, RulesReading } from "./rules.ts";
export { witnessSentence } from "./witness.ts";
export type { ReportWitness, WitnessBreak, WitnessReceipt, WitnessedLog } from "./witness.ts";
export { REGISTRAR_LIMITS, REGISTRAR_LINES_NOTICE, REGISTRAR_NOTICE, REGISTRAR_PROVES, registrarSentence, verdictWords } from "./registrar-heads.ts";
export type { IndexReading, LoggedHead, RegistrarBreak, RegistrarReading, ReportRegistrarHeads } from "./registrar-heads.ts";
export { PUBLIC_LOG_LIMITS, PUBLIC_LOG_NOTICE, PUBLIC_LOG_PROVES, publicLogSentence } from "./public-log.ts";
export type { FiledHead, LogKeys, PublicLogBreak, PublicLogReading, PublicLogReceipt, ReportPublicLog } from "./public-log.ts";

export const CLIENT_REPORT_V = "client-report-1";
/** The domain tag: a signature over a report can never be taken for a signature over anything else. */
export const CLIENT_REPORT_TAG = "CLIENT_REPORT_V1\n";
export const SHOW_MODES = ["counts", "calls", "commands"] as const;
export type Show = (typeof SHOW_MODES)[number];
/** The longest command text a report carries. The same cut as the hook's report to the owner's console. */
export const COMMAND_MAX = 300;

/** Said in every report and by the page that checks one. */
export const CLIENT_REPORT_NOTICE = {
  proves: ["This record was not changed after it was signed.", "It was signed with the key whose fingerprint is shown."],
  does_not_prove: [
    "That nothing was left out before it was signed. The developer's own machine wrote the record and signed it.",
    "Who holds the key. Compare the fingerprint with one the developer gave you another way.",
  ],
};
/** Added to what a report does not prove whenever it is made from the hook's files, or any of its lines is signed. */
export const LINES_NOTICE = [
  "That the lines were not rewritten before this record was made. The lines counted as signed were signed as they were written, with a key kept on the developer's machine: anyone who holds that key can rewrite every line from the first and sign them again. A line counted as unsigned can be changed by anyone who can write the file.",
  "That the last lines were not deleted. Lines taken off the end leave a shorter chain that still checks. Only someone who was given the last line's number and digest earlier can see it, by comparing. Nothing is logged outside the developer's machine.",
];
/** Added to what a report shows when it carries at least one witnessed head. */
export const WITNESS_PROVES = "The witness whose fingerprint is shown signed each receipt in this record: that the log of this record's key ended at that line number with that digest, at that time by the witness's clock.";
/** What a report with witnessed heads does not prove. It takes the place of LINES_NOTICE, which says that nothing is
 *  logged outside the developer's machine. */
export const WITNESS_NOTICE = [
  "That the lines were true before a witness saw them. The lines counted as signed were signed as they were written, with a key kept on the developer's machine, and anyone who holds that key can rewrite lines and sign them again. A receipt fixes the log as it stood when the witness signed it, up to the line it names, and not earlier. A line counted as unsigned can be changed by anyone who can write the file.",
  "That the lines after the last witnessed head were not changed or deleted. They are not covered: whoever holds the key can still rewrite them, and lines taken off the end there leave a shorter chain that still checks. The record says how many lines come after the last witnessed head.",
  "That every receipt the witness gave is in this record. Receipts are kept on the developer's machine. A record made without the later ones shows fewer witnessed heads and counts more lines as not covered, and a rewrite of those lines then does not show. The witness's own list for this key has them all; neither this record nor the page that checks it asks the witness.",
  "That the witness's times are true. The witness is a third party that you trust not to sign a false time, and not to be run by the developer. It sees only line numbers, digests and times, never a line. Anyone can run their own witness: the service is in the source.",
  "That the witness is outside the developer's machine. Today the witness runs in test mode on one machine only, not on a public address.",
];
/** Said beside the count of stopped prompts, by the command line and the page (the page has its own copy of these
 *  sentences, and a test holds the two together). */
export const PROMPTS_LIMITS = [
  "A count is of prompts the developer's tool was handed and blocked. A prompt sent where the tool was not loaded has no line: a session started in another folder, another AI tool, or the hook taken out of the settings.",
  `Stopping a prompt takes two settings: the tool on the event that hands it the prompt, and ${TRAFFIC_ENV} in the same settings. With the tool alone, in the sessions its maker tested, Claude Code still sent the line that was typed to the model's address in two small requests. The record says for how many of the stopped prompts the tool saw the second setting in its own environment; it cannot show what Claude Code then sent.`,
  "What was tested: two versions of Claude Code, in print mode and in an interactive session, on one machine, with a counter in place of the model's address. The editor extension and other AI tools were not tested.",
];
/** Added to what a record does not prove when it counts at least one stopped prompt. */
export const PROMPTS_NOTICE = "That nothing of a stopped prompt reached the model. The count is of prompts the developer's tool blocked, taken from the lines of the developer's log. Whether Claude Code sent anything before the block depends on a second setting, and the record says only whether the tool saw that setting.";
/** Said beside the counts by part of the map, by the command line and the page. */
export const MAP_LIMITS = [
  "The counts are taken from the lines of the developer's log. A call the developer's tool did not see has no line: a session started in another folder, another AI tool, the hook taken out of the settings, or a call that Claude Code's own settings refused before the tool was asked.",
  "\"Let through\" means the map did not refuse the call. Another rule of the developer's tool, or the person at the keyboard, can still have refused it; those are in the counts of marked calls.",
  "A call that touches two parts of the map is counted once in each. A search counts in the folder searched and in every part of the map under it.",
  "The map decides about the paths a call names. It does not see a file the developer names with @ in a prompt, a command on the developer's own list of allowed commands, a copy of a folder that stands somewhere else, or an old commit of a file that stood in another folder then.",
];
/** Added to what a record does not prove when at least one of its lines says what a map said. */
export const MAP_NOTICE = "That no file of a closed folder reached the model. The counts by part of the map are of tool calls the developer's tool was handed, taken from the lines of the developer's log. A file can reach the model without a tool call (named with @ in a prompt), through a command the developer chose to allow, or from a copy that stands in an open folder. The names of closed files can reach the model before any tool call: some AI tools send it a list of the project's files, or of its changed files, when a session starts.";
/** The markers in closed folders (src/tripwire.ts), in the words the command line and the page use. A hit and a zero
 *  are each said with what they mean; a record whose calls had no marker armed says so, never "no marker came back". */
export const TRIPWIRE_WORDS = {
  hit: "A hit means closed content reached the AI by a way the hook does not see, and came back in a tool call.",
  zero: "No marker came back in a tool call. This does not show the AI never saw closed content: a model that reads a marker and never repeats it is not caught.",
  off: "No marker was armed for these calls (the set-up ran without --tripwire, the folders were open, or an older version wrote the lines), so this record says nothing of closed content that reached the AI without a tool call.",
} as const;
/** Added to what a record does not prove when a marker was armed for at least one of its calls. */
export const TRIPWIRE_NOTICE = "That the AI never saw content of a closed folder. A marker counts only when it comes back in a tool call: a model that reads a marker and never repeats it is not caught, and closed content without its marker is not caught either.";
/** The row of `map.seen` for lines whose map gave no fingerprint: the map file could not be read as JSON. */
export const MAP_NOT_READ = "not read";
/** The row of a refusal whose code this version does not know. Its text is not copied into a record. */
export const MAP_CODE_OTHER = "other";

/** One part of a map, as a record counts it. */
export interface ReportMapPart {
  /** 0: the map's `rest` (everything the list does not name). n: entry n of the map's `folders`, counted from 1. */
  entry: number;
  /** Calls the map let through that read in this part. */
  read: number;
  /** Calls the map let through that change something in this part. */
  change: number;
  /** Calls the map refused because of this part. */
  refused: number;
  /** The refused calls by the map's code: folder_no, folder_ask, folder_ended, folder_read_only. */
  refused_by: { code: string; calls: number }[];
  /** Only when the developer put the rules into the record, and only for the map those rules hold: the entry's path
   *  as the map writes it (absent for the rest), and its answer ("no", "ask" or "only"; with "only", `may`). */
  path?: string;
  answer?: string;
  may?: string;
}
/** What a record says of the map of folders its calls were decided under. */
export interface ReportMap {
  /** Each map the lines name, by the map's own fingerprint (map.ts, `mapFingerprint`) or MAP_NOT_READ, in the order
   *  of its first line. `calls`: lines of the call log that name it. `parts`: the counts for each part of that map
   *  that a line names (every part, when the rules are in the record), by number. `no_part`: calls the map let
   *  through that touch no part of the project (a web search, a read outside the project, a command or a tool on
   *  the developer's own list). `refused_no_part`: calls the map refused without naming a part, by code (a command
   *  whose files cannot be known, a change outside the project, a change to the map or the settings, a map that
   *  cannot be read). */
  seen: { fingerprint: string; calls: number; from: string; to: string; parts: ReportMapPart[]; no_part: number; refused_no_part: { code: string; calls: number }[] }[];
  /** Calls whose line says nothing of a map: decided under a config with no map, or written before the hook read one.
   *  Never to be read as "let through by a map". */
  not_recorded: number;
  /** The markers in closed folders (src/tripwire.ts): `armed_calls`, the calls whose line says at least one marker
   *  was armed; `hits`, the calls refused because a marker came back in them (also counted in their part as the code
   *  `tripwire`). Absent from a record made before the hook knew markers. */
  tripwire?: { armed_calls: number; hits: number };
}

/** Shown, by the page and by --check, for a record whose signed `sample` member is true. */
export const SAMPLE_BANNER = "Sample record, made from test calls. Not a record of your repository.";

/** The row of `by_agent` for lines that name no agent: written before the hook recorded it, or by a replay. */
export const AGENT_NOT_RECORDED = "not recorded";
/** Said by --check and by the page beside the counts by agent, when a record names one of the five agents other
 *  than Claude Code: what their hooks have and have not run against. */
export const AGENTS_NOTICE = "The developer's tool has been run by its maker in real sessions of Claude Code. In front of Codex, Gemini CLI, Qwen Code and OpenCode it has run in short sessions with a stand-in for the AI model. For Cursor it was written from the documentation and has never run against the tool itself. In those five a call the rules send to a person is refused, because their hooks cannot put a call to a person.";

/** The fixed reasons a rule gives for marking a call, each with the code a record counts it under. The sentence is
 *  what the hook writes into a decision line (`action.because`) and shows to the agent; the code is what a record
 *  carries. `command.not_text` is one sentence that both kinds of rule give. A code is never taken away or given
 *  another meaning: a record made today must read the same later. */
const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
export const REASONS: readonly { code: string; sentence: string }[] = [
  { code: "command.not_text", sentence: OUTSIDE_SCOPE.notText },
  ...Object.entries(OUTSIDE_SCOPE).filter(([k]) => k !== "notText").map(([k, sentence]) => ({ code: `scope.${snake(k)}`, sentence })),
  ...Object.entries(NOT_READ_ONLY).filter(([k]) => k !== "notText").map(([k, sentence]) => ({ code: `read_only.${snake(k)}`, sentence })),
];
/** The row of `by_reason` for marked calls whose line gives no reason of that kind: the rule has none of its own (a
 *  pattern, a tool refused whole), or the call was refused for its passport. */
export const REASON_NONE = "none";
/** The row for marked calls whose line gives a reason that is not one of the fixed sentences this version knows (a
 *  later version's, or a line somebody wrote). Its text is not copied into a record. */
export const REASON_OTHER = "other";
/** What each of the two rows means, for the command line and the page. */
export const REASON_WORDS: Record<string, string> = {
  [REASON_NONE]: "the line gives no reason from the fixed list (the rule has none of its own, or the call was refused for its passport)",
  [REASON_OTHER]: "the line gives a reason that is not on the fixed list this version knows; its text is not in the record",
};
/** Said beside the counts by reason, by the command line and the page. */
export const REASONS_LIMITS = [
  "The counts are taken from the lines of the developer's log, as this record states them. A reason is what the developer's tool read in the text of a command or a URL; it is not what the command did.",
  "A count shows how many calls a rule marked for that reason. It does not show that every call of that kind was marked: a call the tool did not see has no line.",
];

export type Outcome = "allowed" | "asked" | "refused";
export interface ReportCall {
  at: string;
  /** The tool, with your rule's own label when the rule has one: "Bash (deletes files)". */
  tool: string;
  decision: Outcome;
  /** Commands mode only, and only when the call's `command` argument could be found in the call log. */
  command?: string;
  /** The command was longer than COMMAND_MAX and was cut. */
  cut?: true;
}
export interface ClientReport {
  v: string;
  made_at: number;
  show: Show;
  /** "hook": decisions made before each call ran. "replay": what the check would have decided on calls already made. */
  source: "hook" | "replay";
  /** Present, and true, only in a sample made from test calls (by the command that makes a sample). It is signed like
   *  every other member, so it cannot be put in or taken out afterwards. A record of real work never has it. */
  sample?: true;
  period: { from: string; to: string } | null;
  counts: {
    calls: number;
    marked: number;
    allowed: number;
    asked: number;
    refused: number;
    /** Of the refused: calls refused because the agent's passport had been switched off. */
    refused_switched_off: number;
    /** Of the refused: calls the policy sends to a person, refused because that agent's hook cannot put a call to
     *  one (Codex, Cursor, Gemini CLI, Qwen Code and OpenCode today; agents.ts). Absent in a record made before the hook served them. */
    refused_no_ask?: number;
    /** By the coding agent each line names: "claude-code", "codex", "cursor", "gemini", "qwen", "opencode", or AGENT_NOT_RECORDED for a
     *  line that names none. Counts only. Absent in a record made before lines named their agent. */
    by_agent?: { agent: string; calls: number; marked: number; allowed: number; asked: number; refused: number }[];
    /** The marked calls by the reason their rule gave: a code of REASONS, or REASON_NONE, or REASON_OTHER. Counts
     *  only, and never the reason's text. Absent in a record made before reasons were counted, which is never to be
     *  read as "no call was marked for a reason". */
    by_reason?: { reason: string; allowed: number; asked: number; refused: number }[];
    by_tool: { tool: string; calls: number }[];
    by_kind: { kind: string; allowed: number; asked: number; refused: number }[];
    /** The prompts the hook stopped under a rule for the whole repository (repository.ts): one line each in the
     *  decision log. `with_traffic_setting`: of them, those where the hook saw the second part of the stop in its
     *  environment. `by_why`: by the reason, as a code of repository.ts (STOP_CODES), or "other". `by_rules`: by
     *  the fingerprint of the rules each line names (rules.ts; the repository's rule is part of it), or
     *  RULES_NOT_RECORDED. Counts only. They are not tool calls and are in no other count, the counts by
     *  fingerprint in `rules` included. Absent in a record made before prompts were stopped, which is never to be
     *  read as "no prompt was stopped". */
    prompts_stopped?: { total: number; with_traffic_setting: number; by_why: { why: string; prompts: number }[]; by_rules: { rules: string; prompts: number }[] };
    /** Lines of the input that could not be read. Counted, never guessed. */
    unreadable_lines: number;
    /** Lines of the input marked as made with a test clock: not real decisions. */
    test_clock_lines: number;
    /** Lines of the two logs with no partner in the other one (a marked call the call log does not hold, a call the
     *  map refused that the decision log does not hold): a line was taken out. Only present when there is one. */
    unmatched_lines?: number;
  };
  /** Absent in counts mode. */
  calls?: ReportCall[];
  /** The decision chain's head (AINRA D-079 and D-081). `records` is 0, and the rest empty, when no marked call carried a passport. */
  chain: { records: number; head: string; statement: string };
  /** The lines this record was made from, read as chains signed line by line (lines.ts) and checked against this
   *  record's key when it was made. `calls` is null when there was no call log. A report made before lines were
   *  signed has no `lines` at all. */
  lines?: { calls: LineChain | null; decisions: LineChain };
  /** How many of the agent's calls the hook has no line for, by a comparison of the hook's call log with Claude
   *  Code's own session files, made on the developer's machine when this record was made (unseen.ts). Counts and
   *  times only. `{ "checked": false }` when no session files were given. A record made before this comparison
   *  existed has no `unseen` at all; neither is ever to be read as "every call was seen". */
  unseen?: ReportUnseen;
  /** Which rules the lines were decided under (rules.ts): each fingerprint the lines name, with the calls and the
   *  marked calls that name it, and how many name none. `included` holds the rules themselves, only when the
   *  developer chose to put them in. A record made before the hook named its rules has no `rules` at all, and a
   *  line that names none is counted under `not_recorded`: neither is ever to be read as "the rules are known". */
  rules?: ReportRules;
  /** What the map of folders said of the calls (map.ts): for each map the lines name and each part of it, the calls
   *  let through to read, let through to change, and refused. Counts and codes only; a folder's name only with the
   *  rules themselves. A record made before the hook read a map has no `map` at all, and a call whose line says
   *  nothing of a map is counted under `not_recorded`: neither is ever to be read as "no call reached a closed folder". */
  map?: ReportMap;
  /** The heads a witness outside the machine signed for (witness.ts), each receipt checked against the log when this
   *  record was made. `heads` is 0 when no head was ever filed. A report made before heads were witnessed has no
   *  `witness` at all. */
  witness?: ReportWitness;
  /** The heads of the decision log that an AINRA registrar logged (registrar-heads.ts): the registrar's receipts as
   *  it answered them, each checked with AINRA's SDK and against the decision log when this record was made. `heads`
   *  is 0 when no head was ever logged. A report made before heads were logged at a registrar has no
   *  `registrar_heads` at all. */
  registrar_heads?: ReportRegistrarHeads;
  /** The heads whose hash was filed in a public log that others run (public-log.ts): each receipt as the log
   *  answered it, checked against the log's own proof and against the developer's log when this record was made.
   *  Present only when the state folder holds public-log.jsonl: filing is switched off unless a person turns it on,
   *  so most records have no `public_log` at all. */
  public_log?: ReportPublicLog;
  /** Both public keys (signed two ways, hybrid.ts), or, in a record made before 17 Dec 2026, the Ed25519 key alone. */
  key: HybridKeyJson | PlainKeyJson;
  notice: { proves: string[]; does_not_prove: string[] };
}
export interface ClientReportFile {
  report: ClientReport;
  signature: HybridSigJson | PlainSigJson;
}


const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** What is signed: the tag, then the report as canonical JSON. */
export function clientReportSigningBytes(report: unknown): Uint8Array {
  return new TextEncoder().encode(CLIENT_REPORT_TAG + canonicalize(report as never));
}

/** The fingerprint of a key that signs one way: the RFC 7638 thumbprint of the Ed25519 key, the same value a decision
 *  record names its signer by. A record signed two ways is named by the fingerprint of both keys (hybrid.ts,
 *  `hybridFingerprint`); that is what a developer gives a client beside the first report since 17 Dec 2026. */
export function reportKeyFingerprint(publicKey: Uint8Array): string {
  return jwkThumbprintEd25519(publicKey);
}

/** A map holds at most 500 folders, so a part of a map is a number from 0 to this. Both halves read a number with it. */
export const MAX_ENTRY = 500;
/** The row of `prompts_stopped.by_why` for a line whose reason is not a code this version knows. */
export const WHY_OTHER = "other";
/** The row of `prompts_stopped.by_rules` for a line that names no rules. */
export const RULES_NOT_RECORDED = "not recorded";

export interface ClientReportCheck {
  /** unchanged: signed, and exactly as signed. changed: it does not match its signature (AINRA's `sig_invalid`),
   *  or the file holds text that no signature covers (then with no reason code).
   *  refused: the way it is signed is not read (AINRA's `alg_downgrade`): it names two signatures and does not carry
   *  both, its key and its signature name different suites, or it is signed one way (Ed25519 alone) and the
   *  reader's clock is past PLAIN_ED25519_ACCEPTED_UNTIL. not-a-report: not this kind of file. */
  verdict: "unchanged" | "changed" | "refused" | "not-a-report";
  /** Which way the file names itself signed: "ainra-hybrid-v1" (Ed25519 and ML-DSA-65) or "Ed25519" (one way).
   *  null when the file names no key that reads. */
  suite: typeof HYBRID_SUITE | typeof PLAIN_KEY_ALG | null;
  /** The suite in Gatecheck's own plain words (hybrid.ts, SUITE_WORDS), or null with no key. */
  suite_words: string | null;
  /** AINRA's reason code when the signature is not accepted, else null. */
  reason: SuiteReason | null;
  /** verdict is "unchanged", nothing checked here failed, and nothing was left unverified: `problems` and
   *  `unverified` are both empty. A registrar that AINRA's check does not know leaves `ok` false. */
  ok: boolean;
  /** The fingerprint of the key the file names. Null when the file names no key. */
  fingerprint: string | null;
  /** The record is as signed, and its signed `sample` member is true: a sample made from test calls, not a record of
   *  anyone's repository (SAMPLE_BANNER). False for a file that does not match its signature, whatever it says. */
  sample: boolean;
  /** none: no marked call carried a passport. head-signed: the head statement is the key's. lines-checked: the lines given reach that head. */
  chain: "none" | "head-signed" | "lines-checked" | "failed";
  /** What the record says of the lines it was made from. not-stated: it was made before lines were signed.
   *  none-signed: no line was signed as it was written (a replay, or an older hook), so there is no chain.
   *  unbroken: every signed line checked out when the record was made. broken: the record names a break. */
  lines: "not-stated" | "none-signed" | "unbroken" | "broken";
  /** What the record says of the witness, with each receipt's signature checked here. not-stated: it was made before
   *  heads were witnessed. none: no head was witnessed. matches: every receipt is the witness's, and the record names
   *  no break. broken: the record names a break, or a receipt does not check. */
  witness: "not-stated" | "none" | "matches" | "broken";
  /** The witness's receipts as checked here. Null when the file is not a record that is as signed. */
  witness_heads: WitnessReading | null;
  /** What the record says of the calls the hook did not see (unseen.ts). not-stated: it was made before that was
   *  compared. not-checked: it says no session files were compared. none-unseen: every call of the session files
   *  it was compared with has a line. some-unseen: the record counts calls with no line, and that is a problem
   *  with the record, said as one. Only the last two say anything about the calls. */
  unseen: "not-stated" | "not-checked" | "none-unseen" | "some-unseen";
  /** What the record says of the rules its lines were decided under (rules.ts). not-stated: it was made before the
   *  hook named its rules. none-recorded: no line names its rules. recorded: at least one does. None of the three
   *  says that the rules were in force for every call. */
  rules: RulesReading["state"];
  /** The fingerprints as read here, and the rules put into the record with their fingerprint worked out again.
   *  Null when the file is not a record that is as signed. */
  rules_in_force: RulesReading | null;
  /** What the record says of the map of folders (`readMap`). not-stated: it was made before the hook read a map.
   *  none-recorded: no line says what a map said. recorded: at least one does. None of the three says that no file of
   *  a closed folder reached the model. */
  map: MapReading["state"];
  /** The counts as read here, with a part's name only where the record's own rules hold it. Null when the file is
   *  not a record that is as signed. */
  map_of_folders: MapReading | null;
  /** The registrar's receipts, each checked here with AINRA's SDK (registrar-heads.ts). "logged" only when AINRA's
   *  check accepts every receipt against the directory given; "unverified" when the registrar is one it does not
   *  know (unknown_registrar), which is not a pass. */
  registrar: RegistrarReading["state"];
  /** The receipts as checked here, and the comparison with the registrar's own list when one was given. */
  registrar_heads: RegistrarReading | null;
  /** The public log's receipts, each checked here (public-log.ts). "filed" only when every receipt's checkpoint is
   *  signed by a log key pinned in this code; "test" when one checks only against a key the caller named as a test
   *  key; "unverified" when one is from a log not known here, which is not a pass. */
  public_log: PublicLogReading["state"];
  /** The receipts as checked here. Null when the file is not a record that is as signed. */
  public_log_heads: PublicLogReading | null;
  problems: string[];
  /** Not a problem found, and not a pass: each receipt whose registrar AINRA's check does not know, and each
   *  public-log receipt from a log this check does not know. */
  unverified: string[];
}

const LOG_NAME = { calls: "call log", decisions: "decision log" } as const;
const whole = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? String(v) : "not given");
const breakOf = (v: unknown) => (typeof v === "string" && Object.hasOwn(BREAK_WORDS, v) ? BREAK_WORDS[v] : "the chain does not hold there");
/** A time in a record, for print: only when it is one. */
const at = (v: unknown) => (isTime(v) ? (v as string) : "time not given");
const BREAK_WORDS: Record<string, string> = {
  changed: "the line is not what this key signed: it was changed, or signed with another key",
  missing_or_moved: "the line before it is not the one it was written after: a line was taken out, put in or moved",
  misnumbered: "its number is not the next one",
  alg_downgrade: "the line is not signed the way it should be (AINRA's reason code alg_downgrade): it names two signatures and does not carry both, or it is signed one way (Ed25519) after a line signed two ways, or after the cut-off for lines signed one way",
};
/** A report's line chains in one sentence, for the command line: "lines signed as written: N of M; chain unbroken". */
export function linesSentence(lines: unknown): string {
  if (!isObject(lines)) return "lines signed as written: not stated (this record was made before lines were signed)";
  const both = (["calls", "decisions"] as const).flatMap((k) => (isObject(lines[k]) ? [{ k, c: lines[k] as Record<string, unknown> }] : []));
  const sum = (field: keyof LineChain) => both.reduce((n, { c }) => n + (Number.isSafeInteger(c[field]) && (c[field] as number) >= 0 ? (c[field] as number) : 0), 0);
  const breaks = both.flatMap(({ k, c }) => (isObject(c.break) ? [`; CHAIN BROKEN in the ${LOG_NAME[k]} at line ${whole(c.break.line)} (signed line number ${whole(c.break.seq)}): ${breakOf(c.break.problem)}`] : []));
  const unsigned = sum("unsigned"), late = sum("unsigned_after_signed");
  return `lines signed as written: ${sum("verified")} of ${sum("lines")}` + (unsigned ? ` (${unsigned} not signed${late ? `, ${late} of them after signing began` : ""})` : "") + (breaks.length ? breaks.join("") : sum("verified") ? "; chain unbroken" : "; none was signed as it was written, so there is no chain to check");
}

/** For a record in commands mode: how many of its marked calls carry their command text, in one sentence, for the
 *  command line. A call the hook wrote down with `logArguments: false` has none, and neither has a call with no
 *  `command` argument (a file written or edited). Null for a record in another mode. */
export function commandsSentence(report: unknown): string | null {
  if (!isObject(report) || report.show !== "commands" || !Array.isArray(report.calls)) return null;
  const rows = report.calls.filter(isObject), withText = rows.filter((c) => typeof c.command === "string").length;
  return `command text: on ${withText} of ${rows.length} marked calls` + (withText < rows.length ? `; the developer's call log holds none for the other ${rows.length - withText} (a call written down with logArguments: false, or one that has no command argument)` : "");
}

/** A report's counts by coding agent in one sentence, for the command line. */
export function agentsSentence(counts: unknown): string {
  const rows = isObject(counts) && Array.isArray(counts.by_agent) ? counts.by_agent.filter(isObject) : null;
  if (!rows) return "calls by AI tool: not stated (this record was made before lines named their agent)";
  const n = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : 0);
  const noAsk = isObject(counts) ? n(counts.refused_no_ask) : 0;
  return (
    `calls by AI tool: ${rows.length ? rows.map((r) => `${typeof r.agent === "string" && /^[a-z][a-z ._-]{0,39}$/i.test(r.agent) ? r.agent : "(not a name)"} ${n(r.calls)} (${n(r.marked)} marked: ${n(r.allowed)} let through, ${n(r.asked)} put to a person, ${n(r.refused)} refused)`).join("; ") : "no calls"}` +
    (noAsk ? `; of the refused, ${noAsk} ${noAsk === 1 ? "is a call" : "are calls"} the policy sends to a person, refused because that agent's hook cannot put a call to one` : "")
  );
}

/** A report's stopped prompts in one sentence, for the command line. Numbers and codes only. */
export function promptsSentence(counts: unknown): string {
  const p = isObject(counts) && isObject(counts.prompts_stopped) ? counts.prompts_stopped : null;
  if (!p) return "prompts stopped before the model: NOT RECORDED (this record was made before the hook stopped prompts)";
  const n = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : 0);
  const total = n(p.total), both = Math.min(n(p.with_traffic_setting), total), alone = total - both;
  if (!total) return "prompts stopped before the model: 0";
  const code = (v: unknown) => (typeof v === "string" && /^[a-z_]{1,40}$/.test(v) ? v : "(not a code)");
  const why = Array.isArray(p.by_why) ? p.by_why.filter(isObject).map((r) => `${code(r.why)} ${n(r.prompts)}`).join(", ") : "";
  const under = Array.isArray(p.by_rules) ? p.by_rules.filter(isObject).map((r) => `${isRulesFingerprint(r.rules) ? r.rules : "rules NOT RECORDED"} for ${n(r.prompts)}`).join(", ") : "";
  return (
    `prompts stopped before the model: ${total}${why ? ` (${why})` : ""}; for ${both} of them the hook saw the second setting (${TRAFFIC_ENV})` +
    (alone ? `; for the other ${alone} the hook alone stopped the prompt, and in the sessions its maker tested Claude Code then still sent the line that was typed to the model's address` : "") +
    (under ? `; rules in force for them, by fingerprint: ${under}` : "")
  );
}

/** What a reader finds in a record's `map` member.
 *  not-stated: the record has none (it was made before the hook read a map). none-recorded: no line says what a map
 *  said. recorded: at least one does. `problems`: a part is named and the rules in the record do not hold a map with
 *  that name at that place, or with that fingerprint. */
export interface MapReading {
  state: "not-stated" | "none-recorded" | "recorded";
  seen: ReportMap["seen"];
  not_recorded: number;
  problems: string[];
  /** The markers, only when the record counts them (a line said something of markers). */
  tripwire?: { armed_calls: number; hits: number };
}
/** Reads a record's `map` member as its receiver. Numbers are read as numbers and codes as codes; a part's name is
 *  shown only when the rules in the record (`rules.included.text`, which the reader hashes again) hold a map with
 *  this fingerprint and that name at that place. What the record says of a name is not taken on trust. */
export function readMap(v: unknown, rules?: unknown): MapReading {
  const count = (n: unknown) => (Number.isSafeInteger(n) && (n as number) >= 0 ? (n as number) : 0);
  if (!isObject(v)) return { state: "not-stated", seen: [], not_recorded: 0, problems: [] };
  const problems: string[] = [];
  // The map the record's own rules hold, when they hold one.
  let held: ProjectMap | null = null;
  const text = isObject(rules) && isObject(rules.included) && typeof rules.included.text === "string" ? rules.included.text : null;
  if (text !== null) {
    try {
      const parsed: unknown = JSON.parse(text);
      const content = isObject(parsed) && isObject(parsed.map) ? parsed.map.content : undefined;
      if (mapProblem(content) === null) held = content as ProjectMap;
    } catch {
      held = null;
    }
  }
  const heldFingerprint = held ? mapFingerprint(held) : null;
  const codes = (l: unknown) => (Array.isArray(l) ? l.filter(isObject).map((r) => ({ code: isMapCode(r.code) ? r.code : MAP_CODE_OTHER, calls: count(r.calls) })) : []);
  const seen = (Array.isArray(v.seen) ? v.seen : []).filter(isObject).filter((r) => isRulesFingerprint(r.fingerprint) || r.fingerprint === MAP_NOT_READ).map((r) => ({
    fingerprint: r.fingerprint as string,
    calls: count(r.calls),
    from: typeof r.from === "string" ? r.from : "",
    to: typeof r.to === "string" ? r.to : "",
    parts: (Array.isArray(r.parts) ? r.parts : []).filter(isObject).filter((p) => Number.isSafeInteger(p.entry) && (p.entry as number) >= 0 && (p.entry as number) <= MAX_ENTRY).map((p): ReportMapPart => {
      const entry = p.entry as number, part: ReportMapPart = { entry, read: count(p.read), change: count(p.change), refused: count(p.refused), refused_by: codes(p.refused_by) };
      if (p.path === undefined && p.answer === undefined && p.may === undefined) return part;
      const of = held && r.fingerprint === heldFingerprint ? (entry === 0 ? held.rest : held.folders[entry - 1]) : undefined;
      const same = of !== undefined && p.answer === of.ai && p.may === of.may && (entry === 0 ? p.path === undefined : p.path === (of as { path?: string }).path);
      if (!same) {
        problems.push(`the record names part ${entry} of a map, and the rules in the record hold no map with that fingerprint and that name at that place`);
        return part;
      }
      return { ...part, ...(entry > 0 ? { path: p.path as string } : {}), answer: of!.ai, ...(of!.may ? { may: of!.may } : {}) };
    }),
    no_part: count(r.no_part),
    refused_no_part: codes(r.refused_no_part),
  }));
  return { state: seen.length ? "recorded" : "none-recorded", seen, not_recorded: count(v.not_recorded), problems, ...(isObject(v.tripwire) ? { tripwire: { armed_calls: count(v.tripwire.armed_calls), hits: count(v.tripwire.hits) } } : {}) };
}

/** A part of a map as a record may name it in print: its path when the record's rules gave one, else its number. */
const partName = (p: ReportMapPart) => (p.entry === 0 ? "the rest" : p.path !== undefined ? `"${p.path.replace(/\s+/g, " ").slice(0, 120)}"` : `entry ${p.entry}`);
/** A record's counts by part of the map, for the command line: one line for each map and one for each part. Numbers
 *  and codes; a folder's name only when the record's rules gave it (`readMap`). */
export function mapSentences(v: unknown, rules?: unknown): string[] {
  const r = readMap(v, rules);
  if (r.state === "not-stated") return ["map of folders: NOT RECORDED (this record was made before the hook read a map)"];
  const n = (c: number, word: string) => `${c} ${word}${c === 1 ? "" : "s"}`;
  if (r.state === "none-recorded") return [`map of folders: NOT RECORDED for any of the ${n(r.not_recorded, "call")}: no line says what a map said (the config named no map)`];
  const byCode = (l: { code: string; calls: number }[]) => l.map((c) => `${c.code} ${c.calls}`).join(", ");
  const out: string[] = [];
  for (const m of r.seen) {
    out.push(`map of folders ${m.fingerprint === MAP_NOT_READ ? "that could not be read" : m.fingerprint}: ${n(m.calls, "call")}, from ${at(m.from)} to ${at(m.to)}`);
    for (const p of m.parts) out.push(`  ${partName(p)}${p.answer ? ` (${ANSWER_WORDS[p.answer as keyof typeof ANSWER_WORDS] ?? ""}${p.may ? ` ${p.may === "change" ? "Read and change." : "Read."}` : ""})` : ""}: let through to read ${p.read}, let through to change ${p.change}, refused ${p.refused}${p.refused_by.length ? ` (${byCode(p.refused_by)})` : ""}`);
    out.push(`  no part of the project: let through ${m.no_part}${m.refused_no_part.length ? `, refused ${m.refused_no_part.reduce((a, c) => a + c.calls, 0)} (${byCode(m.refused_no_part)})` : ", refused 0"}`);
  }
  if (r.not_recorded) out.push(`map of folders: NOT RECORDED for ${n(r.not_recorded, "call")}`);
  if (r.tripwire) out.push(...tripwireSentences(r.tripwire));
  return out;
}
/** The markers in closed folders, for the command line: the counts, and what they mean. */
export function tripwireSentences(t: MapReading["tripwire"]): string[] {
  if (!t || (!t.armed_calls && !t.hits)) return [`markers in closed folders: NOT ARMED. ${TRIPWIRE_WORDS.off}`];
  const n = (c: number, word: string) => `${c} ${word}${c === 1 ? "" : "s"}`;
  return [`markers in closed folders: armed for ${n(t.armed_calls, "call")}; came back in ${n(t.hits, "call")} (each refused, code tripwire). ${t.hits ? TRIPWIRE_WORDS.hit : TRIPWIRE_WORDS.zero}`];
}
/** A report's counts by reason in one sentence, for the command line. Codes and numbers; the sentence a code stands
 *  for is given once beside it, from this version's own list, and a code this version does not know is said to be so. */
export function reasonsSentence(counts: unknown): string {
  const rows = isObject(counts) && Array.isArray(counts.by_reason) ? counts.by_reason.filter(isObject) : null;
  if (!rows) return "marked calls by reason: NOT RECORDED (this record was made before reasons were counted)";
  const n = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : 0);
  const known = new Map(REASONS.map((r) => [r.code, r.sentence]));
  // What stands where a code should is printed only when it has the shape of one: a record is not a way to print text.
  const code = (v: unknown) => (typeof v === "string" && /^[a-z0-9_.]{1,60}$/.test(v) ? v : null);
  const said = (c: string | null) => (c === null ? "what stands there is not a reason code" : known.get(c) ?? REASON_WORDS[c] ?? "a code this version does not know");
  if (!rows.length) return "marked calls by reason: no call was marked";
  return `marked calls by reason: ${rows.map((r) => `${code(r.reason) ?? "(not a code)"} ${n(r.allowed) + n(r.asked) + n(r.refused)} (${n(r.allowed)} let through, ${n(r.asked)} put to a person, ${n(r.refused)} refused): ${said(code(r.reason))}`).join("; ")}`;
}

/** Checks a report as its receiver. The key is the one the file names: the check says the file is as that key signed
 *  it, never whose key it is. `text` is the file as read, so that a name written twice is seen. `chain` is the chain's lines, when the developer handed them over too. */
export function verifyClientReport(file: unknown, o: { chain?: string[]; verifier?: Verifier | null; now?: number; headsIndex?: unknown; logKeys?: LogKeys; text?: string } = {}): ClientReportCheck {
  const f = (isObject(file) ? file : {}) as { report?: any; signature?: unknown };
  const report = f.report;
  const read = isObject(report) ? readKey(report.key) : null;
  const none = { sample: false, chain: "failed", lines: "not-stated", witness: "not-stated", witness_heads: null, unseen: "not-stated", rules: "not-stated", rules_in_force: null, map: "not-stated", map_of_folders: null, registrar: "not-stated", registrar_heads: null, public_log: "not-stated", public_log_heads: null, unverified: [] } as const;
  if (!isObject(report) || report.v !== CLIENT_REPORT_V || !read || !isObject(f.signature))
    return { verdict: "not-a-report", ok: false, fingerprint: read?.fingerprint ?? null, suite: null, suite_words: null, reason: null, ...none, unverified: [], problems: [`not a ${CLIENT_REPORT_V} file`] };
  const suite = read.suite === "hybrid" ? HYBRID_SUITE : PLAIN_KEY_ALG;
  // Both signatures, or the one of a file signed before 17 Dec 2026 while that is still read (hybrid.ts).
  let signed;
  try {
    signed = checkEnvelope(read, f.signature, clientReportSigningBytes(report), o.now !== undefined ? o.now * 1000 : Date.now());
  } catch {
    signed = { ok: false as const, reason: "sig_invalid" as const, words: "It does not match its signature." };
  }
  if (!signed.ok)
    return signed.reason === "alg_downgrade"
      ? { verdict: "refused", ok: false, fingerprint: read.fingerprint, suite, suite_words: signed.words, reason: "alg_downgrade", ...none, unverified: [], problems: [`the way the report is signed is refused (alg_downgrade): ${signed.words}`] }
      : { verdict: "changed", ok: false, fingerprint: read.fingerprint, suite, suite_words: signed.words, reason: "sig_invalid", ...none, unverified: [], problems: ["the report does not match its signature"] };
  // The signature covers the record. A file that holds anything else is not the file that was signed.
  const extra = notCovered(f, o.text);
  if (extra) return { verdict: "changed", ok: false, fingerprint: read.fingerprint, suite, suite_words: signed.words, reason: null, ...none, unverified: [], problems: [`the file was changed after signing: ${extra}`] };
  // `key` is the Ed25519 half: AINRA's formats inside a record (the decision chain's head, a registrar's receipt)
  // and the witness's and the public log's receipts name that key. `fingerprint` is the one shown: both keys'.
  const key = read.ed25519, fingerprint = read.fingerprint, edFingerprint = reportKeyFingerprint(key);

  const problems: string[] = [];
  const c = (isObject(report.chain) ? report.chain : {}) as { records?: unknown; head?: unknown; statement?: unknown };
  let chain: ClientReportCheck["chain"] = "none";
  if (c.records === 0 && c.head === "" && c.statement === "") {
    if (o.chain?.length) (problems.push("the report names an empty chain, and lines were given"), (chain = "failed"));
  } else {
    const head = typeof c.statement === "string" ? verifyHeadStatement(c.statement, key) : null;
    if (!head || head.verdict !== "valid" || head.statement.head !== c.head || head.statement.seq + 1 !== c.records) (problems.push("the chain's head statement is not this key's, or does not match the report"), (chain = "failed"));
    else if (!o.chain) chain = "head-signed";
    else {
      const r = verifyDecisionChainToHead(o.chain, key, null, head.statement);
      if (!r.ok) (problems.push(`the chain fails at record ${r.index} (${r.problem})`), (chain = "failed"));
      else if (o.chain.length !== c.records) (problems.push("the chain has more records than the report names"), (chain = "failed"));
      else chain = "lines-checked";
    }
  }
  // What the record itself says of its lines. A break it names is a problem with the record, said here as one.
  let lines: ClientReportCheck["lines"] = "not-stated";
  if (isObject(report.lines)) {
    lines = "unbroken";
    for (const k of ["calls", "decisions"] as const) {
      const c = report.lines[k];
      if (!isObject(c) || !isObject(c.break)) continue;
      lines = "broken";
      problems.push(`the record says its ${LOG_NAME[k]} was broken at line ${whole(c.break.line)} (signed line number ${whole(c.break.seq)}): ${breakOf(c.break.problem)}`);
    }
    const said = report.lines as Record<string, unknown>;
    const verified = (["calls", "decisions"] as const).reduce((n, k) => {
      const c = said[k];
      return n + (isObject(c) && Number.isSafeInteger(c.verified) ? (c.verified as number) : 0);
    }, 0);
    if (lines === "unbroken" && verified === 0) lines = "none-signed";
  }
  // The calls the hook has no line for, by the record's own count. A count above none is a problem, said as one.
  const missed = readUnseen(report.unseen);
  if (missed.state === "some-unseen") problems.push(`the record says the hook did not see ${missed.calls} of the agent's ${missed.of} calls (calls in Claude Code's session files with no line in the hook's log)`);
  // The rules: the fingerprints are the record's own word. Rules put into the record are hashed again here, and a
  // text that does not give a fingerprint the record names is a problem.
  const ruled = readRules(report.rules);
  problems.push(...ruled.problems);
  // The map: counts and codes are the record's own word. A part's name is checked against the rules in the record.
  const mapped = readMap(report.map, report.rules);
  problems.push(...mapped.problems);
  // The witness: each receipt's signature is checked here, and a break is a problem with the record.
  const witnessed = readWitness(report.witness, report.lines, edFingerprint);
  const both = ["calls", "decisions"], stated = (v: unknown): Record<string, unknown> => (isObject(v) ? v : {}), carried = (v: unknown) => { const l = stated(v).receipts; return Array.isArray(l) ? l.length : 0; };
  const seenBy = receiptProblems("signed for by a witness", stated(report.witness).heads, carried(report.witness), stated(report.witness).not_covered, linesAfter(report.lines, witnessed.receipts, both), witnessed.problems.length > 0);
  if (witnessed.state !== "not-stated") witnessed.problems.push(...seenBy.problems), (witnessed.not_covered = seenBy.after);
  if (witnessed.problems.length) witnessed.state = "broken";
  problems.push(...witnessed.problems);
  // The registrar: AINRA's check of each receipt comes first, then the log against each head, then the registrar's
  // own list when it was given. A registrar AINRA's check does not know is said, and is not a pass.
  const logged = readRegistrarHeads(report.registrar_heads, report.lines, key, { verifier: o.verifier, now: o.now ?? Math.floor(Date.now() / 1000), index: o.headsIndex });
  const loggedAt = receiptProblems("logged at a registrar", stated(report.registrar_heads).heads, carried(report.registrar_heads), stated(report.registrar_heads).lines_after, linesAfter(report.lines, logged.heads.map((h) => ({ log: "decisions", seq: h.seq })), ["decisions"]), logged.problems.length > 0);
  if (logged.state !== "not-stated") logged.problems.push(...loggedAt.problems), (logged.lines_after = loggedAt.after);
  if (logged.problems.length) logged.state = "broken";
  problems.push(...logged.problems);
  // The public log: each receipt is checked here. One from a log not known here is said, and is not a pass; one
  // under a key the caller named as a test key reads as a test log, never as a public one.
  const filed = readPublicLog(report.public_log, report.lines, key, o.logKeys);
  const filedIn = receiptProblems("filed in a public log", stated(report.public_log).heads, carried(report.public_log), stated(report.public_log).not_covered, linesAfter(report.lines, filed.heads, both), filed.problems.length > 0);
  if (filed.state !== "not-stated") filed.problems.push(...filedIn.problems), (filed.not_covered = filedIn.after);
  if (filed.problems.length) filed.state = "broken";
  problems.push(...filed.problems);
  // What the record's own numbers and times say against each other.
  problems.push(...disagreements(report, o.now !== undefined ? o.now * 1000 : Date.now()));
  const unverified = [...logged.unverified, ...filed.unverified];
  return { verdict: "unchanged", ok: problems.length === 0 && unverified.length === 0, fingerprint, suite, suite_words: signed.words, reason: null, sample: report.sample === true, chain, lines, witness: witnessed.state, witness_heads: witnessed, unseen: missed.state, rules: ruled.state, rules_in_force: ruled, map: mapped.state, map_of_folders: mapped, registrar: logged.state, registrar_heads: logged, public_log: filed.state, public_log_heads: filed, problems, unverified };
}

// ── The client's minute ──────────────────────────────────────────────────────────────────────────────────────────
// A client who is not technical opens the record in web/verify.html with the network off and reads, before any
// detail: one plain answer, the map in plain words, what the record cannot show, and a ready reply. `minute` makes
// the answer and the map's lines. `check-record.ts --line` prints the answer alone, as one line.
//
// ONE FUNCTION, TWO PLACES. The page is one file that must open from a disk under a policy that loads nothing, so
// it cannot import this file. It holds a copy of everything between the two MINUTE marks below, with the types
// taken out and nothing else changed. gate/test/record-check.test.ts takes the types out of this copy, compares
// the two texts, and runs both on some thousands of made-up records: a word changed in one place and not in the
// other fails there.
//
// WHAT THE ANSWER IS MADE FROM. The record's own numbers, and three things the reader found (`MinuteFound`):
// whether the file is as it was signed, whether another check of the reader found a problem or could not verify a
// part, and the map of folders, when the record carries the rules and the reader worked their fingerprint out again.
// It never says more than the record states: "let through" is the count of the record's actions that were neither
// refused nor put to a person; a folder is named only from a map the reader checked; and "kept out" is said only
// when the record counts no action let through and none put to a person.
//
// WHAT IT DOES NOT DO. It does not check anything: `verifyClientReport` does, and the page's own code. It does not
// say that the record is complete, that no other AI was used, or that anything is true that the record does not
// count. The four limits below stand beside it every time, and it uses no word a client must look up: "the stop
// in front of the AI" is the hook, "an action" is a tool call, "a fingerprint" is a hash.

/** What a reader found, beside the record itself, when it checked one: the three things `minute` is told. */
export interface MinuteFound {
  /** The file is as it was signed, or it is not. A file that is no record gets no minute at all. */
  verdict: "unchanged" | "changed";
  /** "problem": another check of the reader failed (a broken chain of lines, rules or a map that do not match, a
   *  receipt that does not check). "unverified": none failed and a part could not be verified here (a registrar or
   *  a log the reader does not know, or a test log). The calls the stop did not see are not in this: the answer
   *  reads them from the record itself. */
  trouble: "none" | "unverified" | "problem";
  /** The map of folders the record's own rules hold, with the map's fingerprint, only when the reader worked the
   *  rules' fingerprint out again from their text and a line of the record names it. Otherwise null. */
  map: { content: unknown; fingerprint: string } | null;
  /** The person checking gave a key's fingerprint, and the record is signed with a key that has another one. */
  other_key?: boolean;
  /** The record is signed one way (Ed25519 alone). */
  one_way?: boolean;
}
/** The client's minute, as `minute` gives it. */
export interface Minute {
  /** The one plain answer: one line of text. */
  line: string;
  /** Whether a ready reply that accepts the record is offered. Never for a sample, a replay, a record that is not
   *  complete by its own count, or one a check found a problem in. */
  accept: boolean;
  /** What to ask the developer first, each as the end of "please tell me: ...". Empty when the record gives none. */
  ask: string[];
  /** The time the record covers, as the reply that accepts it says it. */
  period: string;
  /** The map in plain words, when the record carries it. `closed`: every part says "No AI on our code.", and then
   *  there is no list by folder. `tied`: every action of the record was decided under this one map. */
  map: { fingerprint: string; closed: boolean; tied: boolean; agreed: string; lines: { where: string; answer: string }[]; more: number } | null;
}

/** ONE LINE FOR THE CLIENT, near the end of what a client reads: the block "In one minute" of web/verify.html, and
 *  the page for a client, which is the paid part. It is an invitation and nothing else: a client with more than one
 *  contractor can ask each of them for the same three things. It holds no link, no address and no name, it compares
 *  with nothing, and nothing is counted or sent when it is read. It is NOT in the message a developer sends
 *  (src/setup.ts): that message promises nothing the part that wrote it cannot make, and the free part makes no
 *  record. web/verify.html holds it once, word for word (test/record-check.test.ts). */
export const INVITE_LINE = "Other contractors work in your code too? You can ask each of them for the same: a map of your folders, a statement in their own name, and a record you check yourself.";

// ── MINUTE: BEGIN (web/verify.html holds this, without the types and without the word "export") ──
/** Said alone, in red, for a file that does not match its signature. Nothing else of such a file is shown. */
export const MINUTE_CHANGED = "This record is NOT as it was signed. Something in it was changed after signing, so nothing it says can be trusted. Ask your developer for the file again.";
/** Said alone, in red, when a fingerprint was typed in and the record is signed with a key that has another one. */
export const MINUTE_OTHER_KEY = "The key that signed this record does NOT match the fingerprint you typed. Compare the two again, letter by letter, with the fingerprint your developer gave you another way. Until they match, do not rely on this record.";
/** What the record cannot show: four lines, beside the answer every time. */
export const MINUTE_LIMITS = [
  "It cannot show that no other AI was used on your code.",
  "The stop is not a locked room. It answers yes or no to what the AI asks to do, on the developer's own machine, and it does not fence that machine in.",
  "Whoever can change the AI's settings can take the stop out.",
  "It shows only what the stop saw. The developer's own machine wrote the record and signed it.",
];
/** The most folders the minute lists. A longer map is in the rules, further down the page. */
export const MINUTE_MAX_FOLDERS = 20;
/** A text out of a file, for print: a character that does not show itself, or that moves the cursor or turns the
 *  direction of the text, is written as its code. What a record says can then never look like the reader's own words. */
export const visible = (v: any): string => String(v).replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff9-\ufffb]|\udb40[\udc00-\udfff]/g, (c: string) => Array.from({ length: c.length }, (_, i) => "\\u" + c.charCodeAt(i).toString(16).padStart(4, "0")).join(""));
/** Whether a value is a time as the tool that makes records writes one: in UTC, and a day that exists. */
export const isTime = (v: any): boolean => typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 19) === v.slice(0, 19);
/** What a file holds that its signature does not cover: another member beside the record or inside the signature, or
 *  a name written twice (a program reads the last one, a person may read the first). Null when it holds none.
 *  `text` is the file as read, or undefined when the reader has only its value. */
export function notCovered(file: any, text: any): string | null {
  const only = (v: any, names: string[]) => Object.keys(v).every((k) => names.includes(k));
  if (!only(file, ["report", "signature"])) return "it holds text beside the record that no signature covers";
  if (!only(file.signature, file.signature.alg === "EdDSA" ? ["alg", "sig"] : ["alg", "ed25519", "mldsa65"])) return "it holds text inside the signature that no signature covers";
  if (typeof text !== "string") return null;
  const open: any[] = [];
  let before = "";
  for (const m of text.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\]:]/g)) {
    const t: string = m[0];
    if (t === "{") open.push(new Set());
    else if (t === "[") open.push(null);
    else if (t === "}" || t === "]") open.pop();
    else if (t === ":") {
      const names = open[open.length - 1], name = JSON.parse(before);
      if (names.has(name)) return "it holds a name written twice, and only the last one is what was signed";
      names.add(name);
    }
    before = t;
  }
  return null;
}
/** Where a record contradicts itself: totals that are not the sum of their parts, lines of the developer's two logs
 *  that do not belong together, and times that cannot be true. `now` is the reader's clock, in milliseconds. Each is
 *  a problem with the record. */
export function disagreements(report: any, now: number): string[] {
  const isObject = (v: any) => typeof v === "object" && v !== null && !Array.isArray(v);
  const n = (v: any) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
  const rows = (v: any): any[] => (Array.isArray(v) ? v.filter(isObject) : []);
  const sum = (l: any[], field: string) => l.reduce((t, x) => t + n(x[field]), 0);
  const c = isObject(report.counts) ? report.counts : {}, out: string[] = [];
  const same = (what: string, got: number, field: string, word: string) => void (got !== n(c[field]) && out.push(`the record's ${what} add up to ${got} ${word}, and it says ${n(c[field])}`));
  if (Array.isArray(c.by_tool)) same("counts by tool", sum(rows(c.by_tool), "calls"), "calls", "calls");
  if (Array.isArray(c.by_agent)) same("counts by AI tool", sum(rows(c.by_agent), "calls"), "calls", "calls");
  for (const [list, what] of [["by_kind", "counts by kind"], ["by_reason", "counts by reason"], ["by_agent", "counts by AI tool"]])
    if (Array.isArray(c[list])) for (const [field, word] of [["allowed", "marked calls let through"], ["asked", "calls put to a person"], ["refused", "refused calls"]]) same(what, sum(rows(c[list]), field), field, word);
  if (isObject(report.rules)) {
    const none = isObject(report.rules.not_recorded) ? report.rules.not_recorded : {};
    same("counts by rules", sum(rows(report.rules.seen), "calls") + n(none.calls), "calls", "calls");
    same("counts by rules", sum(rows(report.rules.seen), "marked") + n(none.marked), "marked", "marked calls");
  }
  if (isObject(report.map) && report.source !== "replay") {
    const maps = rows(report.map.seen);
    same("counts by map", sum(maps, "calls") + n(report.map.not_recorded), "calls", "calls");
    const refused = maps.reduce((t, m) => t + sum(rows(m.parts), "refused") + sum(rows(m.refused_no_part), "calls"), 0);
    if (refused > n(c.refused)) out.push(`the record says the map refused ${refused} calls, and it counts ${n(c.refused)} refused in all`);
  }
  if (n(c.unmatched_lines)) out.push(`${n(c.unmatched_lines)} line${n(c.unmatched_lines) === 1 ? "" : "s"} of the developer's two logs ${n(c.unmatched_lines) === 1 ? "has" : "have"} no partner in the other log: a line was taken out of one of them`);
  // The times. A day of slack: a clock can be put right between two lines, and a reader's clock can be wrong.
  const DAY = 86400000, p = report.period;
  if (isObject(p) && !(isTime(p.from) && isTime(p.to))) out.push("the time the record covers is not written as a time this check can read");
  else if (isObject(p) && Date.parse(p.from) > Date.parse(p.to)) out.push("the time the record covers ends before it begins");
  if (!Number.isSafeInteger(report.made_at) || report.made_at < 0 || report.made_at > 8640000000000) out.push("the time the record says it was signed at is not a time");
  else if (report.sample !== true && !n(c.test_clock_lines)) {
    if (isObject(p) && isTime(p.to) && report.made_at * 1000 + DAY < Date.parse(p.to)) out.push("the record says it was signed before the last action it counts");
    if (report.made_at * 1000 > now + DAY) out.push("the record says it was signed at a time that has not come yet, by this computer's clock");
  }
  return out;
}
/** How many lines of the named logs come after the last head a receipt was given for: at least, and at most (a line
 *  with no signature has no number, so its place is not known). Worked out from the heads the record states and the
 *  receipts that checked (`receipts`: their `log` and `seq`). Null when the record's numbers do not say. */
export function linesAfter(lines: any, receipts: any[], logs: string[]): { least: number; most: number } | null {
  const isObject = (v: any) => typeof v === "object" && v !== null && !Array.isArray(v);
  const n = (v: any) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
  if (!isObject(lines)) return null;
  let least = 0, most = 0;
  for (const log of logs) {
    const c = lines[log], last = receipts.reduce((t, x) => (x.log === log ? Math.max(t, x.seq) : t), -1);
    if (!isObject(c)) continue;
    if (last >= 0 && (isObject(c.break) || !isObject(c.head))) return null;
    const after = last < 0 ? n(c.lines) : Math.max(0, n(c.head.seq) - last);
    least += after;
    most += after + (last < 0 ? 0 : n(c.unsigned_after_signed));
  }
  return { least, most };
}
/** What a record states of its receipts, held against the receipts it carries: as many as it says, and as many lines
 *  after them as its own numbers give. `after` is the number to show. A break is said elsewhere, and then the lines
 *  after the last head are the record's own word. */
export function receiptProblems(who: string, heads: any, given: number, stated: any, range: any, broken: boolean): { problems: string[]; after: number } {
  const n = (v: any) => (Number.isSafeInteger(v) && v >= 0 ? v : 0), problems: string[] = [];
  if (n(heads) !== given) problems.push(`the record counts ${n(heads)} head${n(heads) === 1 ? "" : "s"} ${who}, and it carries ${given} receipt${given === 1 ? "" : "s"}`);
  const off = !broken && range && (n(stated) < range.least || n(stated) > range.most);
  if (off) problems.push(`the record says ${n(stated)} line${n(stated) === 1 ? " comes" : "s come"} after the last head ${who}, and its own numbers give ${range.most}`);
  return { problems, after: off ? range.most : n(stated) };
}
/** The client's minute for one record. `report` is the record's signed part; `found` is what the reader found. */
export function minute(report: any, found: any): Minute {
  const isObject = (v: any) => typeof v === "object" && v !== null && !Array.isArray(v);
  const n = (v: any) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
  const text = (v: any, max: number) => (typeof v === "string" ? visible(v.replace(/\s+/g, " ").trim().slice(0, max)) : "");
  const times = (c: number) => `${c} time${c === 1 ? "" : "s"}`;
  const many = (c: number, one: string, more: string) => `${c} ${c === 1 ? one : more}`;
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const day = (iso: any) => {
    if (!isTime(iso)) return "";
    const d = new Date(iso);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  };
  if (!isObject(found) || found.verdict !== "unchanged" || !isObject(report)) return { line: MINUTE_CHANGED, accept: false, ask: [], period: "", map: null };
  if (found.other_key === true) return { line: MINUTE_OTHER_KEY, accept: false, ask: [], period: "", map: null };

  // The map, only as the reader checked it, and only when each answer in it is one of the three.
  const ANSWERS: any = { no: "No AI on our code.", ask: "Ask us first.", only: "Yes, but only this." };
  const answers = (a: any) => isObject(a) && typeof a.ai === "string" && Object.hasOwn(ANSWERS, a.ai);
  const held = isObject(found.map) && isObject(found.map.content) && typeof found.map.fingerprint === "string" ? found.map.content : null;
  const folders = held && answers(held.rest) && Array.isArray(held.folders) && held.folders.length <= 500 && held.folders.every((f: any) => answers(f) && typeof f.path === "string") ? held.folders : null;
  const seen = isObject(report.map) && Array.isArray(report.map.seen) ? report.map.seen.filter((x: any) => isObject(x) && typeof x.fingerprint === "string" && (/^[0-9a-f]{64}$/.test(x.fingerprint) || x.fingerprint === "not read")) : [];
  const tied = !!folders && seen.length === 1 && seen[0].fingerprint === found.map.fingerprint && n(report.map.not_recorded) === 0;
  const closed = !!folders && held.rest.ai === "no" && folders.every((f: any) => f.ai === "no");
  // An approval is said with its end, against the last time the record covers: one that had run out is not one that held.
  const lastCovered = isObject(report.period) && isTime(report.period.to) ? Date.parse(report.period.to) : NaN;
  const approvalOf = (until: any) => {
    if (!isTime(until)) return " An approval is written in the map.";
    const end = `${day(until)}, ${until.slice(11, 16)} UTC`;
    return Date.parse(until) <= lastCovered ? ` The approval written in the map ended on ${end}.` : ` An approval is written in the map, until ${end}.`;
  };
  const answerOf = (a: any) => ANSWERS[a.ai] + (a.ai === "only" ? (a.may === "change" ? " Read and change." : " Read.") : "") + (a.ai === "ask" && isObject(a.approval) ? approvalOf(a.approval.until) : "");
  const agreed = !folders ? "" : isObject(held.agreed) && text(held.agreed.by, 120) && text(held.agreed.on, 40)
    ? `The map says who on your side agreed to it: ${text(held.agreed.by, 120)}, on ${text(held.agreed.on, 40)}.`
    : "The map does not say that anyone on your side agreed to it.";
  // A map that is closed everywhere is one line. A list of what an AI may do, folder by folder, would read as a
  // permission to use one, to a client whose answer is no.
  const listed = !folders ? [] : closed ? [{ where: "Every part of the project", answer: ANSWERS.no }]
    : [...folders.slice(0, MINUTE_MAX_FOLDERS).map((f: any) => ({ where: text(f.path, 200), answer: answerOf(f) })), { where: "Everything else", answer: answerOf(held.rest) }];
  const map = folders ? { fingerprint: found.map.fingerprint, closed, tied, agreed, lines: listed, more: closed ? 0 : Math.max(0, folders.length - MINUTE_MAX_FOLDERS) } : null;

  // In the parts marked "No AI on our code.": what the map let through there, and what it refused.
  const part = (entry: number) => (tied && Array.isArray(seen[0].parts) ? seen[0].parts.filter(isObject).find((p: any) => p.entry === entry) : null) || {};
  const noParts = !folders ? [] : [...(held.rest.ai === "no" ? [0] : []), ...folders.flatMap((f: any, i: number) => (f.ai === "no" ? [i + 1] : []))];
  const into = noParts.reduce((t: number, e: number) => t + n(part(e).read) + n(part(e).change), 0);
  const stoppedThere = noParts.reduce((t: number, e: number) => t + n(part(e).refused), 0);

  // The record's own numbers. An action is let through when it was neither refused nor put to a person.
  const counts = isObject(report.counts) ? report.counts : {};
  const all = n(counts.calls), asked = n(counts.asked), refused = n(counts.refused), through = all - asked - refused;
  const adds = n(counts.marked) === n(counts.allowed) + asked + refused && through >= 0 && stoppedThere <= refused;
  const off = Math.min(n(counts.refused_switched_off), refused);
  const blocked = isObject(counts.prompts_stopped) ? n(counts.prompts_stopped.total) : 0;
  const unreadable = n(counts.unreadable_lines), inTest = n(counts.test_clock_lines);
  // A marker the developer put into a closed folder that came back in what the AI asked to do: closed content reached
  // the AI by a way the stop does not see. A zero is not said here: it does not show that the AI saw nothing.
  const marked = isObject(report.map) && isObject(report.map.tripwire) ? n(report.map.tripwire.hits) : 0;
  const sample = report.sample === true, replay = report.source === "replay";
  const u = isObject(report.unseen) && report.unseen.checked === true && Number.isSafeInteger(report.unseen.of) && Number.isSafeInteger(report.unseen.seen) && Number.isSafeInteger(report.unseen.calls) && report.unseen.of >= 0 && report.unseen.seen >= 0 && report.unseen.calls > 0 && report.unseen.seen + report.unseen.calls === report.unseen.of ? report.unseen : null;
  const from = isObject(report.period) ? day(report.period.from) : "", to = isObject(report.period) ? day(report.period.to) : "";
  const span = from && to ? (from === to ? from : `${from} to ${to}`) : "";
  const when = `in the time it covers${span ? ` (${span}, UTC)` : ""}`;
  const period = !span ? "the time it covers" : from === to ? `${from} (UTC)` : `the time from ${from} to ${to} (UTC)`;

  const ask: string[] = [];
  const messages = many(blocked, "message", "messages");
  const counted = `the AI was let through ${times(through)} and ${refused ? `refused ${times(refused)}` : "never refused"}`
    + (off ? `, ${off} of them because it had been switched off` : "")
    + (asked ? `; ${times(asked)} it had to wait for a person to decide, and the record does not say what the person decided` : "");

  // The lead only when the map held for every action: a map that was taken away for a time is no answer for that time.
  let line = (closed && tied ? "“No AI on our code.” That is the map's answer for every part of the project. " : "")
    + (sample ? "This is a sample record, made from test actions. It is not a record of your code. The sample is as it was signed." : "This record is as it was signed.");
  if (found.one_way === true) line += " It is signed one way (Ed25519), which is accepted for older files until 31 Mar 2027.";
  if (!adds) {
    line += " Its counts do not add up, so this gives no short answer about what the AI did.";
    ask.push("why the counts in this record do not add up");
  } else if (replay) {
    line += ` It is a replay: it shows what the stop in front of the AI would have decided on actions the AI had already done. Nothing was stopped at the time. Of ${many(all, "action", "actions")} ${when}, ${through} would be let through${asked ? `, ${asked} would wait for a person` : ""} and ${refused} would be refused.`;
    ask.push("whether the stop was in front of your AI when it worked");
  } else if (!all && !blocked) {
    line += " It holds no action of the AI.";
  } else if (closed && tied && !through && !asked && !into && marked) {
    line += ` By the record, the AI was refused every time it tried to act ${when} (${times(all)}).`;
  } else if (closed && tied && !through && !asked && !into) {
    line += ` By the record, the AI was kept out ${when}: it tried to act ${times(all)} and was refused every time${blocked ? `, and ${messages} typed to it ${blocked === 1 ? "was" : "were"} blocked` : ""}.`;
  } else {
    if (closed && tied) {
      line += ` But by the record the AI was not kept out: ${when}, ${counted}.`;
      ask.push("why your AI was let through when the map says “No AI on our code.” for every part of the project");
    } else line += all ? ` ${when[0].toUpperCase()}${when.slice(1)}, ${counted}.` : ` ${when[0].toUpperCase()}${when.slice(1)}, it holds no action of the AI.`;
    if (blocked) line += ` The stop in front of the AI ${all ? "also " : ""}blocked ${messages} typed to the AI.`;
    if (tied && !closed && noParts.length) {
      if (into) {
        line += ` By the record, the AI WAS let through ${times(into)} into a part marked “No AI on our code.”`;
        ask.push("why your AI was let through into a part marked “No AI on our code.”");
      } else line += ` By the record, the AI was never let through into a part marked “No AI on our code.”${stoppedThere ? ` It was refused there ${times(stoppedThere)}.` : ""}`;
    } else if (map && !tied && all) {
      line += " The map of folders was not the same for every action in the record, so this says nothing about single folders.";
      // A closed part under a map that did not hold for every action: an action let through may have gone into it.
      if (noParts.length && (through || (closed && asked))) {
        line += " It does not show that the AI was kept out of the parts marked “No AI on our code.”";
        ask.push("which map of folders your AI worked under and when, because it was not the same for every action in this record");
      }
    }
  }
  if (marked && adds && !replay) {
    line += ` But content of a closed part reached the AI by a way the stop does not see: a marker the developer put into a closed folder came back ${times(marked)} in what the AI asked to do, and the stop refused it.`;
    ask.push("how content of a closed part of your code reached the AI");
  }
  if (u) {
    line += ` But the stop in front of the AI did not see ${u.calls} of the AI's ${many(u.of, "action", "actions")}, so the record is not complete.`;
    ask.push(`why the stop in front of your AI did not see ${u.calls} of its ${many(u.of, "action", "actions")}`);
  }
  if (unreadable) {
    line += ` ${many(unreadable, "line", "lines")} of the developer's log could not be read and ${unreadable === 1 ? "is" : "are"} not counted.`;
    ask.push(`why ${many(unreadable, "line", "lines")} of your log could not be read`);
  }
  if (!sample && !replay) {
    // Lines with no signature: anyone who can write the log could have written them. A log signs every line once it
    // has begun, so one after a signed line, or a log with none signed, is a question. Older lines before it are not.
    const logs = ["calls", "decisions"].map((k) => (isObject(report.lines) && isObject(report.lines[k]) ? report.lines[k] : {}));
    const unsigned = logs.reduce((t, c) => t + n(c.unsigned), 0);
    if (unsigned) line += ` ${unsigned} of the ${many(logs.reduce((t, c) => t + n(c.lines), 0), "line", "lines")} in the developer's log ${unsigned === 1 ? "is" : "are"} not signed, so ${unsigned === 1 ? "it" : "they"} could have been changed before this record was made.`;
    if (logs.some((c) => n(c.unsigned) && (n(c.unsigned_after_signed) || !n(c.signed)))) ask.push(`why ${many(unsigned, "line", "lines")} of your log ${unsigned === 1 ? "is" : "are"} not signed`);
  }
  if (inTest && !sample) {
    line += ` ${many(inTest, "line", "lines")} of it ${inTest === 1 ? "was" : "were"} made in a test and ${inTest === 1 ? "is" : "are"} not real.`;
    ask.push("why the record holds lines that were made in a test");
  }
  if (found.trouble === "problem") {
    line += " But another check found a problem in this record. Read the detail before you rely on it.";
    ask.push("what the problem in this record is");
  } else if (found.trouble === "unverified") line += " One part of it could not be checked here, and that part does not count as a pass.";
  // The one rule, for the page's green box, its ready reply and the command's exit code: a record is offered for
  // acceptance only when there is nothing to ask. Every reason to withhold it adds its question above.
  return { line, accept: !sample && !ask.length, ask, period, map };
}
// ── MINUTE: END ──

/** Said by `check-record.ts --line` for a file that is no record of this kind. The page shows no minute for one. */
export const MINUTE_NOT_A_RECORD = "This file is not a record of this kind, so there is nothing to check.";

/** A record's own fingerprint: the SHA-256, in hex, of exactly the bytes that were signed (the tag, then the record
 *  in its one fixed spelling). Two files with the same fingerprint are the same record. It is what a client names
 *  in a reply, so that the developer knows which record was checked. It is not the key's fingerprint, and it is no
 *  member of the record: the record's format is as it was. Only for a record that is as signed. */
export const recordFingerprint = (report: unknown): string => fingerprintOfCanonical(CLIENT_REPORT_TAG + canonicalize(report as never));

/** What `minute` is told, from a check made here: the verdict, whether a check other than the count of unseen calls
 *  found a problem or left a part unverified, and the map the record's own rules hold when those rules check. */
export function minuteFound(file: unknown, check: ClientReportCheck, typed?: string): MinuteFound {
  if (check.verdict !== "unchanged") return { verdict: "changed", trouble: "none", map: null };
  // The calls the stop did not see are one problem of `verifyClientReport`, and the answer reads them itself.
  const other = check.problems.length - (check.unseen === "some-unseen" ? 1 : 0);
  let map: MinuteFound["map"] = null;
  const inc = check.rules_in_force?.included;
  if (inc?.matches) {
    try {
      const rules: unknown = JSON.parse(inc.text), content = isObject(rules) && isObject(rules.map) ? rules.map.content : null;
      if (isObject(content)) map = { content, fingerprint: mapFingerprint(content) };
    } catch {
      map = null;
    }
  }
  return { verdict: "unchanged", trouble: other > 0 ? "problem" : check.unverified.length || check.public_log === "test" ? "unverified" : "none", map, ...(typed !== undefined && typed !== check.fingerprint ? { other_key: true } : {}), ...(check.suite === PLAIN_KEY_ALG ? { one_way: true } : {}) };
}
/** The client's minute for a file, checked here: what `check-record.ts --line` prints, and the page shows first.
 *  `typed` is the key's fingerprint as the person checking was given it another way, when they gave it. */
export function minuteOf(file: unknown, check: ClientReportCheck, typed?: string): Minute {
  return minute(isObject(file) ? file.report : null, minuteFound(file, check, typed));
}
