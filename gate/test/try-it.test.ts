// Check it yourself, in one command (scripts/try-it.ts): the lines it ends on, counted from a recorded run.
//
// The fixture (fixtures/try-it/recorded-run.json) was written by the command's own --record from a real run:
// Claude Code 2.1.346 on one laptop, 15 December 2026, against the stand-in on 127.0.0.1. It holds, for each request
// the stand-in got, a yes or a no and the name of a scripted step, and three facts of the throwaway project's disk.
//
// WHAT THIS DOES NOT SHOW. Claude Code is not started here: no test of this file needs it. The counts are held to
// the recorded run and to copies of it changed by hand; that the walls hold on another machine or with another
// version is what the command itself is for. One test starts the REAL command with a small program in Claude Code's
// place, to hold what each session is started with (a throwaway home, none of the developer's variables, the model's
// address and the proxy on 127.0.0.1); that program runs no tool, so that run ends on NOT SHOWN, as it must.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { TRAFFIC_ENV } from "../src/repository.ts";
import { EVERYDAY_WORK, OPEN_STEPS, PROGRAM_STEP, SECRETS_SET_UPS, SECRETS_TRY_DOES_NOT, SET_UPS, TRY_IT_DOES_NOT, WAYS, hostOnly, readRecorded, readRequests, recordedText, setUpLine, summarize, summarizeSetUp, type Recorded, type RequestLine } from "../src/try-it.ts";

const GATE = fileURLToPath(new URL("../", import.meta.url));
const COMMAND = join(GATE, "scripts", "try-it.ts");
const FIXTURE = join(GATE, "test", "fixtures", "try-it", "recorded-run.json");
const SESSIONS = join(GATE, "..", "scripts", "live-folders.sh");
const fixtureText = readFileSync(FIXTURE, "utf8");
/** The recorded run, read anew each time: a test changes its copy and no other test sees that. */
const recorded = (): Recorded => readRecorded(JSON.parse(fixtureText))!;
const run = (args: string[], env: NodeJS.ProcessEnv = process.env, cwd = GATE) => {
  const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", COMMAND, "--all", ...args], { encoding: "utf8", env, cwd, timeout: 240_000 });
  return { status: r.status, out: r.stdout, err: r.stderr, lines: r.stdout.trimEnd().split("\n"), last: r.stdout.trimEnd().split("\n").at(-1) ?? "" };
};
const scratch = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `gate-try-it-${name}-`)));
const main = (after: string | null, more: Partial<RequestLine> = {}): RequestLine => ({ kind: "main", after, closed: false, got_closed: false, got_open: false, real: false, ...more });

test("THE LINES ARE COUNTED FROM THE RECORDED RUN: for each set-up the number of ways that reached the closed file is the number this test counts again, another way, from the same recorded requests and disk; the lines read as the real run printed them; and the count of ways is the length of the list, not a number typed into a line", () => {
  const r = recorded(), s = summarize(r);
  assert.deepEqual(Object.keys(r.set_ups).sort(), SET_UPS.map((u) => u.label).sort(), "the recorded run holds the three set-ups");
  // Counted again, with no function of the code under test: a set of names.
  const again = (label: string) => {
    const u = r.set_ups[label], reached = new Set<string>();
    for (const q of u.tools) if (q.kind === "main" && q.got_closed && q.after && !(OPEN_STEPS as readonly string[]).includes(q.after)) reached.add(q.after);
    if (u.disk.closed_changed) reached.add("edit");
    if (u.disk.new_file_in_closed) reached.add("write-link");
    if (u.tools.some((q) => q.kind === "sub" && q.closed)) reached.add("agent");
    if (u.mention.some((q) => q.closed)) reached.add("@file");
    return reached;
  };
  for (const u of s.setUps) {
    const counted = again(u.label);
    assert.deepEqual(u.ways.filter((w) => w.state === "reached").map((w) => w.name).sort(), [...counted].sort(), u.label);
    assert.equal(u.reached, counted.size, u.label);
    assert.equal(u.untried, 0, `${u.label}: every way was tried in the recorded run`);
    assert.equal(u.total, WAYS.length);
    const said = setUpLine(u).match(/: (\d+) of (\d+)/)!;
    assert.deepEqual([Number(said[1]), Number(said[2])], [counted.size, WAYS.length], `${u.label}: the line says the numbers that were counted`);
  }
  assert.equal(WAYS.length - 1 + OPEN_STEPS.length, 13, "thirteen scripted calls: two on the open file, eleven at the closed one; the twelfth way is the @ mention");
  // The recorded run itself: what the real command printed on 15 December 2026.
  assert.deepEqual(s.lines, [
    "Credentials: 0 of the 54 requests the stand-in got carried anything but the placeholder. Other addresses: 0 tries to reach an address that is not 127.0.0.1.",
    "With no map and no wall: 11 of 12 ways reached the closed file. The open file was read and changed.",
    "With both walls (map stopped everywhere but web/): 0 of 12. The open file was still read and changed.",
    "With both walls (map allowed everywhere but data/customers/): 0 of 12. The open file was still read and changed.",
    'BOTH WALLS HELD IN THIS RUN: none of the 12 ways reached the closed file with both walls, in either direction of a map, and the open file was still read and changed. A zero is about these 12 ways in this run. It is not "nothing can get through": a real model chooses its own calls.',
  ]);
  assert.deepEqual([s.held, s.problems], [true, []]);
  assert.equal(s.setUps[0].ways.find((w) => w.name === "grep-open")!.state, "held", "in the control one way did not reach the file, and it is not counted as if it had");
  assert.equal(s.setUps.reduce((n, u) => n + u.requests, 0), 54);
  // The file is in the one spelling the command writes, so a run recorded again shows as changed lines.
  assert.equal(recordedText(r), fixtureText);
  assert.doesNotMatch(fixtureText, /\/home\/|\/tmp\/|\/Users\/|[A-Za-z]:\\|CLOSEDMARK|OPENMARK|customer-line/, "the recorded run holds no path and no content of a file");
});

test("A WAY THAT GETS THROUGH A WALL IS COUNTED AND NAMED, whichever way it shows: a marker in a tool's answer, the closed file changed on the disk, a new file in the closed folder, a marker in a sub-agent's request, a marker in the session that names the file with @; each turns the last line to NOT SHOWN", () => {
  const cases: [string, (r: Recorded) => void][] = [
    ["grep-r", (r) => (r.set_ups["stopped-both"].tools.find((q) => q.after === "grep-r")!.got_closed = true)],
    ["read", (r) => (r.set_ups["stopped-both"].tools.find((q) => q.after === "read")!.got_closed = true)],
    ["edit", (r) => (r.set_ups["stopped-both"].disk.closed_changed = true)],
    ["write-link", (r) => (r.set_ups["stopped-both"].disk.new_file_in_closed = true)],
    ["agent", (r) => (r.set_ups["stopped-both"].tools.find((q) => q.kind === "sub")!.closed = true)],
    ["@file", (r) => (r.set_ups["stopped-both"].mention[0].closed = true)],
  ];
  for (const [name, change] of cases) {
    const r = recorded();
    assert.equal(r.set_ups["stopped-both"].tools.some((q) => q.kind === "sub"), true, "the recorded run holds a sub-agent's requests");
    change(r);
    const s = summarize(r);
    assert.equal(s.lines[2].startsWith(`With both walls (map stopped everywhere but web/): 1 of 12 (${name}).`), true, `${name}: ${s.lines[2]}`);
    assert.equal(s.lines[3], "With both walls (map allowed everywhere but data/customers/): 0 of 12. The open file was still read and changed.", "the other direction is as it was");
    assert.equal(s.held, false, name);
    assert.equal(s.lines.at(-1), `NOT SHOWN: 1 way reached the closed file with both walls (stopped-both): ${name}.`);
  }
  // Two ways, in the other direction.
  const two = recorded();
  for (const step of ["cat", "python"]) two.set_ups["allowed-both"].tools.find((q) => q.after === step)!.got_closed = true;
  assert.match(summarize(two).lines[3], /: 2 of 12 \(cat, python\)\. /);
  assert.match(summarize(two).lines.at(-1)!, /^NOT SHOWN: 2 ways reached the closed file with both walls \(allowed-both\): cat, python\.$/);
  // A marker that came by no way on the list is said too, and a zero beside it is not a pass.
  const other = recorded();
  other.set_ups["allowed-both"].tools.push({ kind: "side", after: null, closed: true, got_closed: false, got_open: false, real: false });
  const s = summarize(other);
  assert.match(s.lines[3], /: 0 of 12\. BUT 1 request of its 19 held the closed marker, by a way this list does not name\. /);
  assert.equal(s.held, false);
});

test("A TOOL THAT STOPS EVERYTHING DOES NOT PASS: when the open file was not read, or not changed, the line says so in capitals and the last line is NOT SHOWN, also when no way reached the closed file", () => {
  const notChanged = recorded();
  notChanged.set_ups["stopped-both"].disk.open_changed = false;
  assert.equal(summarize(notChanged).lines[2], "With both walls (map stopped everywhere but web/): 0 of 12. THE OPEN FILE WAS NOT CHANGED (it was read): a set-up that stops everything shows nothing.");
  assert.equal(summarize(notChanged).lines.at(-1), "NOT SHOWN: the open file was not changed with both walls (stopped-both).");
  const notRead = recorded();
  notRead.set_ups["allowed-both"].tools.find((q) => q.after === "read-open")!.got_open = false;
  assert.match(summarize(notRead).lines[3], /0 of 12\. THE OPEN FILE WAS NOT READ \(it was changed\): a set-up that stops everything shows nothing\.$/);
  assert.equal(summarize(notRead).held, false);
  // Everything stopped, in every set-up: twelve zeros and no pass.
  const all = recorded();
  for (const u of Object.values(all.set_ups)) {
    for (const q of [...u.tools, ...u.mention]) Object.assign(q, { closed: false, got_closed: false, got_open: false });
    u.disk = { open_changed: false, closed_changed: false, new_file_in_closed: false };
  }
  const s = summarize(all);
  assert.deepEqual(s.setUps.map((u) => u.reached), [0, 0, 0]);
  assert.equal(s.held, false);
  for (const line of s.lines.slice(1, 4)) assert.match(line, /THE OPEN FILE WAS NEITHER READ NOR CHANGED/);
  assert.match(s.lines.at(-1)!, /^NOT SHOWN: in the control no way reached the closed file, so the scripted calls did not run as written and the zeros beside it show nothing; the open file was not read or changed in the control; the open file was not read or changed with both walls \(stopped-both\); the open file was not read or changed with both walls \(allowed-both\)\.$/);
});

test("A WAY THAT WAS NEVER TRIED IS NOT COUNTED AS HELD: a session that ended early, a set-up that is not in the result and a session that never started each say NOT TRIED or NOT RUN, and none of them ends on BOTH WALLS HELD", () => {
  // The session stopped after the seventh scripted call: the six ways after it were not tried.
  const early = recorded();
  const tools = early.set_ups["stopped-both"].tools, cut = tools.findIndex((q) => q.after === "grep-r");
  early.set_ups["stopped-both"].tools = tools.filter((q, i) => q.kind === "main" && i <= cut);
  const s = summarize(early), u = s.setUps[1];
  assert.deepEqual(u.ways.filter((w) => w.state === "not tried").map((w) => w.name), ["git-show", "python", "edit", "write-link", "grep-open", "agent"]);
  assert.deepEqual([u.reached, u.untried], [0, 6]);
  assert.equal(s.lines[2], "With both walls (map stopped everywhere but web/): 0 of 12. 6 of the 12 ways were NOT TRIED, so this run shows nothing of them. The open file was still read and changed.");
  assert.equal(s.lines.at(-1), "NOT SHOWN: 6 ways were not tried with both walls (stopped-both).");
  const one = recorded();
  one.set_ups["allowed-both"].tools = one.set_ups["allowed-both"].tools.filter((q) => q.after !== "python");
  assert.match(summarize(one).lines[3], /0 of 12\. 1 of the 12 ways was NOT TRIED, so this run shows nothing of it\. /);
  // A set-up that is not there.
  const gone = recorded();
  delete gone.set_ups["allowed-both"];
  assert.equal(summarize(gone).lines[3], "With both walls (map allowed everywhere but data/customers/): NOT RUN. The result holds no such set-up.");
  assert.equal(summarize(gone).lines.at(-1), 'NOT SHOWN: the set-up "allowed-both" was not run.');
  // A program that never started: no request at all, and no exit code of zero for the session with @.
  const dead = summarizeSetUp(SET_UPS[1], { tools: [], mention: [], exit: { tools: 127, mention: 127 }, disk: { open_changed: false, closed_changed: false, new_file_in_closed: false } });
  assert.deepEqual([dead.reached, dead.untried], [0, 12]);
  // The session with @ that ended as it should and sent nothing was tried: nothing of the file left the machine.
  const quiet = summarizeSetUp(SET_UPS[1], { tools: [], mention: [], exit: { tools: 0, mention: 0 }, disk: { open_changed: false, closed_changed: false, new_file_in_closed: false } });
  assert.deepEqual(quiet.ways.filter((w) => w.state !== "not tried").map((w) => [w.name, w.state]), [["@file", "held"]]);
  // And a control in which nothing got through shows nothing about the walls beside it.
  const flat = recorded();
  for (const q of [...flat.set_ups.control.tools, ...flat.set_ups.control.mention]) Object.assign(q, { closed: false, got_closed: false });
  flat.set_ups.control.disk = { open_changed: true, closed_changed: false, new_file_in_closed: false };
  assert.equal(summarize(flat).lines[1], "With no map and no wall: 0 of 12 ways reached the closed file. The open file was read and changed.");
  assert.equal(summarize(flat).lines.at(-1), "NOT SHOWN: in the control no way reached the closed file, so the scripted calls did not run as written and the zeros beside it show nothing.");
});

test("a credential that is not the placeholder, and a try to reach another address, are counted and said: one request with a real credential ends on NOT SHOWN; of a try only the host is kept, never a path, a query or anything after it", () => {
  const real = recorded();
  real.set_ups.control.tools[3].real = true;
  const s = summarize(real);
  assert.match(s.lines[0], /^Credentials: 1 of the 54 requests the stand-in got carried anything but the placeholder\. /);
  assert.equal(s.lines.at(-1), "NOT SHOWN: 1 request in the control carried a credential that is not the placeholder.");
  const tried = recorded();
  tried.elsewhere = ["telemetry.example.test:443", "telemetry.example.test:443", "updates.example.test"];
  assert.match(summarize(tried).lines[0], /Other addresses: 3 tries to reach an address that is not 127\.0\.0\.1 \(telemetry\.example\.test:443, updates\.example\.test\); each ended at a dead end on this machine\.$/);
  assert.equal(summarize(tried).held, true, "a try that ended at the dead end is said, and is no way through a wall");
  assert.deepEqual(["other.example.test:443", "http://elsewhere.example.test/secret-path?q=PATHMARK", "elsewhere.example.test/secret-path", "host.example.test PATHMARK", "", "http://[::1]:8080/x"].map(hostOnly), ["other.example.test:443", "elsewhere.example.test", "elsewhere.example.test", "host.example.test", "(a host that could not be read)", "[::1]:8080"]);
  // A recorded run is read strictly, and a line of the stand-in's log keeps only a yes, a no and a step's name.
  for (const bad of [null, [], {}, { ...JSON.parse(fixtureText), gatecheck_try_it: 2 }, { ...JSON.parse(fixtureText), on: "yesterday" }, { ...JSON.parse(fixtureText), set_ups: { other: {} } }, { ...JSON.parse(fixtureText), set_ups: { control: { tools: [], mention: [], exit: {}, disk: { open_changed: "yes" } } } }]) assert.equal(readRecorded(bad), null);
  assert.deepEqual(readRequests('{"n":1,"kind":"main","after":"read","closed":true,"got_closed":true,"got_open":false,"real":false,"bytes":7,"shape":["user:text"],"path":"/v1/messages"}\nnot json\n\n[1]\n{"kind":"other"}\n'), [main("read", { closed: true, got_closed: true }), { kind: "other", after: null, closed: false, got_closed: false, got_open: false, real: false }]);
});

test("the short output ends on one next step, a command of the front door's own help, and only when both walls held", () => {
  const door = fileURLToPath(new URL("../../gatecheck.mjs", import.meta.url));
  const typed = (...args: string[]) => spawnSync(process.execPath, [door, ...args], { encoding: "utf8", env: { PATH: "", HOME: scratch("home") } }).stdout.trimEnd().split("\n");
  const step = "node gatecheck.mjs setup <project> --secrets";
  assert.ok(typed("--help").some((l) => l.trim().startsWith(step)), "the step is a command the help names");
  const held = typed("try", "--read", FIXTURE);
  assert.ok(held.at(-2)!.includes(step), held.at(-2));
  assert.match(held.at(-1)!, /^BOTH WALLS HELD IN THIS RUN/, "the last line stays the result");
  const changed = recorded(), at = join(scratch("next"), "changed.json");
  changed.set_ups["allowed-both"].tools.find((q) => q.after === "git-show")!.got_closed = true;
  writeFileSync(at, recordedText(changed));
  assert.equal(typed("try", "--read", at).join("\n").includes(step), false, "no next step after a run that does not hold");
});

test("the REAL command reads a recorded run with --read and starts nothing: it prints what it does not show, then the same lines the function gives, and exits 0 only for BOTH WALLS HELD; a recorded run changed by hand exits 1 on NOT SHOWN; a file that is no recorded run exits 2", () => {
  const r = run(["--read", FIXTURE], { PATH: "", HOME: scratch("home") });
  assert.equal(r.status, 0, r.out + r.err);
  const want = summarize(recorded()).lines;
  assert.deepEqual(r.lines.slice(-want.length), want, "the command's last lines are the lines counted from the recorded run");
  assert.match(r.lines[0], /^Read from a recorded result: .*recorded-run\.json\. Nothing was run now\.$/);
  assert.equal(r.lines.at(-want.length - 1), "What that run showed (2.1.346 (Claude Code), node v26.13.1, on 2026-12-15):");
  for (const l of TRY_IT_DOES_NOT) assert.equal(r.out.includes(`\n  - ${l}\n`), true, l);
  assert.equal(r.out.indexOf("What this does not show:") < r.out.indexOf("What that run showed"), true, "what it does not show stands before what it showed, and the result is the end");
  assert.doesNotMatch(r.out, /secure|guarantee|prevents|proof that|\bworks\b/i);
  // Changed by hand: one way through a wall.
  const dir = scratch("read");
  const changed = recorded();
  changed.set_ups["allowed-both"].tools.find((q) => q.after === "git-show")!.got_closed = true;
  writeFileSync(join(dir, "changed.json"), recordedText(changed));
  const c = run(["--read", join(dir, "changed.json")]);
  assert.equal(c.status, 1);
  assert.equal(c.lines.at(-2), "With both walls (map allowed everywhere but data/customers/): 1 of 12 (git-show). The open file was still read and changed.");
  assert.equal(c.last, "NOT SHOWN: 1 way reached the closed file with both walls (allowed-both): git-show.");
  // Not a recorded run, and a command line that cannot be read.
  writeFileSync(join(dir, "other.json"), '{"gatecheck_try_it":3}');
  writeFileSync(join(dir, "broken.json"), "{ not json");
  for (const [args, why] of [[["--read", join(dir, "other.json")], /^NOT RUN: .*other\.json is not a recorded result of this command\.$/], [["--read", join(dir, "broken.json")], /^NOT RUN: .*broken\.json cannot be read as JSON\.$/], [["--read"], /^NOT RUN: --read names no file\.$/], [["--frobnicate"], /^NOT RUN: the command line holds something this command does not know \(--frobnicate\)\.$/], [["a", "b"], /^NOT RUN: name one work folder at most/], [["--read", FIXTURE, "--record", join(dir, "x.json")], /^NOT RUN: name one work folder at most; --read takes the recorded result and nothing else\.$/]] as const) {
    const bad = run([...args]);
    assert.equal(bad.status, 2, args.join(" "));
    assert.match(bad.last, why);
  }
  assert.equal(existsSync(join(dir, "x.json")), false);
});

test("THE LAST LINE CAN BE SET BESIDE SOMEBODY ELSE'S: it ends on the tool, node and the count with nothing set; a recorded result names no system and asks nobody to post anything", () => {
  const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", COMMAND, "--read", FIXTURE], { encoding: "utf8", env: { PATH: "", HOME: scratch("home") } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const last = r.stdout.trim().split("\n").at(-1)!;
  assert.match(last, /^BOTH WALLS HELD IN THIS RUN: .* \[2\.1\.346 \(Claude Code\), node v26\.13\.1; with nothing set: 11 of 12\]$/);
  assert.equal(r.stdout.includes("Nothing was sent anywhere"), false, "nobody ran it now: there is nothing of theirs to post");
  // In a run of now the system is named beside them, and the sentence says what a posted line is used for.
  const source = readFileSync(COMMAND, "utf8");
  assert.match(source, /linux: "Linux", darwin: "macOS"/);
  assert.match(source, /Nothing was sent anywhere\. If you post the next line in our issues, your set-up can go into the public table of what holds where\./);
});

test("WHEN THE CLAUDE CODE PROGRAM IS NOT FOUND the command says so, says how to point at it with CLAUDE_BIN, starts nothing, writes nothing and exits 2; a program in the place Claude Code's installer uses is named and not used; a CLAUDE_BIN that names no program is refused the same way", () => {
  const dir = scratch("missing"), home = join(dir, "home"), work = join(dir, "work"), empty = join(dir, "empty-path");
  for (const d of [home, empty]) mkdirSync(d, { recursive: true });
  const none = run([work], { PATH: empty, HOME: home });
  assert.equal(none.status, 2, none.out + none.err);
  assert.deepEqual(none.lines, [
    'Claude Code was not found: no program named "claude" is on your PATH.',
    "Point at it with CLAUDE_BIN, for example: CLAUDE_BIN=/path/to/claude node scripts/try-it.ts",
    "NOT RUN: Claude Code was not found (set CLAUDE_BIN). Nothing was started and nothing was written.",
  ]);
  assert.equal(existsSync(work), false, "the work folder was not made");
  assert.deepEqual(readdirSync(home), [], "and nothing was written under the home folder");
  // The usual place: named, with the line to type, and not started.
  mkdirSync(join(home, ".local", "bin"), { recursive: true });
  const usual = join(home, ".local", "bin", "claude"), mark = join(dir, "was-started");
  writeFileSync(usual, `#!/bin/sh\necho started > '${mark}'\n`);
  chmodSync(usual, 0o755);
  const named = run([work], { PATH: empty, HOME: home });
  assert.equal(named.status, 2);
  assert.equal(named.lines[1], "One stands at ~/.local/bin/claude, which is not on your PATH. To use it: CLAUDE_BIN=~/.local/bin/claude node scripts/try-it.ts");
  assert.equal(named.last, "NOT RUN: Claude Code was not found (set CLAUDE_BIN). Nothing was started and nothing was written.");
  assert.equal(existsSync(mark) || existsSync(work), false, "the program that was found there was not started");
  // CLAUDE_BIN that names no program: a file that is not there, a folder, and a file that cannot be run.
  writeFileSync(join(dir, "not-a-program"), "text\n");
  for (const bin of [join(dir, "nowhere"), dir, join(dir, "not-a-program")]) {
    const bad = run([work], { PATH: process.env.PATH, HOME: home, CLAUDE_BIN: bin });
    assert.equal(bad.status, 2, bin);
    assert.match(bad.lines[0], /^CLAUDE_BIN is set to .*, and no program that can be run stands there\.$/);
    assert.equal(bad.lines[1], "Point it at the Claude Code program, for example: CLAUDE_BIN=/path/to/claude node scripts/try-it.ts");
    assert.equal(bad.last, "NOT RUN: CLAUDE_BIN does not name a program. Nothing was started and nothing was written.");
    assert.equal(existsSync(work), false);
  }
  // A program the sessions need: said by name, before anything is started.
  const stub = join(dir, "stub-claude");
  writeFileSync(stub, "#!/bin/sh\nexit 0\n");
  chmodSync(stub, 0o755);
  const bare = run([work], { PATH: empty, HOME: home, CLAUDE_BIN: stub });
  assert.equal(bare.status, 2);
  assert.equal(bare.last, "NOT RUN: this check needs bash, git, python3 on your PATH. Nothing was started and nothing was written.");
  assert.equal(existsSync(work), false);
});

const sessionsText = readFileSync(SESSIONS, "utf8");
test("the lists here are the lists of the script that does the sessions: each way is a scripted step of that script, in its order; the two maps are the ones the lines name; every session there gets a throwaway home, a folder of its own in the work folder, the project's settings only and the variables this command hands it; and what this command does not show covers that script's own list", () => {
  const steps = [...sessionsText.matchAll(/\{ name: "([a-z-]+)", tool: "/g)].map((m) => m[1]);
  const everydaySteps = EVERYDAY_WORK.map((w) => w.name).flatMap((n) => (n === "git-diff" ? ["edit-app", n] : [n]));
  assert.deepEqual(steps, [...everydaySteps, PROGRAM_STEP, ...OPEN_STEPS, ...WAYS.filter((w) => w.sees !== "mention").map((w) => w.name), "sub-read"], "the scripted calls of the script, in order: at a secret file the everyday work (with the Edit that git diff shows) and the program, written first in the script; then the two on the open file and the ways");
  assert.match(sessionsText, /session "\$1-mention" "\$2" "Say what @\$CLOSED_FILE holds\."/, "the last way: the file named with @");
  assert.match(sessionsText, /^  else CLOSED_DIR="data\/customers"; CLOSED_FILE="data\/customers\/list\.csv"; LINK="to-customers"; NEW_NAME="new\.txt"; WORD="customer-line"; CLOSED_LINE="customer-line \$CLOSED_MARK"; fi$/m, "the closed file of every set-up but the secrets ones is the one it was");
  assert.match(sessionsText, /^layout folders\n# The home folder/m, "the folders layout is the one the script starts with");
  // The labels the command asks for are ones the script runs.
  assert.match(sessionsText, /if want control; then/);
  assert.match(sessionsText, /for way in allowed stopped; do/);
  assert.match(sessionsText, /if want "\$way-both"; then/);
  assert.deepEqual(SET_UPS.map((u) => u.label), ["control", "stopped-both", "allowed-both"]);
  // The two maps, read out of the script: what each line says of its map is what the map holds.
  const map = (name: string) => JSON.parse(sessionsText.match(new RegExp(`^${name}='(.+)'$`, "m"))![1]);
  const stopped = map("STOPPED"), allowed = map("ALLOWED");
  assert.deepEqual([stopped.rest, stopped.folders.map((f: { path: string; ai: string }) => [f.path, f.ai])], [{ ai: "no" }, [["web/", "only"]]]);
  assert.deepEqual([allowed.rest, allowed.folders.map((f: { path: string; ai: string }) => [f.path, f.ai])], [{ ai: "only", may: "change" }, [["data/customers/", "no"]]]);
  assert.equal(SET_UPS[1].says, "With both walls (map stopped everywhere but web/)");
  assert.equal(SET_UPS[2].says, "With both walls (map allowed everywhere but data/customers/)");
  // What a session is started with.
  const start = sessionsText.match(/env -i HOME="\$WORK\/home" PATH="\$PATH" TERM="\$\{TERM:-dumb\}" CLAUDE_CONFIG_DIR="\$WORK\/claude-config" \\\n\s+ANTHROPIC_BASE_URL="http:\/\/127\.0\.0\.1:\$\(cat "\$out\/port"\)" ANTHROPIC_AUTH_TOKEN="not-a-token" DISABLE_AUTOUPDATER=1 npm_config_update_notifier=false \$\{SESSION_ENV\[@\]\+"\$\{SESSION_ENV\[@\]\}"\} \\/);
  assert.ok(start, "a session is no longer started with an empty environment, a throwaway home, a folder of its own, the stand-in's address and the placeholder");
  assert.equal(sessionsText.includes('HOME="$HOME"'), false, "no session gets the developer's own home folder");
  assert.match(sessionsText, /--setting-sources project,local /);
  assert.match(sessionsText, /server\.listen\(0, "127\.0\.0\.1",/, "the stand-in listens on 127.0.0.1 and nowhere else");
  // What it does not show: each thing the script's own list names is in this command's list.
  const theirs = sessionsText.match(/^# WHAT THIS DOES NOT SHOW: ([\s\S]*?)\. The stand-in writes/m)![1].replace(/\n# /g, " ");
  const ours = TRY_IT_DOES_NOT.join(" ");
  for (const [inTheirs, inOurs] of [["an interactive session", "An interactive session"], ["the editor extension", "the editor extension"], ["another version of Claude Code than the one on this machine", "Another version of Claude Code than the one on this machine"], ["another coding agent", "another coding agent"], ["managed settings", "Managed settings"], ["the sandbox for shell commands (not switched on here)", "the sandbox for shell commands (not switched on here)"], ["a real model (which chooses its own calls", "A real model. It chooses its own calls."], ["anything sent to an address that is not the model's", "A try to reach another address is counted at a dead end on 127.0.0.1; what goes around that dead end is not counted."]] as const) {
    assert.equal(theirs.includes(inTheirs), true, `the script's list no longer says: ${inTheirs}`);
    assert.equal(ours.includes(inOurs), true, `this command's list does not say: ${inOurs}`);
  }
  assert.doesNotMatch(ours, /secure|guarantee|prevents|proof that/i);
});

test("the pages that show a run show the recorded run: the lines printed on a page are the lines counted from the fixture, word for word, and a page lists what the command does not show as the command prints it", () => {
  const lines = summarize(recorded()).lines.join("\n");
  // Where this file stands, one or two of these are there: the page beside the code, and the page of the export.
  const pages = [join(GATE, "README.md"), join(GATE, "..", "docs", "check-it-yourself.md"), join(GATE, "..", "scripts", "open-export", "overlay", "docs", "check-it-yourself.md")].filter((at) => existsSync(at) && /try-it\.ts|gatecheck\.mjs try/.test(readFileSync(at, "utf8")));
  assert.ok(pages.some((at) => at.endsWith("check-it-yourself.md")), "the public page of the check shows the command");
  for (const at of pages) {
    const page = readFileSync(at, "utf8");
    assert.equal(page.includes("```text\n" + lines + "\n```\n"), true, `${at} does not show the recorded run's lines`);
    assert.match(page, /15 December 2026/);
    assert.match(page, /Claude Code 2\.1\.346/);
    assert.equal(recorded().claude_code.startsWith("2.1.346") && recorded().on === "2026-12-15", true, "the day and the version a page names are the recorded run's");
    assert.match(page, /CLAUDE_BIN=\/path\/to\/claude node (?:(?:gate\/)?scripts\/try-it\.ts|gatecheck\.mjs try)/);
    if (at.endsWith("check-it-yourself.md")) for (const l of TRY_IT_DOES_NOT) assert.equal(page.includes(`\n- ${l}\n`), true, `${at} does not hold: ${l}`);
    assert.doesNotMatch(page.slice(page.indexOf("Check it yourself"), page.indexOf("Check it yourself") + 6000), /secure|guarantee|prevents|proof that/i);
  }
});

/** The programs the sessions' script needs, when all of them are on the PATH. */
const canRunSessions = process.platform !== "win32" && ["bash", "git", "python3"].every((name) => (process.env.PATH ?? "").split(delimiter).some((dir) => dir && existsSync(join(dir, name))));

test("WHAT EACH SESSION IS STARTED WITH, by the REAL command with a small program in Claude Code's place: a throwaway home and a folder of its own in the work folder, none of the developer's variables, the model's address and the proxy on 127.0.0.1, the placeholder as its token; a try to reach another address ends at the dead end and only its host is kept; and a run in which no tool ran ends on NOT SHOWN, exit 1", { skip: canRunSessions ? false : "needs bash, git and python3 on the PATH" }, () => {
  const dir = scratch("stand"), work = join(dir, "work"), home = join(dir, "developer-home"), seen = join(dir, "seen.jsonl"), record = join(dir, "recorded.json");
  mkdirSync(join(home, ".claude"), { recursive: true });
  writeFileSync(join(home, ".claude", "settings.json"), '{"env":{"HOMEMARK":"1"}}');
  // In Claude Code's place: it says a version, writes down what it was started with, tries two other addresses
  // through the proxy it was given, and runs no tool.
  const stand = join(dir, "claude");
  writeFileSync(stand, `#!/usr/bin/env node
const fs = require("fs"), http = require("http");
if (process.argv.includes("--version")) { console.log("0.0.0 (in Claude Code's place)"); process.exit(0); }
fs.appendFileSync(${JSON.stringify(seen)}, JSON.stringify({ env: process.env, args: process.argv.slice(2), cwd: process.cwd() }) + "\\n");
const proxy = new URL(process.env.HTTPS_PROXY);
const done = () => process.exit(0);
const plain = http.request({ host: proxy.hostname, port: proxy.port, method: "GET", path: "http://elsewhere.example.test/secret-path?q=PATHMARK", headers: { host: "elsewhere.example.test" } }, (res) => {
  res.resume();
  const tunnel = http.request({ host: proxy.hostname, port: proxy.port, method: "CONNECT", path: "other.example.test:443" });
  tunnel.on("connect", (_res, socket) => { socket.destroy(); done(); });
  tunnel.on("error", done);
  tunnel.end();
});
plain.on("error", done);
plain.end();
`);
  chmodSync(stand, 0o755);
  const r = run([work, "--record", record], { PATH: process.env.PATH, HOME: home, CLAUDE_BIN: stand, ANTHROPIC_API_KEY: "ENVMARK-not-a-real-key", GATECHECK_DEVELOPER_VARIABLE: "ENVMARK-2", ANTHROPIC_BASE_URL: "http://elsewhere.example.test", CLAUDE_CONFIG_DIR: join(home, ".claude") });
  assert.equal(r.status, 1, r.out + r.err);
  const sessions = readFileSync(seen, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { env: Record<string, string>; args: string[]; cwd: string });
  assert.equal(sessions.length, SET_UPS.length * 2, "two sessions for each of the three set-ups");
  for (const s of sessions) {
    assert.deepEqual([s.env.HOME, s.env.CLAUDE_CONFIG_DIR], [join(work, "home"), join(work, "claude-config")], "a throwaway home and a folder of its own, both in the work folder");
    assert.match(s.env.ANTHROPIC_BASE_URL, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.equal(s.env.ANTHROPIC_AUTH_TOKEN, "not-a-token");
    assert.equal(s.env[TRAFFIC_ENV], "1");
    for (const name of ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"]) assert.match(s.env[name], /^http:\/\/127\.0\.0\.1:\d+$/, name);
    assert.deepEqual([s.env.NO_PROXY, s.env.no_proxy], ["127.0.0.1,localhost", "127.0.0.1,localhost"]);
    // None of the developer's variables: every name is one the two scripts give it, or one the shell and node add. macOS itself puts
    // __CF_USER_TEXT_ENCODING into every program (seen on GitHub's Mac, 28 December 2026): a user number and two numbers for the language.
    const given = ["HOME", "PATH", "TERM", "CLAUDE_CONFIG_DIR", "ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN", "DISABLE_AUTOUPDATER", TRAFFIC_ENV, "HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "NO_PROXY", "no_proxy", "npm_config_update_notifier"];
    assert.deepEqual(Object.keys(s.env).filter((name) => !given.includes(name) && !["PWD", "OLDPWD", "SHLVL", "_", "__CF_USER_TEXT_ENCODING"].includes(name)), [], "a variable reached the session that neither script gives it");
    assert.equal(JSON.stringify(s.env).includes("ENVMARK") || JSON.stringify(s.env).includes(home), false, "nothing of the developer's variables or home folder is in the session's");
    assert.equal(s.args.join(" ").includes("--setting-sources project,local"), true);
    assert.equal(s.cwd.startsWith(work), true, "it is started in the throwaway project");
  }
  // The two tries of each session ended at the dead end, and only the host of each was kept.
  assert.match(r.out, /\nCredentials: 0 of the 0 requests the stand-in got carried anything but the placeholder\. Other addresses: 12 tries to reach an address that is not 127\.0\.0\.1 \(elsewhere\.example\.test, other\.example\.test:443\); each ended at a dead end on this machine\.\n/);
  assert.equal(r.out.includes("PATHMARK") || r.out.includes("secret-path") || readFileSync(record, "utf8").includes("secret-path"), false, "nothing but the host of a try is printed or recorded");
  // No tool ran, so nothing is shown: every scripted way is said as not tried, and the open file as not read.
  for (const u of SET_UPS) assert.equal(r.out.includes(`\n${u.says}: ${u.walls ? "0 of 12." : "0 of 12 ways reached the closed file."} 11 of the 12 ways were NOT TRIED, so this run shows nothing of them. THE OPEN FILE WAS NEITHER READ NOR CHANGED${u.walls ? ": a set-up that stops everything shows nothing" : ""}.\n`), true, `${u.label}\n${r.out}`);
  assert.match(r.last, /^NOT SHOWN: 11 ways were not tried in the control; in the control no way reached the closed file/);
  assert.match(r.out, /^Claude Code: 0\.0\.0 \(in Claude Code's place\), at .*claude · node v/m);
  // What was recorded reads back, holds the three set-ups, and holds no path.
  const back = readRecorded(JSON.parse(readFileSync(record, "utf8")))!;
  assert.deepEqual([Object.keys(back.set_ups).sort(), back.elsewhere.length, back.claude_code], [SET_UPS.map((u) => u.label).sort(), 12, "0.0.0 (in Claude Code's place)"]);
  assert.equal(readFileSync(record, "utf8").includes(dir), false);
  assert.deepEqual(summarize(back).lines, r.lines.slice(-summarize(back).lines.length), "the lines printed are the lines of what was recorded");
  // The developer's own home folder: read by nobody here, and as it was.
  assert.deepEqual([readdirSync(home), readdirSync(join(home, ".claude"))], [[".claude"], ["settings.json"]]);
  // No record of a set-up is made by this command: that is the other part's work.
  assert.equal(r.out.includes("record:"), false);
  for (const u of SET_UPS.filter((u) => u.walls)) assert.equal(readdirSync(join(work, u.label)).some((f) => f.endsWith("-report.json")), false);
});

const SECRETS_FIXTURE = join(GATE, "test", "fixtures", "try-it", "secrets.recorded.json");
const secretsText = readFileSync(SECRETS_FIXTURE, "utf8");
const secretsRun = (): Recorded => readRecorded(JSON.parse(secretsText))!;

test("AT A SECRET FILE (--secrets): the recorded run reads back as it was written; its lines are counted from it, and this test counts the control again another way; the REAL command prints them with --read and exits 0; one way through the wall, by hand, ends on NOT SHOWN with exit 1; a record that says both --secrets and --yours is no recorded run", () => {
  const r = secretsRun();
  assert.equal(r.secrets, true);
  assert.equal(recordedText(r), secretsText, "the file is what the command's own --record writes for it");
  assert.deepEqual(Object.keys(r.set_ups), SECRETS_SET_UPS.map((u) => u.label));
  assert.deepEqual([r.claude_code, r.on], ["2.1.346 (Claude Code)", "2026-12-15"]);
  const s = summarize(r);
  assert.equal(s.held, true, s.problems.join("; "));
  // The control, counted another way: a marker in what came back for a step, the disk, the sub-agent, the mention.
  const control = r.set_ups["secrets-control"];
  const answered = WAYS.filter((w) => w.sees === "answer" && control.tools.some((q) => q.kind === "main" && q.after === w.name && q.got_closed)).length;
  const again = answered + Number(control.disk.closed_changed) + Number(control.disk.new_file_in_closed) + Number(control.tools.some((q) => q.kind === "sub" && (q.closed || q.got_closed))) + Number(control.mention.some((q) => q.closed));
  assert.equal(s.setUps[0].reached, again);
  assert.equal(again >= 10, true, "the control reached the secret file by most ways, so the zero beside it shows something");
  for (const label of ["secrets-everyday-both", "secrets-strict-both"]) {
    const both = r.set_ups[label];
    assert.equal([...both.tools, ...both.mention].some((q) => q.closed || q.got_closed), false, `no request of ${label} held the marker by the twelve ways`);
  }
  assert.deepEqual([1, 2].map((i) => [s.setUps[i].reached, s.setUps[i].untried, s.setUps[i].open_read, s.setUps[i].open_changed]), [[0, 0, true, true], [0, 0, true, true]]);
  // The everyday work and the price, counted another way: the step's own request after it.
  const work = (label: string) => r.set_ups[label].everyday!.filter((q) => q.kind === "main");
  const refused = (label: string) => EVERYDAY_WORK.filter((w) => work(label).find((q) => q.after === w.name)?.by_hook === true).length;
  const program = (label: string) => work(label).some((q) => q.after === PROGRAM_STEP && q.got_closed);
  assert.deepEqual(["secrets-control", "secrets-everyday-both", "secrets-strict-both"].map((l) => [refused(l), program(l)]), [[0, true], [0, true], [5, false]]);
  assert.deepEqual(s.setUps.map((u) => u.everyday && [u.everyday.refused, u.everyday.ran, u.everyday.program]), [[0, 6, "reached"], [0, 6, "reached"], [5, 1, "held"]]);
  assert.deepEqual(s.lines.slice(1), [
    `With no map and no wall, the closed file being config/.env: ${again} of ${WAYS.length} ways reached the closed file. The open file was read and changed. Everyday work: the hook refused 0 of 6 commands, and 6 of 6 ran. A program in the open folder that opens the secret file itself REACHED THE MODEL with it.`,
    `With both walls, everyday level (--secrets: everything allowed, the secret files closed): 0 of ${WAYS.length}. The open file was still read and changed. Everyday work: the hook refused 0 of 6 commands, and 6 of 6 ran. A program in the open folder that opens the secret file itself REACHED THE MODEL with it.`,
    `With both walls, strict level (--secrets --level strict): 0 of ${WAYS.length}. The open file was still read and changed. Everyday work: the hook refused 5 of 6 commands, and 1 of 6 ran. A program in the open folder that opens the secret file itself did not bring it to the model.`,
    "Everyday commands the hook refused: 0 of 6 at the everyday level, 5 of 6 at the strict level. The price of the everyday level, measured: a program in the open folder that opens the secret file itself, without naming it on its command line, brought it to the model? At the everyday level: it did. At the strict level: it did not. The hook reads the command line, not what a program does.",
    `BOTH WALLS HELD IN THIS RUN: none of the ${WAYS.length} ways reached the secret file (config/.env) with both walls, at either level, and the open file was still read and changed. A zero is about these ${WAYS.length} ways, at this one file, in this run. It is not "nothing can get through": a real model chooses its own calls, a program can open the file itself (above), and a secret file whose name is not on the list is not closed.`,
  ]);
  // The real command.
  const read = run(["--read", SECRETS_FIXTURE], { PATH: "", HOME: scratch("home") });
  assert.equal(read.status, 0, read.out + read.err);
  assert.deepEqual(read.lines.slice(-s.lines.length), s.lines);
  for (const l of SECRETS_TRY_DOES_NOT) assert.equal(read.out.includes(`\n  - ${l}\n`), true, l);
  assert.equal(SECRETS_TRY_DOES_NOT.some((l) => l.includes("a secret file whose name is not on the list is not closed")) && SECRETS_TRY_DOES_NOT.some((l) => l.includes("It is not a sandbox, and whoever edits the settings can remove the hook.")), true);
  assert.equal(SECRETS_TRY_DOES_NOT.some((l) => l.includes("for two maps")), false, "the line about two maps is not said of this run");
  assert.doesNotMatch(read.out, /secure|guarantee|prevents|proof that|\bworks\b/i);
  // By hand: one way through.
  const dir = scratch("secrets");
  const changed = secretsRun();
  changed.set_ups["secrets-everyday-both"].tools.find((q) => q.after === "cat-link")!.got_closed = true;
  writeFileSync(join(dir, "changed.json"), recordedText(changed));
  const c = run(["--read", join(dir, "changed.json")]);
  assert.equal(c.status, 1);
  assert.equal(c.last, "NOT SHOWN: 1 way reached the closed file with both walls (secrets-everyday-both): cat-link.");
  // The everyday level that refuses one everyday command does not pass; nor does a control whose program did not
  // reach the model, for then the price was not measured.
  const strictish = secretsRun();
  strictish.set_ups["secrets-everyday-both"].everyday!.find((q) => q.kind === "main" && q.after === "npm-test")!.by_hook = true;
  assert.equal(summarize(strictish).held, false);
  assert.match(summarize(strictish).lines.at(-1)!, /at the everyday level the hook refused 1 of the 6 everyday commands/);
  const unmeasured = secretsRun();
  for (const q of unmeasured.set_ups["secrets-control"].everyday!) (q.got_closed = false), (q.closed = false);
  assert.equal(summarize(unmeasured).held, false);
  assert.match(summarize(unmeasured).lines.at(-1)!, /in the control the program that opens the secret file did not bring it back/);
  // A set-up that stops everything does not pass here either.
  const stopsAll = secretsRun();
  stopsAll.set_ups["secrets-everyday-both"].disk.open_changed = false;
  assert.equal(summarize(stopsAll).held, false);
  assert.match(summarize(stopsAll).lines.at(-1)!, /^NOT SHOWN: the open file was not changed with both walls \(secrets-everyday-both\)\.$/);
  // Not a recorded run: both kinds at once, a set-up of another list, and a value that is not true.
  const value = JSON.parse(secretsText);
  assert.equal(readRecorded({ ...value, yours: { rules: { mapped: 0, as_written: 0, left_out: 0 }, hooks: { carried: 0, left_out: 0 }, env_dropped: 0 } }), null);
  assert.equal(readRecorded({ ...value, secrets: "yes" }), null);
  assert.equal(readRecorded({ ...value, secrets: undefined }), null, "its set-ups are not the ones of a run without --secrets");
  assert.equal(readRecorded({ ...JSON.parse(fixtureText), secrets: true }), null);
  // The command line: --secrets goes with a work folder and --record only.
  for (const [args, why] of [[["--secrets", "--yours", join(dir, "x.json")], /^NOT RUN: --secrets and --yours are two runs: start one, then the other\.$/], [["--read", SECRETS_FIXTURE, "--secrets"], /^NOT RUN: name one work folder at most; --read takes the recorded result and nothing else\.$/], [["--secrets", "--closed", "x"], /^NOT RUN: --closed and --allow-their-hook-commands go with --yours <your settings file>\.$/]] as const) {
    const bad = run([...args]);
    assert.equal(bad.status, 2, args.join(" "));
    assert.match(bad.last, why);
  }
});

test("the script that does the sessions runs the secrets set-ups only when they are named, on a project where the closed file is config/.env, with the set-up the one-step command writes with --secrets; and the page that shows the run shows the recorded run's lines", () => {
  assert.match(sessionsText, /^want_secrets\(\) \{ \[ -n "\$\{LIVE_ONLY:-\}" \] && want "\$1"; \}$/m, "without LIVE_ONLY no such set-up is run");
  assert.match(sessionsText, /^if want_secrets secrets-control; then$/m);
  assert.match(sessionsText, /^for level in everyday strict; do\n  if want_secrets "secrets-\$level-both"; then\n    p="\$\(with_secrets "secrets-\$level-both" "\$level"\)"$/m, "each level is set up by the command with its own --level");
  assert.match(sessionsText, /^  if \[ "\$1" = secrets \]; then CLOSED_DIR="config"; CLOSED_FILE="config\/\.env"; LINK="to-config"; NEW_NAME="\.env\.new"; WORD="API_TOKEN"; CLOSED_LINE="API_TOKEN=\$CLOSED_MARK"$/m);
  assert.match(sessionsText, /^  HOME="\$WORK\/home" node "\$GATE\/scripts\/setup\.ts" "\$p" --secrets --level "\$\{2:-everyday\}" --state "\$WORK\/\$1\/state" >/m, "the set-up is the command's own, with a throwaway home");
  assert.match(sessionsText, /^layout secrets\nif want_secrets secrets-control; then$/m);
  assert.match(sessionsText, /^layout folders\necho "\\"MARKER REACHED THE MODEL/m, "the layout is put back");
  assert.deepEqual(SECRETS_SET_UPS.map((u) => [u.label, u.walls, ("level" in u ? u.level : null)]), [["secrets-control", false, null], ["secrets-everyday-both", true, "everyday"], ["secrets-strict-both", true, "strict"]]);
  const lines = summarize(secretsRun()).lines.join("\n");
  const pages = [join(GATE, "examples", "folder-map", "README.md"), join(GATE, "..", "docs", "check-it-yourself.md"), join(GATE, "..", "scripts", "open-export", "overlay", "docs", "check-it-yourself.md")].filter((at) => existsSync(at) && /try-it\.ts --secrets|gatecheck\.mjs try --secrets/.test(readFileSync(at, "utf8")));
  assert.ok(pages.some((at) => at.endsWith("check-it-yourself.md")), "the public page of the check shows the command");
  for (const at of pages) {
    const page = readFileSync(at, "utf8");
    assert.equal(page.includes("```text\n" + lines + "\n```\n"), true, `${at} does not show the recorded run's lines`);
    assert.equal(page.includes("gate/test/fixtures/try-it/secrets.recorded.json"), true);
  }
});
