// File a hash of the heads of the hook's two logs in a public log that others run (Sigstore's Rekor, version 2).
//   GATECHECK_PUBLIC_LOG=on GATECHECK_PUBLIC_LOG_URL=<the log's address> node scripts/file-head-public.ts <state folder> [--key <key file>] [--timeout <ms>]
//
// SWITCHED OFF. Unless both GATECHECK_PUBLIC_LOG=on and GATECHECK_PUBLIC_LOG_URL are set, this command prints one
// line saying so and exits 0: it reads nothing, sends nothing and writes nothing. The address is taken from the
// environment only. There is no default address in the code, and the hook never runs this command.
//
// With the switch on, for each log whose chain holds (src/lines.ts) and whose head has no receipt yet:
//   1. it prints what will be filed: one hash, the key's fingerprint, and that the entry can never be removed;
//   2. it sends one request to <address>/api/v2/log/entries: the SHA-512 of a short statement naming the head, the
//      developer's public key, and an Ed25519ph signature by that key. Never a line, a command, a path or a prompt;
//   3. it checks the log's answer (that it is the entry for that hash, and that its proof places the entry under the
//      log's own checkpoint) and adds it to <state>/public-log.jsonl, beside witness.jsonl.
// A failure is printed and added to <state>/public-log-errors.jsonl. After a request that got no answer the entry
// may still have been made: a public log cannot be asked to take it back.
// Exit 0 when the switch is off, or when every head that was sent got a receipt; 1 when the log refused one, gave no
// answer, or a chain is broken; 2 for a command that cannot be run as given.
// What a receipt shows and what it does not: README, "A hash of the head in a public log". No request of this
// command has ever reached a real Rekor: what is known of it is from its documentation (src/public-log.ts).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { PUBLIC_LOG_FILES, PUBLIC_LOG_LIMITS, PUBLIC_LOG_OFF, filePublicLogNow, publicLogSwitch, readEntry } from "../src/public-log.ts";

// The switch comes first: with it off, nothing else is looked at.
if (!publicLogSwitch(process.env).on) {
  console.log(PUBLIC_LOG_OFF);
  process.exit(0);
}

const argv = process.argv.slice(2);
const opt = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const [state] = argv.filter((a, i) => !a.startsWith("--") && !(argv[i - 1] ?? "").startsWith("--"));
const timeout = opt("timeout") === undefined ? undefined : Number(opt("timeout"));
if (!state || (timeout !== undefined && !(timeout > 0))) {
  console.error("usage: GATECHECK_PUBLIC_LOG=on GATECHECK_PUBLIC_LOG_URL=<the log's address> file-head-public.ts <state folder> [--key <key file>] [--timeout <ms>]");
  process.exit(2);
}
if (!existsSync(join(state, "calls.jsonl")) && !existsSync(join(state, "decisions.jsonl"))) {
  console.error(`${state} holds no calls.jsonl and no decisions.jsonl: it is not the hook's state folder.`);
  process.exit(2);
}
const logName = { calls: "call log", decisions: "decision log" } as const;
try {
  const run = await filePublicLogNow(state, process.env, {
    keyAt: opt("key"),
    timeoutMs: timeout,
    // Printed before the first request leaves this machine.
    announce: (plan, fingerprint, url) => {
      console.log(`About to file in the public log at ${url}:`);
      for (const p of plan) console.log(`   one hash, sha512:${p.hash} (of a statement naming the ${logName[p.head.log]}'s head: signed line number ${p.head.seq} and that line's digest)`);
      console.log(`   with the public key whose fingerprint is ${fingerprint}, and a signature by it. No line, command, path or prompt is sent.`);
      console.log("   An entry in a public log can never be removed. Anyone can see that this key filed a hash, and count this key's entries.");
    },
  });
  for (const h of run.already) console.log(`already filed, not sent again: the ${logName[h.log]}'s head at signed line number ${h.seq}`);
  for (const r of run.receipts) {
    const read = readEntry(r.entry)!;
    console.log(`filed: the ${logName[r.log]}'s head, signed line number ${r.seq}, is entry ${read.log_index} of the log named ${read.origin}, in a log of ${read.tree_size} ${read.tree_size === 1 ? "entry" : "entries"}`);
    console.log(read.signer.how === "pinned" ? `   the log's checkpoint is signed by the key this tool holds for ${read.signer.name}` : "   this tool does not know that log's key: its checkpoint's signature was not checked, and a reader will not count the receipt as filed in a public log");
  }
  if (!run.filed.length && !run.already.length && !run.errors.length) console.log("nothing to file: no line of these logs is signed");
  for (const e of run.errors) console.error(`not filed: ${e}`);
  if (run.receipts.length) console.log(`receipts: ${join(state, PUBLIC_LOG_FILES.kept)}`);
  if (run.receipts.length) console.log(`A receipt covers the log up to the line it names, as it stood now. It does not show: ${PUBLIC_LOG_LIMITS.time.charAt(0).toLowerCase() + PUBLIC_LOG_LIMITS.time.slice(1)}`);
  process.exit(run.errors.length ? 1 : 0);
} catch (e) {
  console.error((e as Error).message);
  process.exit(2);
}
