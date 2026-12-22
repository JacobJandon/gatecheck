// Print the fingerprint of a rules file: the value the hook writes into each line it decides under those rules, and
// the value a record for a client shows under "Rules in force". Reads one file and prints; makes no network calls.
//   node scripts/rules-fingerprint.ts <rules file>              the fingerprint, on a line of its own, then what it covers
//   node scripts/rules-fingerprint.ts <rules file> --canonical  the text the fingerprint is taken over, and nothing else
// <rules file> is a hook config, or any JSON file with its "policy" and "tools" (examples/ban-ai-changes/hook-config.json
// is one). The fingerprint is the SHA-256, in hex, of the canonical form of those two members: keys sorted, no white
// space (src/rules.ts). So it is the same whatever the order of the keys or the spacing of the file, and the same for
// the ready rules file and for your own config made from it. A rule for the whole repository (`repository`,
// src/repository.ts) is part of it when the file has one: its reason, its contact and a client's approval with its
// dates, so an approval put in or taken out gives another fingerprint. Nothing else of the file is in it: not `state`,
// `directory`, `roots`, `passport`, `reportKey`, `report`, `witness`, `registrarHeads`, `logArguments`, and not
// `requirePassport` either, though that one changes what is refused.
// A MAP OF FOLDERS (`map`, src/map.ts) is part of it when the file names one: what the map file holds today, read
// from the place the rules file names, and the developer's own lists of allowed commands and tools. Where the map
// file stands is not. So the fingerprint changes when the map changes, and a map that cannot be read gives the
// fingerprint the hook writes while it refuses everything. A rules file without a map keeps the fingerprint it had.
// Give the fingerprint to your client once, another way than the record (in the contract, on a call), as you give
// the key's. The client compares it with the one the record's page shows. With --canonical, `sha256sum` of what is
// printed gives the same value, for a client who wants to work it out with a tool of their own.
// What a fingerprint does not show: that the hook was started for every call, and that the rules stayed the same.
// Whoever sets the rules can change them between sessions; a record shows each change as another fingerprint.
// Exit 0 when a fingerprint was printed; 2 for a file that cannot be read as rules.
import { readFileSync } from "node:fs";
import { mapContentOf } from "../src/map-calls.ts";
import { canonicalRules, fingerprintOfCanonical } from "../src/rules.ts";

const argv = process.argv.slice(2);
const fail = (why: string): never => {
  console.error(why);
  process.exit(2);
};
const canonicalOnly = argv.includes("--canonical");
const rest = argv.filter((a) => a !== "--canonical");
if (rest.length !== 1 || rest[0].startsWith("--")) fail("usage: rules-fingerprint.ts <rules file> [--canonical]");
const at = rest[0];
let config: { tools?: unknown; repository?: unknown };
try {
  config = JSON.parse(readFileSync(at, "utf8"));
} catch (e) {
  fail(`${at} could not be read as JSON (${(e as Error).message}).`);
}
let text: string;
try {
  text = canonicalRules(config!, mapContentOf(config!, at));
} catch (e) {
  fail(`${at} is not a rules file: ${(e as Error).message}.`);
}
if (canonicalOnly) process.stdout.write(text!); // no line feed: the fingerprint is the SHA-256 of exactly these bytes
else {
  const tools = (config!.tools as unknown[]).length;
  console.log(fingerprintOfCanonical(text!));
  console.log(`The fingerprint of the rules in ${at}: its policy and its ${tools} tool rule${tools === 1 ? "" : "s"}${"repository" in config! ? ", and its rule for the whole repository (with its reason, its contact and an approval, when it holds one)" : ""}${"map" in config! ? ", and the map of folders it names, as the map file stands today (with the developer's lists of allowed commands and tools)" : ""}, in their canonical form (keys sorted, no white space), SHA-256, in hex.`);
  console.log("Not covered: every other member of the file (state, directory, roots, passport, reportKey, report, witness, registrarHeads, logArguments, requirePassport).");
  console.log("It shows which rules the hook loaded for each line it wrote. It does not show that the hook was started for every call, and whoever sets the rules can change them between sessions: a record shows each change as another fingerprint.");
}
