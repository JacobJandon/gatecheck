// The file in front of the hook (scripts/agent-hook.mjs): what it adds, and that it changes nothing else.
//
// 1. The same call gets the same answer through it as from scripts/agent-hook.ts, for every agent: a refusal, no
//    opinion, a stopped prompt, and a fault of the hook itself.
// 2. A call is refused, with exit code 2, when a part of the hook is gone or broken, or when Node cannot read
//    TypeScript. Started without it, the first two end with exit code 1, on which an AI tool may let the call through:
//    the last test of that group holds that, so this file says why the starter is there.
// 3. Node's compiled form of our files lands in ~/.gatecheck/cache, which only its owner can read, and holds no word of a
//    call. The hook answers the same where that folder cannot be made, and makes none where its own file belongs to
//    someone else: there, nothing in the home folder may stand in for a part of the hook.
// Each test starts the real command, one process per call, as an AI tool does.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { AGENT_NAMES, type AgentName } from "../src/agents.ts";
import { HOOK_STARTER, isHookFile, namesHookFile } from "../src/hook-file.ts";

const GATE = fileURLToPath(new URL("../", import.meta.url));
const dir = realpathSync(mkdtempSync(join(tmpdir(), "gate-starter-")));
const copy = join(dir, "copy"), project = join(dir, "project"), config = join(dir, "hook-config.json"), MARK = "a-word-of-the-call-7f3c";
/** One call through one of the two files. */
function run(script: "agent-hook.ts" | "agent-hook.mjs", input: unknown, o: { args?: string[]; home?: string; from?: string; flags?: string[] } = {}) {
  const r = spawnSync(process.execPath, [...(o.flags ?? []), "--disable-warning=ExperimentalWarning", join(o.from ?? copy, "scripts", script), ...(o.args ?? [config])], { encoding: "utf8", input: typeof input === "string" ? input : JSON.stringify(input), cwd: project, timeout: 60_000, env: { PATH: process.env.PATH, HOME: o.home ?? join(dir, "home") } });
  return { exit: r.status, out: r.stdout, err: r.stderr };
}
/** A shell command and a file read, handed over the way each agent does it. */
const SHAPE: Record<AgentName, { event: string; shell: string; read: [string, string] }> = {
  "claude-code": { event: "PreToolUse", shell: "Bash", read: ["Read", "file_path"] },
  codex: { event: "PreToolUse", shell: "Bash", read: ["Bash", ""] },
  cursor: { event: "preToolUse", shell: "Shell", read: ["Read", "file_path"] },
  gemini: { event: "BeforeTool", shell: "run_shell_command", read: ["read_file", "file_path"] },
  qwen: { event: "PreToolUse", shell: "run_shell_command", read: ["read_file", "file_path"] },
  opencode: { event: "tool.execute.before", shell: "bash", read: ["read", "filePath"] },
};
const call = (agent: AgentName, tool: string, input: Record<string, unknown>) => ({ hook_event_name: SHAPE[agent].event, tool_name: tool, tool_input: input, cwd: project, session_id: "s" });
const bash = (command: string) => call("claude-code", "Bash", { command });

before(() => {
  for (const f of ["scripts", "src"]) cpSync(join(GATE, f), join(copy, f), { recursive: true });
  writeFileSync(join(copy, "package.json"), '{"type":"module"}\n');
  mkdirSync(join(dir, "home"));
  mkdirSync(project);
  spawnSync("git", ["init", "-q", project]);
  writeFileSync(join(project, ".env"), "KEY=MARK\n");
  writeFileSync(join(project, "gatecheck-map.json"), JSON.stringify({ gatecheck_map: 1, folders: [], rest: { ai: "only", may: "change" }, secrets: [".env"] }));
  writeFileSync(config, JSON.stringify({ policy: { mode: "auto" }, tools: [], map: { file: join(project, "gatecheck-map.json"), level: "everyday" } }));
});
after(() => rmSync(dir, { recursive: true, force: true }));

test("THE SAME ANSWER as the hook's own file, for every agent: a secret refused, everyday work let through, a call it cannot read refused", () => {
  for (const agent of AGENT_NAMES) {
    const { shell, read } = SHAPE[agent], at = join(project, ".env"), args = [config, "--agent", agent];
    const calls = [call(agent, shell, { command: "cat .env" }), call(agent, shell, { command: "npm test" }), read[1] ? call(agent, read[0], { [read[1]]: at }) : call(agent, shell, { command: `cat ${at}` }), { tool: "none" }, "not JSON"];
    const answers = calls.map((c) => {
      const [a, b] = [run("agent-hook.ts", c, { args }), run("agent-hook.mjs", c, { args })];
      assert.deepEqual(b, a, `${agent}: ${JSON.stringify(c)}`);
      return b;
    });
    const refused = (r: { exit: number | null; out: string }) => r.exit === 2 || /"(?:permission|permissionDecision|decision)":"(?:deny|block)"/.test(r.out);
    assert.deepEqual(answers.map(refused), [true, false, true, true, true], `${agent}: ${JSON.stringify(answers)}`);
  }
});

test("THE SAME ANSWER to a command line it does not know, to a config it cannot read, and to a submitted prompt", () => {
  const prompt = { hook_event_name: "UserPromptSubmit", prompt: MARK, session_id: "s", cwd: project };
  const stop = join(dir, "stop.json");
  writeFileSync(stop, JSON.stringify({ policy: { mode: "auto" }, tools: [], repository: { allow: "no", contact: "the client" } }));
  for (const [input, args, exit] of [[bash("ls"), [], 2], [bash("ls"), [config, "--agnet", "codex"], 2], [bash("ls"), [config, "--agent", "nobody"], 2], [bash("ls"), [join(dir, "none.json")], 2], [prompt, [config], 0], [prompt, [stop], 0]] as const) {
    const [a, b] = [run("agent-hook.ts", input, { args: [...args] }), run("agent-hook.mjs", input, { args: [...args] })];
    assert.deepEqual(b, a, args.join(" "));
    assert.equal(b.exit, exit, b.err);
    assert.equal((b.out + b.err).includes(MARK), false, "no word of the prompt");
  }
});

test("A FAULT OF THE HOOK after it has begun is answered by the hook itself, in the agent's form, through both files", () => {
  // Thrown beside the hook's own work, and thrown in the middle of it: neither is caught where it happens.
  const faults: [string, (was: string) => string][] = [
    ["hook.ts", (was) => `${was}\nqueueMicrotask(() => { throw new Error("made for this test"); });\n`],
    ["tripwire.ts", (was) => was.replace("export function loadTripwires(", 'export function loadTripwires(..._: unknown[]): never { throw new Error("made for this test"); }\nfunction notCalled(')],
  ];
  for (const [part, harm] of faults) {
    const at = join(copy, "src", part), was = readFileSync(at, "utf8");
    assert.notEqual(harm(was), was, part);
    writeFileSync(at, harm(was));
    try {
      for (const agent of ["claude-code", "gemini"] as const) {
        const input = call(agent, SHAPE[agent].shell, { command: "ls" }), args = [config, "--agent", agent];
        const [a, b] = [run("agent-hook.ts", input, { args }), run("agent-hook.mjs", input, { args })];
        assert.deepEqual(b, a, `${part}, ${agent}`);
        assert.equal(b.exit, 2);
        assert.match(b.out + b.err, /Gatecheck refused this call: the hook failed \(made for this test\)\./, `${part}, ${agent}`);
      }
    } finally {
      writeFileSync(at, was);
    }
  }
});

test("A PART THAT IS GONE OR BROKEN REFUSES THE CALL, exit code 2, with no path; the hook's own file started alone ends with exit code 1", () => {
  const alone: (number | null)[] = [];
  for (const part of readdirSync(join(copy, "src")).filter((f) => ["agents.ts", "map-calls.ts", "hook.ts", "shell.ts", "ml-dsa65.js"].includes(f))) {
    const at = join(copy, "src", part), was = readFileSync(at);
    for (const harm of ["gone", "broken"]) {
      if (harm === "gone") renameSync(at, `${at}.away`);
      else writeFileSync(at, "export const = ;\n");
      try {
        const r = run("agent-hook.mjs", bash("ls"));
        assert.equal(r.exit, 2, `${part} ${harm}: ${JSON.stringify(r)}`);
        assert.equal(r.err, "Gatecheck refused this call: a part of the hook could not be loaded, so nothing was checked.\n", `${part} ${harm}`);
        assert.equal(r.out, "");
        alone.push(run("agent-hook.ts", bash("ls")).exit);
      } finally {
        if (harm === "gone") renameSync(`${at}.away`, at);
        else writeFileSync(at, was);
      }
    }
  }
  assert.equal(alone.length, 10, "five parts, two harms");
  assert.ok(alone.includes(1), "this is what the starter is for");
  const own = join(copy, "scripts", "agent-hook.ts");
  renameSync(own, `${own}.away`);
  try {
    assert.equal(run("agent-hook.mjs", bash("ls")).exit, 2, "the hook's own file gone");
  } finally {
    renameSync(`${own}.away`, own);
  }
});

test("A NODE THAT CANNOT READ TYPESCRIPT refuses the call and says which Node is needed", (t) => {
  const flag = ["--no-strip-types", "--no-experimental-strip-types"].find((f) => spawnSync(process.execPath, [f, "-e", "0"]).status === 0);
  if (!flag) return t.skip("this Node has no switch that turns the reading of TypeScript off");
  const r = run("agent-hook.mjs", bash("ls"), { flags: [flag] });
  assert.deepEqual(r, { exit: 2, out: "", err: `Gatecheck refused this call: it needs Node 22.18 or later, and this is ${process.version}, so nothing was checked.\n` });
});

test("THE KEPT PROGRAM lies in ~/.gatecheck/cache, only for its owner, and holds no word of a call; without the folder the answer is the same", () => {
  const home = join(dir, "home-cache"), at = join(home, ".gatecheck", "cache");
  mkdirSync(home);
  const first = run("agent-hook.mjs", bash(`cat .env ${MARK}`), { home });
  assert.match(first.out, /"permissionDecision":"deny"/);
  assert.equal(statSync(at).mode & 0o777, 0o700);
  const files = (readdirSync(at, { recursive: true }) as string[]).map((f) => join(at, f)).filter((f) => statSync(f).isFile());
  assert.ok(files.length > 3, "Node wrote the compiled form of our files");
  for (const f of files) for (const word of [MARK, "KEY=MARK", project]) assert.equal(readFileSync(f).includes(word), false, `${word} is not in ${f}`);
  assert.deepEqual(run("agent-hook.mjs", bash(`cat .env ${MARK}`), { home }), first, "the second call, from the kept program");
  assert.deepEqual(readdirSync(join(home, ".gatecheck")), ["cache"], "with no state folder nothing else is written");
  // A home folder that cannot be written, and one that is not there.
  const shut = join(dir, "home-shut");
  mkdirSync(shut);
  chmodSync(shut, 0o500);
  for (const h of [shut, join(dir, "no-such-home", "deeper")]) assert.equal(run("agent-hook.mjs", bash(`cat .env ${MARK}`), { home: h }).out, first.out);
});

test("WHERE THE HOOK BELONGS TO SOMEONE ELSE nothing is kept in the home folder", { skip: process.getuid?.() === 0 ? "root may write every file" : false }, () => {
  const home = join(dir, "home-managed"), own = join(copy, "scripts", "agent-hook.mjs");
  mkdirSync(home);
  chmodSync(own, 0o444);
  try {
    assert.match(run("agent-hook.mjs", bash("cat .env"), { home }).out, /"permissionDecision":"deny"/);
    assert.equal(existsSync(join(home, ".gatecheck")), false);
  } finally {
    chmodSync(own, 0o644);
  }
});

test("a set-up names the starter, and a settings file's older line, with the hook's own file, is known as ours too", () => {
  assert.equal(HOOK_STARTER, "agent-hook.mjs");
  assert.equal(existsSync(join(GATE, "scripts", HOOK_STARTER)), true);
  for (const w of ["/a/agent-hook.mjs", "/a/agent-hook.ts", "agent-hook.mjs", "C:\\g\\agent-hook.ts"]) assert.equal(isHookFile(w), true, w);
  for (const w of ["/a/agent-hook.js", "/a/my-agent-hook.mjs", "/a/agent-hook.mjs.bak", "/a/agent-hook"]) assert.equal(isHookFile(w), false, w);
  for (const l of ["node /a/agent-hook.mjs /c.json", "'/n' '/a/agent-hook.ts' '/c'", '"/a/agent-hook.mjs"']) assert.equal(namesHookFile(l), true, l);
  for (const l of ["node /a/agent-hook.mts x", "node /a/agent-hook-old.mjs x"]) assert.equal(namesHookFile(l), false, l);
});
