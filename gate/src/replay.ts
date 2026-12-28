// The replay: what this Gate would have decided on calls an agent has ALREADY made, read from a log, out of band.
// Nothing is forwarded, refused or sent anywhere, and nothing sits in the path of a live call. It is the way to try
// a policy before switching it on.
//
// It decides each tool call you mark as moving money or destroying something three ways: allow, send to a person, or
// refuse. It also lists who called what, for every tool call in the log.
//   - A passport that was presented and does NOT verify (revoked, stale, forged) is REFUSED. A switched-off agent is
//     never sent to a person to be waved through.
//   - No passport at all is sent to a person: nobody can say who answers for the agent.
//   - The firm's own limits, lists, rate limit and kill switch apply on top; the worst result wins.
// Pure: no database, no clock (the caller passes the time of each call), no network.
//
// Ported on 4 December 2026 from the owner's earlier gate (its shadow replay and decision engine), with three
// changes: a failed passport is refused (it was sent to a person), passports are checked by this Gate's own verifier
// at the current standard version, and no consumer-app limit is hard-coded (tier ceilings and a required capability
// are the firm's choice).
//
// What a replay cannot check, said in every report: that the caller held the passport's key. A log does not carry
// that proof. The live Gate checks it on every request.
import type { Verifier, checkRequest } from "@ainra/middleware";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { notReadOnly } from "./read-only.ts";
import { outsideScope, outsideScopeUrl, outsideWindow, readScope, readWindow, type Scope, type Window } from "./scope.ts";
import { shellCommands, type ShellOptions } from "./shell.ts";

/** A passport's tier. The same five the seller Gate names (index.ts); written here too so that the replay and the
 *  hook import nothing of the seller Gate. */
type Tier = "L0" | "L1" | "L2" | "L3" | "L4";

/** "destructive": a call that deletes, drops, cancels or overwrites something. It has no amount. */
export type ActionKind = "trade" | "payment" | "destructive";
export type Outcome = "allow" | "review" | "refuse";
type CheckStatus = "pass" | "review" | "refuse";

export interface MoneyAction {
  kind: ActionKind;
  /** Integer cents. 0 for a destructive action. */
  amountCents: number;
  /** A destructive action: what it would delete or change, as the call names it. */
  target?: string;
  /** The rule's own name for what the call does ("pushes to a remote"), when the rule has one. */
  label?: string;
  /** Why the rule marked this call, for a rule that gives a reason of its own (`notReadOnly`, `outsideScope`): one
   *  of a fixed set of sentences (src/read-only.ts, NOT_READ_ONLY; src/scope.ts, OUTSIDE_SCOPE). It holds no word of
   *  the call's arguments. */
  because?: string;
  /** The rule's own outcome for this call, when it sets one. It takes the place of the policy's `destructive`. */
  ruleDecision?: Outcome;
  side?: "buy" | "sell";
  instrument?: string;
  merchant?: string;
  category?: string;
}

/** Who the agent is, as far as the Gate verified it. What a caller says about itself never counts. */
export interface ReplayIdentity {
  /** A passport was in the call (whether or not it verified). */
  presented: boolean;
  verified: boolean;
  sub: string | null;
  tier: Tier | null;
  authClass: string | null;
  capabilities: string[];
  /** Why it is not verified: the standard's reason (`revoked`, `stale_status`, …), `none`, `unreadable`, or `no_directory`. */
  reason: string | null;
}

export interface MoneyPolicy {
  /** "auto": identified agents may act on their own within limits. "propose": a person approves every action. */
  mode: "auto" | "propose";
  perActionLimitCents: number;
  dailyLimitCents: number;
  /** Actions per hour before the rest go to a person. */
  maxActionsPerHour?: number;
  /** Trades: only these instruments (empty or missing: any). */
  allowedInstruments?: string[];
  /** Payments: never these merchant categories. */
  blockedCategories?: string[];
  /** What a destructive call gets when nothing else is against it. Default "review": a person confirms it. */
  destructive?: "allow" | "review" | "refuse";
  /** Stops every agent at once. */
  killSwitch?: boolean;
  /** Lowest passport tier that may act on its own. Default L1. */
  minTier?: Tier;
  /** The most an agent of each tier may do on its own in one action. A tier not listed has no ceiling of its own. */
  tierCeilingsCents?: Partial<Record<Tier, number>>;
  /** A capability the passport must list for each kind of action. Not required unless set. */
  capability?: Partial<Record<ActionKind, string>>;
}

export interface Check {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

export interface MoneyDecision {
  decision: Outcome;
  /** What the firm's limits alone would have decided, leaving out who the agent is. Useful on a log with no passports. */
  limitsAlone: Outcome;
  /** The checks behind `limitsAlone` that did not pass. */
  limitsHeldBy: Check[];
  summary: string;
  checks: Check[];
  /** Plain SHA-256 fingerprints: they show accidental change. They are not signatures. */
  fingerprint: { decidedAt: string; request: string; decision: string };
}

type Field = { field: string };

/** A target as a sentence can carry it: one line, at most 100 characters. The decision's `action.target` keeps all of it. */
export const shortTarget = (t: string): string => {
  const one = t.replace(/\s+/g, " ").trim();
  return one.length > 100 ? `${one.slice(0, 99)}…` : one;
};

export interface ToolRule {
  /** The tool's name on the MCP server. */
  tool: string;
  kind: ActionKind;
  /** Where the amount is in the call's arguments, and in what unit. Not used for a destructive tool. */
  amount?: Field & { unit: "cents" | "dollars" };
  /** A destructive tool: where the call names what it deletes or changes. */
  target?: Field;
  side?: Field | { fixed: "buy" | "sell" };
  instrument?: Field;
  merchant?: Field;
  category?: Field;
  /** Mark only the calls whose argument at `field` matches the regular expression `matches` (JavaScript syntax; a
   *  value that is not text never matches). One tool may have several rules: the first whose condition holds decides,
   *  and a rule with no condition holds for every call. Use it for a tool that does many things, such as a shell.
   *  `ignoreQuoted: true` matches against the text with quoted strings and here-document bodies taken out, so the
   *  words inside a search pattern or a pasted file do not count. It also means a command hidden inside quotes
   *  (`sh -c "..."`) is not seen by that rule: use it where a false hold costs more than a miss.
 *  `shell: true` reads the text as a shell would (`shell.ts`): it is split into the commands it starts, also those
 *  inside `$( ... )`, `bash -c "..."`, `sudo`, `xargs` and `find -exec`, and the expression is tried on each command
 *  by itself, as its words joined by single spaces. Write it anchored: `^rm(\\s|$)` holds for `sudo rm x` and for
 *  `bash -c "rm x"`, and not for `grep "rm x" notes`. Prefer it to `ignoreQuoted` for any shell tool.
 *  `notReadOnly: true` takes the place of `matches`: the rule marks every call EXCEPT one whose text at `field` is
 *  a shell command line in which every command is on the read-only list and is used in a way that only reads
 *  (src/read-only.ts: the list, the reason for each entry, and what it does not see). A value that is not text is
 *  marked. It is for a client who bans changes: `ls` and `git log` pass, and anything the list does not know is
 *  marked. Give it no `matches`, `shell` or `ignoreQuoted`.
 *  `outsideScope: [...]` also takes the place of `matches`: the list is the hosts in scope (host names, `*.name`
 *  wildcards, addresses, CIDR ranges; each may end with a colon and ports, `app.client.test:443,8443`, and is then
 *  in scope on those ports only), and the rule marks every call whose text at `field` is a shell command line
 *  that names a host outside the list, or holds a host that cannot be read from the text, or reaches a host limited
 *  to ports on another port or on one that cannot be read (src/scope.ts: how a command is read, the list of
 *  programs, the fixed reasons, and what it does not see). A command that names no host
 *  is not marked. A value that is not text is marked. It is for a tester with a scope. Give it no `matches`,
 *  `shell`, `ignoreQuoted` or `notReadOnly`.
 *  `url: true` beside `outsideScope` reads the value at `field` as a URL and not as a shell command (WebFetch's
 *  `url`, an MCP tool's): the rule marks every call whose URL has a host outside the list, and every call whose
 *  value there is not a URL with a host that can be read (not text, empty, no host). A list of URLs is read one by
 *  one. `url` goes with `outsideScope` and with nothing else.
 *  `from` and `until` beside `outsideScope` are the window of time the scope is for, each a date and a time in UTC
 *  (`"until": "2026-12-20T18:00Z"`; either may stand alone). Before `from`, and at `until` and after it, the rule
 *  marks EVERY call of its tool, a command that names no host too, with a reason of its own. The time is the one
 *  the caller gives: the machine's clock in the hook, the time on the log line in a replay. A machine whose clock
 *  is wrong or set back defeats it. They go with `outsideScope` and with nothing else. */
  when?: Field & { matches?: string; ignoreQuoted?: boolean; shell?: boolean; notReadOnly?: boolean; outsideScope?: string[]; url?: boolean; from?: string; until?: string };
  /** A destructive rule may set its own outcome: "allow" (counted and logged, not held), "review" or "refuse". It
   *  takes the place of the policy's `destructive` for the calls this rule marks. */
  decision?: Outcome;
  /** A short name for this rule in the report, e.g. "deletes files". Shown beside the tool's name. */
  label?: string;
}

/** A shell text with the bodies of here-documents and the insides of quoted strings taken out. Not a shell parser:
 *  it knows `<<WORD` … `WORD`, "double" and 'single' quotes, and nothing else. */
export function unquoted(text: string): string {
  const kept: string[] = [];
  let until: string | null = null;
  for (const line of text.split("\n")) {
    if (until !== null) {
      if (line.trim() === until) until = null;
      continue;
    }
    kept.push(line);
    const m = /<<-?\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/.exec(line);
    if (m) until = m[1];
  }
  return kept.join("\n").replace(/"(?:[^"\\]|\\[\s\S])*"/g, '""').replace(/'[^']*'/g, "''");
}

/** The scope list of an `outsideScope` rule, read once for each rule. */
const scopes = new WeakMap<ToolRule, Scope>();
const scopeOf = (rule: ToolRule): Scope => {
  let scope = scopes.get(rule);
  if (!scope) scopes.set(rule, (scope = readScope(rule.when!.outsideScope)));
  return scope;
};
/** The window of time of an `outsideScope` rule (`from`, `until`), read once for each rule. null when it has none. */
const windows = new WeakMap<ToolRule, Window | null>();
const windowOf = (rule: ToolRule): Window | null => {
  let w = windows.get(rule);
  if (w === undefined) windows.set(rule, (w = readWindow(rule.when!.from, rule.when!.until)));
  return w;
};
/** The members a `when` with a scope list may have. Any other is an error, so that a mistyped `until` is never a
 *  rule with no end. A member that begins with `_` is a note and is not read. */
const SCOPE_WHEN = ["field", "outsideScope", "url", "from", "until"];
/** Why an `outsideScope` rule marks a call, or null. Outside its window of time (`at`, or this machine's clock when
 *  no time is given) it marks every call. Inside it, or with no window: its field read as a URL (`url: true`) or as
 *  a shell command. */
const outside = (rule: ToolRule, args: unknown, shell?: ShellOptions, at?: Date): string | null => {
  const w = windowOf(rule), late = w ? outsideWindow(w, at ?? new Date()) : null;
  if (late) return late;
  return rule.when!.url ? outsideScopeUrl(dig(args, rule.when!.field), scopeOf(rule)) : outsideScope(dig(args, rule.when!.field), scopeOf(rule), shell);
};

const NO_WINDOW = (tool: string) => `The rule for "${tool}" has "when.from" or "when.until" without "outsideScope". They are the window of time of a scope list and go with nothing else.`;

/** Looks up the rule for one call: the first rule for that tool whose condition holds. A condition that is not a
 *  valid regular expression is an error in the config, raised here before any line is read. `at` is the time of the
 *  call, for a rule with a window of time (`from`, `until`); without it such a rule reads this machine's clock. */
export function ruleFinder(tools: ToolRule[]): { find(tool: string, args: unknown, shell?: ShellOptions, at?: Date): ToolRule | undefined; names: Set<string> } {
  const byTool = new Map<string, { rule: ToolRule; re: RegExp | null }[]>();
  for (const rule of tools) {
    let re: RegExp | null = null;
    if (rule.decision !== undefined && !["allow", "review", "refuse"].includes(rule.decision)) throw new Error(`The rule for "${rule.tool}" has a "decision" that is not allow, review or refuse.`);
    if (rule.when && rule.when.notReadOnly !== undefined) {
      // A rule that lets through only what reads. A mistyped one must not quietly mark nothing, or everything.
      if (rule.when.notReadOnly !== true) throw new Error(`The rule for "${rule.tool}" has a "when.notReadOnly" that is not true. Write true, or leave it out.`);
      if (typeof rule.when.field !== "string") throw new Error(`The rule for "${rule.tool}" has a "when" without "field".`);
      if (rule.when.matches !== undefined || rule.when.shell !== undefined || rule.when.ignoreQuoted !== undefined) throw new Error(`The rule for "${rule.tool}" has "when.notReadOnly" beside "matches", "shell" or "ignoreQuoted". It takes none of them: the read-only list is its condition.`);
      if (rule.kind !== "destructive") throw new Error(`The rule for "${rule.tool}" has "when.notReadOnly" and is not of kind "destructive".`);
      if (rule.when.outsideScope !== undefined) throw new Error(`The rule for "${rule.tool}" has "when.notReadOnly" beside "outsideScope". Write two rules.`);
      if (rule.when.url !== undefined) throw new Error(`The rule for "${rule.tool}" has "when.url" without "outsideScope". It goes with a scope list and with nothing else.`);
      if (rule.when.from !== undefined || rule.when.until !== undefined) throw new Error(NO_WINDOW(rule.tool));
    } else if (rule.when && rule.when.outsideScope !== undefined) {
      // A rule that knows the hosts in scope. A mistyped list must not quietly put nothing, or everything, in scope.
      if (typeof rule.when.field !== "string") throw new Error(`The rule for "${rule.tool}" has a "when" without "field".`);
      if (rule.when.matches !== undefined || rule.when.shell !== undefined || rule.when.ignoreQuoted !== undefined) throw new Error(`The rule for "${rule.tool}" has "when.outsideScope" beside "matches", "shell" or "ignoreQuoted". It takes none of them: the scope list is its condition.`);
      if (rule.kind !== "destructive") throw new Error(`The rule for "${rule.tool}" has "when.outsideScope" and is not of kind "destructive".`);
      // Whether the field is a URL or a shell command decides how it is read: a mistyped one must not quietly read a URL as a command.
      if (rule.when.url !== undefined && rule.when.url !== true) throw new Error(`The rule for "${rule.tool}" has a "when.url" that is not true. Write true, or leave it out.`);
      try {
        scopeOf(rule);
      } catch (e) {
        throw new Error(`The rule for "${rule.tool}" has a "when.outsideScope" that cannot be read: ${(e as Error).message}.`);
      }
      // The window of time. A mistyped date, or a mistyped name for one, must not quietly be a rule with no end.
      const stray = Object.keys(rule.when).find((k) => !SCOPE_WHEN.includes(k) && !k.startsWith("_"));
      if (stray !== undefined) throw new Error(`The rule for "${rule.tool}" has a "when" with a member this rule does not read beside "outsideScope": ${JSON.stringify(stray.slice(0, 40))}. It reads "field", "outsideScope", "url", "from" and "until".`);
      try {
        windowOf(rule);
      } catch (e) {
        throw new Error(`The rule for "${rule.tool}" has a window of time that cannot be read: ${(e as Error).message}.`);
      }
    } else if (rule.when) {
      if (rule.when.url !== undefined) throw new Error(`The rule for "${rule.tool}" has "when.url" without "outsideScope". It goes with a scope list and with nothing else.`);
      if (rule.when.from !== undefined || rule.when.until !== undefined) throw new Error(NO_WINDOW(rule.tool));
      if (typeof rule.when.field !== "string" || typeof rule.when.matches !== "string") throw new Error(`The rule for "${rule.tool}" has a "when" without "field" and "matches".`);
      try {
        re = new RegExp(rule.when.matches); // The pattern is the developer's own, from their rules file. nosemgrep: pattern-from-text
      } catch (e) {
        throw new Error(`The rule for "${rule.tool}" has a "when.matches" that is not a regular expression: ${(e as Error).message}`);
      }
    }
    const list = byTool.get(rule.tool) ?? [];
    list.push({ rule, re });
    byTool.set(rule.tool, list);
  }
  return {
    names: new Set(byTool.keys()),
    find(tool, args, shell, at) {
      for (const { rule, re } of byTool.get(tool) ?? []) {
        if (rule.when?.notReadOnly) {
          // Marked unless the text is known to only read. No text at that field: not known, so marked.
          if (notReadOnly(dig(args, rule.when.field)) !== null) return rule;
          continue;
        }
        if (rule.when?.outsideScope) {
          // Marked when a host it names is outside the list, or cannot be read. No text at that field: marked.
          // With `url: true` the field is read as a URL, and a value with no host is marked too. Outside the rule's
          // window of time every call is marked.
          if (outside(rule, args, shell, at) !== null) return rule;
          continue;
        }
        if (!re) return rule;
        const v = dig(args, rule.when!.field);
        if (typeof v !== "string") continue;
        if (rule.when!.shell ? shellCommands(v, shell).some((c) => re.test(c)) : re.test(rule.when!.ignoreQuoted ? unquoted(v) : v)) return rule;
      }
      return undefined;
    },
  };
}

export interface ReplayConfig {
  policy: MoneyPolicy;
  tools: ToolRule[];
  /** Where each log line names the caller as YOUR system knows it (an API key id, a login), as a dotted path into the
   *  line, e.g. "caller" or "headers.x-key-id". Used only to group the report and to count limits per caller when
   *  there is no verified passport. It never makes a caller identified. Default "caller". */
  callerField?: string;
}

export interface UsageStore {
  get(id: string, at: Date): { usedTodayCents: number; actionsLastHour: number };
  add(id: string, at: Date, cents: number): void;
}

const TIERS: Tier[] = ["L0", "L1", "L2", "L3", "L4"];
const RANK: Record<CheckStatus, number> = { pass: 0, review: 1, refuse: 2 };
const IDENTITY_CHECKS = new Set(["identity", "tier", "capability"]);
/** The most one action may be, whatever the policy says: USD 10 million. */
export const MAX_ACTION_CENTS = 10_000_000_00;

const usd = (cents: number) => {
  const d = Math.abs(cents) / 100;
  const s = d.toLocaleString("en-US", { minimumFractionDigits: d >= 1000 || Number.isInteger(d) ? 0 : 2, maximumFractionDigits: d >= 1000 ? 0 : 2 });
  return `${cents < 0 ? "-" : ""}$${s}`;
};
const day = (d: Date) => d.toISOString().slice(0, 10);
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Reads a dotted path. A step can be a key of an object, an index of a list ("items.0.price"), or a key followed by
 *  "[]" to take that key from every item of a list ("payment_methods[].amount", which gives a list). */
export function dig(o: unknown, path: string): unknown {
  let x: unknown = o;
  for (const step of path.split(".")) {
    const each = step.endsWith("[]"), key = each ? step.slice(0, -2) : step;
    const take = (v: unknown): unknown => (Array.isArray(v) ? (/^\d+$/.test(key) ? v[Number(key)] : v.map(take)) : isObject(v) ? v[key] : undefined);
    x = key === "" ? x : take(x);
    if (each) x = Array.isArray(x) ? x.flat() : undefined;
    if (x === undefined || (Array.isArray(x) && x.length > 0 && x.every((v) => v === undefined))) return undefined;
  }
  return x;
}

/** JSON with object keys sorted, so the same request always has the same fingerprint. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (isObject(value))
    return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  return JSON.stringify(value ?? null);
}

/** Usage kept in memory, for one run. */
export function memoryUsage(): UsageStore {
  const m = new Map<string, { at: number; cents: number }[]>();
  return {
    get: (id, at) => {
      const list = (m.get(id) ?? []).filter((e) => at.getTime() - e.at < 25 * 3_600_000);
      m.set(id, list);
      return {
        usedTodayCents: list.filter((e) => day(new Date(e.at)) === day(at)).reduce((n, e) => n + e.cents, 0),
        actionsLastHour: list.filter((e) => at.getTime() - e.at < 3_600_000).length,
      };
    },
    add: (id, at, cents) => void m.set(id, [...(m.get(id) ?? []), { at: at.getTime(), cents }]),
  };
}

const NOBODY: ReplayIdentity = { presented: false, verified: false, sub: null, tier: null, authClass: null, capabilities: [], reason: "none" };

/** AINRA's own check of a passport, loaded when the first passport meets a directory and not before. It is the one
 *  part here that comes from an installed package. So a hook with no passport in its config runs on Node and the
 *  files of this folder alone: nothing to install, nobody else's code in front of the agent, and a quicker start.
 *  A `Verifier` is made by the same package, so where there is one, the check is there too. */
let passportCheck: typeof checkRequest | null = null;
const checkPassport: typeof checkRequest = (verifier, bundle, options) => (passportCheck ??= (createRequire(import.meta.url)("@ainra/middleware") as { checkRequest: typeof checkRequest }).checkRequest)(verifier, bundle, options);

/** Turns what a call carried into the identity the Gate decides on. `passport` is a bundle object, or the base64url
 *  text of one (the `x-ainra-passport` header). `verifier` is this Gate's; without one nothing can be verified. */
export function identityFromPassport(verifier: Verifier | null, passport: unknown, now: number): ReplayIdentity {
  if (passport === undefined || passport === null || passport === "") return NOBODY;
  const failed = (reason: string, sub: string | null = null): ReplayIdentity => ({ ...NOBODY, presented: true, sub, reason });
  let bundle: unknown = passport;
  if (typeof passport === "string") {
    try {
      bundle = JSON.parse(passport.trim().startsWith("{") ? passport : Buffer.from(passport, "base64url").toString("utf8"));
    } catch {
      return failed("unreadable");
    }
  }
  if (!isObject(bundle)) return failed("unreadable");
  let claims: Record<string, unknown> = {};
  try {
    const c = JSON.parse(Buffer.from(String(bundle.claims ?? ""), "base64url").toString("utf8"));
    if (isObject(c)) claims = c;
  } catch {
    /* an unreadable passport fails below, with the verifier's own reason when there is a verifier */
  }
  const sub = typeof claims.sub === "string" ? claims.sub : null;
  if (!verifier) return failed("no_directory", sub);
  const checked = checkPassport(verifier, bundle, { now: () => now });
  if (!checked.allow) return failed(checked.reason ?? "invalid", sub);
  if (!sub) return failed("unreadable");
  const authority = isObject(claims.authority) ? claims.authority : {};
  return {
    presented: true,
    verified: true,
    sub,
    tier: TIERS.includes(claims.tier as Tier) ? (claims.tier as Tier) : null,
    authClass: typeof authority.class === "string" ? authority.class : null,
    capabilities: Array.isArray(claims.capabilities) ? claims.capabilities.filter((c): c is string => typeof c === "string") : [],
    reason: null,
  };
}

const isAmount = (v: unknown): boolean => typeof v === "number" && Number.isFinite(v);
const isNames = (v: unknown): boolean => Array.isArray(v) && v.every((x) => typeof x === "string");
const isMap = (v: unknown, good: (k: string, x: unknown) => boolean): boolean => typeof v === "object" && v !== null && !Array.isArray(v) && Object.entries(v).every(([k, x]) => good(k, x));
const oneOf = (...names: string[]) => [(v: unknown) => names.includes(v as string), `one of ${names.join(", ")}`] as const;
/** Every rule of a `MoneyPolicy`: is this value one of its kind, and what is. Any `mode` but "auto" sends every call to a
 *  person, so no word there can open anything. */
const POLICY_VALUES: Record<keyof MoneyPolicy, readonly [(v: unknown) => boolean, string]> = {
  mode: [() => true, "auto or propose"],
  perActionLimitCents: [isAmount, "a number of cents"],
  dailyLimitCents: [isAmount, "a number of cents"],
  maxActionsPerHour: [isAmount, "a number"],
  allowedInstruments: [isNames, "a list of names"],
  blockedCategories: [isNames, "a list of names"],
  destructive: oneOf("allow", "review", "refuse"),
  killSwitch: [(v) => typeof v === "boolean", "true or false"],
  minTier: oneOf("L0", "L1", "L2", "L3", "L4"),
  tierCeilingsCents: [(v) => isMap(v, (k, x) => /^L[0-4]$/.test(k) && isAmount(x)), "a number of cents for each tier it names (L0 to L4)"],
  capability: [(v) => isMap(v, (_, x) => typeof x === "string" && x !== ""), "a name for each kind of action"],
};

/** What is wrong with a policy, in one sentence, or null. A rule of the wrong kind is one its writer believes in and nobody
 *  keeps: a limit written "$1" held nothing back, and `destructive: "deny"` asked a person where it was meant to refuse. So a
 *  policy with a fault decides nothing, and the hook then refuses the call. A name that starts with "_" is a note. */
export function policyFault(policy: unknown): string | null {
  if (typeof policy !== "object" || policy === null || Array.isArray(policy)) return "The policy is not an object.";
  const p = policy as Record<string, unknown>;
  for (const [k, v] of Object.entries(p)) {
    if (k.startsWith("_") || v === undefined) continue;
    if (!Object.hasOwn(POLICY_VALUES, k)) return `The policy names "${k}", which is not a rule here; the rules are ${Object.keys(POLICY_VALUES).join(", ")}.`;
    const [good, is] = POLICY_VALUES[k as keyof MoneyPolicy];
    if (!good(v)) return `The policy's "${k}" must be ${is}.`;
  }
  return null;
}

/** One decision. `usage` is what this agent has already done; `limitsUsage` the same, counted as if identity were no question. */
export function decide(
  req: { action: MoneyAction; agent: { id: string; identity: ReplayIdentity }; policy: MoneyPolicy; usage?: ReturnType<UsageStore["get"]>; limitsUsage?: ReturnType<UsageStore["get"]> },
  opts: { now: Date },
): MoneyDecision {
  const { action, agent, policy } = req;
  const fault = policyFault(policy);
  if (fault) throw new Error(fault);
  // A call that moves money needs both limits: a comparison with a limit that is not there holds nothing back.
  if (action.kind !== "destructive") for (const k of ["perActionLimitCents", "dailyLimitCents"] as const) if (policy[k] === undefined) throw new Error(`The policy has no "${k}", and this call moves money.`);
  const { identity } = agent;
  const amount = action.amountCents;
  const build = (usage: ReturnType<UsageStore["get"]>) => {
    const checks: Check[] = [];
    const add = (id: string, label: string, status: CheckStatus, detail: string) => void checks.push({ id, label, status, detail });

    // 1. Hard stops.
    add("kill_switch", "Kill switch", policy.killSwitch ? "refuse" : "pass", policy.killSwitch ? "The kill switch is on: every agent is stopped." : "Off.");
    const destructive = action.kind === "destructive";
    const validAmount = destructive || (Number.isInteger(amount) && amount > 0 && amount <= MAX_ACTION_CENTS);
    if (!destructive) add("amount", "Amount", validAmount ? "pass" : "refuse", validAmount ? `${usd(amount)}.` : `The amount must be a whole number of cents between 1 and ${MAX_ACTION_CENTS}.`);
    if (destructive) {
      const rule = action.ruleDecision ?? policy.destructive ?? "review";
      const what = action.target ? `"${shortTarget(action.target)}"` : "its target";
      const does = action.label ? `This call ${action.label} (${what})${action.because ? `, because ${action.because}` : ""}` : null;
      add("destructive", action.label ? "Marked action" : "Destructive action", rule === "allow" ? "pass" : rule,
        rule === "allow" ? (does ? `${does}; your policy lets agents do this on their own.` : `Your policy lets agents do this on their own (${what}).`)
        : rule === "refuse" ? (does ? `${does}; your policy refuses it.` : `Your policy refuses destructive actions by agents (${what}).`)
        : does ? `${does}; your policy asks a person to confirm.` : `It would delete or change ${what}; your policy asks a person to confirm.`);
    } else if (action.kind === "trade") {
      const allowed = (policy.allowedInstruments ?? []).map((i) => i.toUpperCase());
      const instrument = (action.instrument ?? "").toUpperCase();
      const ok = allowed.length === 0 || (instrument !== "" && allowed.includes(instrument));
      add("instrument", "Instrument", ok ? "pass" : "refuse", ok ? (allowed.length ? `${instrument} is on the allowed list.` : "Any instrument is allowed.") : `${instrument || "No instrument given"}: not on the allowed list (${allowed.join(", ")}).`);
    } else {
      const blocked = (policy.blockedCategories ?? []).map((c) => c.toLowerCase());
      const category = (action.category ?? "").toLowerCase();
      const ok = !category || !blocked.includes(category);
      add("category", "Merchant category", ok ? "pass" : "refuse", ok ? (category ? `${category} is not blocked.` : "No category given; none is blocked by it.") : `${category} is a blocked category.`);
    }

    // 2. Who answers for the agent.
    if (identity.verified) {
      add("identity", "Agent identity", "pass", `Passport verified: ${identity.sub}, tier ${identity.tier ?? "none"}, class ${identity.authClass ?? "none"}.`);
      const min = policy.minTier ?? "L1";
      const below = identity.tier === null || TIERS.indexOf(identity.tier) < TIERS.indexOf(min);
      const ceiling = identity.tier ? policy.tierCeilingsCents?.[identity.tier] : undefined;
      add(
        "tier",
        "Passport tier",
        below || (ceiling !== undefined && amount > ceiling) ? "review" : "pass",
        below
          ? `Tier ${identity.tier ?? "(none)"} may not act on its own here; ${min} and up may.`
          : ceiling !== undefined && amount > ceiling
            ? `Above ${usd(ceiling)}, the most a tier ${identity.tier} agent may do on its own.`
            : ceiling !== undefined
              ? `Within ${usd(ceiling)}, the ceiling for tier ${identity.tier}.`
              : `Tier ${identity.tier} may act on its own.`,
      );
      const need = policy.capability?.[action.kind];
      if (need) {
        const has = identity.capabilities.includes(need);
        add("capability", "Declared capability", has ? "pass" : "review", has ? `Its passport declares ${need}.` : `Its passport does not declare ${need}.`);
      }
    } else if (!identity.presented) {
      add("identity", "Agent identity", "review", "It presented no passport, so nobody is known to answer for it and a person decides.");
    } else if (identity.reason === "no_directory") {
      add("identity", "Agent identity", "review", "It presented a passport, but this run was given no directory to check passports against, so a person decides.");
    } else {
      // The fix: a passport that was presented and fails is refused. A switched-off agent does not reach a person.
      add("identity", "Agent identity", "refuse", identity.reason === "revoked" ? `Its passport${identity.sub ? ` (${identity.sub})` : ""} was switched off (revoked). Refused.` : `Its passport did not verify (${identity.reason}). Refused.`);
    }

    // 3. The firm's own limits.
    add("mode", "Autonomy", policy.mode === "auto" ? "pass" : "review", policy.mode === "auto" ? "Identified agents may act on their own within limits." : "Propose-only: a person approves every action.");
    if (!destructive) {
      const perAction = Math.max(0, policy.perActionLimitCents);
      add("per_action_limit", "Per-action limit", amount > perAction ? "review" : "pass", amount > perAction ? `Above the ${usd(perAction)} per-action limit.` : `Within ${usd(perAction)}.`);
      const daily = Math.max(0, policy.dailyLimitCents);
      const used = Math.max(0, usage.usedTodayCents);
      add("daily_limit", "Daily limit", used + amount > daily ? "review" : "pass", used + amount > daily ? `Would take it past ${usd(daily)} today (${usd(used)} used).` : `${usd(used + amount)} of ${usd(daily)} today.`);
    }
    if (policy.maxActionsPerHour !== undefined) {
      const over = usage.actionsLastHour >= policy.maxActionsPerHour;
      add("rate", "Rate", over ? "review" : "pass", over ? `${usage.actionsLastHour} actions in the last hour; the limit is ${policy.maxActionsPerHour}.` : `${usage.actionsLastHour} of ${policy.maxActionsPerHour} actions this hour.`);
    }
    return checks;
  };
  const worst = (cs: Check[]): Outcome => {
    const w = cs.reduce<CheckStatus>((a, c) => (RANK[c.status] > RANK[a] ? c.status : a), "pass");
    return w === "pass" ? "allow" : w;
  };
  const none = { usedTodayCents: 0, actionsLastHour: 0 };
  const checks = build(req.usage ?? none);
  const decision = worst(checks);
  const limitsChecks = build(req.limitsUsage ?? req.usage ?? none).filter((c) => !IDENTITY_CHECKS.has(c.id));
  const limitsAlone = worst(limitsChecks);
  const limitsHeldBy = limitsChecks.filter((c) => c.status !== "pass");
  const first = checks.find((c) => (decision === "allow" ? false : c.status === decision));
  const verb = action.kind === "trade" ? `${action.side ?? "trade"} ${action.instrument ?? ""}`.trim() : action.kind === "destructive" ? `delete or change ${action.target ? `"${shortTarget(action.target)}"` : "its target"}` : `pay ${action.merchant ?? "a merchant"}`;
  const summary = decision === "allow" ? `Allowed: ${agent.id} may ${verb}${action.kind === "destructive" ? "" : ` for ${usd(amount)}`} on its own.` : decision === "review" ? `To a person: ${first?.detail}` : `Refused: ${first?.detail}`;
  const decidedAt = opts.now.toISOString();
  const request = sha256(canonical({ action, agent, policy, usage: req.usage }));
  return { decision, limitsAlone, limitsHeldBy, summary, checks, fingerprint: { decidedAt, request, decision: sha256(canonical({ request, decision, checks, decidedAt })) } };
}

/** Recomputes a decision's fingerprint: true when the request, the decision and the checks are exactly as recorded. */
export function checkFingerprint(req: Parameters<typeof decide>[0], d: MoneyDecision): boolean {
  const request = sha256(canonical({ action: req.action, agent: req.agent, policy: req.policy, usage: req.usage }));
  return request === d.fingerprint.request && sha256(canonical({ request, decision: d.decision, checks: d.checks, decidedAt: d.fingerprint.decidedAt })) === d.fingerprint.decision;
}

/** What a `notReadOnly` rule is called in a reason when the config gives it no `label`. */
export const NOT_READ_ONLY_LABEL = "runs a shell command that is not known to only read";
/** What an `outsideScope` rule is called in a reason when the config gives it no `label`. */
export const OUTSIDE_SCOPE_LABEL = "runs a shell command that is not known to stay inside the scope";
/** The same for one that reads a URL (`url: true`). */
export const OUTSIDE_SCOPE_URL_LABEL = "is given a URL that is not known to stay inside the scope";

/** The action a tool call asks for, or what is missing. `shell` and `at` are what the rule was found with
 *  (`ruleFinder`), so the reason is read from the same text at the same time. */
export function actionFromCall(rule: ToolRule, args: Record<string, unknown>, shell?: ShellOptions, at?: Date): { action: MoneyAction } | { error: string } {
  const read = (f?: Field) => (f ? dig(args, f.field) : undefined);
  if (rule.kind === "destructive") {
    const t = read(rule.target);
    // A rule that lets through only what reads says why it marked the call, and has a name of its own when the
    // config gives it none.
    const because = rule.when?.notReadOnly ? notReadOnly(dig(args, rule.when.field)) : rule.when?.outsideScope ? outside(rule, args, shell, at) : null;
    const label = rule.label ?? (rule.when?.notReadOnly ? NOT_READ_ONLY_LABEL : rule.when?.outsideScope ? (rule.when.url ? OUTSIDE_SCOPE_URL_LABEL : OUTSIDE_SCOPE_LABEL) : undefined);
    return { action: { kind: "destructive", amountCents: 0, ...(typeof t === "string" || typeof t === "number" ? { target: String(t) } : {}), ...(label ? { label } : {}), ...(because ? { because } : {}), ...(rule.decision ? { ruleDecision: rule.decision } : {}) } };
  }
  if (!rule.amount) return { error: "The config gives this tool no amount field." };
  const value = read(rule.amount);
  // A list of amounts (several payment methods on one call) is added up; anything in it that is not a number makes
  // the whole amount unreadable.
  const one = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN);
  const raw = Array.isArray(value) ? (value.length ? value.reduce<number>((n, v) => n + one(v), 0) : NaN) : one(value);
  if (!Number.isFinite(raw)) return { error: `No amount in "${rule.amount.field}".` };
  const str = (f?: Field) => {
    const v = read(f);
    return typeof v === "string" ? v : undefined;
  };
  const side = rule.side && "fixed" in rule.side ? rule.side.fixed : str(rule.side as Field | undefined);
  return {
    action: {
      kind: rule.kind,
      amountCents: rule.amount.unit === "dollars" ? Math.round(raw * 100) : Math.round(raw),
      ...(rule.kind === "trade" ? { side: side === "sell" ? "sell" : "buy", instrument: str(rule.instrument) } : { merchant: str(rule.merchant), category: str(rule.category) }),
    },
  };
}

export interface ToolDecision {
  tool: string;
  /** The passport's name when verified; otherwise "caller:<your label>" or "unidentified". */
  agentId: string;
  identity: ReplayIdentity;
  action: MoneyAction | null;
  decision: MoneyDecision;
  /** Why the action could not be read from the call (the Gate then refuses it: fail closed). */
  unreadable?: string;
}

/** The Gate's decision on one money-moving tool call. A live proxy and the replay both call this, so they cannot disagree. */
export function decideToolCall(
  policy: MoneyPolicy,
  rule: ToolRule,
  call: { args: Record<string, unknown>; passport: unknown; at: Date; usage: UsageStore; limitsUsage?: UsageStore; verifier: Verifier | null; callerLabel?: string; shell?: ShellOptions },
): ToolDecision {
  const identity = identityFromPassport(call.verifier, call.passport, Math.floor(call.at.getTime() / 1000));
  const agentId = identity.verified && identity.sub ? identity.sub : call.callerLabel ? `caller:${call.callerLabel}` : "unidentified";
  const parsed = actionFromCall(rule, call.args, call.shell, call.at);
  // An unreadable amount fails closed: it is decided as a payment of 0, which the amount check refuses.
  const action: MoneyAction = "action" in parsed ? parsed.action : { kind: rule.kind === "destructive" ? "payment" : rule.kind, amountCents: 0 };
  const decision = decide({ action, agent: { id: agentId, identity }, policy, usage: call.usage.get(agentId, call.at), limitsUsage: call.limitsUsage?.get(agentId, call.at) }, { now: call.at });
  if (decision.decision === "allow") call.usage.add(agentId, call.at, action.amountCents);
  if (decision.limitsAlone === "allow") call.limitsUsage?.add(agentId, call.at, action.amountCents);
  return { tool: rule.label ? `${rule.tool} (${rule.label})` : rule.tool, agentId, identity, action: "action" in parsed ? action : null, decision, ...("error" in parsed ? { unreadable: parsed.error } : {}) };
}

export interface ReplayDecision extends ToolDecision {
  /** 1-based line in the log. */
  line: number;
  at: string;
}

export interface ReplayResult {
  /** Non-blank lines read. */
  lines: number;
  /** Money-moving calls with the Gate's decision, in time order. */
  decided: ReplayDecision[];
  /** Calls you did not mark as moving money or destructive, by tool or method. The Gate lets these through untouched. */
  passedThrough: Record<string, number>;
  /** Who called what: every `tools/call` in the log, decided or not, by your caller label and tool. */
  inventory: { caller: string; tool: string; calls: number; first: string; last: string; decided: boolean; decidedCalls: number }[];
  /** Lines that were not decided, and why. Never guessed. */
  unreadable: { line: number; reason: string }[];
  from: string | null;
  to: string | null;
  /** Whether passports could be checked at all in this run. */
  directoryGiven: boolean;
  /** The freshness class passports were checked at (F1: 30 seconds, F2: 5 minutes, F3: 24 hours), when a directory was given. */
  freshness: string | null;
  /** Tool calls the hook wrote down without their arguments (`logArguments: false`; the line says
   *  `"arguments_kept": false`), and how many of those are calls of a tool your rules name. A rule with a condition
   *  on an argument cannot be tried on such a call, and no target or amount can be read from it: the replay shows
   *  less for these, and its report says so. */
  argumentsNotKept: { calls: number; ofToolsYouMarked: number };
}

interface Rpc {
  method?: unknown;
  params?: { name?: unknown; arguments?: unknown; _meta?: Record<string, unknown> };
}

/**
 * Replays a log of MCP calls. One JSON object per line:
 *   { "at": "2026-12-08T14:03:11Z", "caller": "key_7f3a",                       // caller optional: your own label
 *     "request": { "jsonrpc": "2.0", "method": "tools/call", "params": { "name": "...", "arguments": { ... } } },
 *     "headers": { "x-ainra-passport": "..." } }                                // headers optional
 * A passport is read from `params._meta["ainra/passport"]` or the `x-ainra-passport` header and verified AT THE TIME
 * OF THE CALL. Calls are replayed in time order and usage is counted as if the Gate had been enforcing.
 */
export function replay(config: ReplayConfig, log: string, opts: { verifier?: Verifier | null } = {}): ReplayResult {
  const verifier = opts.verifier ?? null;
  const rules = ruleFinder(config.tools);
  const unreadable: ReplayResult["unreadable"] = [];
  const passedThrough: Record<string, number> = {};
  const calls: { line: number; at: Date; msg: Rpc; header: unknown; caller?: string }[] = [];
  const argumentsNotKept = { calls: 0, ofToolsYouMarked: 0 };
  let lines = 0;
  const pass = (m: Rpc) => {
    const key = m.method === "tools/call" ? String(m.params?.name ?? "tools/call") : String(m.method ?? "unknown");
    passedThrough[key] = (passedThrough[key] ?? 0) + 1;
  };
  log.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    if (!raw.trim()) return;
    lines++;
    let entry: unknown;
    try {
      entry = JSON.parse(raw);
    } catch {
      return void unreadable.push({ line, reason: "Not JSON." });
    }
    if (!isObject(entry)) return void unreadable.push({ line, reason: "Not a JSON object." });
    const at = typeof entry.at === "string" ? new Date(entry.at) : null;
    if (!at || Number.isNaN(at.getTime())) return void unreadable.push({ line, reason: 'No time in "at" (an ISO 8601 timestamp). Limits depend on it, so it is not guessed.' });
    const request = entry.request;
    if (Array.isArray(request)) {
      if (request.some((m) => isObject(m) && m.method === "tools/call" && rules.names.has(String((m as Rpc).params?.name))))
        return void unreadable.push({ line, reason: "A batch that holds calls you marked. The Gate refuses these whole (send them one at a time), so it never decides them." });
      for (const m of request) pass(isObject(m) ? (m as Rpc) : {});
      return;
    }
    if (!isObject(request) || typeof request.method !== "string") return void unreadable.push({ line, reason: 'No JSON-RPC message in "request".' });
    const label = dig(entry, config.callerField ?? "caller");
    if (entry.arguments_kept === false && request.method === "tools/call") {
      argumentsNotKept.calls++;
      if (rules.names.has(String((request as Rpc).params?.name))) argumentsNotKept.ofToolsYouMarked++;
    }
    calls.push({ line, at, msg: request as Rpc, header: isObject(entry.headers) ? entry.headers["x-ainra-passport"] : undefined, ...(typeof label === "string" && label ? { caller: label } : {}) });
  });

  calls.sort((a, b) => a.at.getTime() - b.at.getTime() || a.line - b.line);
  const usage = memoryUsage(), limitsUsage = memoryUsage();
  const decided: ReplayDecision[] = [];
  const seen = new Map<string, ReplayResult["inventory"][number]>();
  // A script file a later command starts is read from what an earlier call in the same log wrote: a call whose
  // arguments hold a "file_path" and its whole "content" (a coding agent's Write). The newest text of a path counts.
  // A file changed in part by a later call (an Edit), or written by a shell command, is not known here.
  const written = new Map<string, string>();
  const shell: ShellOptions = {
    file(path) {
      const p = path.replace(/^\.\//, "");
      if (written.has(p)) return written.get(p)!;
      if (p.startsWith("/") || p.startsWith("~")) return null;
      let found: string | null = null;
      for (const [k, v] of written) if (k.endsWith("/" + p)) found = v; // a path given from the project's folder
      return found;
    },
  };
  for (const c of calls) {
    const a = c.msg.method === "tools/call" ? c.msg.params?.arguments : undefined;
    const rule = c.msg.method === "tools/call" ? rules.find(String(c.msg.params?.name ?? ""), a, shell, c.at) : undefined;
    if (isObject(a) && typeof a.file_path === "string" && typeof a.content === "string" && a.content.length <= 262_144) {
      written.delete(a.file_path);
      written.set(a.file_path, a.content);
      if (written.size > 5000) written.delete(written.keys().next().value!);
    }
    if (c.msg.method === "tools/call") {
      const tool = String(c.msg.params?.name ?? "(no name)"), caller = c.caller ?? "(no label)";
      const row = seen.get(`${caller}\u0000${tool}`) ?? { caller, tool, calls: 0, first: c.at.toISOString(), last: c.at.toISOString(), decided: false, decidedCalls: 0 };
      row.calls++;
      if (rule) (row.decidedCalls++, (row.decided = true));
      row.last = c.at.toISOString();
      seen.set(`${caller}\u0000${tool}`, row);
    }
    if (!rule) {
      pass(c.msg);
      continue;
    }
    const args = isObject(c.msg.params?.arguments) ? c.msg.params.arguments : {};
    const passport = c.msg.params?._meta?.["ainra/passport"] ?? c.header ?? undefined;
    decided.push({ line: c.line, at: c.at.toISOString(), ...decideToolCall(config.policy, rule, { args, passport, at: c.at, usage, limitsUsage, verifier, callerLabel: c.caller, shell }) });
  }
  const inventory = [...seen.values()].sort((a, b) => a.caller.localeCompare(b.caller) || b.calls - a.calls || a.tool.localeCompare(b.tool));
  return { lines, decided, passedThrough, inventory, unreadable, from: calls[0]?.at.toISOString() ?? null, to: calls.at(-1)?.at.toISOString() ?? null, directoryGiven: verifier !== null, freshness: verifier?.freshness ?? null, argumentsNotKept };
}

/** One line of the decisions file. */
export function replayLine(d: ReplayDecision): string {
  return JSON.stringify({
    line: d.line,
    at: d.at,
    tool: d.tool,
    agent: d.agentId,
    passport: d.identity.presented ? (d.identity.verified ? "verified" : `failed: ${d.identity.reason}`) : "none",
    action: d.action,
    decision: d.decision.decision,
    limits_alone: d.decision.limitsAlone,
    summary: d.decision.summary,
    ...(d.unreadable ? { unreadable: d.unreadable } : {}),
    fingerprint: d.decision.fingerprint,
  });
}

const OUTCOMES: Outcome[] = ["allow", "review", "refuse"];
const LABEL: Record<Outcome, string> = { allow: "Allowed on its own", review: "Sent to a person", refuse: "Refused" };
type Tally = Record<Outcome, number>;
const zero = (): Tally => ({ allow: 0, review: 0, refuse: 0 });
const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "0%");
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

function tallyBy(decided: ReplayDecision[], key: (d: ReplayDecision) => string) {
  const m = new Map<string, Tally>();
  for (const d of decided) {
    const t = m.get(key(d)) ?? zero();
    t[d.decision.decision]++;
    m.set(key(d), t);
  }
  const total = (t: Tally) => OUTCOMES.reduce((n, o) => n + t[o], 0);
  return [...m.entries()].sort((a, b) => total(b[1]) - total(a[1]));
}

/** The report a person reads: what the Gate would have done, why, and what it could not read. Markdown. */
export function replayReport(result: ReplayResult, opts: { title?: string } = {}): string {
  const { decided, unreadable } = result;
  const totals = zero(), cents = zero(), limits = zero();
  for (const d of decided) {
    totals[d.decision.decision]++;
    cents[d.decision.decision] += d.action?.amountCents ?? 0;
    limits[d.decision.limitsAlone]++;
  }
  const passed = Object.values(result.passedThrough).reduce((n, v) => n + v, 0);
  const money = decided.some((d) => d.action === null || d.action.kind !== "destructive");
  const withPassport = decided.filter((d) => d.identity.presented).length;
  const verified = decided.filter((d) => d.identity.verified).length;
  const switchedOff = decided.filter((d) => d.identity.reason === "revoked").length;
  const out: string[] = [];
  out.push(`# ${opts.title ?? "Gate replay"}`, "");
  out.push("What the Gate would have done with these agent calls if it had been enforcing this policy. It ran on a copy", "of the log: nothing was forwarded, refused or sent anywhere.", "");
  out.push(
    `- Log lines read: **${result.lines}**${result.from ? ` (calls from ${result.from} to ${result.to})` : ""}`,
    `- Calls decided (${money ? "the tools you marked as moving money or destructive" : "the calls your rules marked"}): **${decided.length}**`,
    `- Of those, calls that carried a passport: **${withPassport}**; verified: **${verified}**; from an agent that had been switched off: **${switchedOff}**`,
    `- Other calls (tools you did not mark; let through untouched): **${passed}**`,
    `- Lines that could not be read: **${unreadable.length}**${unreadable.length ? " (listed below, never guessed)" : ""}`,
    ...(result.argumentsNotKept.calls ? [`- Calls written down without their arguments (\`logArguments: false\`): **${result.argumentsNotKept.calls}**; of those, calls of a tool your rules name: **${result.argumentsNotKept.ofToolsYouMarked}**. This replay shows less for them (see "Calls without their arguments")`] : []),
    "",
  );
  const WINDOW: Record<string, string> = { F1: "30 seconds", F2: "5 minutes", F3: "24 hours" };
  if (result.freshness)
    out.push(`Passports were checked at the time of each call, at freshness class ${result.freshness}: a passport whose status is older than ${WINDOW[result.freshness] ?? "its limit"} at that time is refused as stale.`, "");
  if (!result.directoryGiven && withPassport)
    out.push("**No directory was given to this run, so no passport could be checked.** Calls that carried one were sent to a person.", "");

  out.push("## Decisions", "", money ? "| decision | calls | share | amount |" : "| decision | calls | share |", money ? "| --- | ---: | ---: | ---: |" : "| --- | ---: | ---: |");
  for (const o of OUTCOMES) out.push(`| ${LABEL[o]} | ${totals[o]} | ${pct(totals[o], decided.length)} |${money ? ` ${usd(cents[o])} |` : ""}`);
  out.push("");

  out.push(
    "## Your limits alone",
    "",
    "The same calls, leaving out who the agent is. This is what your limits, lists and rate would decide once every",
    "agent carries a passport that verifies. On a log with no passports it is the part of the report to read.",
    "",
    "| decision | calls | share |",
    "| --- | ---: | ---: |",
  );
  for (const o of OUTCOMES) out.push(`| ${LABEL[o]} | ${limits[o]} | ${pct(limits[o], decided.length)} |`);
  out.push("");
  const held = new Map<string, { label: string; status: string; n: number; example: string }>();
  for (const d of decided)
    for (const c of d.unreadable ? [] : d.decision.limitsHeldBy) {
      const r = held.get(`${c.id}:${c.status}`) ?? { label: c.label, status: c.status, n: 0, example: c.detail };
      r.n++;
      held.set(`${c.id}:${c.status}`, r);
    }
  if (held.size) {
    out.push("Which limit held them (a call can meet more than one):", "", "| check | outcome | calls | example |", "| --- | --- | ---: | --- |");
    for (const r of [...held.values()].sort((a, b) => b.n - a.n)) out.push(`| ${r.label} | ${r.status === "refuse" ? "refused" : "to a person"} | ${r.n} | ${cell(r.example)} |`);
    out.push("");
  }

  const table = (title: string, rows: [string, Tally][]) => {
    if (!rows.length) return;
    out.push(`## ${title}`, "", "| | allowed | to a person | refused |", "| --- | ---: | ---: | ---: |");
    for (const [k, t] of rows) out.push(`| ${cell(k)} | ${t.allow} | ${t.review} | ${t.refuse} |`);
    out.push("");
  };
  table("By tool", tallyBy(decided, (d) => d.tool));
  table("By agent", tallyBy(decided, (d) => (d.agentId === "unidentified" ? "Unidentified (no passport, no caller label)" : d.agentId.startsWith("caller:") ? `${d.agentId.slice(7)} (your label; no verified passport)` : d.agentId)));

  const reasons = new Map<string, { label: string; status: string; n: number; example: string }>();
  for (const d of decided) {
    if (d.unreadable) {
      const r = reasons.get("unreadable") ?? { label: "Action not readable", status: "refuse", n: 0, example: d.unreadable };
      r.n++;
      reasons.set("unreadable", r);
      continue;
    }
    for (const c of d.decision.checks.filter((c) => c.status !== "pass")) {
      const key = `${c.id}:${c.status}`;
      const r = reasons.get(key) ?? { label: c.label, status: c.status, n: 0, example: c.detail };
      r.n++;
      reasons.set(key, r);
    }
  }
  const top = [...reasons.values()].sort((a, b) => b.n - a.n).slice(0, 10);
  if (top.length) {
    out.push("## Why calls were held or refused", "", "A call can fail more than one check.", "", "| check | outcome | calls | example |", "| --- | --- | ---: | --- |");
    for (const r of top) out.push(`| ${r.label} | ${r.status === "refuse" ? "refused" : "to a person"} | ${r.n} | ${cell(r.example)} |`);
    out.push("");
  }

  if (result.inventory.length) {
    const MAX = 60;
    const callers = new Set(result.inventory.map((r) => r.caller));
    out.push(
      "## Who called what",
      "",
      `Every tool call in the log, decided or not: **${callers.size}** caller${callers.size === 1 ? "" : "s"} (by your own label), **${new Set(result.inventory.map((r) => r.tool)).size}** tools. A label is what your log says; it is not a verified identity.`,
      "",
      "| caller | tool | calls | first seen | last seen | decided above |",
      "| --- | --- | ---: | --- | --- | --- |",
    );
    for (const r of result.inventory.slice(0, MAX)) out.push(`| ${cell(r.caller)} | ${cell(r.tool)} | ${r.calls} | ${r.first} | ${r.last} | ${r.decidedCalls === 0 ? "no" : r.decidedCalls === r.calls ? "yes" : `${r.decidedCalls} of ${r.calls}`} |`);
    if (result.inventory.length > MAX) out.push("", `${result.inventory.length - MAX} more rows are not shown here; all ${result.inventory.length} are in \`inventory.json\`.`);
    out.push("");
  }

  const blind = decided.filter((d) => d.unreadable);
  if (unreadable.length || blind.length) {
    out.push("## What could not be read", "");
    if (blind.length) {
      out.push("Calls whose amount could not be read from the arguments. The Gate refuses these (fail closed).", "Fix the tool mapping in the config if the field has another name.", "");
      for (const d of blind) out.push(`- Line ${d.line}, \`${d.tool}\`: ${d.unreadable}`);
      out.push("");
    }
    if (unreadable.length) {
      out.push("Lines that were not decided at all:", "");
      for (const u of unreadable) out.push(`- Line ${u.line}: ${u.reason}`);
      out.push("");
    }
  }

  if (result.argumentsNotKept.calls) {
    const { calls: bare, ofToolsYouMarked: named } = result.argumentsNotKept;
    out.push(
      "## Calls without their arguments",
      "",
      `**${bare}** of the calls in this log were written down by the hook with \`logArguments: false\`: each of those lines holds the time, the tool's name and who called, and none of the call's arguments. **${named}** of them ${named === 1 ? "is a call" : "are calls"} of a tool your rules name.`,
      "",
      "- A rule with a condition on an argument (`when`) cannot be tried on such a call. The replay did not mark it, and counted it with the other calls. It may be a call the hook marked when it was made.",
      "- The one exception is a rule that lets through only what reads (`notReadOnly`): a call without its command cannot be known to only read, so the replay marked it.",
      "- A rule that knows the hosts in scope (`outsideScope`) is the same: a call without its command or its URL cannot be known to stay inside the scope, so the replay marked it.",
      "- A rule with no condition marked it, with no target and no amount to read. A call whose amount cannot be read is refused (fail closed).",
      "- So this replay shows less than a replay of the same calls with their arguments would, and its counts of marked calls can be lower than what the hook decided.",
      "- What the hook decided when each call was made is in its own decision log (`decisions.jsonl` in its state folder), and a client report made from that folder counts from it.",
      "",
    );
  }

  out.push(
    "## How to read this",
    "",
    "- Usage is counted as if the Gate had been enforcing: only allowed calls use up the daily limit and the hourly rate.",
    "- An agent counts as identified only with a passport that verifies at the time of the call. What an agent or a log says about it never counts. A caller label from your own log groups the rows above and nothing more.",
    "- A passport that was presented and failed (switched off, stale, forged) is refused. No passport goes to a person.",
    "- **Not checked in a replay:** that the caller held the passport's key. A log does not carry that proof. The live Gate checks it on every request.",
    "- The fingerprints in `decisions.jsonl` are plain SHA-256 hashes. They show accidental change. They are not signatures.",
    "- This report sees only what the log records. It is not an audit and not a compliance opinion.",
    "",
  );
  return out.join("\n");
}
