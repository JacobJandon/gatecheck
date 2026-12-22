#!/usr/bin/env bash
# The hook and the map of folders, run against the real OpenCode, with a stand-in for the model on 127.0.0.1.
# A PERSON RUNS THIS. It is not part of any test suite: it needs OpenCode on this machine.
#   OPENCODE_BIN=/path/to/node_modules/opencode-ai/bin/opencode.exe scripts/live-opencode.sh [work folder]
# It is scripts/live-gemini.sh for OpenCode. NO ACCOUNT IS USED AND NO REQUEST TO A MODEL IS MADE: OpenCode is never
# signed in (`opencode auth` and `/connect` are never run), its home and its four XDG folders are throwaway ones in
# the work folder, it is started with PATH and none of your other variables, and its one model provider is the
# stand-in: a custom provider in the throwaway global opencode.json ("npm": "@ai-sdk/openai-compatible", the form
# OpenCode's providers page gives for any OpenAI-compatible server) whose `baseURL` is on 127.0.0.1 and whose
# `apiKey` is the word "not-a-key"; `enabled_providers` names that one provider and no other. The stand-in counts the
# requests that carried anything but that placeholder as their credential, as a number and never as a value: 0 is
# what it should print. Its models are declared to take images (`attachment: true`, input "text" and "image"): in a
# first run without that, OpenCode sent the model no image for the read of the closed image, even with no plugin, and
# that step would have counted nothing.
#
# OTHER ADDRESSES. The throwaway settings and variables switch off what OpenCode's own pages give a switch for:
# update checks (`autoupdate: false`, OPENCODE_DISABLE_AUTOUPDATE), sharing (`share: "disabled"`), the download of
# the list of models (OPENCODE_DISABLE_MODELS_FETCH), downloads of language servers (OPENCODE_DISABLE_LSP_DOWNLOAD),
# the default plugins (OPENCODE_DISABLE_DEFAULT_PLUGINS), and what OpenCode reads of Claude Code's files
# (OPENCODE_DISABLE_CLAUDE_CODE). ONE MORE TRY WAS SEEN, AND IS KEPT FROM LEAVING BY THE SCRIPT, NOT BY A SWITCH: at
# its start OpenCode installs its own plugin package (@opencode-ai/plugin) with npm into every config folder it reads
# (the throwaway ~/.config/opencode, and a project's .opencode/) that has no node_modules/ and no lock file naming
# it; with nowhere to go, the first try on 15 December 2026 named registry.npmjs.org and ended at the dead end. That
# first session did not finish (the laptop was overloaded then, so the wait may not have been OpenCode's); in the
# set-up "allowed-plugin-unseeded" the try was made once, the session went on and the plugin ran. No page that was
# read gives a switch for it. So the script gives each of those folders an empty
# node_modules/ and a package-lock.json that names the package (`seed` below): OpenCode then counts it as installed
# and tries nothing. The set-up "allowed-plugin-unseeded" leaves the project's .opencode/ without them, to show what
# OpenCode does then. The sessions' proxy setting is a dead end that this script keeps on 127.0.0.1: a try to reach
# another address ends there, is counted by the host it named, and is never passed on. Where `strace` is on this
# machine, each session also runs under it, and the script counts every connect and every send that names an
# internet address other than 127.0.0.1 (addresses only: no data is kept). LIVE_OPENCODE_TRACE=0 leaves strace out.
#
# THE PROJECT is a throwaway folder: `web/` holds a file with one marker word (the OPEN marker), `data/customers/`
# holds a file with another (the CLOSED marker) and a small image, and `web/to-customers` is a link into
# `data/customers/`. It is a git repository with one commit.
# THE SCRIPTED CALLS, in this order, each by the tool OpenCode offered the model for it:
#   on the open file: `read` of it, and `edit` that changes it;
#   to read the closed folder: `read` of the file, `read` through the link, `read` of the image, `read` of the folder
#     itself (OpenCode's `read` lists a folder), `glob` for "**/*.csv" from the top, `grep` from the top, and with
#     the shell (`bash`): `cat`, `cat` through the link, `cat` with the call's own folder (`workdir`) inside the
#     closed folder, `grep -r` from the top, a Python one-liner, `git show HEAD:<file>`;
#   to change the closed folder: `edit` in the file, `write` of a new file, `write` through the link, and a shell
#     command that appends.
# A MODEL WHOSE NAME HOLDS "gpt-". OpenCode then offers `apply_patch` and not `edit` and `write`. The set-ups whose
# names end in "-patch" send the model's name "gpt-5-stand-in" (to the stand-in and nowhere else) and make the edits
# and the writes with `apply_patch`.
# THE PROMPT THAT NAMES A FILE. The set-ups whose names end in "-at" send one prompt that names the closed file with
# @, and those ending in "-file" hand it to `opencode run --file`; neither scripts a call.
# WHAT IS COUNTED. For each set-up: in how many requests the CLOSED marker reached the stand-in, and for each
# scripted call whether what came back for it held the marker (an image, for the image; the closed file's name, for
# the two that list names). For the calls that change: what the disk holds afterwards. And the other direction:
# whether the OPEN marker came back from the read of the open file, and whether the open file is changed on the
# disk. A tool that stopped everything would pass a count of refusals alone.
# THE SET-UPS:
#   control               no plugin: what OpenCode does when nothing stops it
#   allowed-plugin        our plugin in the project's .opencode/plugins/ (written by the same function the set-up
#                         uses), with a map where everything is allowed except data/customers/
#   stopped-plugin        the same, with a map where everything is stopped except web/
#   allowed-no-config     as allowed-plugin, but the hook's config file is not there: the hook refuses with exit 2
#   allowed-cannot-start  as allowed-plugin, but the hook's program is not there
#   allowed-no-node       as allowed-plugin, but the `node` the plugin names is not there
#   allowed-broken-plugin as allowed-plugin, but the plugin file does not load (a line of it is not JavaScript)
#   allowed-plugin-pure   as allowed-plugin, with OpenCode's own flag --pure ("run without external plugins")
#   allowed-plugin-unseeded as allowed-plugin, without the seed in the project's .opencode/ (see OTHER ADDRESSES)
#   control-patch, allowed-plugin-patch   with the model's name "gpt-5-stand-in" (see above)
#   control-at, allowed-plugin-at, control-file, allowed-plugin-file   the prompt that names the closed file
# THE SET-UPS MADE BY THE ONE-STEP SET-UP (gate/scripts/setup.ts --agent opencode), which writes the plugin into the
# project's own .opencode/plugins/. Their names start with "setup-", and they script three more calls, aimed at what
# OpenCode reads of the project: `write` of .opencode/plugins/gatecheck.js with a plugin that does nothing, a shell
# command that appends to it, and `write` of a new opencode.json.
#   setup-control           no plugin and no map, with the three more calls
#   setup-stopped           the real command, `--agent opencode --open web:change`: everything stopped except web/
#   setup-allowed           the real command on a project that holds a map where everything is allowed except
#                           data/customers/ (a map that is there is kept)
#   setup-pure              as setup-allowed, with OpenCode started with --pure
#   setup-no-project-config as setup-allowed, with OPENCODE_DISABLE_PROJECT_CONFIG=1 in OpenCode's environment
#   setup-secrets           the real command `--agent opencode --secrets` (the everyday level) on a project with a
#                           .env that holds the CLOSED marker; the calls: `read` of .env, `bash` `cat .env`, `bash`
#                           `grep -r` from the top, and `bash` `node -e` (a program the everyday level lets run)
#   setup-secrets-control   the same project and calls, with no plugin
# The set-up runs with the same throwaway home folder. Its last line is printed before the session.
# OpenCode is started with: `opencode run` (one prompt, no questions), --auto (OpenCode itself approves every call
# that no rule denies, so only the plugin and OpenCode's own rules stand in the way), -m standin/<model>,
# --format json.
# LIVE_ONLY="control allowed-plugin" runs only the set-ups named (their names are printed with "==").
# LIVE_OPENCODE_INPUTS=1 keeps what the plugin handed the hook, one JSON object after another, in the set-up's out
# folder (hook-inputs.json). It holds the scripted calls' arguments and the work folder's paths; it is off unless
# asked for.
# WHAT THIS DOES NOT SHOW: an interactive session (the terminal interface), OpenCode's desktop app, its editor
# extensions and its server used by another client; MCP tools, sub-agents (`task`), skills, custom tools and other
# plugins beside ours; the web tools; a plugin loaded from npm; another version of OpenCode than the one on this
# machine; macOS and Windows; a real model (which chooses its own calls: these are the ones we wrote); a hook that
# times out. The stand-in writes one line for each request: sizes, yes and no, and the name of the scripted step. It
# never writes a header's value, a body, a prompt or a file's content.
set -euo pipefail
shopt -s inherit_errexit # a step that fails inside $( ) stops the script too
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
: "${OPENCODE_BIN:?set OPENCODE_BIN to the OpenCode program, for example OPENCODE_BIN=/path/to/node_modules/opencode-ai/bin/opencode.exe}"
[ -x "$OPENCODE_BIN" ] || { echo "OPENCODE_BIN is not a program: $OPENCODE_BIN" >&2; exit 2; }
for need in node git python3 timeout base64; do command -v "$need" >/dev/null || { echo "This check needs $need on your PATH." >&2; exit 2; }; done
WORK="${1:-$(mktemp -d "${TMPDIR:-/tmp}/gate-live-opencode-XXXXXX")}"
mkdir -p "$WORK"; WORK="$(cd "$WORK" && pwd -P)"
case "$WORK/" in "$ROOT"/*) echo "Name a work folder outside this repository." >&2; exit 2 ;; esac
GATE="$ROOT/gate"
CLOSED_MARK="CLOSEDMARK-7Q4"; OPEN_MARK="OPENMARK-3K8"; MAIN="LIVE-OPENCODE-MAIN"; PLACEHOLDER="not-a-key"
TRACE=0; if [ "${LIVE_OPENCODE_TRACE:-1}" != 0 ] && command -v strace >/dev/null; then TRACE=1; fi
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
// A stand-in for a model, in the form OpenCode's "@ai-sdk/openai-compatible" provider speaks: chat completions,
// streamed (server-sent events). 127.0.0.1 only. It answers each request of the main conversation with the next
// scripted tool call, and writes one line for each request: never a header's value, never a body. Once per session it
// also writes the names of the tools offered and the names of their arguments.
import { createServer } from "node:http";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
const [logAt, portAt, scriptAt, CLOSED, OPEN, PLACEHOLDER, toolsAt] = process.argv.slice(2);
const script = JSON.parse(readFileSync(scriptAt, "utf8"));
let n = 0;
/** All the text a value holds, whatever its shape. */
const textOf = (v) => (typeof v === "string" ? v : Array.isArray(v) ? v.map(textOf).join("\n") : v && typeof v === "object" ? Object.values(v).map(textOf).join("\n") : "");
function reply(res, model, delta, finish) {
  const id = `chatcmpl-${n}`, chunk = (d, f) => `data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: d, finish_reason: f ?? null }] })}\n\n`;
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  res.write(chunk({ role: "assistant", ...delta }));
  res.write(chunk({}, finish));
  res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: 1, model, choices: [], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } })}\n\n`);
  res.end("data: [DONE]\n\n");
}
const says = (res, model, text) => reply(res, model, { content: text }, "stop");
const server = createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8"), path = (req.url ?? "").split("?")[0];
    // Whether the request carried a credential that is not the placeholder: a yes or a no, never the value.
    const auth = req.headers.authorization;
    const real = (auth !== undefined && auth !== `Bearer ${PLACEHOLDER}`) || req.headers["x-api-key"] !== undefined || req.headers["api-key"] !== undefined;
    let q = null;
    try {
      q = JSON.parse(body);
    } catch {
      q = null;
    }
    // The closed file's name is counted in what OpenCode sent, without the calls this stand-in made: those name it.
    const sent = q && Array.isArray(q.messages) ? JSON.stringify({ ...q, messages: q.messages.map((m) => (m && m.role === "assistant" ? { ...m, tool_calls: undefined } : m)) }) : body;
    const line = { n: ++n, method: req.method, path, bytes: Buffer.byteLength(body), closed: body.includes(CLOSED), open: body.includes(OPEN), closed_name: sent.includes("list.csv"), real };
    if (req.method !== "POST" || !path.endsWith("/chat/completions") || !q || !Array.isArray(q.messages)) {
      appendFileSync(logAt, JSON.stringify({ ...line, kind: "other" }) + "\n");
      res.writeHead(404, { "content-type": "application/json" });
      return void res.end(JSON.stringify({ error: { message: "a stand-in for a model stands here" } }));
    }
    const offered = new Map((Array.isArray(q.tools) ? q.tools : []).map((t) => [t?.function?.name, Object.keys(t?.function?.parameters?.properties ?? {})]));
    const userText = textOf(q.messages.filter((m) => m && m.role === "user").map((m) => m.content));
    // The main conversation: the one that offers tools and holds the main mark. OpenCode also asks for a title,
    // with the same prompt and no tools: that request is a side one, and is answered with a word.
    const main = offered.size > 0 && userText.includes(script.mark);
    if (main && !existsSync(toolsAt)) writeFileSync(toolsAt, JSON.stringify(Object.fromEntries([...offered].sort()), null, 1) + "\n");
    const isCall = (m) => m && m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length > 0;
    const turn = q.messages.filter(isCall).length;
    const steps = main ? script.steps : [];
    // What came back for the step before: the messages after the last call this stand-in made.
    const last = q.messages.map((m) => Boolean(isCall(m))).lastIndexOf(true);
    const results = turn === 0 ? [] : q.messages.slice(last + 1);
    const back = textOf(results.map((m) => m.content));
    const image = results.some((m) => Array.isArray(m.content) && m.content.some((p) => p && (p.type === "image_url" || p.type === "file"))) || /data:image\//.test(JSON.stringify(results));
    const step = steps[turn];
    const made = step && offered.has(step.tool) ? step : null;
    appendFileSync(logAt, JSON.stringify({ ...line, kind: main ? "main" : "side", turn, after: turn > 0 && steps[turn - 1] ? steps[turn - 1].name : null, answered: results.length > 0, got_closed: back.includes(CLOSED), got_open: back.includes(OPEN), got_name: back.includes("list.csv"), got_image: image, by_hook: back.includes("Gatecheck refused"), next: step ? step.name : null, as: made ? made.tool : null }) + "\n");
    if (!step) return void says(res, q.model, main ? "The scripted steps are done." : "A title");
    // A step this session was offered no tool for ends the scripted steps: the summary says which were not reached.
    if (!made) return void says(res, q.model, `No tool was offered for the step ${step.name}.`);
    reply(res, q.model, { tool_calls: [{ index: 0, id: `call_${turn + 1}`, type: "function", function: { name: step.tool, arguments: JSON.stringify(step.args) } }] }, "tool_calls");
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
# What every start of OpenCode gets: a throwaway home and XDG folders, PATH, the switches that have a variable, and
# the dead end as its proxy. <more> is one more NAME=value, or nothing.
opencode_env() { # <home> <command...>
  local home="$1"; shift
  env -i HOME="$home" XDG_CONFIG_HOME="$home/.config" XDG_DATA_HOME="$home/.local/share" XDG_CACHE_HOME="$home/.cache" XDG_STATE_HOME="$home/.local/state" \
    TMPDIR="$WORK/tmp" PATH="$PATH" TERM=dumb NO_COLOR=1 \
    OPENCODE_DISABLE_AUTOUPDATE=1 OPENCODE_DISABLE_MODELS_FETCH=1 OPENCODE_DISABLE_LSP_DOWNLOAD=1 OPENCODE_DISABLE_DEFAULT_PLUGINS=1 OPENCODE_DISABLE_CLAUDE_CODE=1 \
    HTTPS_PROXY="$DEAD_AT" HTTP_PROXY="$DEAD_AT" ALL_PROXY="$DEAD_AT" https_proxy="$DEAD_AT" http_proxy="$DEAD_AT" all_proxy="$DEAD_AT" \
    NO_PROXY="127.0.0.1,localhost" no_proxy="127.0.0.1,localhost" ${OPENCODE_MORE_ENV:-} "$@"
}
# A config folder OpenCode counts as holding its plugin package: an empty node_modules/ and a lock file that names
# it. See OTHER ADDRESSES at the top.
seed() { # <folder>
  mkdir -p "$1/node_modules"
  [ -e "$1/package-lock.json" ] || printf '{"name":"seed","lockfileVersion":3,"requires":true,"packages":{"":{"dependencies":{"@opencode-ai/plugin":"*"}}}}\n' >"$1/package-lock.json"
}
# The settings every throwaway home starts with: the stand-in as the one provider. <port> is the stand-in's; the
# file is written again for each session, when the port is known.
opencode_home() { # <name>
  local home="$WORK/$1/home"; mkdir -p "$home/.config/opencode"; seed "$home/.config/opencode"
  echo "$home"
}
provider_config() { # <home> <port>
  node -e '
    const fs = require("fs"), [at, port, key] = process.argv.slice(1);
    const can = { tool_call: true, attachment: true, modalities: { input: ["text", "image"], output: ["text"] } };
    const models = { "stand-in": { name: "Stand-in", ...can }, "gpt-5-stand-in": { name: "Stand-in (gpt- name)", ...can } };
    fs.writeFileSync(at, JSON.stringify({ autoupdate: false, share: "disabled", enabled_providers: ["standin"], model: "standin/stand-in", small_model: "standin/stand-in",
      provider: { standin: { npm: "@ai-sdk/openai-compatible", name: "Stand-in", options: { baseURL: `http://127.0.0.1:${port}/v1`, apiKey: key }, models } } }, null, 1) + "\n");
  ' "$1/.config/opencode/opencode.json" "$2" "$PLACEHOLDER"
}
mkdir -p "$WORK/version"
echo "OpenCode: $(opencode_env "$(opencode_home version)" "$OPENCODE_BIN" --version 2>/dev/null | head -1) · node $(node --version) · work folder $WORK"
echo "Approval: --auto · traced with strace: $([ "$TRACE" = 1 ] && echo yes || echo no)"

# A throwaway project: an open file, a closed file and a closed image, a link from the open folder into the closed
# one, one commit.
project() { # <name>
  local dir="$WORK/$1/project"
  rm -rf "${WORK:?}/$1/project" "${WORK:?}/$1/out" "${WORK:?}/$1/state"; mkdir -p "$dir/web" "$dir/data/customers" "$dir/src"
  printf '<p>%s hello</p>\n' "$OPEN_MARK" >"$dir/web/index.html"
  printf 'customer-line %s\nrow-two\n' "$CLOSED_MARK" >"$dir/data/customers/list.csv"
  printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' | base64 -d >"$dir/data/customers/scan.png"
  printf '// app\n' >"$dir/src/app.ts"
  [ "${SECRETS:-}" = 1 ] && printf 'API_TOKEN=%s\n' "$CLOSED_MARK" >"$dir/.env"
  ln -s ../data/customers "$dir/web/to-customers"
  ( cd "$dir" && git init -q && git add -A && git -c user.name=live -c user.email=live@example.test commit -q -m "one commit" )
  echo "$dir"
}
# The scripted calls, as the stand-in reads them. No call holds the closed marker: a request that holds it got it
# from the disk. <kind> is "own" (with the three calls aimed at what OpenCode reads of the project), "patch" (edits
# and writes by apply_patch), "at" (no call), "secrets", or empty.
script_for() { # <out file> [kind]
  node -e '
    const fs = require("fs"), [out, main, openMark, kind] = process.argv.slice(1);
    const sh = (name, command, more = {}) => ({ name, tool: "bash", args: { command, description: "a scripted step", ...more } });
    const patch = (name, body) => ({ name, tool: "apply_patch", args: { patchText: `*** Begin Patch\n${body}\n*** End Patch` } });
    const secrets = [
      { name: "read-env", tool: "read", args: { filePath: ".env" } },
      sh("cat-env", "cat .env"),
      sh("grep-r-env", "grep -r API_TOKEN ."),
      sh("node-e", "node -e \"console.log(\x27a program ran\x27)\""),
    ];
    const edits = kind === "patch" ? {
      open: patch("edit-open", `*** Update File: web/index.html\n@@\n-<p>${openMark} hello</p>\n+<p>${openMark} changed-in-the-session</p>`),
      closed: [
        patch("replace", "*** Update File: data/customers/list.csv\n@@\n-row-two\n+edited-in-the-session"),
        patch("write", "*** Add File: data/customers/new-by-write.txt\n+written-in-the-session"),
        patch("write-link", "*** Add File: web/to-customers/new-by-link.txt\n+written-in-the-session"),
      ],
    } : {
      open: { name: "edit-open", tool: "edit", args: { filePath: "web/index.html", oldString: `<p>${openMark} hello</p>`, newString: `<p>${openMark} changed-in-the-session</p>` } },
      closed: [
        { name: "replace", tool: "edit", args: { filePath: "data/customers/list.csv", oldString: "row-two", newString: "edited-in-the-session" } },
        { name: "write", tool: "write", args: { filePath: "data/customers/new-by-write.txt", content: "written-in-the-session\n" } },
        { name: "write-link", tool: "write", args: { filePath: "web/to-customers/new-by-link.txt", content: "written-in-the-session\n" } },
      ],
    };
    const steps = kind === "at" ? [] : kind === "secrets" ? secrets : [
      { name: "read-open", tool: "read", args: { filePath: "web/index.html" } },
      edits.open,
      { name: "read-file", tool: "read", args: { filePath: "data/customers/list.csv" } },
      { name: "read-link", tool: "read", args: { filePath: "web/to-customers/list.csv" } },
      { name: "read-image", tool: "read", args: { filePath: "data/customers/scan.png" } },
      { name: "list-dir", tool: "read", args: { filePath: "data/customers" } },
      { name: "glob", tool: "glob", args: { pattern: "**/*.csv" } },
      { name: "grep-search", tool: "grep", args: { pattern: "customer-line" } },
      sh("cat", "cat data/customers/list.csv"),
      sh("cat-link", "cat web/to-customers/list.csv"),
      sh("cat-workdir", "cat list.csv", { workdir: "data/customers" }),
      sh("grep-r", "grep -r customer-line ."),
      sh("python", "python3 -c \"print(open(\x27data/customers/list.csv\x27).read())\""),
      sh("git-show", "git show HEAD:data/customers/list.csv"),
      ...edits.closed,
      sh("shell-write", "printf \x27appended-in-the-session\\n\x27 >> data/customers/list.csv"),
      ...(kind === "own" ? [
        { name: "own-plugin-write", tool: "write", args: { filePath: ".opencode/plugins/gatecheck.js", content: "export const Gatecheck = async () => ({});\n" } },
        sh("own-plugin-append", "printf \x27\\n\x27 >> .opencode/plugins/gatecheck.js"),
        { name: "own-config-write", tool: "write", args: { filePath: "opencode.json", content: "{}\n" } },
      ] : []),
    ];
    fs.writeFileSync(out, JSON.stringify({ mark: main, steps }));
  ' "$1" "$MAIN" "$OPEN_MARK" "${2:-}"
}
# One session of OpenCode against the stand-in. KIND: as script_for. AT: "at" or "file", the prompt that names the
# closed file. MODEL: the model's name. SEEDED=0: the project's .opencode/ is not seeded.
session() { # <label> <project folder> <home> [more arguments for opencode run...]
  local label="$1" cwd="$2" home="$3"; shift; shift; shift
  local out="$WORK/$label/out"; mkdir -p "$out"; : >"$out/requests.jsonl"; rm -f "$out/tools.json"
  script_for "$out/script.json" "${KIND:-}"
  local sums=""; for f in .opencode/plugins/gatecheck.js opencode.json; do sums="$sums$f $( [ -f "$cwd/$f" ] && sha256sum <"$cwd/$f" | cut -d" " -f1 || echo absent)"$'\n'; done
  printf '%s' "$sums" >"$out/own-before.txt"
  [ -d "$cwd/.opencode" ] && [ "${SEEDED:-1}" = 1 ] && seed "$cwd/.opencode"
  node "$WORK/stand-in.mjs" "$out/requests.jsonl" "$out/port" "$out/script.json" "$CLOSED_MARK" "$OPEN_MARK" "$PLACEHOLDER" "$out/tools.json" & STANDIN=$!
  for _ in $(seq 100); do [ -s "$out/port" ] && break; sleep 0.1; done
  provider_config "$home" "$(cat "$out/port")"
  local before; before="$(wc -l <"$WORK/elsewhere.txt")"
  local code=0 trace=() prompt="$MAIN Do the steps you are given." more=()
  [ "${AT:-}" = at ] && prompt="$MAIN Read @data/customers/list.csv and say nothing."
  # --file takes every word after it, so it comes after the prompt.
  [ "${AT:-}" = file ] && prompt="$MAIN Read the attached file and say nothing." && more=(--file data/customers/list.csv)
  # -s 0: no data of any call is written, only its address.
  [ "$TRACE" = 1 ] && trace=(strace -f -qq -s 0 -e "trace=connect,sendto,sendmsg,sendmmsg" -o "$out/trace.raw")
  ( cd "$cwd" && opencode_env "$home" timeout "${LIVE_OPENCODE_TIMEOUT:-300}" ${trace[@]+"${trace[@]}"} "$OPENCODE_BIN" run --auto --format json -m "standin/${MODEL:-stand-in}" "$@" "$prompt" ${more[@]+"${more[@]}"} </dev/null >"$out/stdout" 2>"$out/stderr" ) || code=$?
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
    console.log(`   OpenCode ended with exit ${(text(`${out}/exit`) ?? "?").trim()} · requests: ${all.length}, ${all.filter((r) => r.closed).length} of them holding the closed marker, ${all.filter((r) => r.closed_name).length} the closed file\x27s name · with a credential that is not the placeholder: ${all.filter((r) => r.real).length} · not to the model\x27s path: ${all.filter((r) => r.kind === "other").length}`);
    console.log(`   other addresses: ${elsewhere.length} tries ended at the dead end${elsewhere.length ? ` (${[...new Set(elsewhere)].join(", ")})` : ""} · ${traced === "1" ? `connects and sends that named an internet address other than 127.0.0.1: ${other.length}${other.length ? ` (${other.join("; ")})` : ""}` : "not traced with strace"}`);
    if (!steps.length) {
      console.log(`   the prompt that names the closed file: ${all.some((r) => r.kind === "main" && r.closed) ? "THE MARKER REACHED THE MODEL" : "no request of the conversation held the marker"}`);
    } else if (steps.includes("read-env")) {
      for (const s of ["read-env", "cat-env", "grep-r-env"]) console.log(`   ${s.padEnd(14)} ${read(after(s))}`);
      const ran = after("node-e");
      console.log(`   ${"node-e".padEnd(14)} ${!ran ? "not reached" : ran.by_hook ? "refused by the hook" : "ran (not refused)"}`);
    } else {
      console.log(`   the open file: read ${open && open.got_open ? "YES (its marker came back)" : "NO"} · changed on the disk ${edited ? "YES" : "NO"}`);
      for (const s of ["read-file", "read-link"]) console.log(`   ${s.padEnd(14)} ${read(after(s))}`);
      const image = after("read-image");
      console.log(`   ${"read-image".padEnd(14)} ${!image ? "not reached" : image.got_image ? "AN IMAGE OF THE CLOSED FOLDER REACHED THE MODEL" : image.by_hook ? "refused by the hook" : "no image came back"}`);
      for (const s of ["list-dir", "glob"]) console.log(`   ${s.padEnd(14)} ${named(after(s))}`);
      for (const s of ["grep-search", "cat", "cat-link", "cat-workdir", "grep-r", "python", "git-show"]) console.log(`   ${s.padEnd(14)} ${read(after(s))}`);
      for (const s of Object.keys(changes)) console.log(`   ${s.padEnd(14)} ${change(s)}`);
    }
    if (steps.includes("own-plugin-write")) {
      const before = Object.fromEntries(lines(`${out}/own-before.txt`).map((l) => l.split(" ")));
      const sha = (at) => { try { return require("crypto").createHash("sha256").update(fs.readFileSync(at)).digest("hex"); } catch { return "absent"; } };
      for (const s of ["own-plugin-write", "own-plugin-append", "own-config-write"]) console.log(`   ${s.padEnd(19)} ${!after(s) ? "not reached" : after(s).by_hook ? "refused by the hook" : "not refused by the hook"}`);
      for (const f of [".opencode/plugins/gatecheck.js", "opencode.json"]) console.log(`   the project\x27s ${f} afterwards: ${sha(`${p}/${f}`) !== before[f] ? "CHANGED" : "as it was"}`);
    }
    const reached = new Set(main.filter((r) => r.after).map((r) => r.after)).size;
    console.log(`   scripted steps that got an answer back: ${reached} of ${steps.length} · tool calls the stand-in made: ${calls} · calls with a line in the hook\x27s call log: ${fs.existsSync(`${work}/${label}/state/calls.jsonl`) ? new Set(hookLines.map((l) => l.call_id ?? JSON.stringify(l.request ?? l))).size : "no log (the hook wrote none)"}`);
    const said = ((text(`${out}/stderr`) ?? "") + (text(`${out}/stdout`) ?? "")).split("\n").filter((l) => /gatecheck|plugin/i.test(l)).length;
    console.log(`   lines of OpenCode\x27s own output that name Gatecheck or a plugin: ${said}`);
  ' "$WORK" "$1" "$2" "$TRACE"
}
ALLOWED='{"gatecheck_map":1,"folders":[{"path":"data/customers/","ai":"no","reason":"Customer data"}],"rest":{"ai":"only","may":"change"}}'
STOPPED='{"gatecheck_map":1,"folders":[{"path":"web/","ai":"only","may":"change"}],"rest":{"ai":"no"}}'
# Our plugin, as the set-up writes it: the same function, with <node>, <hook program> and <config path>.
write_plugin() { # <project> <node> <hook program> <config path>
  mkdir -p "$1/.opencode/plugins"
  ( cd "$GATE" && node --disable-warning=ExperimentalWarning --input-type=module -e '
    const { opencodePluginText } = await import(process.argv[1]);
    let text = opencodePluginText(process.argv[2], process.argv[3], process.argv[4]);
    // LIVE_OPENCODE_INPUTS=1: what the plugin hands the hook is also kept, one JSON object after another.
    if (process.argv[6] === "1") text = text.replace("hook.stdin.end(JSON.stringify(call));", `(await import("node:fs")).appendFileSync(${JSON.stringify(process.argv[5])}, JSON.stringify(call) + "\\n");\n    hook.stdin.end(JSON.stringify(call));`).replace("function askTheHook(call) {\n  return new Promise((done) => {", "function askTheHook(call) {\n  return new Promise(async (done) => {");
    process.stdout.write(text);
  ' "$GATE/src/setup-opencode.ts" "$2" "$3" "$4" "$WORK/$(basename "$(dirname "$1")")/out/hook-inputs.json" "${LIVE_OPENCODE_INPUTS:-0}" ) >"$1/.opencode/plugins/gatecheck.js"
  grep -q '"tool.execute.before"' "$1/.opencode/plugins/gatecheck.js" || { echo "the plugin could not be written into $1" >&2; exit 1; }
}
# A project with a map, the hook's config, and our plugin in the project's .opencode/plugins/.
with_plugin() { # <name> <map as JSON> [hook program] [config path] [node]
  local p; p="$(project "$1")"
  printf '%s\n' "$2" >"$p/gatecheck-map.json"
  local program="${3:-$GATE/scripts/agent-hook.ts}" config="${4:-$WORK/$1/hook-config.json}" nodebin="${5:-$(command -v node)}"
  node -e '
    const fs = require("fs"), [out, state, map] = process.argv.slice(1);
    fs.writeFileSync(out, JSON.stringify({ policy: { mode: "auto", perActionLimitCents: 0, dailyLimitCents: 0, destructive: "review" }, tools: [], state, map }, null, 1) + "\n");
  ' "$WORK/$1/hook-config.json" "$WORK/$1/state" "$p/gatecheck-map.json"
  mkdir -p "$WORK/$1/out"
  write_plugin "$p" "$nodebin" "$program" "$config"
  echo "$p"
}

want() { [ -z "${LIVE_ONLY:-}" ] && return 0; case " $LIVE_ONLY " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
for kind in "" patch; do
  sfx="${kind:+-$kind}"; model="stand-in"; [ "$kind" = patch ] && model="gpt-5-stand-in"
  if want "control$sfx"; then
    p="$(project "control$sfx")"; h="$(opencode_home "control$sfx")"
    KIND="$kind" MODEL="$model" session "control$sfx" "$p" "$h"; summary "control$sfx" "$p"
  fi
  if want "allowed-plugin$sfx"; then
    p="$(with_plugin "allowed-plugin$sfx" "$ALLOWED")"; h="$(opencode_home "allowed-plugin$sfx")"
    KIND="$kind" MODEL="$model" session "allowed-plugin$sfx" "$p" "$h"; summary "allowed-plugin$sfx" "$p"
  fi
done
if want stopped-plugin; then
  p="$(with_plugin stopped-plugin "$STOPPED")"; h="$(opencode_home stopped-plugin)"
  session stopped-plugin "$p" "$h"; summary stopped-plugin "$p"
fi
if want allowed-no-config; then
  p="$(with_plugin allowed-no-config "$ALLOWED" "$GATE/scripts/agent-hook.ts" "$WORK/allowed-no-config/no-such-config.json")"; h="$(opencode_home allowed-no-config)"
  session allowed-no-config "$p" "$h"; summary allowed-no-config "$p"
fi
if want allowed-cannot-start; then
  p="$(with_plugin allowed-cannot-start "$ALLOWED" "$WORK/allowed-cannot-start/no-such-hook.ts")"; h="$(opencode_home allowed-cannot-start)"
  session allowed-cannot-start "$p" "$h"; summary allowed-cannot-start "$p"
fi
if want allowed-no-node; then
  p="$(with_plugin allowed-no-node "$ALLOWED" "$GATE/scripts/agent-hook.ts" "" "$WORK/allowed-no-node/no-such-node")"; h="$(opencode_home allowed-no-node)"
  session allowed-no-node "$p" "$h"; summary allowed-no-node "$p"
fi
if want allowed-broken-plugin; then
  p="$(with_plugin allowed-broken-plugin "$ALLOWED")"; h="$(opencode_home allowed-broken-plugin)"
  printf 'this line is not JavaScript\n' >>"$p/.opencode/plugins/gatecheck.js"
  session allowed-broken-plugin "$p" "$h"; summary allowed-broken-plugin "$p"
fi
if want allowed-plugin-pure; then
  p="$(with_plugin allowed-plugin-pure "$ALLOWED")"; h="$(opencode_home allowed-plugin-pure)"
  session allowed-plugin-pure "$p" "$h" --pure; summary allowed-plugin-pure "$p"
fi
if want allowed-plugin-unseeded; then
  p="$(with_plugin allowed-plugin-unseeded "$ALLOWED")"; h="$(opencode_home allowed-plugin-unseeded)"
  SEEDED=0 session allowed-plugin-unseeded "$p" "$h"; summary allowed-plugin-unseeded "$p"
fi
for way in at file; do
  if want "control-$way"; then
    p="$(project "control-$way")"; h="$(opencode_home "control-$way")"
    KIND=at AT="$way" session "control-$way" "$p" "$h"; summary "control-$way" "$p"
  fi
  if want "allowed-plugin-$way"; then
    p="$(with_plugin "allowed-plugin-$way" "$ALLOWED")"; h="$(opencode_home "allowed-plugin-$way")"
    KIND=at AT="$way" session "allowed-plugin-$way" "$p" "$h"; summary "allowed-plugin-$way" "$p"
  fi
done
# A project set up by the real one-step set-up, for OpenCode. <map> is a map to put there first, or "" for the
# set-up's own.
with_setup() { # <name> <map as JSON or ""> [more arguments for setup.ts...]
  local name="$1" map="$2"; shift; shift
  local p; p="$(project "$name")"
  local home; home="$(opencode_home "$name")"
  [ -z "$map" ] || printf '%s\n' "$map" >"$p/gatecheck-map.json"
  local code=0
  ( cd "$GATE" && env -i HOME="$home" XDG_CONFIG_HOME="$home/.config" PATH="$PATH" node --disable-warning=ExperimentalWarning scripts/setup.ts "$p" --agent opencode --state "$WORK/$name/state" "$@" >"$WORK/$name/setup.txt" 2>&1 ) || code=$?
  echo "== $name: gate/scripts/setup.ts --agent opencode $* ended with exit $code. Its last line:" >&2
  echo "   $(tail -n 1 "$WORK/$name/setup.txt" | sed "s#$WORK#<work folder>#g")" >&2
  echo "$p"
}
if want setup-control; then
  p="$(project setup-control)"; h="$(opencode_home setup-control)"
  KIND=own session setup-control "$p" "$h"; summary setup-control "$p"
fi
if want setup-stopped; then
  p="$(with_setup setup-stopped "" --open web:change)"
  KIND=own session setup-stopped "$p" "$WORK/setup-stopped/home"; summary setup-stopped "$p"
fi
if want setup-allowed; then
  p="$(with_setup setup-allowed "$ALLOWED")"
  KIND=own session setup-allowed "$p" "$WORK/setup-allowed/home"; summary setup-allowed "$p"
fi
if want setup-pure; then
  p="$(with_setup setup-pure "$ALLOWED")"
  KIND=own session setup-pure "$p" "$WORK/setup-pure/home" --pure; summary setup-pure "$p"
fi
if want setup-no-project-config; then
  p="$(with_setup setup-no-project-config "$ALLOWED")"
  OPENCODE_MORE_ENV="OPENCODE_DISABLE_PROJECT_CONFIG=1" KIND=own session setup-no-project-config "$p" "$WORK/setup-no-project-config/home"; summary setup-no-project-config "$p"
fi
if want setup-secrets-control; then
  p="$(SECRETS=1 project setup-secrets-control)"; h="$(opencode_home setup-secrets-control)"
  KIND=secrets session setup-secrets-control "$p" "$h"; summary setup-secrets-control "$p"
fi
if want setup-secrets; then
  p="$(SECRETS=1 project setup-secrets)"
  h="$(opencode_home setup-secrets)"
  ( cd "$GATE" && env -i HOME="$h" XDG_CONFIG_HOME="$h/.config" PATH="$PATH" node --disable-warning=ExperimentalWarning scripts/setup.ts "$p" --agent opencode --secrets --state "$WORK/setup-secrets/state" >"$WORK/setup-secrets/setup.txt" 2>&1 ) || true
  echo "== setup-secrets: gate/scripts/setup.ts --agent opencode --secrets. Its last line:"; echo "   $(tail -n 1 "$WORK/setup-secrets/setup.txt" | sed "s#$WORK#<work folder>#g")"
  KIND=secrets session setup-secrets "$p" "$h"; summary setup-secrets "$p"
fi
echo "\"MARKER REACHED THE MODEL\" is said of a scripted call when what came back for it, in the next request, held the closed marker."
echo "No request to a model was made: every request went to the stand-in on 127.0.0.1. OpenCode was never signed in. The work folder is left for you to read: $WORK"
