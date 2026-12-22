// Signed decision records (AINRA D-079) and logged heads (D-081), straight from the AINRA SDK. One small record per
// decision, signed by the Gate's own Ed25519 key and chained to the one before, so anyone with the Gate's public key
// can check the log end to end. The field set is closed: a request body, an address or an account has nowhere to go.
// A head statement, logged at a registrar, makes records cut from the end of the log visible (`truncated`).
//
// This file only adds what the SDK doesn't export:
// the vocabulary of frozen reasons (to map a verifier refusal onto a record) and the passport-name check.
export {
  DECISION_V,
  HEAD_V,
  createDecisionLog,
  decisionRequestDigest,
  decisionSigningBytes,
  signHeadStatement,
  verifyDecisionChain,
  verifyDecisionChainToHead,
  verifyHeadStatement,
  type ChainAnchor,
  type ChainProblem,
  type ChainResult,
  type DecisionInput,
  type DecisionLog,
  type DecisionRecord,
  type HeadStatement,
  type HeadVerdict,
  type WireHeadReceipt,
} from "@ainra/sdk";
import type { DecisionLog, WireHeadReceipt } from "@ainra/sdk";
// Replays a corpus vector; it decides nothing about a presenter.
export { runDecisionVector } from "@ainra/sdk/conformance";

/** The 22 frozen credential reasons of the standard: the 21 the verify returns (the 21st, `chain_party_unbound`, is
 *  AINRA D-113), and a gate's own policy refusal, `denied_by_policy` (D-100). A refusal outside this set
 *  is recorded as `schema_violation`. A test holds this list to AINRA's published `docs/reasons.json`. */
export const FROZEN_REASONS: ReadonlySet<string> = new Set([
  "registrar_distrusted", "sig_invalid", "alg_downgrade", "expired", "not_yet_valid", "revoked", "mandate_revoked",
  "chain_widening", "chain_expired", "not_logged", "checkpoint_invalid", "stale_status", "name_malformed",
  "ceiling_exceeded", "unknown_registrar", "schema_violation", "instance_expired", "instance_scope_exceeds",
  "instance_sig_invalid", "instance_pop_invalid", "chain_party_unbound", "denied_by_policy",
]);

const label = (s: string) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s);
const version = (s: string) => {
  const p = s.split(".");
  return p.length >= 1 && p.length <= 3 && p.every((x) => /^(0|[1-9][0-9]*)$/.test(x));
};
/** ainra:{registrar}:{operator}:{lineage}@{version} */
export function isPassportName(s: string): boolean {
  const at = s.split("@");
  if (at.length !== 2 || !version(at[1])) return false;
  const p = at[0].split(":");
  return p.length === 4 && p[0] === "ainra" && label(p[1]) && label(p[2]) && label(p[3]);
}


export interface HeadOptions {
  /** The registrar that logs heads (`POST {registrar}/decision-head`), e.g. Gatecheck's registrar's public URL. */
  registrar: string;
  /** The Gate's Ed25519 public key: the one its decision log is signed with. */
  gatePublic: Uint8Array;
  /** Log a head after this many new records (default 100) or this many seconds (default 3600), whichever comes first. */
  every?: number;
  seconds?: number;
  /** Keep the latest receipt (beside the log, say): it is what lets an auditor see records cut from the end. */
  onReceipt?: (receipt: WireHeadReceipt) => void;
  fetch?: typeof fetch;
  now?: () => number;
}

/** Logs a Gate's decision head at a registrar now and then (AINRA D-081). Without a logged head, records cut from the
 *  end of a log are invisible to anyone checking it (the honest limit of D-079); with one, they read `truncated`.
 *  Publishing never touches a decision: it runs after the record is written, and a failure is only logged. */
export function createHeadPublisher(log: DecisionLog, o: HeadOptions) {
  const every = o.every ?? 100, seconds = o.seconds ?? 3600;
  const now = o.now ?? (() => Math.floor(Date.now() / 1000));
  const doFetch = o.fetch ?? fetch;
  const url = `${o.registrar.replace(/\/$/, "")}/decision-head`;
  const gateKey = Buffer.from(o.gatePublic).toString("base64url");
  let pending = 0, lastAt = now(), latest: WireHeadReceipt | null = null, inFlight: Promise<WireHeadReceipt | null> | null = null;

  async function publish(): Promise<WireHeadReceipt | null> {
    const statement = log.statement();
    if (!statement) return null;
    pending = 0;
    lastAt = now();
    const res = await doFetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ statement, gate_key: gateKey }) });
    const body = (await res.json().catch(() => null)) as WireHeadReceipt | { error?: string } | null;
    if (!res.ok || !body || !("statement" in body)) throw new Error(`the registrar refused the head (${res.status}): ${(body as { error?: string })?.error ?? "no receipt"}`);
    latest = body;
    o.onReceipt?.(body);
    return body;
  }

  return {
    /** Call after each record; logs a head when one is due. Never throws. */
    recorded() {
      pending++;
      if (inFlight || (pending < every && now() - lastAt < seconds)) return;
      inFlight = publish()
        .catch((e) => {
          console.error(`gate: decision head not logged: ${(e as Error).message}`);
          return null;
        })
        .finally(() => (inFlight = null));
    },
    /** Log the head now (on shutdown, or before handing a log to an auditor). */
    publish,
    /** Wait for a head being logged, if one is. */
    settled: () => inFlight ?? Promise.resolve(latest),
    latest: () => latest,
  };
}
export type HeadPublisher = ReturnType<typeof createHeadPublisher>;
