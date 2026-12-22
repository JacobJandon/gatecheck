// The map by hand (scripts/map.ts: new, check, approve, fingerprint), the sentence that says which way a map starts,
// and the example (examples/folder-map/), run through the REAL commands.
//
// A map starts one of two ways, "stopped unless allowed" and "allowed unless stopped", and both are run here. The
// example is held to the hook: a call in a folder it opens must be LET THROUGH, to read and to change, and not only
// the closed ones refused.
//
// WHAT THIS DOES NOT SHOW. Claude Code is not started here (scripts/live-folders.sh does that). And no test can
// show that an approval written into a map was given: the command writes down what a person says.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { MAP_DOES_NOT_STOP, PART_WORDS, mapDirection, partState } from "../src/map-calls.ts";
import { ANSWER_WORDS, MAP_FILE, mapFingerprint, mapProblem, type ProjectMap } from "../src/map.ts";
import { DENY_DOCS_READ_ON, DENY_LIMITS } from "../src/project-settings.ts";

type Json = Record<string, any>;
const AT = new Date("2026-12-15T12:00:00Z");
const script = (name: string) => fileURLToPath(new URL(`../scripts/${name}`, import.meta.url));
const node = (name: string, args: string[], input?: string) => spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", script(name), ...args], { input, encoding: "utf8" });
const map = (args: string[]) => node("map.ts", args);
const folder = () => realpathSync(mkdtempSync(join(tmpdir(), "gate-map-command-")));
const read = (top: string): Json => JSON.parse(readFileSync(join(top, MAP_FILE), "utf8"));
const direction = (m: unknown) => {
  assert.equal(mapProblem(m), null);
  return mapDirection(m as ProjectMap, AT);
};
const approval = { by: "the owner of the code", on: "2026-12-01" };

test("which way a map starts, in one sentence: `Everything is stopped, except: ...` when the rest is closed, `Everything is allowed, except: ...` when it is open", () => {
  const stopped = { gatecheck_map: 1, folders: [{ path: "web/", ai: "only", may: "change" }, { path: "docs/", ai: "only", may: "read" }, { path: "mail/", ai: "ask", contact: "The owner of the code", approval }, { path: "old/", ai: "no" }, { path: "later/", ai: "ask", contact: "The owner of the code" }], rest: { ai: "no" } };
  assert.equal(direction(stopped).sentence, 'Everything is stopped, except: "web/" (read and change), "docs/" (read only), "mail/" (read and change).');
  assert.deepEqual(direction(stopped).parts.map((p) => p.entry), [1, 2, 3], "a folder the list closes again is no exception to a closed rest");
  const allowed = { gatecheck_map: 1, folders: [{ path: "data/customers/", ai: "no" }, { path: "payments/", ai: "ask", contact: "The owner of the code" }, { path: "docs/", ai: "only", may: "read" }, { path: "src/", ai: "only", may: "change" }], rest: { ai: "only", may: "change" } };
  assert.equal(direction(allowed).sentence, 'Everything is allowed, except: "data/customers/" (stopped), "payments/" (stopped until it is approved), "docs/" (read only).');
  // A folder inside a folder of the list is said beside it, whatever holds for it.
  const nested = { gatecheck_map: 1, folders: [{ path: "src/", ai: "no" }, { path: "src/public/", ai: "only", may: "change" }], rest: { ai: "only", may: "change" } };
  assert.equal(direction(nested).sentence, 'Everything is allowed, except: "src/" (stopped), "src/public/" (read and change).');
  // No exception, and the rest that waits or may only be read.
  assert.equal(direction({ gatecheck_map: 1, folders: [], rest: { ai: "no" } }).sentence, "Everything is stopped: the map opens no folder today.");
  assert.equal(direction({ gatecheck_map: 1, folders: [], rest: { ai: "only", may: "change" } }).sentence, "Everything is allowed: the map closes no folder today.");
  assert.equal(direction({ gatecheck_map: 1, folders: [], rest: { ai: "ask", contact: "The owner of the code" } }).sentence, "Everything is stopped: the map opens no folder today. The rest waits for an approval.");
  assert.equal(direction({ gatecheck_map: 1, folders: [{ path: "a/", ai: "no" }, { path: "b/", ai: "only", may: "change" }, { path: "c/", ai: "only", may: "read" }], rest: { ai: "only", may: "read" } }).sentence, 'Everything is allowed to read and nothing to change, except: "a/" (stopped), "b/" (read and change).');
  // An approval that has ended closes the folder again, and the words say why.
  const ended = { gatecheck_map: 1, folders: [{ path: "mail/", ai: "ask", contact: "The owner of the code", approval: { ...approval, until: "2026-12-10T00:00:00Z" } }], rest: { ai: "only", may: "change" } };
  assert.equal(direction(ended).sentence, 'Everything is allowed, except: "mail/" (stopped, the approval has ended).');
  assert.deepEqual(Object.keys(PART_WORDS), ["stopped", "waits", "ended", "read", "change"]);
  assert.equal(partState(stopped as unknown as ProjectMap, "web/index.html", AT), "change");
  assert.equal(partState(stopped as unknown as ProjectMap, "src/apply.ts", AT), "stopped");
});

test("`new` starts a map either way: --rest no and ask start it stopped, read and change start it allowed; the default is ask; a map that is there is never written over", () => {
  const want: [string[], Json, RegExp, RegExp][] = [
    [[], { ai: "ask", contact: "The owner of the code" }, /^Everything is stopped: the map opens no folder today\. The rest waits for an approval\.$/m, /starts "stopped unless allowed"/],
    [["--rest", "no"], { ai: "no" }, /^Everything is stopped: the map opens no folder today\.$/m, /starts "stopped unless allowed"/],
    [["--rest", "read"], { ai: "only", may: "read" }, /^Everything is allowed to read and nothing to change: /m, /starts "allowed unless stopped"/],
    [["--rest", "change"], { ai: "only", may: "change" }, /^Everything is allowed: the map closes no folder today\.$/m, /starts "allowed unless stopped"/],
    [["--rest", "ask", "--contact", "The team that owns this code"], { ai: "ask", contact: "The team that owns this code" }, /The rest waits for an approval/, /stopped unless allowed/],
  ];
  for (const [args, rest, says, way] of want) {
    const top = folder();
    const made = map(["new", top, ...args]);
    assert.equal(made.status, 0, made.stderr);
    const m = read(top);
    assert.equal(mapProblem(m), null, "what it wrote reads as a map");
    assert.deepEqual([m.gatecheck_map, m.folders, m.rest], [1, [], rest]);
    assert.match(made.stdout, says);
    assert.match(made.stdout, way);
    assert.match(made.stdout, /The owner of the code gives the answers: the client for the client's code, the developer for the developer's own\./);
    assert.equal(made.stdout.includes(`Fingerprint: ${mapFingerprint(m)}`), true);
    const before = readFileSync(join(top, MAP_FILE), "utf8");
    const again = map(["new", top, "--rest", "change"]);
    assert.equal(again.status, 2);
    assert.match(again.stderr, /is already there\. It was left untouched\./);
    assert.equal(readFileSync(join(top, MAP_FILE), "utf8"), before);
  }
  const top = folder();
  for (const bad of [["new", top, "--rest", "everything"], ["new", top, "--contact", "someone@example.test"], ["new", join(top, "not-there")], ["new", top, "--folder", "x"], ["nothing"], []]) {
    assert.equal(map(bad).status, 2, bad.join(" "));
    assert.equal(existsSync(join(top, MAP_FILE)), false);
  }
});

test("`check` says what is wrong in plain words, or which way the map starts, the folders that fall under the rest, and the links that lead from an open part into a closed one or out of the project", () => {
  const top = folder();
  for (const path of ["web/index.html", "docs/readme.md", "data/customers/list.csv", "src/apply.ts", "tools/run.sh", ".git/HEAD"]) {
    mkdirSync(join(top, path, ".."), { recursive: true });
    writeFileSync(join(top, path), "x\n");
  }
  symlinkSync("../data/customers", join(top, "web/link-in"));
  symlinkSync("../docs/readme.md", join(top, "web/link-docs"));
  symlinkSync("../src/apply.ts", join(top, "docs/link-src"));
  symlinkSync(tmpdir(), join(top, "src/link-out"));
  const none = map(["check", top]);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /is not there\. Start one with: node (?:gate\/)?scripts\/map\.ts new /);

  const allowed = { gatecheck_map: 1, folders: [{ path: "data/customers/", ai: "no" }, { path: "docs/", ai: "only", may: "read" }, { path: "payments/", ai: "ask", contact: "The owner of the code" }], rest: { ai: "only", may: "change" } };
  writeFileSync(join(top, MAP_FILE), JSON.stringify(allowed));
  const ok = map(["check", top]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /^Everything is allowed, except: "data\/customers\/" \(stopped\), "docs\/" \(read only\), "payments\/" \(stopped until it is approved\)\.$/m);
  assert.match(ok.stdout, /^The rest \(everything the list does not name\): "Yes, but only this\." Today: read and change\.$/m);
  assert.match(ok.stdout, /^ {2}1\. "data\/customers\/": "No AI on our code\." Today: stopped\.$/m);
  assert.match(ok.stdout, /^ {2}3\. "payments\/": "Ask us first\." Today: stopped until it is approved\. Who to ask: The owner of the code\.\n {5}NOTE: nothing stands at this path today\./m);
  assert.match(ok.stdout, /Nobody has agreed to this map yet/);
  assert.match(ok.stdout, /Folders at the top of the project that the map does not name \(3\)\. The rest's answer holds for them, today read and change:\n {2}src\/\n {2}tools\/\n {2}web\/\n/);
  assert.match(ok.stdout, /Links that lead from an open part into a closed one \(2\)\. The hook follows a link before it decides, so a call through one of these is refused:/);
  assert.match(ok.stdout, /^ {2}web\/link-in stands in a part that is read and change, and leads into a part that is stopped$/m);
  assert.match(ok.stdout, /^ {2}web\/link-docs stands in a part that is read and change, and leads into a part that is read only$/m);
  assert.equal(ok.stdout.includes("docs/link-src stands"), false, "a link from a read-only part into an open one crosses nothing");
  assert.match(ok.stdout, /Links that lead out of the project \(1\)\..*\n {2}src\/link-out\n/);
  assert.match(ok.stdout, /Not walked: \.git\. Not shown: what an agent did\./);

  // The other direction, with an agreement.
  writeFileSync(join(top, MAP_FILE), JSON.stringify({ gatecheck_map: 1, agreed: approval, folders: [{ path: "web/", ai: "only", may: "change" }], rest: { ai: "no" } }));
  const stopped = map(["check", top]);
  assert.equal(stopped.status, 0);
  assert.match(stopped.stdout, /^Everything is stopped, except: "web\/" \(read and change\)\.$/m);
  assert.match(stopped.stdout, /^Agreed by the owner of the code, on 2026-12-01\.$/m);
  assert.match(stopped.stdout, /^ {2}web\/link-in stands in a part that is read and change, and leads into a part that is stopped$/m);
  assert.match(stopped.stdout, /does not name \(4\)\. The rest's answer holds for them, today stopped:/);

  // What is wrong, said in plain words, with exit 1.
  const wrong: [string, RegExp][] = [
    ["{ not JSON", /is not valid JSON .*\nA map that cannot be read closes every folder/],
    [JSON.stringify({ gatecheck_map: 1, folders: [] }), /does not read: "rest" is missing: say what holds for everything the list does not name\./],
    [JSON.stringify({ gatecheck_map: 1, folders: [{ path: "/etc/", ai: "no" }], rest: { ai: "no" } }), /entry 1 of "folders": its path cannot be used: it does not start at the top of the project/],
    [JSON.stringify({ gatecheck_map: 1, folders: [{ path: "a/", ai: "ask" }], rest: { ai: "no" } }), /"contact" is missing or too long: write who to ask, as a role/],
    [JSON.stringify({ gatecheck_map: 2, folders: [], rest: { ai: "no" } }), /"gatecheck_map" is not 1/],
  ];
  for (const [text, says] of wrong) {
    writeFileSync(join(top, MAP_FILE), text);
    const r = map(["check", top]);
    assert.equal(r.status, 1, text);
    assert.match(r.stdout + r.stderr, says);
    assert.match(r.stdout + r.stderr, /closes every folder/);
  }
});

test("`approve` writes an approval into a folder that says `Ask us first.`, and into no other; `fingerprint` prints the map's own", () => {
  const top = folder();
  const start = { gatecheck_map: 1, folders: [{ path: "payments/", ai: "ask", contact: "The owner of the code" }, { path: "docs/", ai: "only", may: "read" }], rest: { ai: "ask", contact: "The owner of the code" } };
  writeFileSync(join(top, MAP_FILE), JSON.stringify(start));
  const before = mapFingerprint(start);
  const printed = map(["fingerprint", top]);
  assert.equal(printed.status, 0);
  assert.equal(printed.stdout.split("\n")[0], before);
  assert.match(printed.stdout, /It does not show that an agent was held to it\./);

  // Refused, and the file is as it was: a folder that is not on the list, one with another answer, a name in
  // place of a role, a day that is not a day, an end that is not a moment, neither or both of --folder and --rest.
  const text = readFileSync(join(top, MAP_FILE), "utf8");
  for (const [args, says] of [
    [["--folder", "src", "--by", "the owner of the code", "--on", "2026-12-15"], /"src" is not on the map's list\. Add it first, with "ai": "ask"\./],
    [["--folder", "docs", "--by", "the owner of the code", "--on", "2026-12-15"], /The answer for "docs" is "Yes, but only this\.", and only "Ask us first\." takes an approval\./],
    [["--folder", "payments", "--by", "someone@example.test", "--on", "2026-12-15"], /"by" holds an address: write a role, not a name or an address/],
    [["--folder", "payments", "--by", "the owner of the code", "--on", "15 December"], /"on" is not a day written as YYYY-MM-DD/],
    [["--folder", "payments", "--by", "the owner of the code", "--on", "2026-12-15", "--until", "2026-12-31"], /"until" is not a moment in UTC written as YYYY-MM-DDTHH:MM:SSZ/],
    [["--by", "the owner of the code", "--on", "2026-12-15"], /usage:/],
    [["--folder", "payments", "--rest", "--by", "the owner of the code", "--on", "2026-12-15"], /usage:/],
    [["--folder", "payments", "--on", "2026-12-15"], /usage:/],
  ] as [string[], RegExp][]) {
    const r = map(["approve", top, ...args]);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stderr, says);
    assert.equal(readFileSync(join(top, MAP_FILE), "utf8"), text, "the map was left untouched");
  }

  const done = map(["approve", top, "--folder", "payments", "--by", "the owner of the code", "--on", "2026-12-15", "--until", "2999-01-01T00:00:00Z"]);
  assert.equal(done.status, 0, done.stderr);
  const after = read(top);
  assert.equal(mapProblem(after), null);
  assert.deepEqual(after.folders[0], { path: "payments/", ai: "ask", contact: "The owner of the code", approval: { by: "the owner of the code", on: "2026-12-15", until: "2999-01-01T00:00:00Z" } });
  assert.deepEqual(after.folders[1], start.folders[1], "nothing else in the map changed");
  assert.match(done.stdout, /an approval for "payments", by the owner of the code, on 2026-12-15, until 2999-01-01T00:00:00Z\.\nToday that part is: read and change\./);
  assert.match(done.stdout, /This command wrote down an approval\. It does not know whether it was given/);
  assert.equal(done.stdout.includes(`Fingerprint before: ${before}`) && done.stdout.includes(`Fingerprint now:    ${mapFingerprint(after)}`), true);
  assert.notEqual(mapFingerprint(after), before, "an approval gives the map another fingerprint");
  // The rest takes one too, with no end.
  const rest = map(["approve", top, "--rest", "--by", "the owner of the code", "--on", "2026-12-15"]);
  assert.equal(rest.status, 0, rest.stderr);
  assert.deepEqual(read(top).rest.approval, { by: "the owner of the code", on: "2026-12-15" });
  assert.match(rest.stdout, /an approval for the rest, by the owner of the code, on 2026-12-15, with no end\./);
  assert.match(map(["check", top]).stdout, /^Everything is allowed, except: "docs\/" \(read only\)\.$/m);
});

test("the example (examples/folder-map/): the map reads, and through the real hook a call in the folder it opens is let through, to read and to change, the rest may be read and not changed, and the closed folders are refused until one is approved", () => {
  const dir = fileURLToPath(new URL("../examples/folder-map/", import.meta.url));
  const example = JSON.parse(readFileSync(join(dir, MAP_FILE), "utf8"));
  assert.equal(mapProblem(example), null);
  assert.equal(direction(example).sentence, 'Everything is allowed to read and nothing to change, except: "data/customers/" (stopped), "src/payments/" (stopped until it is approved), "website/texts/" (read and change).');
  assert.deepEqual(example.folders.map((f: Json) => ANSWER_WORDS[f.ai as keyof typeof ANSWER_WORDS]), ["No AI on our code.", "Ask us first.", "Yes, but only this."]);
  // A throwaway project with the example's map at its top and the example's config beside the project.
  const root = folder(), top = join(root, "project"), cfgAt = join(root, "hook-config.json");
  for (const path of ["data/customers/list.csv", "src/payments/pay.ts", "src/apply.ts", "website/texts/home.md", "README.md"]) {
    mkdirSync(join(top, path, ".."), { recursive: true });
    writeFileSync(join(top, path), "hello\n");
  }
  mkdirSync(join(top, ".git"));
  cpSync(join(dir, MAP_FILE), join(top, MAP_FILE));
  writeFileSync(cfgAt, JSON.stringify({ ...JSON.parse(readFileSync(join(dir, "hook-config.json"), "utf8")), map: join(top, MAP_FILE), state: join(root, "state") }));
  const call = (tool_name: string, tool_input: Json): string => {
    const r = node("agent-hook.ts", [cfgAt], JSON.stringify({ session_id: "s1", hook_event_name: "PreToolUse", cwd: top, tool_name, tool_input }));
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim() ? `${JSON.parse(r.stdout).hookSpecificOutput.permissionDecision}: ${JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason}` : "through";
  };
  const at = (path: string) => join(top, path);
  // Let through.
  assert.equal(call("Read", { file_path: at("website/texts/home.md") }), "through");
  assert.equal(call("Edit", { file_path: at("website/texts/home.md"), old_string: "hello", new_string: "hi" }), "through");
  assert.equal(call("Write", { file_path: at("website/texts/new.md"), content: "x" }), "through");
  assert.equal(call("Read", { file_path: at("src/apply.ts") }), "through");
  assert.equal(call("Bash", { command: "cat README.md" }), "through");
  assert.equal(call("Grep", { pattern: "hello", path: at("website") }), "through");
  // Refused, in the map's words.
  assert.match(call("Edit", { file_path: at("src/apply.ts"), old_string: "hello", new_string: "hi" }), /^deny: Gatecheck refused this call: the client's answer for this part of the project, which the map does not name, is "Yes, but only this\.", and that is reading\./);
  assert.match(call("Read", { file_path: at("data/customers/list.csv") }), /^deny: Gatecheck refused this call: the client's answer for "data\/customers\/" is "No AI on our code\." Reason given: Customer data is personal data\./);
  assert.match(call("Bash", { command: "cat data/customers/list.csv" }), /^deny: .*No AI on our code/);
  assert.match(call("Read", { file_path: at("src/payments/pay.ts") }), /^deny: .*the client's answer for "src\/payments\/" is "Ask us first\.", and the map holds no approval that counts today\..*Who to ask: The owner of the code\./);
  assert.match(call("Grep", { pattern: "hello" }), /^deny: /);
  assert.match(call("Edit", { file_path: at(MAP_FILE), old_string: "no", new_string: "only" }), /^deny: .*an agent never changes the map or its own settings/);
  // The owner of the code approves the payments folder: the same calls are let through.
  assert.equal(map(["approve", top, "--folder", "src/payments", "--by", "the owner of the code", "--on", "2026-12-15", "--until", "2999-01-01T00:00:00Z"]).status, 0);
  assert.equal(call("Read", { file_path: at("src/payments/pay.ts") }), "through");
  assert.equal(call("Edit", { file_path: at("src/payments/pay.ts"), old_string: "hello", new_string: "hi" }), "through");
  assert.match(call("Read", { file_path: at("data/customers/list.csv") }), /^deny: /, "an approval for one folder opens no other");
});

test("the page of limits says, word for word and between its marks, what the map does not stop and what the rules in the settings do not stop; the example's page holds the three answers, links to that page, and both use honest words", () => {
  const page = readFileSync(new URL("../examples/folder-map/README.md", import.meta.url), "utf8");
  // The page of limits: under the export's overlay in this repository, at the top in the public copy.
  const limits = readFileSync(["../../scripts/open-export/overlay/docs/what-does-not-work-yet.md", "../../docs/what-does-not-work-yet.md"].map((to) => new URL(to, import.meta.url)).find((at) => existsSync(at))!, "utf8");
  const flat = page.replace(/\s+/g, " ");
  const block = (mark: string) => limits.match(new RegExp(`<!-- ${mark} -->\\n([\\s\\S]*?)<!-- /${mark} -->`))?.[1].trimEnd().split("\n");
  assert.equal(MAP_DOES_NOT_STOP.length, 11);
  assert.deepEqual(block("map-limits"), MAP_DOES_NOT_STOP.map((s) => `- ${s}`));
  assert.deepEqual(block("deny-limits"), DENY_LIMITS.map((s) => `- ${s}`));
  assert.equal(page.includes("](../../../docs/what-does-not-work-yet.md)"), true, "the example's page links to the page of limits");
  for (const words of Object.values(ANSWER_WORDS)) assert.equal(page.includes(`| ${words} |`), true, words);
  assert.equal(flat.includes("The owner of the code gives the answers:** the client for the client's code, the developer for the developer's own."), true);
  assert.equal(limits.replace(/\s+/g, " ").includes(`was read on ${DENY_DOCS_READ_ON}`), true);
  assert.equal(page.includes("Everything is stopped, except: ...") && page.includes("Everything is allowed, except: ..."), true, "both ways a map starts are on the page");
  assert.match(page, /^Test mode only\./m);
  // Never: these words, another company, a number or a customer that was not run or is not there.
  assert.equal(/\b(secure|secured|guaranteed?|prevents?|proof that|sovereign|self-replicating|monopoly|AINRA)\b/i.test(page), false, "honest words only, and never call agents by the words scripts/check.sh forbids");
  assert.equal(/\b(secure|secured|guaranteed?|prevents?|proof that|sovereign|self-replicating|monopoly|AINRA)\b/i.test(limits), false, "the page of limits uses honest words only, and never call agents by the words scripts/check.sh forbids");
  for (const text of MAP_DOES_NOT_STOP) assert.equal(/\b(secure|guaranteed?|prevents?|proof that)\b/i.test(text), false, text);
  // What the page says was run is between two marks, so that the live run can be written in and nothing else moves.
  assert.match(limits, /<!-- live-run -->\n[\s\S]+\n<!-- \/live-run -->/);
  assert.match(limits, /Neither wall is enough without the other\./);
});

test("the free part does not lean on the paid part: the map, its reader of calls, its command and the settings import neither the client's page nor the record", () => {
  for (const file of ["../src/map.ts", "../src/map-calls.ts", "../src/project-settings.ts", "../scripts/map.ts", "../scripts/project-settings.ts", "../src/hook.ts", "../src/hook-file.ts", "../scripts/agent-hook.ts", "../scripts/agent-hook.mjs"]) {
    const text = readFileSync(new URL(file, import.meta.url), "utf8");
    const imports = [...text.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
    assert.equal(imports.some((i) => /client-answer|client-report/.test(i)), false, `${file} imports ${imports.join(", ")}`);
  }
});
