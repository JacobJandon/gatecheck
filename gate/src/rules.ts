// The rules' fingerprint: which rules the hook loaded, as one value a client can compare.
//
// The hook decides with two members of its config: `policy` and `tools`. Their fingerprint is the SHA-256, in hex, of
// their canonical form: the JSON text of `{"policy": …, "tools": …}` with every object's keys sorted, no white space,
// and numbers and strings as JSON.stringify writes them, in UTF-8. So the same rules give the same fingerprint
// whatever the order of the keys or the spacing of the file, and any change to `policy` or `tools` gives another.
// The order of the rules in `tools` is part of it: the first rule whose condition holds decides.
// A config that also holds a rule for the whole repository (`repository`, src/repository.ts) has that member in the
// canonical form too: `{"policy": …, "repository": …, "tools": …}`. So a rule that says "no AI", its reason and
// contact, and a client's approval with its dates are all part of the fingerprint, and an approval put in or taken
// out shows as another fingerprint from that line on. A config without the member has the fingerprint it always had.
// A config that names a map of folders (`map`, src/map.ts and src/map-calls.ts) has the map in the canonical form
// too: `{"map": {"allowed": …, "content": …}, "policy": …, …}`. `content` is what the map FILE holds, as it was read
// for that call (`null` when it could not be read), so a folder opened or closed, an approval put in and a map that
// broke each show as another fingerprint. `allowed` is the config's own `map` member without the file's path: the
// commands and the tools the developer lets through by name. A config without the member has the fingerprint it
// always had.
//
// NOT in the fingerprint: every other member of the config. Not `state` (a path), `directory`, `roots`, `passport`
// (paths and an address), `reportKey`, `report` (an address and a token), `witness`, `registrarHeads`,
// `logArguments`, `freshness`, `testClockSeconds`, a comment such as `_about` beside them, and not `requirePassport`
// either, though that setting changes what is refused: a record does not show it.
//
// What the fingerprint is, and is not. It is a hash of the rules, not of any call: it holds no command, no path and
// no other text of a call's arguments, so the hook writes it with `logArguments: false` too. It cannot be read
// backwards. Someone who holds a rules file can tell whether it is the one a line names, and that is its purpose; so
// a fingerprint of a published rules file (examples/ban-ai-changes/hook-config.json) tells a reader that those were
// the rules. It shows which rules the hook loaded for each line it wrote. It does not show that the hook was started
// for every call (src/unseen.ts counts the calls with no line, for Claude Code only), and whoever sets the rules can
// change them between sessions, or in the middle of one: each change shows as another fingerprint.
//
// The canonical form follows RFC 8785 (keys in order of their UTF-16 code units, numbers and strings as ECMAScript
// writes them). It was not run against that RFC's own test vectors, and it is not the canonical form the record's
// signature uses (the passport SDK's, which refuses a fraction): a rules file may hold any JSON.
// Node's own modules only: the hook is a new process for every call and this is on its path.
import { createHash } from "node:crypto";

/** The longest canonical text of rules a record carries (`--include-rules`): 256 KiB. */
export const RULES_TEXT_MAX = 262_144;
/** Said wherever a fingerprint is shown: by the record, the command line and the page. */
export const RULES_LIMITS = [
  "A fingerprint shows which rules the developer's tool loaded for each line it wrote. It does not show that the tool was started for every call the agent made.",
  "Whoever sets the rules can change them between sessions, or in the middle of one. Each change shows as another fingerprint, with the calls decided under it.",
  "The fingerprint covers the rules and the policy the tool decides with. It does not cover the tool's other settings, such as whether the agent must carry a passport.",
];
/** Added to what a record does not prove when at least one of its lines names its rules. */
export const RULES_NOTICE = "That the rules a fingerprint names were in force for every call the agent made. A fingerprint shows which rules the developer's tool loaded for each line it wrote: it does not show that the tool was started for every call, and whoever sets the rules can change them at any time (each change shows as another fingerprint). The counts by fingerprint are taken from the lines of the developer's log.";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** JSON in one fixed spelling: keys sorted, no white space. Anything that is not JSON (a function, a number that is
 *  not finite, a member that is undefined) is an error: nothing is left out without a word. */
export function canonicalJson(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("a number that is not finite is not JSON");
    return JSON.stringify(v);
  }
  if (typeof v === "string") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (!isObject(v)) throw new Error("not JSON");
  return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(",")}}`;
}

/** The rules of a config, in their canonical form: `policy` and `tools`, with `repository` when the config has that
 *  member and `map` when it has that one, and nothing else of the config. `config` is a hook config or a rules file
 *  as read; whatever else it holds is not looked at. `mapContent` is what the map file the config names holds, as
 *  read (`null` when it could not be read): it must be given for a config with a `map`, and is not looked at for one
 *  without. The path of the map file is not part of the form: a path is not a rule. */
export function canonicalRules(config: object, mapContent?: unknown): string {
  const c: unknown = config;
  if (!isObject(c) || !isObject(c.policy) || !Array.isArray(c.tools)) throw new Error('rules are a "policy" (an object) and "tools" (a list)');
  if (!("map" in c)) return canonicalJson({ policy: c.policy, ...("repository" in c ? { repository: c.repository } : {}), tools: c.tools });
  if (mapContent === undefined) throw new Error('these rules name a map of folders ("map"), and their fingerprint covers what the map file holds: the map file was not given');
  const allowed = isObject(c.map) ? Object.fromEntries(Object.entries(c.map).filter(([key]) => key !== "file")) : {};
  return canonicalJson({ map: { allowed, content: mapContent }, policy: c.policy, ...("repository" in c ? { repository: c.repository } : {}), tools: c.tools });
}

/** The SHA-256 of a canonical text, in hex: the fingerprint of the rules that text spells. */
export const fingerprintOfCanonical = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** The fingerprint of a config's rules: 64 hex digits. `mapContent`: see `canonicalRules`. */
export const rulesFingerprint = (config: object, mapContent?: unknown): string => fingerprintOfCanonical(canonicalRules(config, mapContent));

/** Whether a value is a fingerprint as the hook writes one. Anything else in its place is not recorded: never guessed. */
export const isRulesFingerprint = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);

/** The first twelve digits, for a line of print. The whole value is what is compared. */
export const shortFingerprint = (f: string): string => `${f.slice(0, 12)}…`;

/** What a record says of the rules its lines were decided under. */
export interface ReportRules {
  /** Each fingerprint the lines name, in the order of its first line. `calls`: lines of the call log that name it
   *  (when there is a call log). `marked`: lines of the decision log that name it. `from` and `to`: the first and the
   *  last time of a line that names it. */
  seen: { fingerprint: string; calls: number; marked: number; from: string; to: string }[];
  /** The calls and the marked calls whose line names no rules: written before the hook named them, or by a replay.
   *  Never to be read as decided under any of the fingerprints above. */
  not_recorded: { calls: number; marked: number };
  /** The rules themselves, when the developer chose to put them in (`--include-rules`): the canonical text whose
   *  SHA-256 is `fingerprint`, which is one of `seen`. Rules can name paths and command patterns. */
  included?: { fingerprint: string; text: string };
}

/** Counts lines by the rules they name. One instance for a record. */
export function rulesTally() {
  const seen = new Map<string, { fingerprint: string; calls: number; marked: number; fromMs: number; toMs: number }>();
  const none = { calls: 0, marked: 0 };
  return {
    add(kind: "calls" | "marked", fingerprint: string | null, ms: number, n = 1): void {
      if (fingerprint === null) return void (none[kind] += n);
      const row = seen.get(fingerprint) ?? seen.set(fingerprint, { fingerprint, calls: 0, marked: 0, fromMs: ms, toMs: ms }).get(fingerprint)!;
      row[kind] += n;
      row.fromMs = Math.min(row.fromMs, ms);
      row.toMs = Math.max(row.toMs, ms);
    },
    result(): Pick<ReportRules, "seen" | "not_recorded"> {
      const rows = [...seen.values()].sort((a, b) => a.fromMs - b.fromMs || (a.fingerprint < b.fingerprint ? -1 : 1));
      return { seen: rows.map((r) => ({ fingerprint: r.fingerprint, calls: r.calls, marked: r.marked, from: new Date(r.fromMs).toISOString(), to: new Date(r.toMs).toISOString() })), not_recorded: { ...none } };
    },
  };
}

/** What a reader finds in a record's `rules` member.
 *  not-stated: the record has none (it was made before the hook named its rules). none-recorded: no line names its
 *  rules. recorded: at least one does. `problems`: the rules put into the record do not check (their text does not
 *  give the fingerprint beside it, or no line names that fingerprint). */
export interface RulesReading {
  state: "not-stated" | "none-recorded" | "recorded";
  seen: ReportRules["seen"];
  not_recorded: { calls: number; marked: number };
  /** null: no rules are in the record. Otherwise their fingerprint as worked out again here, and whether it is the
   *  one the record gives and one the lines name. */
  included: { fingerprint: string; text: string; matches: boolean } | null;
  problems: string[];
}

/** Reads a record's `rules` member as its receiver. The fingerprint of rules put into the record is worked out again
 *  from their text; what the record says of it is not taken on trust. */
export function readRules(v: unknown): RulesReading {
  const count = (n: unknown) => (Number.isSafeInteger(n) && (n as number) >= 0 ? (n as number) : 0);
  if (!isObject(v)) return { state: "not-stated", seen: [], not_recorded: { calls: 0, marked: 0 }, included: null, problems: [] };
  const seen = (Array.isArray(v.seen) ? v.seen : []).filter(isObject).filter((r) => isRulesFingerprint(r.fingerprint)).map((r) => ({ fingerprint: r.fingerprint as string, calls: count(r.calls), marked: count(r.marked), from: typeof r.from === "string" ? r.from : "", to: typeof r.to === "string" ? r.to : "" }));
  const none = isObject(v.not_recorded) ? v.not_recorded : {};
  const problems: string[] = [];
  let included: RulesReading["included"] = null;
  if (v.included !== undefined) {
    const inc = isObject(v.included) ? v.included : {};
    const text = typeof inc.text === "string" ? inc.text : "";
    const fingerprint = fingerprintOfCanonical(text);
    const asStated = inc.fingerprint === fingerprint, named = seen.some((r) => r.fingerprint === fingerprint);
    if (!asStated) problems.push("the rules in the record do not give the fingerprint the record states for them");
    else if (!named) problems.push("the rules in the record have a fingerprint that no line of the log names");
    included = { fingerprint, text, matches: asStated && named };
  }
  return { state: seen.length ? "recorded" : "none-recorded", seen, not_recorded: { calls: count(none.calls), marked: count(none.marked) }, included, problems };
}

/** A time in a record, for print: only when it is one, in the form the tool writes. */
const printed = (v: string) => (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : "time not given");
/** A record's rules in one sentence, for the command line. Fingerprints are printed whole: they are there to compare. */
export function rulesSentence(v: unknown): string {
  const r = readRules(v);
  if (r.state === "not-stated") return "rules in force: NOT RECORDED (this record was made before the hook named its rules)";
  const n = (c: number, word: string) => `${c} ${word}${c === 1 ? "" : "s"}`;
  const none = r.not_recorded;
  if (r.state === "none-recorded") return `rules in force: NOT RECORDED for any of the ${n(none.calls, "call")} (${none.marked} marked): no line names its rules (lines written before the hook named them, or a replay)`;
  return (
    `rules in force: ${n(r.seen.length, "fingerprint")}${r.seen.length > 1 ? " (the rules changed)" : ""}; ` +
    r.seen.map((s) => `${s.fingerprint} for ${n(s.calls, "call")} (${s.marked} marked), from ${printed(s.from)} to ${printed(s.to)}`).join("; ") +
    (none.calls || none.marked ? `; NOT RECORDED for ${n(none.calls, "call")} (${none.marked} marked)` : "") +
    (r.included ? (r.included.matches ? `; the rules themselves are in the record, and their text gives the fingerprint ${r.included.fingerprint} when worked out again here` : "; the rules in the record DO NOT MATCH: their text does not give a fingerprint the record names") : "; the rules themselves are not in the record")
  );
}
