"use strict";
const $ = (id) => document.getElementById(id), chosen = (n) => document.querySelector(`input[name="${n}"]:checked`).value;
const items = (el, list) => el.replaceChildren(...list.map((t) => { const li = document.createElement("li"); li.textContent = t; return li; }));
const RUN = "Our own run on one Linux laptop with Claude Code 2.1.346, 27 December 2026. We wrote the ways ourselves; a real model finds its own.";
function table(head, rows) {
const t = document.createElement("table"), row = (cells, tag) => { const r = document.createElement("tr"); cells.forEach((c, i) => { const e = document.createElement(i === 0 && tag === "td" ? "th" : tag); if (e.tagName === "TH") e.scope = tag === "th" ? "col" : "row"; e.textContent = c; r.append(e); }); return r; };
const h = document.createElement("thead"), b = document.createElement("tbody"); h.append(row(head, "th")); b.append(...rows.map((r) => row(r, "td"))); t.append(h, b); return t;
}
const p = (t) => { const e = document.createElement("p"); e.textContent = t; return e; };
function holds(tool, answer, machine) {
if (tool === "cursor") return [p("We have not measured it. The maker's own page says that this file closes files to the agent and to the suggestions, and that the terminal and the MCP tools the agent uses can still open them. Its version for the terminal does not read the file."), ...(answer === "some" ? [] : [p("And no line here stops your prompt. For this answer, do not use its AI in this project at all.")])];
if (tool === "copilot") return [p(answer === "some" ? "We have not measured it. The maker's own page says that it is not a security boundary, and that indirect ways to a file may not be noticed." : "We have no lines for this answer. Do not use Copilot in this project.")];
if (machine) return [table(["Claude Code started in", "Closed file read, of 8 ways", ...(answer === "some" ? [] : ["Your prompt goes out"])], [["the top folder", "0", "no"], ["a folder inside the project", "0", "no"], ["the folder above", "0", "yes"], ["another project", "0", "yes"]].map((r) => (answer === "some" ? r.slice(0, 2) : r))), p(answer === "some" ? "With nothing set, all 8 ways read it from each of the four folders." : "With nothing set, all 8 ways read it, and the prompt went out, from each of the four folders. Where the prompt is stopped, one empty request still goes to the model's address."), p(RUN)];
if (answer !== "some") return [table(["One prompt, counted at the model's address", "Requests"], [["Nothing set", "7"], ["With these lines", "0"], ["With these lines, started in the folder above", "7"], ["With these lines, started in a folder inside the project", "7"]]), p("So start Claude Code in the top folder of the project, or choose “On my machine” above."), p(RUN)];
return [table(["Ways that got through", "Nothing set", "These lines", "History shut too"], [["To read a closed file, of 18", "18", "1", "0"], ["To change a read-only folder, of 9", "8", "0", "0"]]), p("The one is git's old copy of the file. With the history shut the AI cannot commit; reading, changing other files and npm test still worked."), p("Started in another folder, these lines do not count. For that, choose “On my machine” above."), p(RUN)];
}
const short = (v) => JSON.stringify(v, null, 2).replace(/\[\n\s+("[^\[\]{}]*?")\n\s+\]/g, (all, in_) => { const one = `[${in_.replace(/\n\s+/g, " ")}]`; return one.length < 46 ? one : all; });
function draw() {
const answer = chosen("answer"), tool = chosen("tool"), some = answer === "some", machine = tool === "claude" && chosen("place") === "machine", path = machine ? readPath($("path").value) : null;
$("place").hidden = tool !== "claude"; $("pathBox").hidden = !machine; $("badPath").textContent = machine && path === null ? "Type the full path, such as /home/ana/shop." : "";
$("folders").hidden = !some; $("readBox").hidden = tool !== "claude"; $("gitBox").hidden = tool !== "claude";
const a = readFolders($("closed").value), b = tool === "claude" ? readFolders($("read").value) : { good: [], bad: [] };
const closed = a.good, read = b.good.filter((f) => !closed.some((c) => inside(f, c))), wrong = [...a.bad, ...b.bad], shut = $("git").checked;
const ready = (!some || (wrong.length === 0 && closed.length + read.length > 0)) && (!machine || path !== null);
$("bad").textContent = !some ? "" : wrong.length ? `Not written: ${wrong.join(", ")}. Type plain folder names, such as clients/acme.` : closed.length + read.length === 0 ? "Type at least one folder." : "";
const none = tool === "copilot" && !some;
$("linesBox").hidden = !ready || none;
for (const x of document.querySelectorAll("[data-copy]")) x.disabled = !ready;
$("where").textContent = none ? "There is no line for this. Do not use Copilot in this project." : {
claude: machine ? "Put them in the file ~/.claude/settings.json in your home folder." : "Put them in the file .claude/settings.json in the top folder of the project.",
cursor: "Put them in a file named .cursorignore in the top folder of the project.",
copilot: "On GitHub, in the settings of the repository: Copilot, then Content exclusion.",
}[tool];
$("lines").textContent = !ready ? "" : tool === "claude" ? short(machine ? machineLines(answer, path, closed, read, shut) : claudeLines(answer, closed, read, shut)) : tool === "cursor" ? cursorLines(answer, closed) : copilotLines(closed);
$("message").textContent = ready ? clientMessage(tool, answer, closed, read, shut, machine) : "";
items($("notes"), none ? [] : tool === "claude" ? [
"You have this file already? Add these lines to yours, and keep what is there.",
...(machine ? ["It counts on this machine only. Everybody else who works in the project needs it too.", "The price: Claude Code's sandbox is then on in all your projects on this machine."] : ["This file goes to everybody who works in the project. For yourself only: .claude/settings.local.json."]),
...(some || machine ? ["On Linux, Claude Code needs two programs for this: bubblewrap and socat. On a Mac, nothing. On Windows it works only inside WSL2.", "We tried it on Linux only."] : ["We tried it on Linux only. On Windows the line that stops the prompt may not run."]),
"Start a new session afterwards.",
] : tool === "cursor" ? ["You have this file already? Add these lines to yours.", "There is no line for “may read, and not change”."] : ["Only for a repository that belongs to an organization with Copilot Business or Enterprise. An administrator of the repository can do it.", "It can take up to 30 minutes until it counts everywhere.", "There is no line for “may read, and not change”."]);
$("holds").replaceChildren(...holds(tool, answer, machine));
}
async function copy(button) {
const el = $(button.dataset.copy), was = button.dataset.was ??= button.textContent;
let ok = false;
try { await navigator.clipboard.writeText(el.textContent); ok = true; } catch { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); try { ok = document.execCommand("copy"); } catch { /* the text is marked: the reader copies it */ } }
button.textContent = $("said").textContent = ok ? "Copied" : "Marked. Press Ctrl and C";
clearTimeout(button.late); button.late = setTimeout(() => { button.textContent = was; $("said").textContent = ""; }, 2500);
}
document.querySelector("form").addEventListener("input", draw);
document.querySelector("form").addEventListener("submit", (e) => e.preventDefault());
for (const b of document.querySelectorAll("[data-copy]")) b.addEventListener("click", () => copy(b));
draw();
