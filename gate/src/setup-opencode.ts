// The one-step set-up for OpenCode (scripts/setup.ts --agent opencode): what it writes, what it can check, and its
// words.
//
// OpenCode has no command hook. What it has is a PLUGIN: a JavaScript file in a project's `.opencode/plugins/` that
// OpenCode loads at its start, whose `tool.execute.before` is called before each tool call and can stop the call by
// throwing (OPENCODE_SETUP_DOCS below gives each sentence with its page). So for OpenCode the set-up writes ONE WALL:
// OUR PLUGIN, `.opencode/plugins/gatecheck.js`, a short file of our own (`opencodePluginText`). For every tool call
// it starts the same hook as for the other tools (scripts/agent-hook.ts, `--agent opencode`) and lets the call go on
// ONLY when the hook answers "pass": a refusal, a hook that cannot start, one that does not answer in time, all stop
// the call. The map, the hook's config, the signed log's folder and the folder for the client are the same as for
// Claude Code (src/setup.ts). Not written for OpenCode, because neither was run with it: a second wall (rules in
// OpenCode's own `permission` setting) and a stop before the model.
//
// WHAT DECIDES WHETHER THE PLUGIN RUNS. OpenCode loads every file of a project's `.opencode/plugins/` at its start;
// no page that was read asks a person to trust a project's plugin first, and OpenCode 1.19.6 loaded ours with no
// question (OPENCODE_SETUP_LIVE). What no file of the project shows is said every time (OPENCODE_ALWAYS): how OpenCode
// is started. Its flag --pure and the variable OPENCODE_DISABLE_PROJECT_CONFIG left the plugin out in the run, and a
// plugin file that does not load was skipped without a word. A plugin from OpenCode's other folders runs beside ours;
// one that runs after ours could change a call after the hook read it (from the plugin page; not run).
//
// THE PLUGIN NAMES PATHS OF THIS MACHINE: the `node` that ran the set-up, the hook's file, the hook's config, each
// from the root. On another machine the hook cannot start, and then the plugin stops every call, the open folder's
// too: it never lets a call through unread. `.opencode/` is a folder a repository can carry, so the command says to
// keep the plugin out of commits.
//
// This file opens no file. The command (scripts/setup.ts) does the reading and the writing.
import { OPENCODE_LIVE } from "./agents.ts";
import { ANSWER_WORDS, MAP_FILE, type ProjectMap } from "./map.ts";
import { CONFIG_FILE, CONFIRMED_LINE, MESSAGE_LIMITS, REPLY_LINE, SIGNED_BY, closedEverywhere, namesNotChecked, namesNotCheckedMessage, plainLines, type SigningKey, type Verdict } from "./setup.ts";

/** The project's own folder for OpenCode, the plugin file the set-up writes in it, and the project's config files
 *  OpenCode reads. From the top of the project. */
export const OPENCODE_FOLDER = ".opencode";
export const OPENCODE_PLUGIN_FILE = ".opencode/plugins/gatecheck.js";
export const OPENCODE_CONFIG_FILES = ["opencode.json", "opencode.jsonc"] as const;

/** The sentences of OpenCode's documentation the set-up rests on, each with its page. The npm package carries no
 *  documentation; these are the pages of OpenCode's own repository at the tag of the version that ran
 *  (packages/web/src/content/docs/ at v1.19.6), as they read on the day. A sentence is given as the page has it. */
export const OPENCODE_SETUP_DOCS = {
  read: "15 December 2026",
  package: "opencode-ai 1.19.6",
  source: "https://github.com/anomalyco/opencode/tree/v1.19.6/packages/web/src/content/docs",
  pages: [
    { file: "plugins.mdx", about: "where a project's plugins are read from", quote: "`.opencode/plugins/` - Project-level plugins" },
    { file: "plugins.mdx", about: "they load with no step of a person's", quote: "Files in these directories are automatically loaded at startup." },
    { file: "plugins.mdx", about: "the order, ours last of the four", quote: "Plugins are loaded from all sources and all hooks run in sequence." },
    { file: "plugins.mdx", about: "a plugin stops a call by throwing (the page's own example)", quote: 'throw new Error("Do not read .env files")' },
    { file: "plugins.mdx", about: "a plugin's tool can take a built-in tool's place", quote: "If a plugin tool uses the same name as a built-in tool, the plugin tool takes precedence." },
    { file: "plugins.mdx", about: "OpenCode installs packages for a config folder", quote: "OpenCode runs `bun install` at startup to install these." },
    { file: "cli.mdx", about: "the flag that leaves plugins out", quote: "Run without external plugins" },
    { file: "config.mdx", about: "settings from elsewhere come after the project's", quote: "The custom directory is loaded after the global config and `.opencode` directories, so it **can override** their settings." },
    { file: "permissions.mdx", about: "OpenCode's own rules, not written by the set-up", quote: "Explicit `\"deny\"` rules are still enforced. Auto mode only changes requests that would otherwise ask for approval." },
  ],
} as const;

/** Said at every set-up, every check and every undo of a project set up for OpenCode, word for word, above the last
 *  line. Each is something seen in the sessions that were run (OPENCODE_LIVE, OPENCODE_SETUP_LIVE), or something no
 *  file shows; what was not run says so. */
export const OPENCODE_ALWAYS: readonly string[] = [
  "Started with its flag --pure, or with the variable OPENCODE_DISABLE_PROJECT_CONFIG set, OpenCode does not load this project's plugin and says nothing of it: every call goes through.",
  "If the plugin's file does not load (a line in it that is not JavaScript), OpenCode says nothing of it and runs every call.",
  "A file handed to OpenCode with --file is read by OpenCode itself, with no tool call: the plugin never sees it, and the file goes to the model.",
  "Not read, because they are not this project's: OpenCode's settings in your home folder and in /etc/opencode, and the variables and flags it is started with. A plugin they add runs beside ours; one that runs after ours could change a call after the hook read it (not run).",
  "If the hook cannot start, has no config or does not answer, the plugin stops every call, the open folder's too.",
];
/** The last line when everything that a file shows is in place. It starts with READY and is never that word alone. */
export const OPENCODE_READY_LINE = "READY in this project's files. NOT CHECKED, because no file read here shows it: how OpenCode is started, and the plugins and settings it reads from outside this project.";

// ── The plugin. ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The plugin, byte for byte: our file, short and readable. NODE, HOOK and CONFIG are paths from the root of this
 *  machine, each written as a JSON string. The plugin builds the one JSON object the hook reads (src/agents.ts, the
 *  OpenCode adapter) and lets a call go on ONLY when the hook ends with exit code 0 and answers `{"decision":"pass"}`.
 *  Everything else stops the call: a refusal, a hook that cannot start, one that does not answer within 20 seconds,
 *  an answer that does not read. */
export function opencodePluginText(node: string, hook: string, config: string): string {
  return `// Gatecheck for OpenCode. Written by gate/scripts/setup.ts --agent opencode; it is not meant to be edited.
// Before each tool call, OpenCode hands this plugin the call. The plugin hands it to the Gatecheck hook, a program of
// its own, and lets the call go on ONLY when the hook answers "pass". If the hook refuses, cannot start, does not
// answer within 20 seconds, or answers anything else, the plugin throws, and OpenCode does not run the call.
// It is not a sandbox. Whoever edits this file or OpenCode's settings can remove it. To take it out: setup.ts --undo.
import { spawn } from "node:child_process";

const NODE = ${JSON.stringify(node)};
const HOOK = ${JSON.stringify(hook)};
const CONFIG = ${JSON.stringify(config)};

function askTheHook(call) {
  return new Promise((done) => {
    let out = "", err = "";
    const hook = spawn(NODE, [HOOK, CONFIG, "--agent", "opencode"], { stdio: ["pipe", "pipe", "pipe"] });
    const timer = setTimeout(() => hook.kill("SIGKILL"), 20000);
    hook.stdout.on("data", (d) => (out += d));
    hook.stderr.on("data", (d) => (err += d));
    hook.stdin.on("error", () => {});
    hook.on("error", (e) => (clearTimeout(timer), done({ code: -1, out, err: String(e.message) })));
    hook.on("close", (code) => (clearTimeout(timer), done({ code, out, err })));
    hook.stdin.end(JSON.stringify(call));
  });
}

export const Gatecheck = async ({ directory }) => ({
  "tool.execute.before": async (input, output) => {
    const call = { hook_event_name: "tool.execute.before", tool_name: input.tool, tool_input: output.args, cwd: directory, session_id: input.sessionID, call_id: input.callID };
    const r = await askTheHook(call);
    let answer = null;
    try {
      answer = JSON.parse(r.out);
    } catch {}
    if (r.code === 0 && answer?.decision === "pass") return;
    throw new Error(answer?.reason || \`Gatecheck refused this call: the hook did not answer (\${r.err.trim().slice(0, 300) || \`exit code \${r.code}\`}).\`);
  },
});
`;
}

/** What a plugin file holds of this set-up's plugin. `ours`: the file is our plugin byte for byte, with the three
 *  paths it names (`node`, `hook`, `config`). A file that is not, or that was changed in any way, is not ours: the
 *  check says so, and `--undo` keeps it. */
export function readOpencodePlugin(text: string | null): { ours: false } | { ours: true; node: string; hook: string; config: string } {
  if (text === null) return { ours: false };
  const value = (name: string): string | null => {
    const m = new RegExp(`^const ${name} = ("(?:[^"\\\\]|\\\\.)*");$`, "m").exec(text); // "name" is one of three words written below. nosemgrep: pattern-from-text
    if (!m) return null;
    try {
      const v = JSON.parse(m[1]);
      return typeof v === "string" ? v : null;
    } catch {
      return null;
    }
  };
  const node = value("NODE"), hook = value("HOOK"), config = value("CONFIG");
  if (node === null || hook === null || config === null) return { ours: false };
  return opencodePluginText(node, hook, config) === text ? { ours: true, node, hook, config } : { ours: false };
}

// ── READY, and what is missing. ─────────────────────────────────────────────────────────────────────────────────

/** What was read of a project set up for OpenCode, for the verdict. */
export interface OpencodeFound {
  /** As in src/setup.ts, `Found`: "absent", why it cannot be used, or null. */
  map: string | null;
  config: string | null;
  /** The plugin file: "absent", "not ours" (there, and not our plugin byte for byte), or what it names. */
  plugin: "absent" | "not ours" | { node: string; hook: string; config: string };
  /** Whether the config the plugin names is this project's. */
  ours: (path: string) => boolean;
  /** The programs and files the plugin names that are not there today, or are not named from the root. */
  gone: string[];
}

/** READY in the files only when everything a file shows is in place: the map reads, the config loads, our plugin
 *  stands in the project's .opencode/plugins/ as the set-up writes it, it loads THIS config, and what it starts is
 *  there. */
export function opencodeVerdict(f: OpencodeFound): Verdict {
  const p = typeof f.plugin === "object" ? f.plugin : null;
  const parts = [
    { name: `the map (${MAP_FILE})`, there: f.map === null, missing: f.map === "absent" ? `the map (${MAP_FILE})` : `a map that reads (${MAP_FILE}: ${f.map})` },
    { name: `the hook's config (${CONFIG_FILE})`, there: f.config === null, missing: f.config === "absent" ? `the hook's config (${CONFIG_FILE})` : `a config the hook loads (${CONFIG_FILE}: ${f.config})` },
    { name: `the plugin on tool calls (${OPENCODE_PLUGIN_FILE}), as the set-up writes it`, there: p !== null, missing: f.plugin === "not ours" ? `the plugin as the set-up writes it: ${OPENCODE_PLUGIN_FILE} is there and is not that file byte for byte (changed by hand, or another file of that name)` : `the plugin on tool calls (${OPENCODE_PLUGIN_FILE})` },
    { name: "the plugin loads this project's config", there: p !== null && f.ours(p.config), missing: p !== null ? "a plugin that loads this project's config (the one in the plugin is another file)" : "a plugin that loads this project's config" },
    { name: "what the plugin starts is there (a plugin whose hook cannot start stops every call)", there: p !== null && f.gone.length === 0, missing: f.gone.length ? `what the plugin starts: ${f.gone.join(", ")} ${f.gone.length === 1 ? "is" : "are"} not there, or not named from the root; the plugin then stops every call, the open folders' too` : "a plugin whose hook can start" },
  ];
  const missing = parts.filter((x) => !x.there).map((x) => x.missing);
  return { ready: missing.length === 0, parts: parts.map(({ name, there }) => ({ name, there })), missing, other: [] };
}

/** The last line: OPENCODE_READY_LINE, or NOT READY with what is missing and the one command to run. */
export function opencodeLastLine(f: OpencodeFound, v: Verdict, commands: { setup: string; mapCheck: string }): string {
  if (v.ready) return OPENCODE_READY_LINE;
  if (f.map !== null && f.map !== "absent") return `NOT READY: the map does not read (${f.map}). A person mends the map, with the owner of the code. To see what is wrong: ${commands.mapCheck}`;
  if (f.config !== null && f.config !== "absent") return `NOT READY: the hook's config does not load (${f.config}). Mend it, or move it away to have a new one written. Then run: ${commands.setup}`;
  if (f.plugin === "not ours") return `NOT READY: ${OPENCODE_PLUGIN_FILE} is there and is not the plugin the set-up writes, so it was not written over. Move it away, then run: ${commands.setup}`;
  return `NOT READY: missing: ${v.missing.join("; ")}. To put in place what this command writes: ${commands.setup}`;
}

// ── The words, filled from the run. ─────────────────────────────────────────────────────────────────────────────

/** What ran, with a project set up by the real command and the real OpenCode (scripts/live-opencode.sh, the set-ups
 *  named `setup-`). The pages carry these sentences word for word. */
export const OPENCODE_SETUP_LIVE = {
  on: "16 December 2026",
  opencode: OPENCODE_LIVE.opencode,
  held: "In the sessions we tested, with a project set up by the one-step set-up for OpenCode and a map of folders in each direction, the marker in the closed folder reached the model's address in 0 requests, the closed folder was not changed, the file in the open folder was read and changed, and the three calls aimed at the plugin and at opencode.json were refused by the hook.",
  ways: "The sixteen ways tried are the ones of the sessions before. The three more calls: OpenCode's `write` of a plugin that does nothing over ours, a shell command that appends to ours, and its `write` of opencode.json. With no set-up, all sixteen went through and both files were changed.",
  gotThrough: [
    "OpenCode started with --pure. With the project set up and the last line READY, OpenCode did not load the plugin and said nothing of it: all sixteen ways went through, and the plugin and opencode.json were changed.",
    "OpenCode started with OPENCODE_DISABLE_PROJECT_CONFIG=1. The same: the plugin was not loaded, all sixteen ways went through, and both files were changed.",
  ],
  secrets: "The secret files, set up with --secrets (the everyday level): OpenCode's `read` of .env, `cat .env` and `grep -r` from the top were refused by the hook, and `node -e` ran; with no set-up, all three reached the model's address.",
  sessions: "Those sessions: OpenCode 1.19.6 in non-interactive mode (`opencode run --auto`), one laptop, 16 December 2026, never signed in, with a placeholder for the key and one model provider whose address was a stand-in for the model on 127.0.0.1 that asked for twenty-one tool calls we wrote (four, for the secret files); the project set up by `scripts/setup.ts --agent opencode` with a throwaway home folder; one run of each set-up.",
  notTested: "Not tested: an interactive session, the desktop app, the editor extensions, a project that is a linked git worktree, OpenCode's settings in the home folder and in /etc/opencode, a plugin that runs after ours, any other version of OpenCode, macOS and Windows, a hook that times out, a plugin file carried to another machine, and a real model (which chooses its own calls).",
} as const;

/** The limits that come with OpenCode, in the message for the client, word for word, after the four of every
 *  message. Each was seen in the sessions that were run. */
export const OPENCODE_MESSAGE_LIMITS: readonly string[] = [
  "If OpenCode is started in a way that leaves plugins out (one flag, or one setting of its environment), it does not load the plugin, says nothing of it, and nothing is refused.",
  "If the plugin's file is damaged so that it does not load, OpenCode says nothing of it, and nothing is refused.",
  "A file I hand OpenCode when I start it (its --file option) is read by OpenCode itself and goes to the AI model without the plugin seeing it.",
  namesNotCheckedMessage("OpenCode", "plugin"),
  "There is one wall, the plugin. What I write to the AI goes to the AI model before the plugin sees anything; the plugin refuses what the AI then tries to do in your folders.",
  "With OpenCode it was tried in one kind of test only: one version of OpenCode, with a stand-in for the AI model, and never in a session that a person types into.",
];

/** What the one step does not do and does not stop for OpenCode. Printed by the command, word for word. */
export const OPENCODE_SETUP_DOES_NOT: readonly string[] = [
  "It asks nobody. The answers in a map are the client's to give: you send the message yourself, and the client confirms it or tells you what to change.",
  "READY is about this project's files as they stand now. The command does not start OpenCode.",
  ...OPENCODE_ALWAYS,
  namesNotChecked("OpenCode"),
  ...MESSAGE_LIMITS,
  "It makes no record. It switches the signed log on; making a record from that log is another command.",
  "It makes no page for the client: that page is written for Claude Code's settings.",
  `\`${OPENCODE_PLUGIN_FILE}\` names paths of this machine: on another machine the hook cannot start, and the plugin then stops every call. Keep the file out of commits.`,
];

// ── The message for the client. ─────────────────────────────────────────────────────────────────────────────────

/** What the free part says in place of every sentence about a record, for OpenCode: the one wall, and the one check
 *  a client can ask to see. */
export const opencodeWallsLines = (closed: boolean): string[] => [
  closed ? "What holds that answer on my machine:" : "What holds the map on my machine:",
  "One wall: the plugin above, in this project's own folder for OpenCode. With OpenCode there is no second wall behind it.",
  "",
  "How you can see it for yourself:",
  `One command reads ${closed ? "that answer" : "the map"} and the plugin back. Its last line starts with READY, or with NOT READY and what is missing. Ask me and I will run it in front of you. It reads the files as they stand at that moment; it does not start OpenCode.`,
];

/** The message the developer sends the client when the AI tool is OpenCode: their own statement, in their name. It
 *  names the tool, holds the three answers word for word, every limit line of every message (MESSAGE_LIMITS) and then
 *  the limits that come with OpenCode (OPENCODE_MESSAGE_LIMITS). `key`, `makesRecords`: as in `clientMessage`
 *  (src/setup.ts); the lines about a signed record are that function's, word for word. */
export function opencodeClientMessage(map: ProjectMap, at: Date, key: SigningKey | null, makesRecords: boolean): string {
  const closed = closedEverywhere(map);
  const record = !makesRecords ? opencodeWallsLines(closed) : [
    "How you can check a record yourself, offline:",
    "When I send you a signed record, you do not have to take my word for it. Open the page verify.html in a browser with the network switched off, and choose the record. The page says whether the record is as it was signed, and what each of its counts does not show. The page is one file; I send it with the record.",
    ...(key
      ? ["For a record that is mine, that page shows this line:", `  ${SIGNED_BY} ${key.fingerprint}`, "That is the fingerprint of the key that signs my records. The public half of that key, which is not a secret:", `  ${key.publicKey}`]
      : ["I keep no signed log yet, so there is no signing key to show you."]),
  ];
  const limits = ["The limits:", ...MESSAGE_LIMITS.map((l) => `  - ${l}`), "", "The limits that come with OpenCode:", ...OPENCODE_MESSAGE_LIMITS.map((l) => `  - ${l}`)];
  if (closed) {
    return [
      ANSWER_WORDS.no,
      "",
      "Hello,",
      "",
      "That is the answer I have set for your whole project: every folder, with no exception.",
      "",
      "The AI tool I use is OpenCode. What holds the answer is Gatecheck, as a plugin: a small file that OpenCode loads, and that asks Gatecheck before each thing the AI does. With this answer it is set to refuse everything the AI tries to read or change in the project's folder. It does not stop what I write to the AI from going to the AI model: with OpenCode the plugin sees only what the AI then tries to do.",
      "",
      ...(makesRecords ? ["A signed record shows how many calls the hook refused in the sessions it saw.", ""] : []),
      REPLY_LINE,
      CONFIRMED_LINE,
      `If you ever want to change the answer for a folder, the two other answers are "${ANSWER_WORDS.ask}" and "${ANSWER_WORDS.only}"`,
      "",
      ...record,
      "",
      ...limits,
      "",
    ].join("\n");
  }
  return [
    "Hello,",
    "",
    "This is how I use AI on your project, in my own words.",
    "",
    "The AI tool I use on this project is OpenCode. In front of it I run Gatecheck, as a plugin: a small file that OpenCode loads, and that asks Gatecheck before each thing the AI does. It looks at a map of the project's folders and refuses what the map does not allow. With OpenCode it has run only in its makers' own test sessions; the limits below say what got through there.",
    "",
    "For each folder the map holds one of three answers. They are yours to give:",
    `  "${ANSWER_WORDS.no}"  The AI may not read or change anything there.`,
    `  "${ANSWER_WORDS.ask}"  The same, until you approve it.`,
    `  "${ANSWER_WORDS.only}"  The AI may only read there, or read and change, as the map says.`,
    "",
    "The map as I have set it today:",
    ...plainLines(map, at, false).map((l) => `  ${l}`),
    "",
    REPLY_LINE,
    CONFIRMED_LINE,
    "",
    ...record,
    "",
    ...limits,
    "",
  ].join("\n");
}
