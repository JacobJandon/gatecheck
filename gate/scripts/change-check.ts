// The check on the client's own repository: does a change fit the map the client agreed to?
// It answers Allowed, Stopped or Not known, in plain words. It uses git and Node, reads one repository, and makes no
// network call. It changes nothing in the repository.
//   node scripts/change-check.ts --base <commit> --head <commit> [--repo <folder>]
//        [--summary <file>] [--html <file>] [--json <file>] [--not-known stop|warn] [--workflow <path>]...
// --base is the branch the change wants to enter, as it is now; --head is the end of the change. Both must be in the
// repository already: nothing is fetched. The map (gatecheck-map.json) and the list of accepted keys
// (gatecheck-keys.json) are read from --base, never from the change. The developer's statement
// (.gatecheck/change.json) is read from --head.
// --repo is the repository's folder (default: the folder the command is started in).
// --summary adds the result as Markdown to the END of a file: on GitHub, "$GITHUB_STEP_SUMMARY". --html writes it as
// one page. --json writes what was decided, for a program. The result is always printed too.
// --workflow names a workflow file that runs this check (default .github/workflows/gatecheck-check.yml); it can be
// given more than once. A change to one of them is for a person.
//
// HOW IT ENDS. 0: Allowed. 1: Stopped. 2: Not known, and also every fault of the command itself (an option it does
// not know, a repository it cannot read, a program error): what cannot be known closes. --not-known warn makes a
// Not known end with 0, for a client who would sooner go on; the result still says Not known, and says that the
// client chose so. Stopped ends with 1 whatever is chosen.
//
// What it shows and what it does not: src/change-check.ts. The words that are on every result: it shows what the
// developer signed for, and cannot prove that no other AI was used.
import { appendFileSync, writeFileSync } from "node:fs";

/** Everything that is not a result ends with 2: when the check cannot say, it does not say Allowed. */
function closed(why: string): never {
  console.error(`Gatecheck check: Not known\nThe check could not be made: ${why}`);
  process.exit(2);
}
const USAGE = "usage: change-check.ts --base <commit> --head <commit> [--repo <folder>] [--summary <file>] [--html <file>] [--json <file>] [--not-known stop|warn] [--workflow <path>]...";

try {
  const args = process.argv.slice(2);
  const one: Record<string, string> = {}, workflows: string[] = [];
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i], value = args[i + 1];
    if (!["--base", "--head", "--repo", "--summary", "--html", "--json", "--not-known", "--workflow"].includes(name) || value === undefined) closed(`${name.startsWith("--") && value === undefined ? `${name} needs a value` : "an argument that is not known"}.\n${USAGE}`);
    if (name === "--workflow") workflows.push(value);
    else if (name in one) closed(`${name} is given twice.\n${USAGE}`);
    else one[name] = value;
  }
  if (!one["--base"] || !one["--head"]) closed(`--base and --head are both needed.\n${USAGE}`);
  const notKnown = one["--not-known"] ?? "stop";
  if (notKnown !== "stop" && notKnown !== "warn") closed(`--not-known is "stop" or "warn".\n${USAGE}`);

  // The check's own files are loaded here and not at the top: a file that cannot be loaded ends with 2 like any other fault.
  const { RESULT_EXIT, changeCheck } = await import("../src/change-check.ts");
  const { readChange } = await import("../src/change-git.ts");
  const { checkHtml, checkMarkdown, checkText } = await import("../src/change-page.ts");

  const input = readChange({ repo: one["--repo"] ?? process.cwd(), base: one["--base"], head: one["--head"], now: new Date(), ...(workflows.length ? { workflows } : {}) });
  const result = changeCheck(input);
  const facts = { base: input.baseCommit, head: input.headCommit, warn: notKnown === "warn" };
  process.stdout.write(checkText(result, facts));
  if (one["--summary"]) appendFileSync(one["--summary"], checkMarkdown(result, facts));
  if (one["--html"]) writeFileSync(one["--html"], checkHtml(result, facts));
  if (one["--json"]) writeFileSync(one["--json"], JSON.stringify({ ...result, base: facts.base, head: facts.head, warn: facts.warn }, null, 2) + "\n");
  process.exitCode = result.answer === "not_known" && notKnown === "warn" ? 0 : RESULT_EXIT[result.answer];
} catch (e) {
  closed(`the command failed (${(e as Error).message}).`);
}
