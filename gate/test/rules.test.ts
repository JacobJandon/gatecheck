// The record names the rules it ran under: the fingerprint of the hook's rules (src/rules.ts), written by
// the real hook command into every line, counted by the record, and the rules themselves in a record only when the
// developer names their file and the log names their fingerprint.
//
// The hook is started here the way a coding agent starts it: one process for each call, the call as JSON on its
// input. The calls are built by hand. For Codex, Cursor and Gemini CLI they are the documented shapes in
// test/fixtures/agents/, and none of those three was run against the real tool.
//
// test/fixtures/before-rules/ holds two logs and a record that the hook and the report command wrote on 13 December
// 2026, as they were before a line named its rules, with a key that was made for that run and deleted: five calls under the ready
// rules file for a client who bans AI changes, in a scratch folder. The files are kept as they were written. They
// are there to show that lines and a record signed before a line named its rules read exactly as they did.
//
// WHAT THIS DOES NOT SHOW. That a fingerprint in a line is true: whoever holds the key can write any value into a
// line and sign it. That the hook was started for every call. The canonical form was not run against the test
// vectors of RFC 8785.
// SINCE 15 DECEMBER 2026 the tests of this file that make a record are in the file of the same name ending
// -record.test.ts, word for word. They need the half that makes a record, which is not in the open set. What the
// words above say of a made record is held there, and here only what needs no record made.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NOW } from "./support.ts";
import { loadOrCreateReportKey, publicBytes, verifyLines } from "../src/lines.ts";
import { canonicalJson, canonicalRules, fingerprintOfCanonical, isRulesFingerprint, rulesFingerprint } from "../src/rules.ts";
import { hybridPublic } from "../src/hybrid.ts";

type Json = Record<string, any>;
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const json = (path: string): Json => JSON.parse(readFileSync(at(path), "utf8"));
const node = (script: string, args: string[], input?: string) => spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", at(`../scripts/${script}`), ...args], { encoding: "utf8", ...(input === undefined ? {} : { input }) });
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const lines = (path: string): Json[] => (existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

const example = json("../examples/replay/claude-code-config.json"), ban = json("../examples/ban-ai-changes/hook-config.json");
const A = rulesFingerprint(example), B = rulesFingerprint(ban);
/** The fingerprint of the ready rules file for a client who bans AI changes, as its README section prints it. */
const BAN_FINGERPRINT = "513d6881de756e7fe3e178a361ec474cae5f770000c9a3c52dd42618ffd6cb8b";
/** The fingerprint of the ready rules file for a tester, with its placeholder scope, as its README section prints it. */
const PENTEST_FINGERPRINT = "a5a2867d85f6094238ccadc5b0951bb10076674aa3d311ee47e88e69c7d9d5d2";

/** A folder with a hook config in it. `write` puts another config in its place: the hook reads it anew for each call. */
function setup(rules: Json, extra: Json = {}) {
  const dir = mkdtempSync(join(tmpdir(), "gate-rules-")), state = join(dir, "state"), configAt = join(dir, "hook-config.json");
  const write = (r: Json, more: Json = {}) => writeFileSync(configAt, JSON.stringify({ policy: r.policy, tools: r.tools, state, ...more }));
  write(rules, extra);
  /** One call through the real hook command, in Claude Code's shape. */
  const call = (tool: string, input: Json, id: string) => {
    const r = node("agent-hook.ts", [configAt], JSON.stringify({ session_id: "rules-session", hook_event_name: "PreToolUse", tool_name: tool, tool_input: input, tool_use_id: id, cwd: dir }));
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, "");
    return r.stdout;
  };
  return { dir, state, configAt, write, call, calls: () => lines(join(state, "calls.jsonl")), decisions: () => lines(join(state, "decisions.jsonl")) };
}
/** A value with the keys of every object in it in the opposite order. */
const reversed = (v: unknown): unknown => (Array.isArray(v) ? v.map(reversed) : typeof v === "object" && v !== null ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reversed(x)])) : v);

test("the fingerprint: the same rules give the same fingerprint whatever the order of the keys or the spacing of the file; any change to `policy` or `tools` gives another; `state`, a passport, a key file and the other members of a config that are not rules do not", () => {
  // The canonical form, spelled out: keys sorted at every depth, no white space, lists in their own order.
  assert.equal(canonicalJson({ b: 1, a: [{ d: null, c: "x y" }, true], "": -0 }), '{"":0,"a":[{"c":"x y","d":null},true],"b":1}');
  // A rules file may hold any JSON: a fraction and a key that is not ASCII are spelled, not refused.
  assert.equal(canonicalJson({ é: 1.5, a: "ü\n" }), '{"a":"ü\\n","é":1.5}');
  for (const notJson of [undefined, Number.NaN, Number.POSITIVE_INFINITY, () => 1, { a: undefined }, 10n]) assert.throws(() => canonicalJson(notJson), /not JSON|not finite/, String(notJson));
  for (const notRules of [{}, { policy: {} }, { tools: [] }, { policy: "x", tools: [] }, { policy: {}, tools: {} }, null, []]) assert.throws(() => canonicalRules(notRules as never), /rules are a "policy"/);
  // What is hashed is `policy` and `tools` and nothing else (this config has no `repository` rule; repository.test.ts
  // has the rule's part), and the fingerprint is the SHA-256 of that text, in hex.
  const text = canonicalRules(example);
  assert.equal(text, canonicalJson({ policy: example.policy, tools: example.tools }));
  assert.ok(text.startsWith('{"policy":{') && !/[\n\t]/.test(text) && !text.includes("_about"));
  assert.equal(A, sha256(text));
  assert.equal(A, fingerprintOfCanonical(text));
  assert.ok(isRulesFingerprint(A) && /^[0-9a-f]{64}$/.test(A));
  for (const not of [A.slice(1), A.toUpperCase(), `${A}0`, "", 12, null, undefined, { fingerprint: A }]) assert.equal(isRulesFingerprint(not), false, String(not));

  // The same rules, written another way: the keys in the opposite order at every depth, and the file spaced out.
  assert.notEqual(JSON.stringify(reversed(example)), JSON.stringify(example), "the keys really are in another order");
  assert.equal(rulesFingerprint(reversed(example) as Json), A);
  assert.equal(rulesFingerprint(JSON.parse(JSON.stringify(example, null, 4))), A);
  assert.equal(rulesFingerprint(JSON.parse(`{\n\t"tools" : ${JSON.stringify(example.tools, null, "\t")} ,\r\n  "policy":${JSON.stringify(reversed(example.policy))}\n}`)), A);

  // Any change to the policy or to a rule gives another fingerprint, and each change its own.
  const copy = (): Json => JSON.parse(JSON.stringify(example));
  const changes: [string, (c: Json) => void][] = [
    ["the policy refuses where it asked", (c) => void (c.policy.destructive = "refuse")],
    ["a limit of the policy is another number", (c) => void (c.policy.maxActionsPerHour += 1)],
    ["the policy has one member more", (c) => void (c.policy.note = "x")],
    ["the policy has one member fewer", (c) => void delete c.policy.maxActionsPerHour],
    ["a rule's label has one letter more", (c) => void (c.tools[3].label += "s")],
    ["a rule's pattern has one character fewer", (c) => void (c.tools[3].when.matches = c.tools[3].when.matches.slice(0, -1))],
    ["a rule lets through what it sent to a person", (c) => void (c.tools[3].decision = "allow")],
    ["a rule is for another tool", (c) => void (c.tools[11].tool = "MultiEdit")],
    ["a rule is taken out", (c) => void c.tools.splice(3, 1)],
    ["a rule is added", (c) => void c.tools.push({ tool: "Task", kind: "destructive", label: "starts a sub-agent" })],
    ["two rules change places (the first rule that holds decides)", (c) => void ([c.tools[0], c.tools[1]] = [c.tools[1], c.tools[0]])],
    ["a rule reads the command another way", (c) => void (c.tools[0].when.shell = false)],
  ];
  const seen = new Map<string, string>([[A, "the rules as they are"]]);
  for (const [what, change] of changes) {
    const c = copy();
    change(c);
    const f = rulesFingerprint(c);
    assert.equal(seen.has(f), false, `${what}: the same fingerprint as ${seen.get(f)}`);
    seen.set(f, what);
  }
  assert.equal(seen.size, changes.length + 1);

  // What is not in it: where the hook keeps its files, the passport and where it is fetched, the key file, the
  // console's address and token, the witness, the registrar, and the settings that are not rules.
  const others: Json = {
    state: "/home/someone/.gate-state", directory: "/path/directory.json", roots: "/path/roots.json", freshness: "F1",
    passport: { file: "/path/passport.json", refresh: { url: "https://registrar.test/v1/passports/x/present" } },
    reportKey: "/path/client-report-key.json", report: { url: "https://console.test/v1/guard", token: "tok_not_a_real_one", commands: true },
    witness: { url: "https://witness.test/v1/witness/heads" }, registrarHeads: { url: "https://registrar.test/v1" },
    logArguments: false, requirePassport: true, testClockSeconds: NOW, callerField: "caller", _about: "a comment beside the rules", anything: [1, 2, 3],
  };
  for (const [name, value] of Object.entries(others)) assert.equal(rulesFingerprint({ ...example, [name]: value }), A, `${name} is not in the fingerprint`);
  assert.equal(rulesFingerprint({ ...others, policy: example.policy, tools: example.tools }), A, "nor all of them at once");
  for (const value of Object.values(others)) if (typeof value === "string") assert.equal(canonicalRules({ ...others, policy: example.policy, tools: example.tools }).includes(value), false, `${value} is not in what is hashed`);
});

test("rules-fingerprint.ts prints the fingerprint of a rules file: the same value for the file spelled two ways with a state folder and a passport added; --canonical prints the text it is the SHA-256 of; a file that is not rules is refused with exit 2", () => {
  const dir = mkdtempSync(join(tmpdir(), "gate-rules-cmd-"));
  const one = join(dir, "one.json"), two = join(dir, "two.json");
  writeFileSync(one, JSON.stringify(example));
  writeFileSync(two, JSON.stringify({ state: join(dir, "state"), passport: { file: join(dir, "passport.json") }, requirePassport: true, ...(reversed(example) as Json) }, null, 3));
  const a = node("rules-fingerprint.ts", [one]), b = node("rules-fingerprint.ts", [two]);
  assert.deepEqual([a.status, a.stderr, b.status, b.stderr], [0, "", 0, ""]);
  assert.equal(a.stdout.split("\n")[0], A, "the fingerprint, on a line of its own, first");
  assert.equal(b.stdout.split("\n")[0], A);
  assert.match(a.stdout, /its policy and its 13 tool rules, in their canonical form \(keys sorted, no white space\), SHA-256, in hex\./);
  // What it does not cover and what it does not show are printed beside it.
  assert.match(a.stdout, /^Not covered: every other member of the file \(state, directory, roots, passport, reportKey, report, witness, registrarHeads, logArguments, requirePassport\)\.$/m);
  assert.match(a.stdout, /It does not show that the hook was started for every call, and whoever sets the rules can change them between sessions/);
  // The text the fingerprint is taken over, with no line feed after it: its SHA-256 by any tool is the fingerprint.
  const c = node("rules-fingerprint.ts", [two, "--canonical"]);
  assert.deepEqual([c.status, c.stderr], [0, ""]);
  assert.equal(c.stdout, canonicalRules(example));
  assert.equal(sha256(c.stdout), A);
  assert.equal(c.stdout.includes(dir), false, "no path of the config is in it");
  // Refused: no file, two files, a flag it does not know, a file that is not there, not JSON, and JSON that is not rules.
  const notJson = join(dir, "not.json"), notRules = join(dir, "not-rules.json");
  writeFileSync(notJson, "{ policy: ");
  writeFileSync(notRules, JSON.stringify({ policy: example.policy }));
  for (const args of [[], [one, two], [one, "--hex"], [join(dir, "missing.json")], [notJson], [notRules]]) {
    const r = node("rules-fingerprint.ts", args);
    assert.equal(r.status, 2, args.join(" "));
    assert.equal(r.stdout, "", "nothing that could be taken for a fingerprint");
    assert.ok(r.stderr.trim().length > 0);
  }
});

test("the ready rules file for a client who bans AI changes has one fixed fingerprint, the one its README section prints; a hook config made from it, with a state folder and the off switch added, has the same", () => {
  assert.equal(B, BAN_FINGERPRINT);
  assert.equal(rulesFingerprint({ policy: ban.policy, tools: ban.tools, state: "/path/gate-state", directory: "/path/directory.json", roots: "/path/roots.json", passport: { file: "/path/passport.json" }, requirePassport: true, logArguments: false }), BAN_FINGERPRINT);
  assert.equal(node("rules-fingerprint.ts", [at("../examples/ban-ai-changes/hook-config.json")]).stdout.split("\n")[0], BAN_FINGERPRINT);
  // The pages that have a section on that rules file: the hook's own README (not part of the open export), and the
  // export's page under docs/ (in the private repository under scripts/open-export/overlay/docs, in the export under
  // docs/). Each one that is here is read; at least one is.
  const readmes = ["../README.md", "../../scripts/open-export/overlay/docs/what-is-in-it.md", "../../docs/what-is-in-it.md"].map(at)
    .filter((path) => existsSync(path) && /^##+ A client who bans AI changes$/m.test(readFileSync(path, "utf8")));
  assert.ok(readmes.length >= 1, "a page with a section on that rules file");
  for (const path of readmes) {
    const readme = readFileSync(path, "utf8");
    const section = /^##+ A client who bans AI changes\n([\s\S]*?)(?:^##+ |$(?![\s\S]))/m.exec(readme);
    assert.ok(section, `${path}: the section on that rules file`);
    assert.ok(section![1].includes(`\`${BAN_FINGERPRINT}\``), `${path}: the section prints the fingerprint, whole`);
    assert.deepEqual(section![1].match(/\b[0-9a-f]{64}\b/g), [BAN_FINGERPRINT], `${path}: once, and the section prints no other value that could be taken for it`);
    // The limit is said where the value is printed.
    assert.match(section![1], /does\s+not\s+show\s+that\s+the\s+hook\s+was\s+started\s+for\s+every\s+call/, path);
  }
});

test("the ready rules file for a tester with a scope has one fixed fingerprint as it is, the one its README section prints; filling in the scope gives another, and the same scope gives the same one again", () => {
  const pentest = json("../examples/pentest-scope/hook-config.json");
  assert.equal(rulesFingerprint(pentest), PENTEST_FINGERPRINT);
  assert.equal(rulesFingerprint({ policy: pentest.policy, tools: pentest.tools, state: "/path/gate-state", logArguments: false }), PENTEST_FINGERPRINT);
  assert.equal(node("rules-fingerprint.ts", [at("../examples/pentest-scope/hook-config.json")]).stdout.split("\n")[0], PENTEST_FINGERPRINT);
  // The scope list is part of the rules: a tester's own scope has its own fingerprint.
  const filled = (list: string[]) => ({ policy: pentest.policy, tools: pentest.tools.map((t: Json) => (t.when?.outsideScope ? { ...t, when: { ...t.when, outsideScope: list } } : t)) });
  const mine = rulesFingerprint(filled(["app.client.test", "10.20.0.0/16"]));
  assert.notEqual(mine, PENTEST_FINGERPRINT);
  assert.equal(rulesFingerprint(filled(["app.client.test", "10.20.0.0/16"])), mine);
  assert.notEqual(rulesFingerprint(filled(["app.client.test", "10.20.0.0/15"])), mine, "one bit of the scope wider is another fingerprint");
  assert.notEqual(rulesFingerprint(filled(["10.20.0.0/16", "app.client.test"])), mine, "the order of the list is part of it too: the same entries in another order read as a change");
  // The list stands twice in the file (shell commands, and the URL a fetch is given). Filled in at one place only, the value is yet another.
  assert.notEqual(rulesFingerprint({ policy: pentest.policy, tools: pentest.tools.map((t: Json, i: number) => (i === 0 ? { ...t, when: { ...t.when, outsideScope: ["app.client.test", "10.20.0.0/16"] } } : t)) }), mine);
  // The page beside the rules file, which is the public one, and the hook's own README where it is there.
  const readmes = ["../README.md", "../examples/pentest-scope/README.md"].map(at)
    .filter((path) => existsSync(path) && /^##+ A tester with a scope$/m.test(readFileSync(path, "utf8")));
  assert.ok(readmes.includes(at("../examples/pentest-scope/README.md")), "the page beside the rules file has a section on it");
  for (const path of readmes) {
    const section = /^##+ A tester with a scope\n([\s\S]*?)(?:^##+ |$(?![\s\S]))/m.exec(readFileSync(path, "utf8"));
    assert.ok(section, `${path}: the section on that rules file`);
    assert.ok(section![1].includes(`\`${PENTEST_FINGERPRINT}\``), `${path}: the section prints the fingerprint, whole`);
    assert.deepEqual(section![1].match(/\b[0-9a-f]{64}\b/g), [PENTEST_FINGERPRINT], `${path}: once, and the section prints no other value that could be taken for it`);
    // The limits are said where the value is printed.
    assert.match(section![1], /Your\s+fingerprint\s+will\s+be\s+another\s+one/, path);
    assert.match(section![1], /does\s+not\s+show\s+that\s+the\s+hook\s+was\s+started\s+for\s+every\s+call/, path);
    assert.match(section![1], /It\s+reads\s+the\s+text\s+of\s+a\s+command\.\s+It\s+does\s+not\s+watch\s+what\s+runs\./, path);
  }
});

test("the hook command writes the fingerprint into every line it writes: the call's line and the decision's, and the refusal of a switched-off agent; with `logArguments: false` the value is the same and no argument is beside it; every line is signed and the chain holds; another session under the same rules writes the same value", () => {
  const SECRET = "RULES-SECRET-5150";
  const session = (extra: Json) => {
    const s = setup(example, extra);
    assert.equal(s.call("Read", { file_path: `/work/${SECRET}/notes.md` }, "toolu_rules01"), "", "an unmarked call: no opinion");
    assert.match(s.call("Bash", { command: `rm -rf ${SECRET}-build` }, "toolu_rules02"), /"permissionDecision":"ask"/);
    return s;
  };
  const kept = session({}), bare = session({ logArguments: false });
  for (const [s, keep] of [[kept, true], [bare, false]] as const) {
    const calls = s.calls(), decisions = s.decisions();
    assert.deepEqual([calls.length, decisions.length], [2, 1]);
    for (const line of [...calls, ...decisions]) assert.equal(line.rules, A, "the fingerprint of the rules in the config, and of nothing else in it");
    // The fingerprint is no text of the call: with the arguments left out, the lines hold it and nothing of the call.
    const all = readFileSync(join(s.state, "calls.jsonl"), "utf8") + readFileSync(join(s.state, "decisions.jsonl"), "utf8");
    assert.equal(all.includes(SECRET), keep, keep ? "by default the lines keep the arguments, as before" : "with logArguments: false no argument is kept");
    if (!keep) for (const line of [...calls, ...decisions]) assert.equal(line.arguments_kept, false);
    // Signed as written, with the new member inside what is signed.
    const key = hybridPublic(loadOrCreateReportKey(join(s.state, "client-report-key.json")).secret);
    for (const log of ["calls", "decisions"] as const) {
      const chain = verifyLines(readFileSync(join(s.state, `${log}.jsonl`), "utf8"), log, key);
      assert.deepEqual([chain.verified, chain.unsigned, chain.break], [log === "calls" ? 2 : 1, 0, null], log);
    }
    const raw = readFileSync(join(s.state, "calls.jsonl"), "utf8").split("\n")[0];
    assert.equal(verifyLines(raw.replace(A, B) + "\n", "calls", key).break?.problem, "changed", "a fingerprint changed in a signed line breaks the chain there");
  }
  assert.notEqual(kept.state, bare.state);

  // The off switch: a switched-off agent is refused a harmless call, and that line names the rules too.
  const off = setup(example, { directory: at("../specimens/directory.json"), roots: at("../specimens/roots.json"), passport: { file: at("../specimens/bundle-revoked.json") }, testClockSeconds: NOW });
  assert.match(off.call("Read", { file_path: "/work/notes.md" }, "toolu_rules03"), /was switched off by its owner/);
  assert.deepEqual(off.decisions().map((d) => [d.decision, d.passport, d.rules]), [["refuse", "failed: revoked", A]]);
  assert.equal(off.calls()[0].rules, A, "the passport, the directory and the test clock are not in the fingerprint");

  // The other four agents go through the same lines. Their calls are the documented shapes, built by hand.
  for (const agent of ["codex", "cursor", "gemini", "qwen"] as const) {
    const f = json(`./fixtures/agents/${agent}.json`), s = setup(example);
    for (const input of [f.marked[0].input, f.unmarked[0].input]) {
      const r = node("agent-hook.ts", [s.configAt, "--agent", agent], JSON.stringify({ ...f.base, ...input }));
      assert.ok(r.status === 0 || r.status === 2, `${agent}: ${r.stderr}`);
    }
    const written = [...s.calls(), ...s.decisions()];
    assert.ok(s.calls().length >= 2 && s.decisions().length >= 1, agent);
    for (const line of written) assert.deepEqual([line.coding_agent, line.rules], [agent, A], agent);
  }
});
