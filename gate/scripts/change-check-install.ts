// Put the check into a client's repository: its own files under .gatecheck/check/ and the workflow file under
// .github/workflows/. Writes files into one folder; makes no commit, no push, no network call, and changes no
// setting on GitHub.
//   node scripts/change-check-install.ts <the top folder of the client's repository>
// Files of an earlier copy are written over. A workflow file that is already there is left as it is.
// It does not write the map or the list of accepted keys, and it does not make the check "required": it prints
// what a person at the client still does by hand.
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { NEVER_ON_GITHUB } from "../src/change-check.ts";
import { AFTER_INSTALL, installCheck } from "../src/change-install.ts";

const args = process.argv.slice(2);
if (args.length !== 1 || args[0].startsWith("--")) {
  console.error("usage: change-check-install.ts <the top folder of the client's repository>");
  process.exit(1);
}
try {
  const done = installCheck(fileURLToPath(new URL("..", import.meta.url)), resolve(args[0]));
  console.log(`written into ${resolve(args[0])}:`);
  for (const f of done.written) console.log(`  ${f}`);
  if (done.workflowKept) console.log("The workflow file was there already and was left as it is.");
  console.log("\nStill to do, by a person at the client:");
  AFTER_INSTALL.forEach((l, i) => console.log(`  ${i + 1}. ${l}`));
  console.log(`\n${NEVER_ON_GITHUB}`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
