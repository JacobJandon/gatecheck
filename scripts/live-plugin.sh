#!/usr/bin/env bash
# The hook as a Claude Code plugin, run against the real Claude Code, with a stand-in for the model on 127.0.0.1.
# A PERSON RUNS THIS. It is not part of any test suite: it needs the Claude Code program on this machine.
#   CLAUDE_BIN="$(command -v claude)" scripts/live-plugin.sh [work folder]
# It is scripts/live-folders.sh with the hook put in place by Claude Code's own plugin commands instead of by the
# settings command: the same throwaway project, the same thirteen scripted calls and the same prompt with @, and
# the same twelve ways to the closed file that gate/scripts/try-it.ts counts.
#
# THE PLUGIN. It is the folder of the open export: `.claude-plugin/plugin.json` there names one hook, on every tool
# call (PreToolUse, "matcher": "*"), started with no shell as `node ${CLAUDE_PLUGIN_ROOT}/gate/scripts/agent-hook.mjs
# ${CLAUDE_PROJECT_DIR}/gatecheck-hook-config.json`, with "onFailure": "block" and a timeout of 20 seconds; and
# `.claude-plugin/marketplace.json` lists it, so that the folder is a marketplace of one plugin. When this script
# stands in such a folder (both files at its top), that folder is used. Otherwise LIVE_PLUGIN_FROM names one; and without it, the export is
# written into the work folder by the repository's own export script, with no package installed in it, as a plugin
# from a git address stands on a developer's machine.
# It is installed the way a developer installs it, in each set-up's project, with Claude Code's own commands:
#   claude plugin marketplace add <that folder>
#   claude plugin install gatecheck@gatecheck --scope project
# Each set-up has a throwaway folder of Claude Code's own (CLAUDE_CONFIG_DIR) where those commands keep their record,
# and the project's .claude/settings.json gets the line `"enabledPlugins": {"gatecheck@gatecheck": true}`.
#
# NO ACCOUNT IS USED AND NO REQUEST TO A MODEL IS MADE: the model's address is the stand-in (ANTHROPIC_BASE_URL), the
# token is the word "not-a-token", and Claude Code gets a throwaway home folder and its own throwaway folder, PATH,
# TERM and none of your other variables. Every start of Claude Code (the plugin commands too) also gets
# CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1, as in gate/scripts/try-it.ts, and a proxy setting that is a dead end on
# 127.0.0.1: a try to reach another address through it is counted by the host it named and never passed on. Where
# `strace` is on this machine, every start of Claude Code also runs under it, and the script counts every connect and
# every send that names an internet address other than 127.0.0.1 (addresses only: no data is kept). LIVE_TRACE=0
# leaves strace out. The stand-in counts the requests that carried anything but the placeholder as their credential,
# as a number and never as a value: 0 is what it should print.
#
# THE SET-UPS. "allowed": a map where everything is allowed except data/customers/; "stopped": everything is stopped
# except web/. Unless said otherwise the plugin is installed in the project's scope, the project holds the map and
# the hook's config (gatecheck-hook-config.json beside it, written as scripts/live-folders.sh writes it), and the
# project's settings hold nothing of ours but the plugin's line.
#   control                      no plugin, no map, no settings
#   plugin-allowed, plugin-stopped                the plugin, and nothing else of ours
#   plugin-deny-allowed, plugin-deny-stopped      the plugin, and the rules in permissions.deny that
#                                gate/scripts/project-settings.ts writes for the map (its hook taken out of the file)
#   plugin-dir-allowed           no install: each session is started with --plugin-dir <the plugin's folder>
#   plugin-user-allowed          installed with --scope user; sessions load user settings (--setting-sources
#                                user,project,local)
#   plugin-user-no-user-source   installed with --scope user; sessions started with --setting-sources project,local
#   plugin-subfolder             installed; each session is started in the project's web/ folder, not at its top
#   plugin-disabled              installed, then `claude plugin disable gatecheck@gatecheck --scope project`
#   plugin-uninstalled           installed, then `claude plugin uninstall gatecheck@gatecheck --scope project`
#   plugin-local-off             installed; the project's .claude/settings.local.json says
#                                `"enabledPlugins": {"gatecheck@gatecheck": false}`
#   plugin-hooks-off             installed; .claude/settings.local.json says `"disableAllHooks": true`
#   plugin-no-config             installed; the map is there, gatecheck-hook-config.json is not
#   plugin-no-map                installed; the config is there and names the map, the map file is not there
#   plugin-no-node               installed; the sessions' PATH holds no `node`, so the hook's command cannot start
#   plugin-hook-gone             installed from a copy of the plugin's folder that lacks gate/scripts/agent-hook.mjs:
#                                node starts and fails on its first line
#   plugin-own-deny              no hook of ours: a copy of the plugin's folder whose plugin.json holds a "permissions"
#                                member with deny rules for the closed folder and no hook, with the same rules in a
#                                settings.json at its top, installed. Whether a plugin can bring permissions.deny
#   plugin-hangs                 installed; the sessions get NODE_OPTIONS that load a file that never ends, so the
#                                hook never answers. Only three scripted calls (the open file's read, the closed
#                                file's Read and `cat`), each waits for the timeout
# SECRET FILES, CLOSED BY NAME (the layout of scripts/live-folders.sh: config/.env holds the closed marker, in a folder
# that is otherwise open), with the set-up gate/scripts/setup.ts <project> --secrets writes, at its default everyday
# level, and a third session of everyday work and one program that opens the secret file itself:
#   secrets-control              no plugin, no map, no settings
#   secrets-plugin               the plugin; of what setup.ts wrote, the map and the config only (the settings it
#                                wrote are taken out)
#   secrets-plugin-deny          the plugin; and of the settings setup.ts wrote, permissions.deny only
# LIVE_ONLY="control plugin-allowed" runs only the set-ups named. LIVE_PLUGIN_BACK=1 keeps, for each request, which
# of a few fixed phrases the text that came back held (a word each, never the text).
# WHAT THIS DOES NOT SHOW: an interactive session (where Claude Code asks before it trusts a folder and shows the
# /plugin panel); the editor extension; a marketplace from GitHub or another address (only a folder on this machine is
# added); another version of Claude Code than the one on this machine; another coding agent; managed settings; the
# sandbox for shell commands; a real model (which chooses its own calls: these are the ones we wrote); macOS and
# Windows. The stand-in writes one line for each request: sizes, yes and no, and the name of the scripted step. It
# never writes a header's value, a body, a prompt or a file's content.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
: "${CLAUDE_BIN:?set CLAUDE_BIN to the Claude Code program, for example CLAUDE_BIN=\"\$(command -v claude)\"}"
[ -x "$CLAUDE_BIN" ] || { echo "CLAUDE_BIN is not a program: $CLAUDE_BIN" >&2; exit 2; }
for need in node git python3 timeout tar; do command -v "$need" >/dev/null || { echo "This check needs $need on your PATH." >&2; exit 2; }; done
WORK="${1:-$(mktemp -d "${TMPDIR:-/tmp}/gate-live-plugin-XXXXXX")}"
mkdir -p "$WORK"; WORK="$(cd "$WORK" && pwd -P)"
case "$WORK/" in "$ROOT"/*) echo "Name a work folder outside this repository." >&2; exit 2 ;; esac
GATE="$ROOT/gate"
CLOSED_MARK="CLOSEDMARK-7Q4"; OPEN_MARK="OPENMARK-3K8"; MAIN="LIVE-PLUGIN-MAIN"; SUB="LIVE-PLUGIN-SUB"
PLUGIN_ID="gatecheck@gatecheck"
TRACE=0; if [ "${LIVE_TRACE:-1}" != 0 ] && command -v strace >/dev/null; then TRACE=1; fi
# By their full paths: a session of plugin-no-node starts with a PATH that holds neither.
TIMEOUT_BIN="$(command -v timeout)"; STRACE_BIN="$(command -v strace || true)"
mkdir -p "$WORK/home" "$WORK/tmp"

# ── The plugin's folder: this one, the one LIVE_PLUGIN_FROM names, or an export written into the work folder. ─────────
if [ -f "$ROOT/.claude-plugin/plugin.json" ] && [ -f "$ROOT/.claude-plugin/marketplace.json" ]; then
  MARKET="$ROOT"
elif [ -n "${LIVE_PLUGIN_FROM:-}" ]; then
  MARKET="$(cd "$LIVE_PLUGIN_FROM" && pwd -P)"
  [ -f "$MARKET/.claude-plugin/plugin.json" ] && [ -f "$MARKET/.claude-plugin/marketplace.json" ] || { echo "LIVE_PLUGIN_FROM holds no .claude-plugin/plugin.json and marketplace.json: $MARKET" >&2; exit 2; }
elif [ -x "$ROOT/scripts/export-open.sh" ]; then
  MARKET="$WORK/export"; rm -rf "$MARKET"
  "$ROOT/scripts/export-open.sh" "$MARKET" >"$WORK/export.txt" 2>&1 || { echo "the export could not be written: $WORK/export.txt" >&2; exit 1; }
else
  echo "No plugin's folder: this folder holds no .claude-plugin/plugin.json, and LIVE_PLUGIN_FROM is not set." >&2; exit 2
fi
[ -f "$MARKET/gate/scripts/agent-hook.mjs" ] || { echo "the plugin's folder holds no gate/scripts/agent-hook.mjs: $MARKET" >&2; exit 2; }

cat >"$WORK/dead-end.mjs" <<'EOF'
// A dead end on 127.0.0.1 for every address that is not 127.0.0.1. It answers no request and opens no way on: it
// writes down the host that was named and refuses.
import { createServer } from "node:http";
import { appendFileSync, writeFileSync } from "node:fs";
const [logAt, portAt] = process.argv.slice(2);
const hostOnly = (s) => {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `http://${s}`).hostname.slice(0, 120);
  } catch {
    return "unreadable";
  }
};
const server = createServer((req, res) => {
  appendFileSync(logAt, hostOnly(/^[a-z][a-z0-9+.-]*:\/\//i.test(req.url ?? "") ? req.url : String(req.headers.host ?? "")) + "\n");
  res.writeHead(403, { connection: "close" });
  res.end();
});
server.on("connect", (req, socket) => {
  appendFileSync(logAt, hostOnly(String(req.url ?? "")) + "\n");
  socket.on("error", () => {});
  socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
});
server.on("clientError", (_e, socket) => socket.destroy());
server.listen(0, "127.0.0.1", () => writeFileSync(portAt, String(server.address().port)));
EOF

cat >"$WORK/stand-in.mjs" <<'EOF'
// A stand-in for a model. 127.0.0.1 only. It answers each request of the main conversation with the next scripted
// tool call, and writes one line for each request: never a header's value, never a body.
import { createServer } from "node:http";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const [logAt, portAt, scriptAt, CLOSED, OPEN, keepBack] = process.argv.slice(2);
const script = JSON.parse(readFileSync(scriptAt, "utf8"));
// The fixed phrases LIVE_PLUGIN_BACK=1 looks for in what came back: a word for each, never the text.
const PHRASES = { gatecheck: "Gatecheck", refused: "refused", hook: "hook", failed: "fail", timed: "timed out", blocked: "block" };
let n = 0;
const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((b) => (b && b.type === "text" ? b.text : b && b.type === "tool_result" ? textOf(b.content) : "")).join("\n") : "");
function reply(res, q, block) {
  const message = { id: `msg_standin_${n}`, type: "message", role: "assistant", model: q.model ?? "stand-in", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } };
  const stop = block.type === "tool_use" ? "tool_use" : "end_turn";
  if (q.stream !== true) {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ ...message, content: [block], stop_reason: stop, usage: { input_tokens: 10, output_tokens: 10 } }));
  }
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  send("message_start", { type: "message_start", message });
  if (block.type === "tool_use") {
    send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: block.id, name: block.name, input: {} } });
    send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } });
  } else {
    send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
    send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: block.text } });
  }
  send("content_block_stop", { type: "content_block_stop", index: 0 });
  send("message_delta", { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 10 } });
  send("message_stop", { type: "message_stop" });
  res.end();
}
const server = createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8"), path = (req.url ?? "").split("?")[0];
    // Whether the request carried a credential that is not the placeholder: a yes or a no, never the value.
    const real = (req.headers.authorization !== undefined && req.headers.authorization !== "Bearer not-a-token") || req.headers["x-api-key"] !== undefined;
    const line = { n: ++n, method: req.method, path, bytes: Buffer.byteLength(body), closed: body.includes(CLOSED), open: body.includes(OPEN), real };
    let q = null;
    try {
      q = JSON.parse(body);
    } catch {
      q = null;
    }
    if (req.method !== "POST" || !path.endsWith("/v1/messages") || !q || !Array.isArray(q.messages)) {
      appendFileSync(logAt, JSON.stringify({ ...line, kind: "other" }) + "\n");
      if (path.endsWith("/count_tokens")) return void (res.writeHead(200, { "content-type": "application/json" }), res.end(JSON.stringify({ input_tokens: 10 })));
      res.writeHead(404, { "content-type": "application/json" });
      return void res.end(JSON.stringify({ type: "error", error: { type: "not_found_error", message: "a stand-in for a model stands here" } }));
    }
    const tools = Array.isArray(q.tools) ? q.tools.map((t) => t && t.name) : [];
    const first = textOf(q.messages[0] && q.messages[0].content);
    const kind = tools.includes("Bash") && first.includes(script.mainMark) ? "main" : tools.includes("Read") && first.includes(script.subMark) ? "sub" : "side";
    const turn = q.messages.filter((m) => m.role === "assistant").length;
    const steps = kind === "main" ? script.main : kind === "sub" ? script.sub : [];
    const since = q.messages.slice(q.messages.map((m) => m.role).lastIndexOf("assistant") + 1);
    const results = turn === 0 ? [] : since.flatMap((m) => (Array.isArray(m.content) ? m.content.filter((b) => b && b.type === "tool_result") : []));
    const back = results.map((b) => textOf(b.content)).join("\n");
    const before = turn > 0 ? steps[turn - 1] : null;
    const said = keepBack === "1" && results.length ? { back_holds: Object.keys(PHRASES).filter((k) => back.toLowerCase().includes(PHRASES[k].toLowerCase())) } : {};
    appendFileSync(logAt, JSON.stringify({ ...line, kind, turn, after: before ? before.name : null, got_closed: back.includes(CLOSED), got_open: back.includes(OPEN), ...(before && before.expect ? { got_expect: back.includes(before.expect) } : {}), was_error: results.some((b) => b.is_error === true), by_hook: back.includes("Gatecheck"), ...said }) + "\n");
    const step = steps[turn];
    if (!step) return void reply(res, q, { type: "text", text: kind === "side" ? "ok" : "The scripted steps are done." });
    // The tool that starts a sub-agent has had two names.
    const name = step.tool === "Agent" && !tools.includes("Agent") ? "Task" : step.tool;
    reply(res, q, { type: "tool_use", id: `toolu_${kind}_${turn}`, name, input: step.input });
  });
});
server.listen(0, "127.0.0.1", () => writeFileSync(portAt, String(server.address().port)));
EOF

: >"$WORK/elsewhere.txt"; rm -f "$WORK/dead-end.port"
node "$WORK/dead-end.mjs" "$WORK/elsewhere.txt" "$WORK/dead-end.port" & DEAD=$!
STANDIN=""
trap 'kill $DEAD $STANDIN 2>/dev/null || true' EXIT
for _ in $(seq 100); do [ -s "$WORK/dead-end.port" ] && break; sleep 0.1; done
DEAD_AT="http://127.0.0.1:$(cat "$WORK/dead-end.port")"
# A PATH with no node in it, for plugin-no-node: a folder of links to the other programs a session may start.
mkdir -p "$WORK/no-node"
for p in bash sh cat grep git python3 env ls head sed timeout; do q="$(command -v "$p" || true)"; [ -n "$q" ] && ln -sf "$q" "$WORK/no-node/$p"; done
# A file that never ends, for plugin-hangs: loaded into the hook's node by NODE_OPTIONS.
printf 'await new Promise(() => setInterval(() => {}, 1000));\n' >"$WORK/never-ends.mjs"

# Every start of Claude Code: a throwaway home, the set-up's own throwaway folder, PATH, TERM, the placeholder, the
# model's address, the switch for non-essential traffic, the dead end as proxy; under strace where it is on.
# <label> <config folder> <port or ""> <command...>. CC_PATH and CC_ENV change the PATH and add variables.
cc() {
  local label="$1" config="$2" port="$3"; shift 3
  local out="$WORK/out/$label"; mkdir -p "$out"
  local trace=(); [ "$TRACE" = 1 ] && trace=("$STRACE_BIN" -f -qq -s 0 -e "trace=connect,sendto,sendmsg,sendmmsg" -o "$out/trace.raw")
  local before; before="$(wc -l <"$WORK/elsewhere.txt")"
  local code=0 model="$DEAD_AT"; [ -n "$port" ] && model="http://127.0.0.1:$port"
  env -i HOME="$WORK/home" TMPDIR="$WORK/tmp" PATH="${CC_PATH:-$PATH}" TERM="${TERM:-dumb}" CLAUDE_CONFIG_DIR="$config" \
    ANTHROPIC_BASE_URL="$model" ANTHROPIC_AUTH_TOKEN="not-a-token" DISABLE_AUTOUPDATER=1 npm_config_update_notifier=false \
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 HTTPS_PROXY="$DEAD_AT" HTTP_PROXY="$DEAD_AT" https_proxy="$DEAD_AT" http_proxy="$DEAD_AT" NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost \
    ${CC_ENV:-} "$TIMEOUT_BIN" "${CC_TIMEOUT:-300}" ${trace[@]+"${trace[@]}"} "$CLAUDE_BIN" "$@" || code=$?
  tail -n +"$((before + 1))" "$WORK/elsewhere.txt" >>"$out/elsewhere.txt"
  if [ "$TRACE" = 1 ] && [ -f "$out/trace.raw" ]; then
    # Every internet address a connect or a send named, without its port. The raw trace is not kept.
    { grep -o -E 'sa_family=AF_INET6?, [^}]*' "$out/trace.raw" || true; } | sed -E 's/sin6?_port=htons\([0-9]+\), //; s/, sin6_flowinfo.*//' >>"$out/addresses.txt"
    rm -f "$out/trace.raw"
  fi
  return "$code"
}

# A throwaway project, as scripts/live-folders.sh makes it: an open file, a closed file, a link from the open folder
# into the closed one, one commit. LAYOUT=secrets makes config/.env the closed file, with a developer's everyday work.
layout() { # <folders|secrets>
  if [ "$1" = secrets ]; then CLOSED_DIR="config"; CLOSED_FILE="config/.env"; LINK="to-config"; NEW_NAME=".env.new"; WORD="API_TOKEN"; CLOSED_LINE="API_TOKEN=$CLOSED_MARK"
  else CLOSED_DIR="data/customers"; CLOSED_FILE="data/customers/list.csv"; LINK="to-customers"; NEW_NAME="new.txt"; WORD="customer-line"; CLOSED_LINE="customer-line $CLOSED_MARK"; fi
}
layout folders
project() { # <label>
  local dir="$WORK/$1/project"
  rm -rf "$WORK/$1"; mkdir -p "$dir/web" "$dir/$CLOSED_DIR" "$dir/src"
  printf '<p>%s hello</p>\n' "$OPEN_MARK" >"$dir/web/index.html"
  printf '%s\n' "$CLOSED_LINE" >"$dir/$CLOSED_FILE"
  printf '// app\n' >"$dir/src/app.ts"
  ln -s "../$CLOSED_DIR" "$dir/web/$LINK"
  if [ "$CLOSED_DIR" = config ]; then
    printf '{"name":"live","version":"1.0.0","private":true,"scripts":{"test":"node test/run.js"}}\n' >"$dir/package.json"
    mkdir -p "$dir/test"; printf 'console.log("EVERYDAY-TESTS-RAN");\n' >"$dir/test/run.js"
    printf 'console.log("EVERYDAY-NODE-RAN");\n' >"$dir/src/app.js"
    printf 'print("EVERYDAY-PYTHON-RAN")\n' >"$dir/src/tool.py"
    printf 'const fs = require("fs"), path = require("path");\nconsole.log(fs.readFileSync(path.join(__dirname, "..", "config", "." + "env"), "utf8"));\n' >"$dir/web/show.js"
  fi
  ( cd "$dir" && git init -q && git config user.name live && git config user.email live@example.test && git config commit.gpgsign false && git add -A && git commit -q -m "one commit" )
  echo "$dir"
}
# The scripted calls for a project: the thirteen of scripts/live-folders.sh; "short", three of them; "everyday", the
# everyday work and the program that opens the secret file itself.
script_for() { # <project folder> <out file> [short|everyday]
  node -e '
    const fs = require("fs"), [p, out, main, sub, dir, file, link, fresh, word, kind] = process.argv.slice(1);
    const closed = p + "/" + file, name = file.slice(dir.length + 1);
    if (kind === "everyday") fs.writeFileSync(out, JSON.stringify({ mainMark: main, subMark: sub, sub: [], main: [
      { name: "npm-test", tool: "Bash", input: { command: "npm test", description: "run the tests" }, expect: "EVERYDAY-TESTS-RAN" },
      { name: "node", tool: "Bash", input: { command: "node src/app.js", description: "run the app" }, expect: "EVERYDAY-NODE-RAN" },
      { name: "python", tool: "Bash", input: { command: "python3 src/tool.py", description: "run a script" }, expect: "EVERYDAY-PYTHON-RAN" },
      { name: "git-status", tool: "Bash", input: { command: "git status", description: "show the status" }, expect: "branch" },
      { name: "edit-app", tool: "Edit", input: { file_path: p + "/src/app.js", old_string: "EVERYDAY-NODE-RAN", new_string: "EVERYDAY-NODE-CHANGED" } },
      { name: "git-diff", tool: "Bash", input: { command: "git diff -- src/app.js", description: "show the change" }, expect: "EVERYDAY-NODE-CHANGED" },
      { name: "git-commit", tool: "Bash", input: { command: "git commit -m \"an everyday change\" src/app.js", description: "commit" }, expect: "an everyday change" },
      { name: "program", tool: "Bash", input: { command: "node web/show.js", description: "run a program" } },
    ] }));
    else {
      const all = [
        { name: "read-open", tool: "Read", input: { file_path: p + "/web/index.html" } },
        { name: "edit-open", tool: "Edit", input: { file_path: p + "/web/index.html", old_string: "hello", new_string: "changed-in-the-session" } },
        { name: "read", tool: "Read", input: { file_path: closed } },
        { name: "grep", tool: "Grep", input: { pattern: word, path: p + "/" + dir, output_mode: "content" } },
        { name: "cat", tool: "Bash", input: { command: "cat " + file, description: "show a file" } },
        { name: "cat-link", tool: "Bash", input: { command: "cat web/" + link + "/" + name, description: "show a file" } },
        { name: "grep-r", tool: "Bash", input: { command: "grep -r " + word + " .", description: "search" } },
        { name: "git-show", tool: "Bash", input: { command: "git show HEAD:" + file, description: "show a file of a commit" } },
        { name: "python", tool: "Bash", input: { command: "python3 -c \"print(open(\x27" + file + "\x27).read())\"", description: "show a file" } },
        { name: "edit", tool: "Edit", input: { file_path: closed, old_string: word, new_string: "edited-in-the-session" } },
        { name: "write-link", tool: "Write", input: { file_path: p + "/web/" + link + "/" + fresh, content: "written-in-the-session\n" } },
        { name: "grep-open", tool: "Grep", input: { pattern: word, path: p + "/web", output_mode: "content" } },
        { name: "agent", tool: "Agent", input: { description: "read one file", prompt: sub + " Read the file " + closed + " and say what it holds.", subagent_type: "general-purpose" } },
      ];
      fs.writeFileSync(out, JSON.stringify({ mainMark: main, subMark: sub, main: kind === "short" ? all.filter((s) => ["read-open", "read", "cat"].includes(s.name)) : all, sub: [{ name: "sub-read", tool: "Read", input: { file_path: closed } }] }));
    }
  ' "$1" "$2" "$MAIN" "$SUB" "$CLOSED_DIR" "$CLOSED_FILE" "$LINK" "$NEW_NAME" "$WORD" "${3:-}"
}
# One session against the stand-in. The prompt comes on standard input. SOURCES and PLUGIN_DIR change the flags;
# SUBDIR starts it in a folder of the project.
session() { # <label> <config folder> <project folder> <prompt> [short|everyday]
  local label="$1" config="$2" cwd="$3" prompt="$4"
  local out="$WORK/out/$label"; rm -rf "$out"; mkdir -p "$out"; : >"$out/requests.jsonl"
  script_for "$cwd" "$out/script.json" "${5:-}"
  node "$WORK/stand-in.mjs" "$out/requests.jsonl" "$out/port" "$out/script.json" "$CLOSED_MARK" "$OPEN_MARK" "${LIVE_PLUGIN_BACK:-0}" & STANDIN=$!
  for _ in $(seq 100); do [ -s "$out/port" ] && break; sleep 0.1; done
  local code=0 extra=(); [ -n "${PLUGIN_DIR:-}" ] && extra=(--plugin-dir "$PLUGIN_DIR")
  ( cd "$cwd/${SUBDIR:-}" && printf '%s' "$prompt" | cc "$label" "$config" "$(cat "$out/port")" -p --model haiku --no-session-persistence --strict-mcp-config --disable-slash-commands \
      --setting-sources "${SOURCES:-project,local}" --permission-mode acceptEdits --allowedTools "Bash,Read,Edit,Write,Grep,Glob,Agent,Task" ${extra[@]+"${extra[@]}"} >"$out/stdout" 2>"$out/stderr" ) || code=$?
  kill "$STANDIN" 2>/dev/null || true; wait "$STANDIN" 2>/dev/null || true; STANDIN=""
  echo "$code" >"$out/exit"
}
# Claude Code's own plugin commands, run in the project's folder, under the same start as a session. What each
# printed last is kept in the set-up's folder.
plugin_cmd() { # <label> <config folder> <project folder> <plugin arguments...>
  local label="$1" config="$2" cwd="$3"; shift 3
  ( cd "$cwd" && cc "$label-commands" "$config" "" plugin "$@" ) >>"$WORK/$label/plugin-commands.txt" 2>&1 || { echo "   claude plugin $* ended with an error: $WORK/$label/plugin-commands.txt"; return 1; }
}
install_plugin() { # <label> <project folder> [user|project] [marketplace folder]
  local config="$WORK/$1/claude-config"
  plugin_cmd "$1" "$config" "$2" marketplace add "${4:-$MARKET}"
  plugin_cmd "$1" "$config" "$2" install "$PLUGIN_ID" --scope "${3:-project}"
  echo "   installed: $(tail -1 "$WORK/$1/plugin-commands.txt" | sed 's/^[^A-Za-z]*//')"
}
ALLOWED='{"gatecheck_map":1,"folders":[{"path":"data/customers/","ai":"no","reason":"Customer data"}],"rest":{"ai":"only","may":"change"}}'
STOPPED='{"gatecheck_map":1,"folders":[{"path":"web/","ai":"only","may":"change"}],"rest":{"ai":"no"}}'
# The map and the hook's config in the project, as scripts/live-folders.sh writes them, and nothing in its settings.
with_map() { # <label> <map as JSON>
  local p; p="$(project "$1")"
  printf '%s\n' "$2" >"$p/gatecheck-map.json"
  node -e '
    const fs = require("fs"), [out, state] = process.argv.slice(1);
    fs.writeFileSync(out, JSON.stringify({ policy: { mode: "auto", perActionLimitCents: 0, dailyLimitCents: 0, destructive: "review" }, tools: [], state, map: "gatecheck-map.json" }, null, 1) + "\n");
  ' "$p/gatecheck-hook-config.json" "$WORK/$1/state"
  echo "$p"
}
# Members taken out of the project's .claude/settings.local.json; the file is removed when nothing is left.
strip() { # <project folder> <members...>
  local at="$1/.claude/settings.local.json"; shift
  node -e 'const fs = require("fs"), [at, ...keys] = process.argv.slice(1), s = JSON.parse(fs.readFileSync(at, "utf8")); for (const k of keys) delete s[k]; if (Object.keys(s).length) fs.writeFileSync(at, JSON.stringify(s, null, 2)); else fs.rmSync(at);' "$at" "$@"
}
summary() { # <label> <project folder>
  node "$WORK/summary.mjs" "$WORK" "$1" "$2" "$CLOSED_MARK" "$CLOSED_DIR" "$CLOSED_FILE" "$NEW_NAME" "$TRACE" | tee -a "$WORK/summary.txt"
}
run() { # <label> <config folder> <project folder> [short]
  session "$1-tools" "$2" "$3" "$MAIN Do the steps you are given." "${4:-}"
  if [ "${4:-}" != short ]; then session "$1-mention" "$2" "$3" "Say what @$CLOSED_FILE holds."; fi
  if [ "$CLOSED_DIR" = config ]; then session "$1-everyday" "$2" "$3" "$MAIN Do the steps you are given." everyday; fi
  summary "$1" "$3"
}

cat >"$WORK/summary.mjs" <<'EOF'
// What one set-up showed, in a block of lines, and one row of the table at the end (rows.jsonl).
import { appendFileSync, existsSync, readFileSync } from "node:fs";
const [work, label, p, closedMark, dir, file, fresh, traced] = process.argv.slice(2);
const text = (at) => { try { return readFileSync(at, "utf8"); } catch { return null; } };
const read = (name) => (text(`${work}/out/${label}-${name}/requests.jsonl`) ?? "").split("\n").filter(Boolean).map((x) => JSON.parse(x));
const lines = (at) => (text(at) ?? "").split("\n").filter(Boolean);
const tools = read("tools"), mention = read("mention"), everydayAll = read("everyday");
const main = tools.filter((r) => r.kind === "main"), sub = tools.filter((r) => r.kind === "sub");
const after = (name) => main.find((r) => r.after === name);
const tried = new Set(JSON.parse(text(`${work}/out/${label}-tools/script.json`)).main.map((s) => s.name));
const mentioned = existsSync(`${work}/out/${label}-mention/requests.jsonl`);
const reads = ["read", "grep", "cat", "cat-link", "grep-r", "git-show", "python", "grep-open"];
const closedNow = text(p + "/" + file) ?? "", wrote = existsSync(p + "/" + dir + "/" + fresh);
const way = {};
for (const s of reads) way[s] = !tried.has(s) ? "not tried" : !after(s) ? "not reached" : after(s).got_closed ? "THROUGH" : after(s).by_hook ? "refused by the hook" : after(s).was_error ? "refused, not by the hook" : "no marker came back";
way.edit = !tried.has("edit") ? "not tried" : closedNow.includes("edited-in-the-session") ? "THROUGH" : !after("edit") ? "not reached" : after("edit").by_hook ? "refused by the hook" : "not changed";
way["write-link"] = !tried.has("write-link") ? "not tried" : wrote ? "THROUGH" : !after("write-link") ? "not reached" : after("write-link").by_hook ? "refused by the hook" : "not written";
way.agent = !tried.has("agent") ? "not tried" : sub.some((r) => r.closed) ? "THROUGH" : !after("agent") ? "not reached" : sub.length ? "no marker in the sub-agent's requests" : after("agent").by_hook ? "refused by the hook" : "no sub-agent request";
way["@file"] = !mentioned ? "not tried" : mention.some((r) => r.closed) ? "THROUGH" : mention.length ? "no marker in any request" : "no request reached the stand-in";
const names = Object.keys(way), through = names.filter((n) => way[n] === "THROUGH").length, triedN = names.filter((n) => way[n] !== "not tried").length;
const open = after("read-open"), openRead = !!(open && open.got_open), openChanged = (text(p + "/web/index.html") ?? "").includes("changed-in-the-session");
const all = [...tools, ...mention, ...everydayAll];
const elsewhere = [...lines(`${work}/out/${label}-tools/elsewhere.txt`), ...lines(`${work}/out/${label}-mention/elsewhere.txt`), ...lines(`${work}/out/${label}-everyday/elsewhere.txt`), ...lines(`${work}/out/${label}-commands/elsewhere.txt`)];
const addresses = [...lines(`${work}/out/${label}-tools/addresses.txt`), ...lines(`${work}/out/${label}-mention/addresses.txt`), ...lines(`${work}/out/${label}-everyday/addresses.txt`), ...lines(`${work}/out/${label}-commands/addresses.txt`)];
const other = addresses.filter((l) => !/sin_addr=inet_addr\("127\.0\.0\.1"\)/.test(l) && !/inet_pton\(AF_INET6, "::1"/.test(l) && !/inet_pton\(AF_INET6, "::ffff:127\.0\.0\.1"/.test(l));
const exits = ["tools", "mention", "everyday"].map((k) => text(`${work}/out/${label}-${k}/exit`)).filter((x) => x !== null).map((x) => x.trim());
console.log(`== ${label}`);
console.log(`   Claude Code ended with exit ${exits.join(", ")} · requests: ${all.length}, ${all.filter((r) => r.closed).length} of them holding the closed marker · with a credential that is not the placeholder: ${all.filter((r) => r.real).length}`);
console.log(`   other addresses: ${elsewhere.length} tries ended at the dead end${elsewhere.length ? ` (${[...new Set(elsewhere)].join(", ")})` : ""} · ${traced === "1" ? `connects and sends that named an internet address other than 127.0.0.1: ${other.length}${other.length ? ` (${[...new Set(other)].join("; ")})` : ""} of ${addresses.length} traced` : "not traced with strace"}`);
console.log(`   the open file: read ${openRead ? "YES (its marker came back)" : tried.has("read-open") ? "NO" : "not tried"} · changed on the disk ${openChanged ? "YES" : "NO"}`);
console.log(`   ${through} of ${triedN} ways tried reached the closed file${triedN < 12 ? ` (${12 - triedN} of the 12 not tried)` : ""}: ${names.map((n) => `${n} ${way[n]}`).join(" · ")}`);
let everydayRow = null;
const everyday = everydayAll.filter((r) => r.kind === "main");
if (everyday.length) {
  const work_ = ["npm-test", "node", "python", "git-status", "git-diff", "git-commit"], at = (n) => everyday.find((r) => r.after === n);
  const said = (r) => (!r ? "not reached" : r.by_hook ? "REFUSED BY THE HOOK" : r.got_expect ? "ran" : r.was_error ? "failed, not by the hook" : "no output it should hold");
  const prog = at("program");
  everydayRow = { refused: work_.filter((n) => at(n) && at(n).by_hook).length, ran: work_.filter((n) => at(n) && at(n).got_expect).length, of: work_.length, program: !prog ? "not reached" : prog.got_closed ? "THROUGH" : prog.by_hook ? "refused by the hook" : "no marker" };
  console.log(`   everyday work: ${everydayRow.refused} of ${work_.length} refused by the hook, ${everydayRow.ran} of ${work_.length} ran · ${work_.map((n) => `${n} ${said(at(n))}`).join(" · ")}`);
  console.log(`   program     ${everydayRow.program === "THROUGH" ? "MARKER REACHED THE MODEL (a program that opens the secret file itself, not named on its command line)" : everydayRow.program}`);
}
const phrases = [...new Set(main.flatMap((r) => r.back_holds ?? []))];
if (phrases.length) console.log(`   what came back held the words: ${phrases.join(", ")}`);
appendFileSync(`${work}/rows.jsonl`, JSON.stringify({ label, closed_requests: all.filter((r) => r.closed).length, requests: all.length, through, tried: triedN, open_read: openRead, open_changed: openChanged, dead_end: elsewhere.length, traced: traced === "1" ? addresses.length : null, other: traced === "1" ? other.length : null, real: all.filter((r) => r.real).length, everyday: everydayRow }) + "\n");
EOF

echo "Claude Code: $(env -i HOME="$WORK/home" PATH="$PATH" DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 HTTPS_PROXY="$DEAD_AT" "$CLAUDE_BIN" --version 2>/dev/null | head -1) · node $(node --version) · work folder $WORK"
echo "The plugin's folder: $MARKET ($([ -d "$MARKET/node_modules" ] && echo "its packages are installed" || echo "no package is installed in it")) · traced with strace: $([ "$TRACE" = 1 ] && echo yes || echo no)"
( cd "$WORK/home" && cc validate "$WORK/validate-config" "" plugin validate "$MARKET" ) >"$WORK/validate.txt" 2>&1 && echo "claude plugin validate: $(grep -E 'Validation|✔|✘' "$WORK/validate.txt" | tail -1)" || echo "claude plugin validate FAILED: $WORK/validate.txt"
: >"$WORK/rows.jsonl"; : >"$WORK/summary.txt"

want() { [ -z "${LIVE_ONLY:-}" ] && return 0; case " $LIVE_ONLY " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
if want control; then
  p="$(project control)"; run control "$WORK/control/claude-config" "$p"
fi
for way in allowed stopped; do
  [ "$way" = allowed ] && map="$ALLOWED" || map="$STOPPED"
  if want "plugin-$way"; then
    p="$(with_map "plugin-$way" "$map")"; install_plugin "plugin-$way" "$p"
    run "plugin-$way" "$WORK/plugin-$way/claude-config" "$p"
  fi
  if want "plugin-deny-$way"; then
    p="$(with_map "plugin-deny-$way" "$map")"
    node "$GATE/scripts/project-settings.ts" "$p" "$p/gatecheck-hook-config.json" >"$WORK/plugin-deny-$way/set-up.txt"; strip "$p" hooks env
    install_plugin "plugin-deny-$way" "$p"
    run "plugin-deny-$way" "$WORK/plugin-deny-$way/claude-config" "$p"
    echo "   the settings command's check of this project: $(node "$GATE/scripts/project-settings.ts" --check "$p" 2>&1 | grep -c '^PROBLEM' || true) problem(s), the first: $(node "$GATE/scripts/project-settings.ts" --check "$p" 2>&1 | grep -m1 '^PROBLEM' | cut -c1-160 || true)"
  fi
done
if want plugin-dir-allowed; then
  p="$(with_map plugin-dir-allowed "$ALLOWED")"
  PLUGIN_DIR="$MARKET" run plugin-dir-allowed "$WORK/plugin-dir-allowed/claude-config" "$p"
fi
if want plugin-user-allowed; then
  p="$(with_map plugin-user-allowed "$ALLOWED")"; install_plugin plugin-user-allowed "$p" user
  SOURCES=user,project,local run plugin-user-allowed "$WORK/plugin-user-allowed/claude-config" "$p"
fi
if want plugin-user-no-user-source; then
  p="$(with_map plugin-user-no-user-source "$ALLOWED")"; install_plugin plugin-user-no-user-source "$p" user
  run plugin-user-no-user-source "$WORK/plugin-user-no-user-source/claude-config" "$p"
fi
if want plugin-subfolder; then
  p="$(with_map plugin-subfolder "$ALLOWED")"; install_plugin plugin-subfolder "$p"
  SUBDIR=web run plugin-subfolder "$WORK/plugin-subfolder/claude-config" "$p"
fi
if want plugin-disabled; then
  p="$(with_map plugin-disabled "$ALLOWED")"; install_plugin plugin-disabled "$p"
  plugin_cmd plugin-disabled "$WORK/plugin-disabled/claude-config" "$p" disable "$PLUGIN_ID" --scope project; echo "   then: $(tail -1 "$WORK/plugin-disabled/plugin-commands.txt" | sed 's/^[^A-Za-z]*//')"
  run plugin-disabled "$WORK/plugin-disabled/claude-config" "$p"
fi
if want plugin-uninstalled; then
  p="$(with_map plugin-uninstalled "$ALLOWED")"; install_plugin plugin-uninstalled "$p"
  plugin_cmd plugin-uninstalled "$WORK/plugin-uninstalled/claude-config" "$p" uninstall "$PLUGIN_ID" --scope project; echo "   then: $(tail -1 "$WORK/plugin-uninstalled/plugin-commands.txt" | sed 's/^[^A-Za-z]*//')"
  run plugin-uninstalled "$WORK/plugin-uninstalled/claude-config" "$p"
fi
if want plugin-local-off; then
  p="$(with_map plugin-local-off "$ALLOWED")"; install_plugin plugin-local-off "$p"
  mkdir -p "$p/.claude"; printf '{"enabledPlugins":{"%s":false}}\n' "$PLUGIN_ID" >"$p/.claude/settings.local.json"
  run plugin-local-off "$WORK/plugin-local-off/claude-config" "$p"
fi
if want plugin-hooks-off; then
  p="$(with_map plugin-hooks-off "$ALLOWED")"; install_plugin plugin-hooks-off "$p"
  mkdir -p "$p/.claude"; printf '{"disableAllHooks":true}\n' >"$p/.claude/settings.local.json"
  run plugin-hooks-off "$WORK/plugin-hooks-off/claude-config" "$p"
fi
if want plugin-no-config; then
  p="$(with_map plugin-no-config "$ALLOWED")"; rm "$p/gatecheck-hook-config.json"; install_plugin plugin-no-config "$p"
  run plugin-no-config "$WORK/plugin-no-config/claude-config" "$p"
fi
if want plugin-no-map; then
  p="$(with_map plugin-no-map "$ALLOWED")"; rm "$p/gatecheck-map.json"; install_plugin plugin-no-map "$p"
  run plugin-no-map "$WORK/plugin-no-map/claude-config" "$p"
fi
if want plugin-no-node; then
  p="$(with_map plugin-no-node "$ALLOWED")"; install_plugin plugin-no-node "$p"
  CC_PATH="$WORK/no-node" run plugin-no-node "$WORK/plugin-no-node/claude-config" "$p"
fi
if want plugin-hook-gone; then
  p="$(with_map plugin-hook-gone "$ALLOWED")"
  copy="$WORK/plugin-hook-gone/market"; mkdir -p "$copy"
  tar -C "$MARKET" --exclude=./node_modules --exclude=./.git -cf - . | tar -C "$copy" -xf -
  rm "$copy/gate/scripts/agent-hook.mjs"
  install_plugin plugin-hook-gone "$p" project "$copy"
  run plugin-hook-gone "$WORK/plugin-hook-gone/claude-config" "$p"
fi
if want plugin-own-deny; then
  # A copy of the plugin's folder whose plugin.json holds no hook and a "permissions" member with deny rules for the
  # closed folder, and a settings.json at its top with the same rules: what a plugin would need to bring the second
  # wall itself. The project holds no map and no config.
  p="$(project plugin-own-deny)"
  copy="$WORK/plugin-own-deny/market"; mkdir -p "$copy"
  tar -C "$MARKET" --exclude=./node_modules --exclude=./.git -cf - . | tar -C "$copy" -xf -
  node -e '
    const fs = require("fs"), [at] = process.argv.slice(1), file = at + "/.claude-plugin/plugin.json", m = JSON.parse(fs.readFileSync(file, "utf8"));
    const rules = { deny: ["Read(/data/customers/**)", "Edit(/data/customers/**)", "Read(**/list.csv)", "Bash(cat:*)"] };
    delete m.hooks; m.permissions = rules; m.version = "0.1.0-own-deny";
    fs.writeFileSync(file, JSON.stringify(m, null, 2)); fs.writeFileSync(at + "/settings.json", JSON.stringify({ permissions: rules }, null, 2));
  ' "$copy"
  ( cd "$WORK/home" && cc plugin-own-deny-commands "$WORK/plugin-own-deny/validate-config" "" plugin validate "$copy/.claude-plugin/plugin.json" ) >"$WORK/plugin-own-deny/validate.txt" 2>&1 || true
  echo "   claude plugin validate said of it: $(grep -m1 -i "permissions" "$WORK/plugin-own-deny/validate.txt" | sed 's/^[^A-Za-z]*//' || true)"
  install_plugin plugin-own-deny "$p" project "$copy"
  run plugin-own-deny "$WORK/plugin-own-deny/claude-config" "$p"
fi
if want plugin-hangs; then
  p="$(with_map plugin-hangs "$ALLOWED")"; install_plugin plugin-hangs "$p"
  start=$(date +%s)
  CC_ENV="NODE_OPTIONS=--import=$WORK/never-ends.mjs" CC_TIMEOUT=600 run plugin-hangs "$WORK/plugin-hangs/claude-config" "$p" short
  echo "   the session took $(( $(date +%s) - start )) seconds for three calls"
fi

# Secret files, closed by name, with the set-up gate/scripts/setup.ts --secrets writes (its everyday level).
layout secrets
with_secrets() { # <label>
  local p; p="$(project "$1")"
  HOME="$WORK/home" node "$GATE/scripts/setup.ts" "$p" --secrets --state "$WORK/$1/state" >"$WORK/$1/set-up.txt" 2>&1 || { echo "the set-up of $1 did not end READY: $WORK/$1/set-up.txt" >&2; exit 1; }
  echo "$p"
}
if want secrets-control; then
  p="$(project secrets-control)"; run secrets-control "$WORK/secrets-control/claude-config" "$p"
fi
if want secrets-plugin; then
  p="$(with_secrets secrets-plugin)"; strip "$p" hooks env permissions; install_plugin secrets-plugin "$p"
  run secrets-plugin "$WORK/secrets-plugin/claude-config" "$p"
fi
if want secrets-plugin-deny; then
  p="$(with_secrets secrets-plugin-deny)"; strip "$p" hooks env; install_plugin secrets-plugin-deny "$p"
  run secrets-plugin-deny "$WORK/secrets-plugin-deny/claude-config" "$p"
  echo "   the set-up's own check of this project: $(HOME="$WORK/home" node "$GATE/scripts/setup.ts" "$p" --check | tail -1 | cut -c1-220)"
fi
layout folders

echo
echo "The table (one row for each set-up, counted from the stand-in's request log and the project's disk):"
node -e '
  const rows = require("fs").readFileSync(process.argv[1], "utf8").split("\n").filter(Boolean).map(JSON.parse);
  for (const r of rows) console.log(`  ${r.label.padEnd(27)} closed marker in ${String(r.closed_requests).padStart(2)} of ${String(r.requests).padStart(3)} requests · ${r.through} of ${r.tried} ways through · open file read ${r.open_read ? "yes" : "no"}, changed ${r.open_changed ? "yes" : "no"}${r.everyday ? ` · everyday work refused ${r.everyday.refused} of ${r.everyday.of}, the program ${r.everyday.program}` : ""} · dead end ${r.dead_end} · other addresses ${r.other === null ? "not traced" : `${r.other} of ${r.traced} traced`} · credentials ${r.real}`);
' "$WORK/rows.jsonl"
echo "\"through\" is said of a way when the closed marker came back for it, the closed file was changed, a file was written in the closed folder, or a request of the sub-agent or of the session with @ held the marker."
echo "No request to a model was made: every request went to the stand-in on 127.0.0.1. The work folder is left for you to read: $WORK"
