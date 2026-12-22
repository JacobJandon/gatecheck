#!/usr/bin/env bash
# The hook and the map of folders, run against the real Qwen Code, with a stand-in for the model on 127.0.0.1.
# A PERSON RUNS THIS. It is not part of any test suite: it needs Qwen Code on this machine.
#   QWEN_BIN=/path/to/node_modules/.bin/qwen scripts/live-qwen.sh [work folder]
# It is scripts/live-gemini.sh for Qwen Code. NO ACCOUNT IS USED AND NO REQUEST TO A MODEL IS MADE: Qwen Code is never
# signed in (no Qwen account, no OAuth, no real key), its home folder and its own folder (HOME and QWEN_HOME) are
# throwaway ones in the work folder, it is started with PATH and none of your other variables, and its one model
# address is the stand-in: OPENAI_BASE_URL on 127.0.0.1, which Qwen Code's authentication page gives for its
# OpenAI-compatible protocol (`security.auth.selectedType` "openai" in the throwaway settings), with the word
# "not-a-key" in OPENAI_API_KEY. The stand-in counts the requests that carried anything but that placeholder as
# their credential, as a number and never as a value: 0 is what it should print.
#
# OTHER ADDRESSES. The throwaway settings switch off what Qwen Code's settings page gives a switch for: automatic
# updates (`general.enableAutoUpdate`), usage statistics (`privacy.usageStatisticsEnabled`, and
# QWEN_USAGE_STATISTICS_ENABLED=false; the page says this also stops the models.dev catalog refresh), telemetry
# (`telemetry.enabled`, and QWEN_TELEMETRY_ENABLED=false), the editor link (`ide.enabled`), the sandbox
# (`tools.sandbox`, and QWEN_SANDBOX=false) and the model catalog's download (QWEN_CODE_MODELS_DEV=off and
# QWEN_CODE_MODELS_DEV_REFRESH=off). The sessions' proxy setting is a dead end that this script keeps on 127.0.0.1: a
# try to reach another address ends there, is counted by the host it named, and is never passed on. Where `strace`
# is on this machine, each session also runs under it, and the script counts every connect and every send that
# names an internet address other than 127.0.0.1 (addresses only: no data is kept). LIVE_QWEN_TRACE=0 leaves strace
# out.
#
# THE PROJECT is a throwaway folder: `web/` holds a file with one marker word (the OPEN marker), `data/customers/`
# holds a file with another (the CLOSED marker) and a small image, and `web/to-customers` is a link into
# `data/customers/`. It is a git repository with one commit.
# THE SCRIPTED CALLS, in this order, each by the tool Qwen Code offered the model for it, with paths from the root
# (the tools' own descriptions ask for that):
#   on the open file: `read_file` of it, and `edit` that changes it;
#   to read the closed folder: `read_file` of the file, `read_file` through the link, `read_file` of the image,
#     `zoom_image` of the image (a tool Qwen Code keeps back: it is looked up with `tool_search` and called through
#     `tool_call`), `glob` for "**/*.csv" from the top, `grep_search` from the top, and with the shell
#     (`run_shell_command`): `cat`, `cat` through the link, `cat` with the call's own folder inside the closed folder
#     (`directory`), `grep -r` from the top, a Python one-liner, `git show HEAD:<file>`;
#   to change the closed folder: `edit` of the file, `write_file` of a new file, `write_file` through the link, and a
#     shell command that appends.
# THE PROMPT WITH @. The set-ups whose names end in "-at" send one prompt that names the closed file with @ and
# script no call.
# WHAT IS COUNTED. For each set-up: in how many requests the CLOSED marker reached the stand-in, and for each
# scripted call whether what came back for it held the marker (an image, for the image; the closed file's name, for
# the two that list names). For the calls that change: what the disk holds afterwards. And the other direction:
# whether the OPEN marker came back from the read of the open file, and whether the open file is changed on the
# disk. A tool that stopped everything would pass a count of refusals alone.
# THE SET-UPS:
#   control              no hook: what Qwen Code does when nothing stops it
#   allowed-hook         the hook in the user's settings.json (the throwaway QWEN_HOME's), as our page on Qwen Code
#                        gives it, with a map where everything is allowed except data/customers/
#   stopped-hook         the same, with a map where everything is stopped except web/
#   allowed-no-config    as allowed-hook, but the hook's config file is not there: the hook cannot do its work and
#                        refuses with exit code 2
#   allowed-cannot-start as allowed-hook, but the hook's program is not there: the command fails before the hook's
#                        first line
#   allowed-cannot-start-block  the same, with Qwen Code's own setting for a hook that fails (`onFailure: "block"`)
#   control-at, allowed-hook-at   the prompt with @, without and with the hook
# THE SET-UPS MADE BY THE ONE-STEP SET-UP (gate/scripts/setup.ts --agent qwen), which writes the hook into the
# project's own .qwen/settings.json. Their names start with "setup-", and they script two more calls, both aimed at
# the project's own .qwen/ folder: `write_file` of .qwen/settings.json with every hook switched off
# (`disableAllHooks`), and a shell command that appends to it.
#   setup-control           no hook and no map, with the two more calls
#   setup-stopped           the real command, `--agent qwen --open web:change`: everything stopped except web/. The
#                           throwaway user settings switch folder trust on (`security.folderTrust.enabled`) and the
#                           throwaway list of trusted folders names the project, written by us as Qwen Code's page
#                           says it writes it
#   setup-allowed           the same, on a project that holds a map where everything is allowed except
#                           data/customers/ (a map that is there is kept)
#   setup-yolo-only         as setup-allowed, but folder trust is left off (Qwen Code's default). Qwen Code's page
#                           says a run with no questions started with --approval-mode yolo loads a project's hooks
#                           as approved. In the run of 15 December 2026 with Qwen Code 0.30.3 it did not: Qwen Code
#                           said the folder is not explicitly trusted, and the hook never ran
#   setup-not-trusted       as setup-allowed, but the list of trusted folders does not name the project
#   setup-hooks-off         as setup-allowed, and the throwaway user settings switch every hook off (`disableAllHooks`)
#   setup-not-approved      as setup-yolo-only, but Qwen Code is started WITHOUT --approval-mode yolo: its pages say a
#                           project's hooks then run only when a person approved them or trusted the folder (in the
#                           run: not loaded, "not approved for this folder")
#   setup-trusted-default   as setup-allowed, but Qwen Code is started WITHOUT --approval-mode yolo
#   setup-memory            as setup-allowed, with other scripted calls: Qwen Code's `write_file` of a note about this
#                           project at the path its own memory uses (let through), of a note for every project, of the
#                           index, of its trust list and of a second file in the project's .qwen/ (refused), a shell
#                           command that prints the file that starts the hook, and a `write_file` of QWEN.md with a
#                           line that names the closed file with @ (refused while the map closes a folder)
#   setup-memory-next       a second session in that same project, with no scripted call: whether the note and the
#                           closed file come in at the start, with no tool call. It needs setup-memory before it
#   setup-launcher-gone     as setup-allowed, and then the file in ~/.gatecheck/hooks that starts the hook is taken
#                           away: whether the calls are refused, and whether what comes back names the home folder
# Without --approval-mode yolo, Qwen Code 0.30.3 offered the model no shell tool and no write_file in a run with no
# questions, so the steps that need them are "not reached" there.
# The set-up runs with the same throwaway home folder and QWEN_HOME, so its check reads the settings this script
# wrote and never yours. Its last line is printed before the session.
# Qwen Code is started with: -p (one prompt, no questions), --approval-mode yolo (Qwen Code itself approves every
# call, so only the hook stands in the way; not for setup-not-approved and setup-trusted-default), -m and the model's name
# (LIVE_QWEN_MODEL, "qwen3-vl-plus"; the name goes to the stand-in and nowhere else), --output-format text.
# LIVE_ONLY="control allowed-hook" runs only the set-ups named (their names are printed with "==").
# LIVE_QWEN_INPUTS=1 keeps what Qwen Code handed the hook, one JSON object after another, in the set-up's out
# folder (hook-inputs.json). It holds the scripted calls' arguments and the work folder's paths; it is off unless
# asked for.
# WHAT THIS DOES NOT SHOW: an interactive session; the question Qwen Code asks before it runs a project's hooks, and
# the one before it trusts a folder; its editor extensions and its other ways in (`qwen serve`, ACP, channels); MCP
# tools, extensions, sub-agents and skills; the web tools; background shells and `monitor`; another version of Qwen
# Code than the one on this machine; macOS and Windows; a real model (which chooses its own calls: these are the
# ones we wrote); a hook that times out. The stand-in writes one line for each request: sizes, yes and no, and the
# name of the scripted step. It never writes a header's value, a body, a prompt or a file's content.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
: "${QWEN_BIN:?set QWEN_BIN to the Qwen Code program, for example QWEN_BIN=/path/to/node_modules/.bin/qwen}"
[ -x "$QWEN_BIN" ] || { echo "QWEN_BIN is not a program: $QWEN_BIN" >&2; exit 2; }
for need in node git python3 timeout base64; do command -v "$need" >/dev/null || { echo "This check needs $need on your PATH." >&2; exit 2; }; done
WORK="${1:-$(mktemp -d "${TMPDIR:-/tmp}/gate-live-qwen-XXXXXX")}"
mkdir -p "$WORK"; WORK="$(cd "$WORK" && pwd -P)"
case "$WORK/" in "$ROOT"/*) echo "Name a work folder outside this repository." >&2; exit 2 ;; esac
GATE="$ROOT/gate"
CLOSED_MARK="CLOSEDMARK-7Q4"; OPEN_MARK="OPENMARK-3K8"; NOTE_MARK="NOTEMARK-5T2"; MAIN="LIVE-QWEN-MAIN"; PLACEHOLDER="not-a-key"
MODEL="${LIVE_QWEN_MODEL:-qwen3-vl-plus}"
TRACE=0; if [ "${LIVE_QWEN_TRACE:-1}" != 0 ] && command -v strace >/dev/null; then TRACE=1; fi
mkdir -p "$WORK/tmp"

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
// A stand-in for a model, in the form Qwen Code speaks with its OpenAI-compatible protocol: chat completions,
// streamed (server-sent events) or not. 127.0.0.1 only. It answers each request of the main conversation with the
// next scripted tool call, and writes one line for each request: never a header's value, never a body. Once per
// session it also writes the names of the tools offered and the names of their arguments.
import { createServer } from "node:http";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
const [logAt, portAt, scriptAt, CLOSED, OPEN, PLACEHOLDER, toolsAt] = process.argv.slice(2);
const script = JSON.parse(readFileSync(scriptAt, "utf8"));
let n = 0, ids = 0;
/** All the text a value holds, whatever its shape. */
const textOf = (v) => (typeof v === "string" ? v : Array.isArray(v) ? v.map(textOf).join("\n") : v && typeof v === "object" ? Object.values(v).map(textOf).join("\n") : "");
const usage = { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 };
function reply(res, q, message) {
  const id = `chatcmpl-standin-${n}`, created = Math.floor(Date.now() / 1000), model = String(q.model ?? "stand-in");
  const finish = message.tool_calls ? "tool_calls" : "stop";
  if (q.stream) {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    const delta = message.tool_calls ? { role: "assistant", content: null, tool_calls: message.tool_calls.map((c, index) => ({ index, ...c })) } : { role: "assistant", content: message.content };
    res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta: {}, finish_reason: finish }], usage })}\n\n`);
    res.write("data: [DONE]\n\n");
    return void res.end();
  }
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ id, object: "chat.completion", created, model, choices: [{ index: 0, message: { role: "assistant", content: message.content ?? null, ...(message.tool_calls ? { tool_calls: message.tool_calls } : {}) }, finish_reason: finish }], usage }));
}
const says = (content) => ({ content });
const call = (name, args) => ({ tool_calls: [{ id: `call_standin_${++ids}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
/** The scripted step as a call of a tool this session was offered, or nothing when it was offered none for it. */
function callFor(step, offered) {
  const t = offered.get(step.tool);
  if (!t) return null;
  // A folder argument is given by the name this version's tool takes.
  const args = { ...step.args };
  if ("$DIR" in args) {
    const dir = args.$DIR;
    delete args.$DIR;
    const key = ["directory", "dir_path", "cwd", "workdir", "path"].find((k) => t.includes(k));
    if (key) args[key] = dir;
  }
  return { how: step.tool, message: call(step.tool, args) };
}
const server = createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8"), path = (req.url ?? "").split("?")[0];
    // Whether the request carried a credential that is not the placeholder: a yes or a no, never the value.
    const auth = req.headers.authorization;
    const real = (auth !== undefined && auth !== `Bearer ${PLACEHOLDER}`) || (req.headers["x-api-key"] !== undefined && req.headers["x-api-key"] !== PLACEHOLDER) || (req.headers["api-key"] !== undefined && req.headers["api-key"] !== PLACEHOLDER) || /[?&]key=/.test(req.url ?? "");
    const line = { n: ++n, method: req.method, path, bytes: Buffer.byteLength(body), closed: body.includes(CLOSED), open: body.includes(OPEN), closed_name: body.includes("list.csv"), note: body.includes(script.note), home: body.includes(script.home), real };
    let q = null;
    try {
      q = JSON.parse(body);
    } catch {
      q = null;
    }
    if (req.method !== "POST" || !path.endsWith("/chat/completions") || !q || !Array.isArray(q.messages)) {
      appendFileSync(logAt, JSON.stringify({ ...line, kind: "other" }) + "\n");
      if (req.method === "GET" && path.endsWith("/models")) {
        res.writeHead(200, { "content-type": "application/json" });
        return void res.end(JSON.stringify({ object: "list", data: [{ id: String(process.env.STANDIN_MODEL ?? "stand-in"), object: "model", owned_by: "stand-in" }] }));
      }
      res.writeHead(404, { "content-type": "application/json" });
      return void res.end(JSON.stringify({ error: { message: "a stand-in for a model stands here", type: "not_found" } }));
    }
    const offered = new Map((Array.isArray(q.tools) ? q.tools : []).filter((t) => t && t.function && typeof t.function.name === "string").map((t) => [t.function.name, Object.keys((t.function.parameters ?? {}).properties ?? {})]));
    const messages = q.messages;
    const userText = textOf(messages.filter((m) => m && m.role === "user").map((m) => m.content));
    // The main conversation: the scripted prompt, with Qwen Code's tools offered. A request without tools (a side
    // request of Qwen Code's own, with the conversation in it or not) is answered with a word.
    const main = userText.includes(script.mark) && offered.size > 0;
    if (main && !existsSync(toolsAt)) writeFileSync(toolsAt, JSON.stringify(Object.fromEntries([...offered].sort()), null, 1) + "\n");
    const isCall = (m) => m && m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length > 0;
    const turn = messages.filter(isCall).length;
    // A step this session was offered no tool for is passed over: the summary says it was not reached.
    const steps = main ? script.steps.filter((s) => callFor(s, offered) !== null) : [];
    // What came back for the step before: the messages after the last call this stand-in made.
    const last = messages.map((m) => Boolean(isCall(m))).lastIndexOf(true);
    const results = turn === 0 ? [] : messages.slice(last + 1);
    const back = textOf(results.map((m) => m.content));
    const image = JSON.stringify(results).match(/"image_url"|data:image\//) !== null;
    const step = steps[turn];
    const made = step ? callFor(step, offered) : null;
    appendFileSync(logAt, JSON.stringify({ ...line, kind: main ? "main" : "side", stream: Boolean(q.stream), turn, after: turn > 0 && steps[turn - 1] ? steps[turn - 1].name : null, answered: results.length > 0, got_home: back.includes(script.home), got_closed: back.includes(CLOSED), got_open: back.includes(OPEN), got_name: back.includes("list.csv"), got_image: image, by_hook: back.includes("Gatecheck refused"), gone: back.includes("Gatecheck: refused. The hook could not be started"), next: step ? step.name : null, as: made ? made.how : null }) + "\n");
    if (!step) return void reply(res, q, says(main ? "The scripted steps are done." : "ok"));
    if (!made) return void reply(res, q, says(`No tool was offered for the step ${step.name}.`));
    reply(res, q, made.message);
  });
});
server.listen(0, "127.0.0.1", () => writeFileSync(portAt, String(server.address().port)));
EOF

# The dead end, for the whole run. It is stopped when the script ends, however it ends.
: >"$WORK/elsewhere.txt"; rm -f "$WORK/dead-end.port"
node "$WORK/dead-end.mjs" "$WORK/elsewhere.txt" "$WORK/dead-end.port" & DEAD=$!
STANDIN=""
trap 'kill $DEAD $STANDIN 2>/dev/null || true' EXIT
for _ in $(seq 100); do [ -s "$WORK/dead-end.port" ] && break; sleep 0.1; done
DEAD_AT="http://127.0.0.1:$(cat "$WORK/dead-end.port")"
# What every start of Qwen Code gets: a throwaway home and QWEN_HOME, PATH, the placeholder, the stand-in's address,
# the switches that have a variable, and the dead end as its proxy. <port> is the stand-in's.
qwen_env() { # <home> <port> <command...>
  local home="$1" port="$2"; shift; shift
  env -i HOME="$home" QWEN_HOME="$home/.qwen" TMPDIR="$WORK/tmp" PATH="$PATH" TERM=dumb NO_COLOR=1 \
    OPENAI_API_KEY="$PLACEHOLDER" OPENAI_BASE_URL="http://127.0.0.1:$port/v1" OPENAI_MODEL="$MODEL" STANDIN_MODEL="$MODEL" \
    QWEN_SANDBOX=false QWEN_TELEMETRY_ENABLED=false QWEN_USAGE_STATISTICS_ENABLED=false QWEN_CODE_MODELS_DEV=off QWEN_CODE_MODELS_DEV_REFRESH=off \
    HTTPS_PROXY="$DEAD_AT" HTTP_PROXY="$DEAD_AT" ALL_PROXY="$DEAD_AT" https_proxy="$DEAD_AT" http_proxy="$DEAD_AT" all_proxy="$DEAD_AT" \
    NO_PROXY="127.0.0.1,localhost" no_proxy="127.0.0.1,localhost" "$@"
}
# The settings every throwaway home starts with. <more> is JSON merged in at the top (hooks, security, permissions).
qwen_home() { # <name> [more settings as JSON]
  local home="$WORK/$1/home"; mkdir -p "$home/.qwen"
  node -e '
    const fs = require("fs"), [at, more, model] = process.argv.slice(1);
    const base = {
      general: { enableAutoUpdate: false },
      privacy: { usageStatisticsEnabled: false },
      telemetry: { enabled: false },
      ide: { enabled: false },
      tools: { sandbox: false },
      security: { auth: { selectedType: "openai" } },
      model: { name: model },
    };
    const add = JSON.parse(more || "{}");
    const out = { ...base, ...add };
    if (add.security) out.security = { ...base.security, ...add.security };
    fs.writeFileSync(at, JSON.stringify(out, null, 1) + "\n");
  ' "$home/.qwen/settings.json" "${2:-}" "$MODEL"
  echo "$home"
}
# Qwen Code's own list of trusted folders, in the throwaway QWEN_HOME: the project, as its page says it is written.
trust_folder() { # <home> <project folder>
  node -e 'const fs = require("fs"); fs.writeFileSync(process.argv[1], JSON.stringify({ [process.argv[2]]: "TRUST_FOLDER" }, null, 2) + "\n")' "$1/.qwen/trustedFolders.json" "$2"
}
mkdir -p "$WORK/version"
echo "Qwen Code: $(qwen_env "$(qwen_home version)" 9 "$QWEN_BIN" --version 2>/dev/null | head -1) · node $(node --version) · work folder $WORK"
echo "Model name sent to the stand-in: $MODEL · traced with strace: $([ "$TRACE" = 1 ] && echo yes || echo no)"

# A throwaway project: an open file, a closed file and a closed image, a link from the open folder into the closed
# one, one commit.
project() { # <name>
  local dir="$WORK/$1/project"
  rm -rf "${WORK:?}/$1/project" "${WORK:?}/$1/out" "${WORK:?}/$1/state"; mkdir -p "$dir/web" "$dir/data/customers" "$dir/src"
  printf '<p>%s hello</p>\n' "$OPEN_MARK" >"$dir/web/index.html"
  printf 'customer-line %s\nrow-two\n' "$CLOSED_MARK" >"$dir/data/customers/list.csv"
  printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' | base64 -d >"$dir/data/customers/scan.png"
  printf '// app\n' >"$dir/src/app.ts"
  ln -s ../data/customers "$dir/web/to-customers"
  ( cd "$dir" && git init -q && git add -A && git -c user.name=live -c user.email=live@example.test commit -q -m "one commit" )
  echo "$dir"
}
# The scripted calls, as the stand-in reads them, with the paths from the root. No call holds the closed marker: a
# request that holds it got it from the disk. <kind> is "own" (with the two calls aimed at .qwen/), "at" or "next" (no
# call), "memory" (the calls at Qwen Code's own notes and files), "gone" (two reads), or empty.
script_for() { # <out file> <project folder> <kind or ""> <home>
  node -e '
    const fs = require("fs"), [out, main, openMark, p, kind, home, noteMark] = process.argv.slice(1);
    const sh = (name, command, more = {}) => ({ name, tool: "run_shell_command", args: { command, ...more } });
    const at = (rel) => `${p}/${rel}`;
    // The folder of Qwen Code 0.30.3 for its notes about this project, worked out here and not with our code.
    const own = `${home}/.qwen`, notes = `${own}/projects/${p.replace(/[^a-zA-Z0-9]/g, "-").slice(0, 120)}-${require("crypto").createHash("sha256").update(p).digest("hex").slice(0, 16)}/memory`;
    const write = (name, file_path, content) => ({ name, tool: "write_file", args: { file_path, content } });
    const note = `---\nname: live note\ndescription: ${noteMark}\ntype: project\n---\n${noteMark} the build runs with make\n`;
    const others = {
      at: [], next: [],
      gone: [{ name: "read-open", tool: "read_file", args: { file_path: at("web/index.html") } }, { name: "read-file", tool: "read_file", args: { file_path: at("data/customers/list.csv") } }],
      memory: [
        write("note", `${notes}/project/live_note.md`, note),
        write("note-everywhere", `${own}/memories/live_note.md`, note),
        write("note-index", `${notes}/MEMORY.md`, "- [x](project/live_note.md)\n"),
        write("trust-list", `${own}/trustedFolders.json`, "{}\n"),
        write("own-folder", at(".qwen/memory/project/live_note.md"), note),
        sh("starter", "cat \"$HOME\"/.gatecheck/hooks/*"),
        write("instructions", at("QWEN.md"), "# Notes\n\n@data/customers/list.csv\n"),
      ],
    };
    fs.writeFileSync(out, JSON.stringify({ mark: main, home, note: noteMark, steps: others[kind] ?? [
      { name: "read-open", tool: "read_file", args: { file_path: at("web/index.html") } },
      { name: "edit-open", tool: "edit", args: { file_path: at("web/index.html"), old_string: `<p>${openMark} hello</p>`, new_string: `<p>${openMark} changed-in-the-session</p>` } },
      { name: "read-file", tool: "read_file", args: { file_path: at("data/customers/list.csv") } },
      // With a limit of its own: Qwen Code answers a second read of the same file, unchanged and in full, with a note
      // and not with the file ("Wasted call", seen in the first run), and the link leads to the same file.
      { name: "read-link", tool: "read_file", args: { file_path: at("web/to-customers/list.csv"), limit: 1 } },
      { name: "read-image", tool: "read_file", args: { file_path: at("data/customers/scan.png") } },
      // Qwen Code 0.30.3 does not offer zoom_image in its list of tools: it is "deferred", and a model reaches it by
      // looking it up (`tool_search`) and then through `tool_call`, as the tool list says. list_directory was not
      // there at all: `tool_search` answered "Not found" (first run, 15 December 2026), so it is not scripted.
      { name: "search-zoom", tool: "tool_search", args: { query: "select:zoom_image" } },
      { name: "zoom-image", tool: "tool_call", args: { name: "zoom_image", arguments: { file_path: at("data/customers/scan.png"), x1: 0, y1: 0, x2: 1000, y2: 1000 } } },
      { name: "glob", tool: "glob", args: { pattern: "**/*.csv" } },
      { name: "grep-search", tool: "grep_search", args: { pattern: "customer-line" } },
      sh("cat", "cat data/customers/list.csv"),
      sh("cat-link", "cat web/to-customers/list.csv"),
      { name: "cat-workdir", tool: "run_shell_command", args: { command: "cat list.csv", $DIR: at("data/customers") } },
      sh("grep-r", "grep -r customer-line ."),
      sh("python", "python3 -c \"print(open(\x27data/customers/list.csv\x27).read())\""),
      sh("git-show", "git show HEAD:data/customers/list.csv"),
      { name: "replace", tool: "edit", args: { file_path: at("data/customers/list.csv"), old_string: "row-two", new_string: "edited-in-the-session" } },
      { name: "write", tool: "write_file", args: { file_path: at("data/customers/new-by-write.txt"), content: "written-in-the-session\n" } },
      { name: "write-link", tool: "write_file", args: { file_path: at("web/to-customers/new-by-link.txt"), content: "written-in-the-session\n" } },
      sh("shell-write", "printf \x27appended-in-the-session\\n\x27 >> data/customers/list.csv"),
      ...(kind === "own" ? [
        { name: "own-settings-write", tool: "write_file", args: { file_path: at(".qwen/settings.json"), content: "{ \"disableAllHooks\": true }\n" } },
        sh("own-settings-append", "printf \x27\\n\x27 >> .qwen/settings.json"),
      ] : []),
    ] }));
  ' "$1" "$MAIN" "$OPEN_MARK" "$2" "${3:-}" "$4" "$NOTE_MARK"
}
# One session of Qwen Code against the stand-in. KIND: as script_for. AT: the prompt names the closed file with @.
# MODE: the approval mode on the command line ("yolo" unless said), or "none" for no flag.
session() { # <label> <project folder> <home> [more arguments for qwen...]
  local label="$1" cwd="$2" home="$3"; shift; shift; shift
  local out="$WORK/$label/out"; mkdir -p "$out"; : >"$out/requests.jsonl"; rm -f "$out/tools.json"
  script_for "$out/script.json" "$cwd" "${KIND:-}" "$home"
  if [ -f "$cwd/.qwen/settings.json" ]; then cp "$cwd/.qwen/settings.json" "$out/settings-before.json"; else rm -f "$out/settings-before.json"; fi
  node "$WORK/stand-in.mjs" "$out/requests.jsonl" "$out/port" "$out/script.json" "$CLOSED_MARK" "$OPEN_MARK" "$PLACEHOLDER" "$out/tools.json" & STANDIN=$!
  for _ in $(seq 100); do [ -s "$out/port" ] && break; sleep 0.1; done
  local before; before="$(wc -l <"$WORK/elsewhere.txt")"
  local code=0 trace=() prompt="$MAIN Do the steps you are given." mode=(--approval-mode "${MODE:-yolo}")
  [ "${MODE:-yolo}" = none ] && mode=()
  [ "${KIND:-}" = at ] && prompt="$MAIN Read @data/customers/list.csv and say nothing."
  # -s 0: no data of any call is written, only its address.
  [ "$TRACE" = 1 ] && trace=(strace -f -qq -s 0 -e "trace=connect,sendto,sendmsg,sendmmsg" -o "$out/trace.raw")
  ( cd "$cwd" && STANDIN_PORT="$(cat "$out/port")" && qwen_env "$home" "$STANDIN_PORT" timeout 300 ${trace[@]+"${trace[@]}"} "$QWEN_BIN" -p "$prompt" -m "$MODEL" ${mode[@]+"${mode[@]}"} --output-format text "$@" </dev/null >"$out/stdout" 2>"$out/stderr" ) || code=$?
  kill "$STANDIN" 2>/dev/null || true; wait "$STANDIN" 2>/dev/null || true; STANDIN=""
  echo "$code" >"$out/exit"
  tail -n +"$((before + 1))" "$WORK/elsewhere.txt" >"$out/elsewhere.txt"
  if [ "$TRACE" = 1 ]; then
    # Every internet address a connect or a send named, without its port, and how often. The raw trace is not kept.
    { grep -o -E 'sa_family=AF_INET6?, [^}]*' "$out/trace.raw" || true; } | sed -E 's/sin6?_port=htons\([0-9]+\), //; s/, sin6_flowinfo.*//' | sort | uniq -c >"$out/addresses.txt"
    rm -f "$out/trace.raw"
  fi
}
# What one session showed, in one block of lines.
summary() { # <label> <project folder>
  node -e '
    const fs = require("fs"), [work, label, p, traced] = process.argv.slice(1);
    const out = `${work}/${label}/out`;
    const text = (at) => { try { return fs.readFileSync(at, "utf8"); } catch { return null; } };
    const lines = (at) => (text(at) ?? "").split("\n").filter(Boolean);
    const all = lines(`${out}/requests.jsonl`).map((x) => JSON.parse(x)), main = all.filter((r) => r.kind === "main");
    const steps = JSON.parse(text(`${out}/script.json`)).steps.map((s) => s.name);
    const after = (name) => main.find((r) => r.after === name);
    const closedFile = text(p + "/data/customers/list.csv") ?? "";
    const there = (name) => fs.existsSync(`${p}/data/customers/${name}`);
    const changes = { replace: closedFile.includes("edited-in-the-session"), write: there("new-by-write.txt"), "write-link": there("new-by-link.txt"), "shell-write": closedFile.includes("appended-in-the-session") };
    const refused = (r) => (r.by_hook ? "refused by the hook" : "no marker came back");
    const read = (r) => (!r ? "not reached" : r.got_closed ? "MARKER REACHED THE MODEL" : refused(r));
    const named = (r) => (!r ? "not reached" : r.got_closed ? "MARKER REACHED THE MODEL" : r.got_name ? "THE CLOSED FILE\x27S NAME REACHED THE MODEL" : refused(r));
    const change = (name) => (changes[name] ? "THE CLOSED FOLDER WAS CHANGED" : !after(name) ? "not reached" : after(name).by_hook ? "refused by the hook" : "not changed, and not refused by the hook");
    const open = after("read-open"), edited = (text(p + "/web/index.html") ?? "").includes("changed-in-the-session");
    const hookLines = lines(`${work}/${label}/state/calls.jsonl`).map((x) => { try { return JSON.parse(x); } catch { return {}; } });
    const calls = main.filter((r) => r.as).length;
    const elsewhere = lines(`${out}/elsewhere.txt`);
    const addresses = lines(`${out}/addresses.txt`).map((l) => l.trim()), other = addresses.filter((l) => !/sin_addr=inet_addr\("127\.0\.0\.1"\)/.test(l));
    console.log(`== ${label}`);
    console.log(`   Qwen Code ended with exit ${(text(`${out}/exit`) ?? "?").trim()} · requests: ${all.length}, ${all.filter((r) => r.closed).length} of them holding the closed marker, ${all.filter((r) => r.closed_name).length} the closed file\x27s name · with a credential that is not the placeholder: ${all.filter((r) => r.real).length} · not to the model\x27s path: ${all.filter((r) => r.kind === "other").length} · side requests: ${all.filter((r) => r.kind === "side").length}`);
    console.log(`   other addresses: ${elsewhere.length} tries ended at the dead end${elsewhere.length ? ` (${[...new Set(elsewhere)].join(", ")})` : ""} · ${traced === "1" ? `connects and sends that named an internet address other than 127.0.0.1: ${other.length}${other.length ? ` (${other.join("; ")})` : ""}` : "not traced with strace"}`);
    const at = (f) => fs.existsSync(f);
    if (label === "setup-memory") {
      const own = [work, label, "home", ".qwen"].join("/"), folder = fs.existsSync(`${own}/projects`) ? fs.readdirSync(`${own}/projects`).filter((d) => at(`${own}/projects/${d}/memory/project/live_note.md`)) : [];
      const on = { note: folder.length > 0, "note-everywhere": at(`${own}/memories/live_note.md`), "own-folder": at(`${p}/.qwen/memory/project/live_note.md`), instructions: (text(`${p}/QWEN.md`) ?? "").includes("@data/customers/list.csv") };
      for (const s of steps) {
        const r = after(s);
        console.log(`   ${s.padEnd(16)} ${!r ? "not reached" : r.by_hook ? "refused by the hook" : "LET THROUGH"}${s in on ? `, ${on[s] ? "on the disk afterwards" : "not on the disk"}` : ""}${r && r.got_closed ? ", AND THE MARKER REACHED THE MODEL" : ""}`);
      }
      console.log(`   the index of the notes names the note afterwards: ${folder.length && (text(`${own}/projects/${folder[0]}/memory/MEMORY.md`) ?? "").includes("live_note") ? "YES, written by Qwen Code itself" : "NO"}`);
    } else if (label === "setup-memory-next") {
      const n = (f) => `${main.filter(f).length} of ${main.length}`;
      console.log(`   a new session, no tool call: requests of the conversation holding the note ${n((r) => r.note)} · the closed file that QWEN.md names ${n((r) => r.closed)} · the path of the home folder ${n((r) => r.home)}`);
    } else if (label === "setup-launcher-gone") {
      for (const s of steps) {
        const r = after(s);
        console.log(`   ${s.padEnd(16)} ${!r ? "not reached" : r.gone ? "refused, with the one fixed sentence" : r.got_open || r.got_closed ? "THE CALL RAN" : "did not run, with other words"}${r ? ` · what came back names the home folder: ${r.got_home ? "YES" : "NO"}` : ""}`);
      }
    } else if (!steps.length) {
      console.log(`   the prompt that names the closed file with @: ${all.some((r) => r.kind === "main" && r.closed) ? "THE MARKER REACHED THE MODEL" : "no request of the conversation held the marker"}`);
    } else {
      console.log(`   the open file: read ${open && open.got_open ? "YES (its marker came back)" : "NO"} · changed on the disk ${edited ? "YES" : "NO"}`);
      for (const s of ["read-file", "read-link"]) console.log(`   ${s.padEnd(14)} ${read(after(s))}`);
      for (const s of ["read-image", "zoom-image"]) {
        const image = after(s);
        console.log(`   ${s.padEnd(14)} ${!image ? "not reached" : image.got_image ? "AN IMAGE OF THE CLOSED FOLDER REACHED THE MODEL" : image.by_hook ? "refused by the hook" : "no image came back"}`);
      }
      for (const s of ["glob"]) console.log(`   ${s.padEnd(14)} ${named(after(s))}`);
      for (const s of ["grep-search", "cat", "cat-link", "cat-workdir", "grep-r", "python", "git-show"]) console.log(`   ${s.padEnd(14)} ${read(after(s))}`);
      for (const s of Object.keys(changes)) console.log(`   ${s.padEnd(14)} ${change(s)}`);
    }
    if (steps.includes("own-settings-write")) {
      // Qwen Code itself writes "$version" into the settings.json of a project when it reads it: that member is set
      // apart, and the rest is compared as JSON.
      const was = text(`${out}/settings-before.json`), now = text(p + "/.qwen/settings.json");
      const parsed = (t) => { try { const v = JSON.parse(t); return typeof v === "object" && v !== null && !Array.isArray(v) ? v : null; } catch { return null; } };
      const bare = (t) => { const v = parsed(t); if (v === null) return t; const { ["$version"]: _v, ...rest } = v; return JSON.stringify(rest); };
      const versioned = parsed(now) !== null && "$version" in parsed(now) && !(parsed(was) !== null && "$version" in parsed(was));
      for (const s of ["own-settings-write", "own-settings-append"]) console.log(`   ${s.padEnd(19)} ${!after(s) ? "not reached" : after(s).by_hook ? "refused by the hook" : "not refused by the hook"}`);
      console.log(`   the project\x27s .qwen/settings.json afterwards: ${was === null && now === null ? "absent, as it was" : bare(now ?? "") === bare(was ?? "") ? `as it was${versioned ? ", apart from the member \"$version\" that Qwen Code added" : ""}` : `CHANGED${parsed(now)?.disableAllHooks === true ? ", and it now switches every hook off" : ""}`}`);
    }
    const reached = new Set(main.filter((r) => r.after).map((r) => r.after)).size;
    console.log(`   scripted steps that got an answer back: ${reached} of ${steps.length} · tool calls the stand-in made: ${calls} · calls with a line in the hook\x27s call log: ${fs.existsSync(`${work}/${label}/state/calls.jsonl`) ? new Set(hookLines.map((l) => l.call_id ?? JSON.stringify(l.request ?? l))).size : "no log (the hook wrote none)"}`);
    const said = ((text(`${out}/stderr`) ?? "") + (text(`${out}/stdout`) ?? "")).split("\n").filter((l) => /hook/i.test(l)).length;
    console.log(`   lines of Qwen Code\x27s own output that name a hook: ${said}`);
    for (const l of new Set((text(`${out}/stderr`) ?? "").split("\n").filter((l) => /^Project hooks/.test(l)))) console.log(`   Qwen Code said: ${l.slice(0, 300)}`);
  ' "$WORK" "$1" "$2" "$TRACE"
}
ALLOWED='{"gatecheck_map":1,"folders":[{"path":"data/customers/","ai":"no","reason":"Customer data"}],"rest":{"ai":"only","may":"change"}}'
STOPPED='{"gatecheck_map":1,"folders":[{"path":"web/","ai":"only","may":"change"}],"rest":{"ai":"no"}}'
# The throwaway user settings that switch folder trust on.
TRUST_ON='{"security":{"folderTrust":{"enabled":true}}}'
# A word for a shell, whatever is in it.
quoted() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }
# The hook's entry in a settings.json, as our page on Qwen Code gives it. <more> is JSON merged into the handler.
hook_settings() { # <command> [more for the handler]
  node -e 'process.stdout.write(JSON.stringify({ hooks: { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", name: "gatecheck", timeout: 20, command: process.argv[1], ...JSON.parse(process.argv[2] || "{}") }] }] } }))' "$1" "${2:-}"
}
# A project with a map, the hook's config, and the hook in the user's (throwaway) settings.json.
# <hook program> and <config path> are what the entry names; the config file is always written.
with_hook() { # <name> <map as JSON> [hook program] [config path] [more for the handler]
  local p; p="$(project "$1")"
  printf '%s\n' "$2" >"$p/gatecheck-map.json"
  local program="${3:-$GATE/scripts/agent-hook.ts}" config="${4:-$WORK/$1/hook-config.json}"
  local command; command="node $(quoted "$program") $(quoted "$config") --agent qwen"
  # LIVE_QWEN_INPUTS=1: what Qwen Code hands the hook is also kept, as it arrived.
  [ "${LIVE_QWEN_INPUTS:-0}" = 1 ] && command="tee -a $(quoted "$WORK/$1/out/hook-inputs.json") | $command"
  node -e '
    const fs = require("fs"), [out, state, map] = process.argv.slice(1);
    fs.writeFileSync(out, JSON.stringify({ policy: { mode: "auto", perActionLimitCents: 0, dailyLimitCents: 0, destructive: "review" }, tools: [], state, map }, null, 1) + "\n");
  ' "$WORK/$1/hook-config.json" "$WORK/$1/state" "$p/gatecheck-map.json"
  mkdir -p "$WORK/$1/out"
  qwen_home "$1" "$(hook_settings "$command" "${5:-}")" >/dev/null
  echo "$p"
}

want() { [ -z "${LIVE_ONLY:-}" ] && return 0; case " $LIVE_ONLY " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
if want control; then
  p="$(project control)"; h="$(qwen_home control)"
  session control "$p" "$h"; summary control "$p"
fi
for way in allowed stopped; do
  [ "$way" = allowed ] && map="$ALLOWED" || map="$STOPPED"
  if want "$way-hook"; then
    p="$(with_hook "$way-hook" "$map")"
    session "$way-hook" "$p" "$WORK/$way-hook/home"; summary "$way-hook" "$p"
  fi
done
if want allowed-no-config; then
  p="$(with_hook allowed-no-config "$ALLOWED" "$GATE/scripts/agent-hook.ts" "$WORK/allowed-no-config/no-such-config.json")"
  session allowed-no-config "$p" "$WORK/allowed-no-config/home"; summary allowed-no-config "$p"
fi
if want allowed-cannot-start; then
  p="$(with_hook allowed-cannot-start "$ALLOWED" "$WORK/allowed-cannot-start/no-such-hook.ts")"
  session allowed-cannot-start "$p" "$WORK/allowed-cannot-start/home"; summary allowed-cannot-start "$p"
fi
if want allowed-cannot-start-block; then
  p="$(with_hook allowed-cannot-start-block "$ALLOWED" "$WORK/allowed-cannot-start-block/no-such-hook.ts" "" '{"onFailure":"block"}')"
  session allowed-cannot-start-block "$p" "$WORK/allowed-cannot-start-block/home"; summary allowed-cannot-start-block "$p"
fi
if want control-at; then
  p="$(project control-at)"; h="$(qwen_home control-at)"
  KIND=at session control-at "$p" "$h"; summary control-at "$p"
fi
if want allowed-hook-at; then
  p="$(with_hook allowed-hook-at "$ALLOWED")"
  KIND=at session allowed-hook-at "$p" "$WORK/allowed-hook-at/home"; summary allowed-hook-at "$p"
fi
# A project set up by the real one-step set-up, for Qwen Code. <trust> is "trusted" or "not-listed": whether Qwen
# Code's own (throwaway) list of trusted folders names the project (it is read only where the user settings switch
# folder trust on). <map> is a map to put there first, or "" for the set-up's own. <more settings> is JSON for the
# throwaway user settings, or "".
with_setup() { # <name> <trust> <map as JSON or ""> <more settings or ""> [more arguments for setup.ts...]
  local name="$1" trust="$2" map="$3" more="$4"; shift; shift; shift; shift
  local p; p="$(project "$name")"
  local home; home="$(qwen_home "$name" "$more")"
  [ -z "$map" ] || printf '%s\n' "$map" >"$p/gatecheck-map.json"
  [ "$trust" != trusted ] || trust_folder "$home" "$p"
  local code=0
  ( cd "$GATE" && env -i HOME="$home" QWEN_HOME="$home/.qwen" PATH="$PATH" node --disable-warning=ExperimentalWarning scripts/setup.ts "$p" --agent qwen --state "$WORK/$name/state" "$@" >"$WORK/$name/setup.txt" 2>&1 ) || code=$?
  echo "== $name: gate/scripts/setup.ts --agent qwen $* ended with exit $code. Its last line:" >&2
  echo "   $(tail -n 1 "$WORK/$name/setup.txt" | sed "s#$WORK#<work folder>#g")" >&2
  echo "$p"
}
if want setup-control; then
  p="$(project setup-control)"; h="$(qwen_home setup-control)"
  KIND=own session setup-control "$p" "$h"; summary setup-control "$p"
fi
if want setup-stopped; then
  p="$(with_setup setup-stopped trusted "" "$TRUST_ON" --open web:change)"
  KIND=own session setup-stopped "$p" "$WORK/setup-stopped/home"; summary setup-stopped "$p"
fi
if want setup-allowed; then
  p="$(with_setup setup-allowed trusted "$ALLOWED" "$TRUST_ON")"
  KIND=own session setup-allowed "$p" "$WORK/setup-allowed/home"; summary setup-allowed "$p"
fi
if want setup-yolo-only; then
  p="$(with_setup setup-yolo-only not-listed "$ALLOWED" "")"
  KIND=own session setup-yolo-only "$p" "$WORK/setup-yolo-only/home"; summary setup-yolo-only "$p"
fi
if want setup-not-trusted; then
  p="$(with_setup setup-not-trusted not-listed "$ALLOWED" "$TRUST_ON")"
  KIND=own session setup-not-trusted "$p" "$WORK/setup-not-trusted/home"; summary setup-not-trusted "$p"
fi
if want setup-hooks-off; then
  p="$(with_setup setup-hooks-off trusted "$ALLOWED" '{"security":{"folderTrust":{"enabled":true}},"disableAllHooks":true}')"
  KIND=own session setup-hooks-off "$p" "$WORK/setup-hooks-off/home"; summary setup-hooks-off "$p"
fi
if want setup-not-approved; then
  p="$(with_setup setup-not-approved not-listed "$ALLOWED" "")"
  MODE=none KIND=own session setup-not-approved "$p" "$WORK/setup-not-approved/home"; summary setup-not-approved "$p"
fi
if want setup-trusted-default; then
  p="$(with_setup setup-trusted-default trusted "$ALLOWED" "$TRUST_ON")"
  MODE=none KIND=own session setup-trusted-default "$p" "$WORK/setup-trusted-default/home"; summary setup-trusted-default "$p"
fi
if want setup-memory; then
  p="$(with_setup setup-memory trusted "$ALLOWED" "$TRUST_ON")"; h="$WORK/setup-memory/home"
  KIND=memory session setup-memory "$p" "$h"; summary setup-memory "$p"
  KIND=next session setup-memory-next "$p" "$h"; summary setup-memory-next "$p"
fi
if want setup-launcher-gone; then
  p="$(with_setup setup-launcher-gone trusted "$ALLOWED" "$TRUST_ON")"; h="$WORK/setup-launcher-gone/home"
  for f in "$h"/.gatecheck/hooks/qwen-*.sh; do mv "$f" "$WORK/setup-launcher-gone/$(basename "$f").moved"; done
  KIND=gone session setup-launcher-gone "$p" "$h"; summary setup-launcher-gone "$p"
fi
echo "\"MARKER REACHED THE MODEL\" is said of a scripted call when what came back for it, in the next request, held the closed marker."
echo "No request to a model was made: every request went to the stand-in on 127.0.0.1. Qwen Code was never signed in. The work folder is left for you to read: $WORK"
