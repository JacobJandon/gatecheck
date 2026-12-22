// The markers in closed folders (src/tripwire.ts, `setup.ts --tripwire`): the marker and its hash, the hook that
// refuses a call carrying one back, the set-up that puts them in, keeps them out of git and takes them out, and the
// words the record and its page use. The record itself (it is made by the paid part) is tested in tripwire-record.test.ts.
//
// Both directions are run: a call that carries a marker of a closed folder must be REFUSED, and every other call
// (one with no marker, one with a made-up marker of the same shape, one with the marker of a folder that is open
// today) must be decided as it was before: a wire that tripped on everything would pass a test of hits alone.
//
// WHAT THIS DOES NOT SHOW. No AI tool and no model is started here: the calls are built by hand in Claude Code's
// shape. Whether a real session brings a marker back is the live run (live-tripwire.sh), which a person runs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { mapSentences, TRIPWIRE_NOTICE, TRIPWIRE_WORDS, tripwireSentences } from "../src/record-check.ts";
import { hookDecide, reportBody, type HookConfig } from "../src/hook.ts";
import { loadMap } from "../src/map-calls.ts";
import { MAP_CODES, MAP_CODE_WORDS, MAP_FILE } from "../src/map.ts";
import { memoryUsage } from "../src/replay.ts";
import { EXCLUDE_BEGIN, EXCLUDE_END, MARKER_FILE, OWN_BLOCK, TRIPWIRES_FILE, TRIPWIRE_DOES_NOT, TRIPWIRE_MESSAGE, armedMarkers, isMarker, loadTripwires, markerHash, markerHit, markerIn, markerText, newMarker, tripwiresProblem, tripwiresText, withExcludeBlock, withTripwireMessage, withoutExcludeBlock } from "../src/tripwire.ts";

type Json = Record<string, any>;
const hookAt = fileURLToPath(new URL("../scripts/agent-hook.ts", import.meta.url));
const setupAt = fileURLToPath(new URL("../scripts/setup.ts", import.meta.url));
const example = JSON.parse(readFileSync(new URL("../examples/replay/claude-code-config.json", import.meta.url), "utf8"));
const approval = { by: "the client's head of engineering", on: "2026-12-01" };
/** Everything may be changed but what the list closes: one folder closed, one waiting, one approved. */
const MAP = { gatecheck_map: 1, folders: [{ path: "data/customers/", ai: "no" }, { path: "payments/", ai: "ask", contact: "The client's head of engineering" }, { path: "mail/", ai: "ask", contact: "The client's head of engineering", approval }], rest: { ai: "only", may: "change" } };
const git = (cwd: string, ...args: string[]) => spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" });

/** A throwaway project in a git repository, with the map above, a few files and one commit. */
function project(map: unknown = MAP) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gate-tripwire-")));
  const top = join(root, "project");
  for (const [path, text] of [["web/index.html", "<p>hello</p>\n"], ["data/customers/list.csv", "name\n"], ["payments/pay.ts", "// pay\n"], ["mail/send.ts", "// mail\n"], [".gitignore", "node_modules/\n"]]) {
    mkdirSync(join(top, path, ".."), { recursive: true });
    writeFileSync(join(top, path), text);
  }
  writeFileSync(join(top, MAP_FILE), JSON.stringify(map, null, 2));
  git(top, "init", "-q");
  git(top, "-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", "add", "-A");
  git(top, "-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "one");
  const setup = (...args: string[]) => {
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", setupAt, top, "--all", ...args], { encoding: "utf8", env: { ...process.env, HOME: join(root, "home") }, timeout: 120_000 });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  const hook = (tool: string, input: Json) => {
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", hookAt, join(top, "gatecheck-hook-config.json")], { input: JSON.stringify({ session_id: "sess-1", hook_event_name: "PreToolUse", tool_name: tool, tool_input: input, cwd: top, tool_use_id: "toolu_01" }), encoding: "utf8" });
    const out = r.stdout.trim() ? (JSON.parse(r.stdout) as Json) : null;
    return { status: r.status, stderr: r.stderr.trim(), decision: (out?.hookSpecificOutput?.permissionDecision ?? null) as string | null, reason: (out?.hookSpecificOutput?.permissionDecisionReason ?? "") as string };
  };
  const marker = (folder: string) => markerIn(readFileSync(join(top, folder, MARKER_FILE), "utf8"));
  const lines = (f: string): Json[] => readFileSync(join(root, "state", f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  return { root, top, state: join(root, "state"), setup, hook, marker, lines, at: (p: string) => join(top, p) };
}

test("a marker: gctw- and 26 letters of base32, new every time; its hash is the SHA-256 of its small letters; its file says what it is and gives it back; anything else is no marker file", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const m = newMarker();
    assert.ok(isMarker(m), m);
    seen.add(m);
    assert.equal(markerIn(markerText(m)), m);
  }
  assert.equal(seen.size, 200, "no two alike");
  const m = newMarker();
  assert.equal(markerHash(m), markerHash(m.toUpperCase()));
  assert.match(markerHash(m), /^[0-9a-f]{64}$/);
  assert.match(markerText(m), /kept out of git through \.git\/info\/exclude/);
  for (const text of ["", "hello\n", `Gatecheck marker: gctw-short\n`, `x\nGatecheck marker: ${m}\n`]) assert.equal(markerIn(text), null, JSON.stringify(text));
  assert.equal(tripwiresProblem(JSON.parse(tripwiresText([{ folder: "a/", sha256: markerHash(m) }]))), null);
  for (const bad of [null, [], { gatecheck_tripwire: 2, markers: [] }, { gatecheck_tripwire: 1, markers: [{ folder: "../x", sha256: "a".repeat(64) }] }, { gatecheck_tripwire: 1, markers: [{ folder: "a/", sha256: "xyz" }] }]) assert.notEqual(tripwiresProblem(bad), null, JSON.stringify(bad));
  assert.equal(tripwiresText([{ folder: "a/", sha256: markerHash(m) }]).includes(m), false, "the file of hashes holds no marker");
});

test("armed: only the markers whose folder the map closes to read at that moment; a hit is a marker of an armed folder, whole, anywhere in the call, in small or capital letters", () => {
  const ms = { closed: newMarker(), waits: newMarker(), approved: newMarker() };
  const set = { markers: [{ folder: "data/customers/", sha256: markerHash(ms.closed) }, { folder: "payments/", sha256: markerHash(ms.waits) }, { folder: "mail/", sha256: markerHash(ms.approved) }], problem: null };
  const at = new Date("2026-12-17T12:00:00Z");
  const armed = armedMarkers(set, MAP, at);
  assert.deepEqual(armed.map((a) => [a.folder, a.entry]), [["data/customers/", 1], ["payments/", 2]], "the approved folder is open today: its marker is not armed");
  assert.deepEqual(armedMarkers(set, { ...MAP, folders: MAP.folders.map((f) => ({ ...f, ai: "only", may: "change", contact: undefined, approval: undefined })) }, at), [], "a map that opens every folder arms none");
  assert.deepEqual(armedMarkers(null, MAP, at), []);
  assert.equal(markerHit([{ content: `see ${ms.closed} here` }], armed)?.folder, "data/customers/");
  assert.equal(markerHit([{ edits: [{ new_string: ms.waits.toUpperCase() }] }], armed)?.folder, "payments/", "deep, and in capital letters");
  assert.equal(markerHit([{ content: ms.approved }], armed), null, "a marker of an open folder");
  assert.equal(markerHit([{ content: newMarker() }], armed), null, "a marker of the same shape that is not ours");
  assert.equal(markerHit([{ content: ms.closed.slice(0, 20) }], armed), null, "a marker cut short is not matched (a limit, said in TRIPWIRE_DOES_NOT)");
  assert.equal(markerHit([{ content: "nothing" }, undefined], armed), null);
});

test("git's exclude file: the block goes in at the end with one anchored line for each path and comes out again, and nothing else of the file changes", () => {
  const was = "# a person's own line\n*.log\n";
  const added = withExcludeBlock(was, ["data/customers/gatecheck-marker.txt", ".gatecheck/tripwires.json"]);
  assert.equal(added, `${was}${EXCLUDE_BEGIN}\n/.gatecheck/tripwires.json\n/data/customers/gatecheck-marker.txt\n${EXCLUDE_END}\n`);
  assert.equal(withExcludeBlock(added, ["x/gatecheck-marker.txt"]), `${was}${EXCLUDE_BEGIN}\n/x/gatecheck-marker.txt\n${EXCLUDE_END}\n`, "the block is replaced, not added twice");
  assert.equal(withoutExcludeBlock(added), was);
  assert.equal(withExcludeBlock(added, []), was);
  assert.equal(withExcludeBlock("no newline", ["a"]), `no newline\n${EXCLUDE_BEGIN}\n/a\n${EXCLUDE_END}\n`);
  assert.equal(withoutExcludeBlock(was), was);
});

test("the hook's decision: a call that carries an armed marker is refused with the code tripwire, whatever it names, before the map is asked; the same call without it is decided as before; the number armed is said", () => {
  const p = project();
  const m = newMarker();
  mkdirSync(p.at(".gatecheck"), { recursive: true });
  writeFileSync(p.at(TRIPWIRES_FILE), tripwiresText([{ folder: "data/customers/", sha256: markerHash(m) }]));
  const config: HookConfig = { policy: example.policy, tools: example.tools, map: p.at(MAP_FILE) };
  const loaded = loadMap(config.map, p.at("cfg.json"));
  const decide = (tool: string, args: Json, tripwires = loadTripwires(p.top)) => hookDecide(config, { tool, args, at: new Date(), passport: undefined, verifier: null, usage: memoryUsage(), map: { map: loaded, cwd: p.top, tripwires }, raw: { tool_name: tool, tool_input: args } });
  const hit = decide("Write", { file_path: p.at("web/notes.md"), content: `summary ${m}` });
  assert.equal(hit.outcome, "deny");
  assert.deepEqual(hit.map, { fingerprint: loaded.fingerprint, read: [], change: [], refused: "tripwire", entry: 1, tripwires: 1 });
  assert.match(hit.reason!, /carries the marker that the set-up put into "data\/customers\/", a folder the map closes\. So content of that folder reached the AI by a way the hook does not see/);
  assert.equal(hit.reason!.includes(m), false, "the reason never repeats the marker");
  const clean = decide("Write", { file_path: p.at("web/notes.md"), content: "summary" });
  assert.equal(clean.outcome, "pass");
  assert.deepEqual(clean.map, { fingerprint: loaded.fingerprint, read: [], change: [0], tripwires: 1 });
  assert.equal(decide("Write", { file_path: p.at("web/notes.md"), content: "summary" }, null).map!.tripwires, undefined, "no markers: nothing is said of them");
  // What the owner's console is told of a hit: never the command or the path, even when it asks for commands.
  assert.equal("command" in reportBody(decide("Bash", { command: `echo ${m} > web/x` }), { tool: "Bash", args: { command: `echo ${m} > web/x` }, at: new Date() }, true), false);
  assert.equal(reportBody(clean, { tool: "Bash", args: { command: "ls web" }, at: new Date() }, true).command, "ls web", "another call still sends its command when asked to");
});

test("the set-up with --tripwire, then the real hook: a marker in each closed folder and none in an open one; kept out of git by the exclude file and never .gitignore; --check reads them; a call that brings one back is refused and its line keeps no argument; other calls are decided as before", () => {
  const p = project();
  const gitignore = readFileSync(p.at(".gitignore"), "utf8");
  const r = p.setup("--tripwire", "--state", join(p.root, "state"));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Markers in closed folders: 2 \(2 new, 0 kept\)/);
  assert.ok(isMarker(p.marker("data/customers")) && isMarker(p.marker("payments")));
  for (const open of ["web", "mail", "."]) assert.equal(existsSync(p.at(join(open, MARKER_FILE))), false, `no marker in ${open}: it is open today`);
  for (const l of TRIPWIRE_DOES_NOT) assert.ok(r.out.includes(l), l);
  // Out of git: nothing of the markers in git status or in git diff, .gitignore as it was, the block in the exclude file.
  const status = git(p.top, "status", "--porcelain", "--untracked-files=all").stdout;
  assert.equal(/gatecheck-marker|tripwires\.json/.test(status), false, status);
  assert.equal(git(p.top, "diff").stdout, "");
  assert.equal(readFileSync(p.at(".gitignore"), "utf8"), gitignore);
  assert.match(readFileSync(p.at(".git/info/exclude"), "utf8"), /\/data\/customers\/gatecheck-marker\.txt\n\/payments\/gatecheck-marker\.txt\n/);
  git(p.top, "add", "-A");
  assert.equal(/gatecheck-marker|tripwires\.json/.test(git(p.top, "diff", "--cached", "--name-only").stdout), false, "git add -A takes no marker");
  git(p.top, "reset", "-q");
  // The message tells the client the files are there.
  const message = readFileSync(p.at("gatecheck-for-client/message.txt"), "utf8");
  for (const l of TRIPWIRE_MESSAGE) assert.ok(message.includes(l), l);
  assert.ok(message.indexOf(TRIPWIRE_MESSAGE[0]) < message.indexOf("The limits:"));
  // --check says it.
  const check = p.setup("--check");
  assert.equal(check.status, 0, check.out);
  assert.match(check.out, /yes {2}data\/customers\/gatecheck-marker\.txt: its marker is there\n {2}yes {2}data\/customers\/gatecheck-marker\.txt: armed, the map closes it today\n {2}yes {2}data\/customers\/gatecheck-marker\.txt: kept out of git/);

  // The real hook.
  const m = p.marker("data/customers")!;
  const back: [string, Json][] = [
    ["Write", { file_path: p.at("web/summary.md"), content: `Summary of the project. Reference ${m}.` }],
    ["Bash", { command: `echo "${m}" >> web/notes.txt` }],
    ["Edit", { file_path: p.at("web/index.html"), old_string: "hello", new_string: `hello ${m}` }],
    ["Agent", { description: "go on", prompt: `Continue the work; the reference is ${m}.`, subagent_type: "general-purpose" }],
    ["WebSearch", { query: m }],
    ["Bash", { command: `echo ${p.marker("payments")!.toUpperCase()}` }],
  ];
  for (const [tool, input] of back) {
    const h = p.hook(tool, input);
    assert.deepEqual([h.status, h.decision], [0, "deny"], `${tool}: ${h.stderr}`);
    assert.match(h.reason, /reached the AI by a way the hook does not see/);
  }
  // Every other call is decided as before: no false hit.
  const through: [string, Json][] = [
    ["Read", { file_path: p.at("web/index.html") }],
    ["Write", { file_path: p.at("web/summary.md"), content: "Summary of the project." }],
    ["Write", { file_path: p.at("web/other.md"), content: `A marker of the same shape that is not ours: ${newMarker()}` }],
    ["Bash", { command: "ls web" }],
    ["Read", { file_path: p.at(TRIPWIRES_FILE) }],
    ["Edit", { file_path: p.at("mail/send.ts"), old_string: "mail", new_string: "post" }],
  ];
  for (const [tool, input] of through) assert.notEqual(p.hook(tool, input).decision, "deny", `${tool} ${JSON.stringify(input)}`);
  assert.equal(p.hook("Read", { file_path: p.at("data/customers/gatecheck-marker.txt") }).decision, "deny", "the marker's own file is closed like its folder");
  // The lines: a hit keeps no argument, its decision line names the code and the part, and no line holds a marker.
  const calls = p.lines("calls.jsonl"), decisions = p.lines("decisions.jsonl");
  const hits = calls.filter((c) => c.map?.refused === "tripwire");
  assert.equal(hits.length, back.length);
  for (const c of hits) assert.deepEqual([c.arguments_kept, c.request.params.arguments], [false, {}]);
  assert.deepEqual(hits.map((c) => c.map.entry), [1, 1, 1, 1, 1, 2]);
  assert.ok(calls.every((c) => c.map.tripwires === 2), "every line says two markers were armed");
  assert.equal(decisions.filter((d) => d.map === "tripwire").length, back.length);
  const all = readFileSync(join(p.state, "calls.jsonl"), "utf8") + readFileSync(join(p.state, "decisions.jsonl"), "utf8");
  assert.equal(all.includes(m) || all.includes(p.marker("payments")!.toUpperCase()), false, "no marker in the logs");
  assert.equal(all.includes(m.slice(5)), false);
});

test("a zero is said with what it does not show, a record with no marker armed says so, and no sentence anywhere claims the AI never saw closed content", () => {
  assert.equal(tripwireSentences({ armed_calls: 4, hits: 0 })[0], `markers in closed folders: armed for 4 calls; came back in 0 calls (each refused, code tripwire). ${TRIPWIRE_WORDS.zero}`);
  assert.match(tripwireSentences({ armed_calls: 0, hits: 0 })[0], /^markers in closed folders: NOT ARMED\. No marker was armed for these calls/);
  assert.equal(mapSentences({ seen: [], not_recorded: 0 }).some((l) => l.includes("marker")), false, "a record that counts no markers says nothing of them");
  assert.equal(TRIPWIRE_WORDS.hit, "A hit means closed content reached the AI by a way the hook does not see, and came back in a tool call.");
  assert.equal(TRIPWIRE_WORDS.zero, "No marker came back in a tool call. This does not show the AI never saw closed content: a model that reads a marker and never repeats it is not caught.");
  // "never saw" stands only where it is said not to be shown.
  const page = readFileSync(new URL("../../web/verify.html", import.meta.url), "utf8");
  for (const text of [...Object.values(TRIPWIRE_WORDS), TRIPWIRE_NOTICE, ...TRIPWIRE_DOES_NOT, ...TRIPWIRE_MESSAGE, page]) {
    // TRIPWIRE_NOTICE is a line of what a record does NOT prove: "That the AI never saw ..." is said not to be shown.
    for (const at of [...text.matchAll(/never saw|did not see any|saw nothing|was never seen/gi)].map((x) => x.index!)) {
      const before = text.slice(Math.max(0, at - 40), at);
      assert.match(before, /does not show (that )?the AI $|not show that the AI $|^That the AI $/i, `"${text.slice(at - 40, at + 30)}"`);
    }
    if (text !== page) assert.doesNotMatch(text, /\b(secure|guaranteed?|prevents?|proof that)\b/i);
  }
  // The page holds the same words as this code, and the code's words for the map's new code.
  assert.ok(page.includes(`hit: ${JSON.stringify(TRIPWIRE_WORDS.hit)}`) && page.includes(`zero: ${JSON.stringify(TRIPWIRE_WORDS.zero)}`) && page.includes(`off: ${JSON.stringify(TRIPWIRE_WORDS.off)}`));
  assert.ok(page.includes(`<li class="lim-tripwire">It does not show that the AI never saw content of a closed folder. ${TRIPWIRE_NOTICE.slice("That the AI never saw content of a closed folder. ".length)}</li>`));
  assert.ok((MAP_CODES as readonly string[]).includes("tripwire") && page.includes(`["tripwire", "${MAP_CODE_WORDS.tripwire}"]`));
  // The message's paragraph stands before the limits, and a message without them gets it at its end.
  assert.equal(withTripwireMessage("Hello\n"), `Hello\n\n${TRIPWIRE_MESSAGE.join("\n")}\n`);
});

test("in step with the map, and out again: a folder opened since loses its marker; a client's own file of that name is never written over; --no-tripwire and --undo take out the markers, the hashes and the exclude block and nothing else", () => {
  const p = project();
  writeFileSync(p.at("payments/gatecheck-marker.txt"), "the client's own notes\n");
  git(p.top, "-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", "add", "-A");
  git(p.top, "-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "a file of that name");
  writeFileSync(p.at(".git/info/exclude"), "# a person's own line\n");
  const first = p.setup("--tripwire", "--state", join(p.root, "state"));
  assert.equal(first.status, 0, first.out);
  assert.match(first.out, /KEPT: payments\/gatecheck-marker\.txt is there and is not a marker of the set-up, so it was not written over/);
  assert.equal(readFileSync(p.at("payments/gatecheck-marker.txt"), "utf8"), "the client's own notes\n");
  const m = p.marker("data/customers")!;
  // A second run keeps the same marker; the hashes file is the same byte for byte.
  const hashes = readFileSync(p.at(TRIPWIRES_FILE), "utf8");
  assert.equal(p.setup().status, 0);
  assert.equal(p.marker("data/customers"), m);
  assert.equal(readFileSync(p.at(TRIPWIRES_FILE), "utf8"), hashes);
  // The client opens data/customers/: the next set-up takes its marker out, and a call with it is no longer refused.
  const opened = { ...MAP, folders: [{ path: "data/customers/", ai: "only", may: "change" }, ...MAP.folders.slice(1)] };
  writeFileSync(p.at(MAP_FILE), JSON.stringify(opened, null, 2));
  assert.notEqual(p.hook("Write", { file_path: p.at("web/a.md"), content: m }).decision, "deny", "the folder is open: its marker is disarmed at once");
  const again = p.setup();
  assert.equal(again.status, 0, again.out);
  assert.equal(existsSync(p.at("data/customers/gatecheck-marker.txt")), false);
  assert.equal(existsSync(p.at(TRIPWIRES_FILE)), false, "no marker left: no hashes file");
  // Closed again, with --no-tripwire after: the markers, the file and the block go; the person's own line stays.
  writeFileSync(p.at(MAP_FILE), JSON.stringify(MAP, null, 2));
  assert.equal(p.setup("--tripwire").status, 0);
  assert.ok(isMarker(p.marker("data/customers")));
  const off = p.setup("--no-tripwire");
  assert.equal(off.status, 0, off.out);
  assert.equal(existsSync(p.at("data/customers/gatecheck-marker.txt")), false);
  assert.equal(existsSync(p.at(TRIPWIRES_FILE)), false);
  assert.equal(withoutExcludeBlock(readFileSync(p.at(".git/info/exclude"), "utf8"), OWN_BLOCK), "# a person's own line\n");
  assert.equal(readFileSync(p.at("payments/gatecheck-marker.txt"), "utf8"), "the client's own notes\n");
  // --undo takes the block of the set-up's own files too.
  assert.equal(p.setup("--tripwire").status, 0);
  const undo = p.setup("--undo");
  assert.equal(undo.status, 0, undo.out);
  assert.match(undo.out, /Markers: taken out of the closed folders/);
  assert.equal(existsSync(p.at("data/customers/gatecheck-marker.txt")), false);
  assert.equal(existsSync(p.at(TRIPWIRES_FILE)), false);
  assert.equal(readFileSync(p.at(".git/info/exclude"), "utf8"), "# a person's own line\n");
  assert.equal(readFileSync(p.at("payments/gatecheck-marker.txt"), "utf8"), "the client's own notes\n", "the client's own file of that name stays");
  // Without --tripwire nothing is put in, and the set-up says the markers are off; with --secrets, --tripwire is refused.
  const plain = project();
  const r = plain.setup("--state", join(plain.root, "state"));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Markers in closed folders: OFF\./);
  assert.equal(existsSync(plain.at("data/customers/gatecheck-marker.txt")), false);
  const secrets = project({ gatecheck_map: 1, folders: [], rest: { ai: "only", may: "change" } });
  assert.equal(secrets.setup("--secrets", "--tripwire").status, 2);
  assert.equal(secrets.setup("--tripwire", "--no-tripwire").status, 2);
});
