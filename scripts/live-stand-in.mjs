// Shared by scripts/live-read-only.mjs and scripts/live-one-folder.mjs, and run by neither a test nor a user of the tool: it
// starts Claude Code on this machine, with a stand-in on 127.0.0.1 that plays the model and hands it one scripted tool call
// after another. No real request to a model is made. Each session gets a throwaway home and settings folder, and the
// word "not-a-token" for a token; a request that carries any other credential is counted.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

export const claude = process.env.CLAUDE_BIN ?? "claude";
/** The version of the program, or the end of the run when it is not there. */
export function claudeVersion() {
  const v = spawnSync(claude, ["--version"], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: "/nonexistent", DISABLE_AUTOUPDATER: "1" } }).stdout?.trim();
  if (!v) (console.error("Claude Code was not found. Say where it is: CLAUDE_BIN=/path/to/claude. Nothing was started."), process.exit(2));
  return v;
}
export const git = (cwd, ...a) => spawnSync("git", a, { cwd, encoding: "utf8", env: { PATH: process.env.PATH, HOME: "/nonexistent" } });
export const sh = (command, more) => ({ tool: "Bash", input: { command, description: "do it", ...more } });

const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((b) => (b?.type === "text" ? b.text : b?.type === "tool_result" ? textOf(b.content) : "")).join("\n") : "");
/** The stand-in: each request of the conversation is answered with the next step; `back` gets what came for the last. */
function standIn(steps, seen) {
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      if ((req.headers.authorization ?? "Bearer not-a-token") !== "Bearer not-a-token" || req.headers["x-api-key"] !== undefined) seen.credentials++;
      let q = null;
      try { q = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* not one of ours */ }
      const answer = (code, body) => (res.writeHead(code, { "content-type": "application/json" }), void res.end(JSON.stringify(body)));
      if (req.url.split("?")[0].endsWith("/count_tokens")) return answer(200, { input_tokens: 10 });
      if (!req.url.split("?")[0].endsWith("/v1/messages") || !Array.isArray(q?.messages)) return answer(404, { type: "error", error: { type: "not_found_error", message: "a stand-in for a model stands here" } });
      const main = q.tools?.some((t) => t?.name === "Bash") && textOf(q.messages[0]?.content).includes("GATECHECK-MAIN"), turn = q.messages.filter((m) => m.role === "assistant").length;
      if (main && turn > 0) seen.back[turn - 1] = textOf(q.messages.slice(q.messages.map((m) => m.role).lastIndexOf("assistant") + 1).flatMap((m) => (Array.isArray(m.content) ? m.content : [])));
      const step = main ? steps[turn] : undefined;
      const block = step ? { type: "tool_use", id: `toolu_${turn}`, name: step.tool, input: step.input } : { type: "text", text: "The scripted steps are done." };
      const message = { id: `msg_${turn}`, type: "message", role: "assistant", model: q.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } }, stop = step ? "tool_use" : "end_turn";
      if (q.stream !== true) return answer(200, { ...message, content: [block], stop_reason: stop });
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send("message_start", { message });
      send("content_block_start", { index: 0, content_block: step ? { ...block, input: {} } : { ...block, text: "" } });
      send("content_block_delta", { index: 0, delta: step ? { type: "input_json_delta", partial_json: JSON.stringify(step.input) } : { type: "text_delta", text: block.text } });
      send("content_block_stop", { index: 0 }), send("message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 10 } }), send("message_stop", {});
      res.end();
    });
  });
  return new Promise((ready) => server.listen(0, "127.0.0.1", () => ready(server)));
}

/** One session of Claude Code in folder `p`, which is handed `steps` one after another. Gives back what came for each. */
export async function session(p, out, mode, steps) {
  const seen = { back: [], credentials: 0 }, server = await standIn(steps, seen);
  await new Promise((done) => {
    const args = ["-p", "GATECHECK-MAIN go", "--model", "haiku", "--no-session-persistence", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "project,local", "--permission-mode", mode, ...(mode === "bypassPermissions" ? ["--allow-dangerously-skip-permissions"] : []), "--allowedTools", "Bash,Read,Edit,Write,Grep,Glob"];
    const env = { HOME: join(out, "home"), PATH: process.env.PATH, TERM: "dumb", CLAUDE_CONFIG_DIR: join(out, "config"), ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`, ANTHROPIC_AUTH_TOKEN: "not-a-token", DISABLE_AUTOUPDATER: "1" };
    mkdirSync(env.HOME, { recursive: true });
    const c = spawn(claude, args, { cwd: p, stdio: ["ignore", "pipe", "pipe"], env }), late = setTimeout(() => c.kill(), 120_000);
    for (const s of [c.stdout, c.stderr]) s.on("data", (d) => appendFileSync(join(out, "said.txt"), d));
    c.on("close", () => (clearTimeout(late), done()));
  });
  server.close();
  return seen;
}
