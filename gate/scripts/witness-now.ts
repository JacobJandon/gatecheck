// File the heads of the hook's two logs with a witness now, whether they are due or not. For example before making
// a report, so that the lines up to now are covered by a receipt.
//   node scripts/witness-now.ts <state folder> <witness url> [--key <key file>] [--timeout <ms>]
// <witness url> is the witness's address for heads in full: https://<witness>/v1/witness/heads
// What is sent: for each log, its name, the last signed line's number, that line's digest, this machine's public key
// and a signature by it. Never a line, a command, a path or a prompt.
// Each log's chain is checked first (src/lines.ts). A log whose chain is broken is not filed.
// The receipts are added to <state>/witness.jsonl; a failure is printed and added to <state>/witness-errors.jsonl.
// Exit 0 when every head that could be filed got a receipt; 1 when the witness refused one, could not be reached, or
// a chain is broken; 2 for a command that cannot be run as given.
// What a receipt shows and what it does not: README, "A witness for the log's head".
import { existsSync } from "node:fs";
import { join } from "node:path";
import { witnessNow } from "../src/witness.ts";

const argv = process.argv.slice(2);
const opt = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const [state, url] = argv.filter((a, i) => !a.startsWith("--") && !(argv[i - 1] ?? "").startsWith("--"));
const timeout = opt("timeout") === undefined ? undefined : Number(opt("timeout"));
if (!state || !url || !/^https?:\/\//.test(url) || (timeout !== undefined && !(timeout > 0))) {
  console.error("usage: witness-now.ts <state folder> <witness url, …/v1/witness/heads> [--key <key file>] [--timeout <ms>]");
  process.exit(2);
}
if (!existsSync(join(state, "calls.jsonl")) && !existsSync(join(state, "decisions.jsonl"))) {
  console.error(`${state} holds no calls.jsonl and no decisions.jsonl: it is not the hook's state folder.`);
  process.exit(2);
}
try {
  const run = await witnessNow(state, url, { keyAt: opt("key"), timeoutMs: timeout });
  const utc = (s: number) => new Date(s * 1000).toISOString().replace(".000Z", "Z");
  for (const r of run.receipts) console.log(`witnessed: the ${r.log} log's head, signed line number ${r.seq}, digest ${r.digest}, at ${utc(r.witnessed_at)}`);
  if (run.witness) console.log(`witness key fingerprint: ${run.witness.fingerprint}`);
  if (!run.filed.length && !run.errors.length) console.log("nothing to file: no line of these logs is signed");
  for (const e of run.errors) console.error(`not witnessed: ${e}`);
  if (run.receipts.length) console.log(`receipts: ${join(state, "witness.jsonl")}`);
  console.log("A receipt covers the log up to the line it names, as it stood now. It does not cover lines written later, and it is worth what you and your client trust the witness. Today the witness runs in test mode on one machine only.");
  process.exit(run.errors.length ? 1 : 0);
} catch (e) {
  console.error((e as Error).message);
  process.exit(2);
}
