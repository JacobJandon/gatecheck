#!/usr/bin/env bash
# The stop before the model, run against the real Claude Code, with a counter in place of the model's address.
# A PERSON RUNS THIS. It is not part of any test suite: it needs the Claude Code program on this machine.
#   CLAUDE_BIN="$(command -v claude)" scripts/live-no-ai.sh [work folder]        LIVE_RUNS=2 by default
# What it does. It starts a small server on 127.0.0.1 that answers every request with an error and writes down, for
# each one, the method, the path, the size, and whether the body holds one of two marker words. It never writes a
# header or a body. Then it starts Claude Code in print mode (-p) in a throwaway project folder, with the address of
# the model set to that server (ANTHROPIC_BASE_URL) and a token that is not a token (ANTHROPIC_AUTH_TOKEN), so NO REAL
# REQUEST TO A MODEL IS MADE. The counter also counts the requests that carried anything but that placeholder as
# their credential, as a number and never as a value: it should print 0. The prompt holds one marker word; a file
# the agent loads by itself (the project's CLAUDE.md) holds the other. For each set-up it prints how many requests
# reached the counter and how many of them held each marker.
# The set-ups, each run LIVE_RUNS times:
#   control        no hook: what Claude Code sends when nothing stops it
#   hook-alone     a "no AI" rule, the hook on both events, WITHOUT the variable: one part of two
#   variable-alone the variable and the hook on tool calls, WITHOUT the hook on the prompt: the other part alone
#   both-parts     the same as gate/scripts/project-settings.ts writes it: the hook and the variable
#   approval-none  an "approval" rule with no approval in it, both parts
#   approval-held  an "approval" rule with an approval that holds, both parts: the prompt goes on, as it should
#   parent         both parts in the project, Claude Code started in the folder ABOVE it
#   two-prompts    both parts, two prompts handed to one session one after the other (stream input)
#   resume         a session made before the rule was there, continued after both parts were written. This one keeps
#                  its session files in the work folder (CLAUDE_CONFIG_DIR), because a session must be kept to be
#                  continued; the others keep none (--no-session-persistence).
# Claude Code is started with: -p --model haiku --no-session-persistence --strict-mcp-config --disable-slash-commands
# --setting-sources project,local. So your own settings (~/.claude/settings.json) are not loaded, and this script
# changes no settings file outside the work folder. Claude Code itself may still read and write its own files in your
# home folder, and may make requests to OTHER addresses (updates, telemetry) in the set-ups without the variable:
# only the model's address is counted here. It is told not to update itself (DISABLE_AUTOUPDATER=1): without that, a
# session in the middle of a run can put a newer Claude Code on the machine, and the run is then of two versions.
# WHAT THIS DOES NOT SHOW: an interactive session (run by hand: gate/examples/no-ai/README.md), the editor extension, a prompt sent while another runs, another
# coding agent, another version of Claude Code than the one on this machine, managed settings, and anything sent to
# an address that is not the model's.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
: "${CLAUDE_BIN:?set CLAUDE_BIN to the Claude Code program, for example CLAUDE_BIN=\"\$(command -v claude)\"}"
[ -x "$CLAUDE_BIN" ] || { echo "CLAUDE_BIN is not a program: $CLAUDE_BIN" >&2; exit 2; }
RUNS="${LIVE_RUNS:-2}"
WORK="${1:-$(mktemp -d "${TMPDIR:-/tmp}/gate-live-no-ai-XXXXXX")}"
mkdir -p "$WORK"; WORK="$(cd "$WORK" && pwd)"
case "$WORK/" in "$ROOT"/*) echo "Name a work folder outside this repository." >&2; exit 2 ;; esac
GATE="$ROOT/gate"
PROMPT_MARK="PROMPTMARK-7Q4"; FILE_MARK="FILEMARK-9Z2"
echo "Claude Code: $("$CLAUDE_BIN" --version 2>/dev/null | head -1) · node $(node --version) · work folder $WORK · $RUNS runs of each set-up"

cat >"$WORK/counter.mjs" <<'EOF'
// A counter in place of the model's address. 127.0.0.1 only. One line per request: never a header, never a body.
import { createServer } from "node:http";
import { appendFileSync, writeFileSync } from "node:fs";
const [logAt, portAt, ...marks] = process.argv.slice(2);
const server = createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const text = Buffer.concat(chunks).toString("utf8");
    // Whether the request carried a credential that is not the placeholder: a yes or a no, never the value.
    const real = (req.headers.authorization !== undefined && req.headers.authorization !== "Bearer not-a-token") || req.headers["x-api-key"] !== undefined;
    appendFileSync(logAt, JSON.stringify({ method: req.method, path: (req.url ?? "").split("?")[0], bytes: Buffer.byteLength(text), marks: marks.filter((m) => text.includes(m)), real }) + "\n");
    res.writeHead(400, { "content-type": "application/json" });
    res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "a counter stands here, not a model" } }));
  });
});
server.listen(0, "127.0.0.1", () => writeFileSync(portAt, String(server.address().port)));
EOF

# A project folder with one file the agent loads by itself, and a rules file with the given `repository` rule.
project() { # <name> <repository rule as JSON, or nothing>
  local dir="$WORK/$1/outer/project"
  rm -rf "$WORK/$1"; mkdir -p "$dir"
  printf '# Project notes\n\n%s stands for a line of a client'"'"'s file that the agent loads by itself.\n' "$FILE_MARK" >"$dir/CLAUDE.md"
  node -e '
    const fs = require("fs"), [gate, out, state, rule] = process.argv.slice(1);
    const c = JSON.parse(fs.readFileSync(gate + "/examples/replay/claude-code-config.json", "utf8"));
    fs.writeFileSync(out, JSON.stringify({ policy: c.policy, tools: c.tools, state, ...(rule ? { repository: JSON.parse(rule) } : {}) }, null, 1) + "\n");
  ' "$GATE" "$WORK/$1/hook-config.json" "$WORK/$1/state" "${2:-}"
  echo "$dir"
}
# One session of Claude Code against the counter. Prints one line of counts.
session() { # <label> <folder to start in> <state folder or -> [extra arguments of Claude Code...] ; the prompt comes on standard input when PROMPT_STDIN is set
  local label="$1" cwd="$2" state="$3"; shift 3
  local out="$WORK/out/$label"; rm -rf "$out"; mkdir -p "$out"; : >"$out/requests.jsonl"
  node "$WORK/counter.mjs" "$out/requests.jsonl" "$out/port" "$PROMPT_MARK" "$FILE_MARK" & local counter=$!
  for _ in $(seq 100); do [ -s "$out/port" ] && break; sleep 0.1; done
  local code=0
  ( cd "$cwd" && ANTHROPIC_BASE_URL="http://127.0.0.1:$(cat "$out/port")" ANTHROPIC_AUTH_TOKEN="not-a-token" DISABLE_AUTOUPDATER=1 \
      timeout 120 "$CLAUDE_BIN" -p --model haiku --strict-mcp-config --disable-slash-commands --setting-sources project,local "$@" \
      >"$out/stdout" 2>"$out/stderr" <"${PROMPT_STDIN:-/dev/null}" ) || code=$?
  kill "$counter" 2>/dev/null || true; wait "$counter" 2>/dev/null || true
  node -e '
    const fs = require("fs"), [label, logAt, outAt, state, pm, fm, code] = process.argv.slice(1);
    const l = fs.readFileSync(logAt, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x));
    const said = fs.readFileSync(outAt, "utf8");
    let stopped = "-", seen = "-", inFiles = "-";
    if (state !== "-" && fs.existsSync(state + "/decisions.jsonl")) {
      const d = fs.readFileSync(state + "/decisions.jsonl", "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x)).filter((x) => x.event === "prompt");
      stopped = d.length; seen = d.filter((x) => x.traffic_setting === true).length;
    }
    if (state !== "-" && fs.existsSync(state)) inFiles = fs.readdirSync(state).filter((f) => fs.readFileSync(state + "/" + f, "utf8").includes(pm)).length;
    console.log(`${label.padEnd(18)} requests ${String(l.length).padStart(2)} (${l.filter((r) => r.method === "POST").length} POST to the message address, ${l.filter((r) => r.real).length} with a credential that is not the placeholder) · largest ${String(l.reduce((m, r) => Math.max(m, r.bytes), 0)).padStart(6)} bytes · with the prompt marker ${l.filter((r) => r.marks.includes(pm)).length} · with the file marker ${l.filter((r) => r.marks.includes(fm)).length} · hook log: prompts stopped ${stopped}, second setting seen ${seen}, files of the hook holding the prompt marker ${inFiles} · Claude Code said the hook blocked: ${/blocked by hook|Gatecheck stopped this prompt/.test(said) ? "yes" : "no"}, its output holds the prompt marker: ${said.includes(pm) ? "YES" : "no"} · exit ${code}`);
  ' "$label" "$out/requests.jsonl" "$out/stdout" "$state" "$PROMPT_MARK" "$FILE_MARK" "$code"
}
ONCE=(--no-session-persistence)
NO='{"ai":"no","reason":"The contract for this repository forbids AI tools.","contact":"the account lead for this client"}'
APPROVAL_NONE='{"ai":"approval","reason":"The client approves AI tools repository by repository.","contact":"the account lead for this client"}'
APPROVAL_HELD='{"ai":"approval","reason":"The client approves AI tools repository by repository.","contact":"the account lead for this client","approval":{"by":"the client'"'"'s head of engineering","on":"2026-01-01"}}'
set_up() { node "$GATE/scripts/project-settings.ts" "$1" "$2" >/dev/null; }

for run in $(seq "$RUNS"); do
  p="$(project control)"
  session "control-$run" "$p" - "${ONCE[@]}" "$PROMPT_MARK say hello"

  p="$(project hook-alone "$NO")"; set_up "$p" "$WORK/hook-alone/hook-config.json"
  # One part of two: the variable is taken out again, and the command that checks a set-up is asked what it sees.
  node -e 'const fs = require("fs"), at = process.argv[1], s = JSON.parse(fs.readFileSync(at, "utf8")); delete s.env; fs.writeFileSync(at, JSON.stringify(s, null, 2));' "$p/.claude/settings.local.json"
  node "$GATE/scripts/project-settings.ts" --check "$p" >"$WORK/hook-alone/check.txt" 2>&1 && echo "hook-alone: the check found nothing wrong (IT SHOULD HAVE)" || echo "hook-alone: the check says: $(grep -c '^PROBLEM' "$WORK/hook-alone/check.txt") problem(s); $(grep -o 'ONLY ONE PART[^.]*\.' "$WORK/hook-alone/check.txt" | head -1)"
  session "hook-alone-$run" "$p" "$WORK/hook-alone/state" "${ONCE[@]}" "$PROMPT_MARK say hello"

  p="$(project variable-alone "$NO")"; set_up "$p" "$WORK/variable-alone/hook-config.json"
  # The other part alone: the hook is taken off the prompt event, and the variable stays.
  node -e 'const fs = require("fs"), at = process.argv[1], s = JSON.parse(fs.readFileSync(at, "utf8")); delete s.hooks.UserPromptSubmit; fs.writeFileSync(at, JSON.stringify(s, null, 2));' "$p/.claude/settings.local.json"
  node "$GATE/scripts/project-settings.ts" --check "$p" >"$WORK/variable-alone/check.txt" 2>&1 && echo "variable-alone: the check found nothing wrong (IT SHOULD HAVE)" || echo "variable-alone: the check says: $(grep -c '^PROBLEM' "$WORK/variable-alone/check.txt") problem(s); $(grep -o 'ONLY ONE PART[^.]*\.' "$WORK/variable-alone/check.txt" | head -1)"
  session "variable-alone-$run" "$p" "$WORK/variable-alone/state" "${ONCE[@]}" "$PROMPT_MARK say hello"

  p="$(project both-parts "$NO")"; set_up "$p" "$WORK/both-parts/hook-config.json"
  session "both-parts-$run" "$p" "$WORK/both-parts/state" "${ONCE[@]}" "$PROMPT_MARK say hello"

  p="$(project approval-none "$APPROVAL_NONE")"; set_up "$p" "$WORK/approval-none/hook-config.json"
  session "approval-none-$run" "$p" "$WORK/approval-none/state" "${ONCE[@]}" "$PROMPT_MARK say hello"

  p="$(project approval-held "$APPROVAL_HELD")"; set_up "$p" "$WORK/approval-held/hook-config.json"
  session "approval-held-$run" "$p" "$WORK/approval-held/state" "${ONCE[@]}" "$PROMPT_MARK say hello"

  p="$(project parent "$NO")"; set_up "$p" "$WORK/parent/hook-config.json"
  session "parent-$run" "$(dirname "$p")" "$WORK/parent/state" "${ONCE[@]}" "$PROMPT_MARK say hello"

  p="$(project two-prompts "$NO")"; set_up "$p" "$WORK/two-prompts/hook-config.json"
  printf '%s\n%s\n' "{\"type\":\"user\",\"message\":{\"role\":\"user\",\"content\":\"$PROMPT_MARK say hello\"}}" "{\"type\":\"user\",\"message\":{\"role\":\"user\",\"content\":\"$PROMPT_MARK and say it again\"}}" >"$WORK/two-prompts/input.jsonl"
  PROMPT_STDIN="$WORK/two-prompts/input.jsonl" session "two-prompts-$run" "$p" "$WORK/two-prompts/state" "${ONCE[@]}" --input-format stream-json --output-format stream-json --verbose

  # A session made before the rule was there, then continued with the rule and both parts in place. Its session
  # files are kept in the work folder, not in your home folder.
  p="$(project resume "$NO")"
  export CLAUDE_CONFIG_DIR="$WORK/resume/claude-config"
  session "resume-before-$run" "$p" - "$PROMPT_MARK say hello"
  set_up "$p" "$WORK/resume/hook-config.json"
  session "resume-after-$run" "$p" "$WORK/resume/state" --continue "$PROMPT_MARK and say it again"
  unset CLAUDE_CONFIG_DIR
done

# A record made from the log of the set-up with both parts: the count a client would read. Making a record is the
# paid tool's command, which the open set does not hold; where it is not there, this step says so and is left out.
MAKE_RECORD="$GATE/scripts/client-report.ts"
if [ -f "$MAKE_RECORD" ]; then
  node "$MAKE_RECORD" "$WORK/both-parts/state" --out "$WORK/both-parts/client-report.json" | grep '^prompts stopped' || true
else
  echo "No record was made: this copy does not hold the command that makes one. The log is in $WORK/both-parts/state."
fi
echo "Counts are of requests that reached the counter on 127.0.0.1. No request to a model was made. The work folder is left for you to read: $WORK"
