// What the page writes. No library, no request, nothing kept. The page and measure.mjs use this same file, so what is
// measured is what a reader copies.
"use strict";
const ANSWERS = { no: "No AI on our code.", ask: "Ask us first.", some: "Yes, but only this." };

/** Folders as people type them: one per line. Gives { good, bad }: bad holds what we will not write into a settings file. */
function readFolders(text) {
  const good = [], bad = [];
  for (const raw of String(text).split("\n")) {
    const f = raw.trim().replace(/\\/g, "/").replace(/^\.?\/+/, "").replace(/\/+$/, "");
    if (raw.trim() === "") continue;
    // Plain folder names only: a star, a bracket or a ".." would mean something else in a rule than it looks like.
    if (f === "" || f === "." || /[*?[\]{}()!#"'`$<>|;&:~\u0000-\u001f]/.test(f) || f.split("/").some((p) => p === ".." || p === "." || p === "" || p !== p.trim())) bad.push(raw.trim());
    else if (!good.includes(f)) good.push(f);
  }
  return { good, bad };
}
const inside = (a, b) => a === b || a.startsWith(b + "/");

/** Claude Code: the lines for .claude/settings.json of the project. */
function claudeLines(answer, closed, read, shutGit) {
  if (answer !== "some") {
    return {
      env: { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" },
      permissions: { deny: ["Read", "Edit", "Write", "NotebookEdit", "Bash", "WebFetch", "WebSearch"] },
      hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: `echo '${answer === "no" ? "This client said: No AI on our code." : "This client said: Ask us first. There is no yes yet."}' >&2; exit 2` }] }] },
    };
  }
  const git = closed.length > 0 && shutGit ? ["./.git"] : [];
  return {
    permissions: { deny: [...closed.flatMap((f) => [`Read(/${f}/**)`, `Edit(/${f}/**)`]), ...read.map((f) => `Edit(/${f}/**)`)] },
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
      filesystem: { denyRead: [...closed.map((f) => `./${f}`), ...git], denyWrite: [...closed.map((f) => `./${f}`), ...read.map((f) => `./${f}`), ...git] },
    },
  };
}
/** The project's full path, as people type it, or null when we will not write it into a settings file. */
function readPath(text) {
  const t = String(text).trim().replace(/\/+$/, "");
  return /^\/[^\/]/.test(t) && !/[*?[\]{}()!#"'`$<>|;&~\\\u0000-\u001f]/.test(t) && !t.split("/").slice(1).some((x) => x === "" || x === "." || x === ".." || x !== x.trim()) ? t : null;
}
/** Claude Code: the same rule for ~/.claude/settings.json, the machine's own file. It names the project by its full path, so
 *  it counts from every folder. A prompt is stopped in the project's folder and in every folder inside it. */
function machineLines(answer, path, closed, read, shutGit) {
  const some = answer === "some", shut = some ? closed.map((f) => `${path}/${f}`) : [path], only = some ? read.map((f) => `${path}/${f}`) : [], git = some && closed.length > 0 && shutGit ? [`${path}/.git`] : [];
  const lines = {
    permissions: { deny: [...shut.flatMap((f) => [`Read(/${f}/**)`, `Edit(/${f}/**)`]), ...only.map((f) => `Edit(/${f}/**)`)] },
    sandbox: { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false, filesystem: { denyRead: [...shut, ...git], denyWrite: [...shut, ...only, ...git] } },
  };
  if (some) return lines;
  const say = answer === "no" ? "This client said: No AI on our code." : "This client said: Ask us first. There is no yes yet.";
  return { ...lines, hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: `case "$PWD/" in '${path}/'*) echo '${say}' >&2; exit 2;; esac` }] }] } };
}
/** Cursor, called Grok Build since 30 November 2026: the file .cursorignore. It has no "read, not change". */
function cursorLines(answer, closed) {
  return answer !== "some" ? "# This client: no AI in this project\n*\n" : `# Closed to AI by the client\n${closed.map((f) => `/${f}/`).join("\n")}\n`;
}
/** GitHub Copilot: the repository's own setting, "Content exclusion". It has no "read, not change". */
function copilotLines(closed) { return closed.map((f) => `- "/${f}/**"`).join("\n") + "\n"; }

/** The message to the client, in the developer's own name. */
function clientMessage(tool, answer, closed, read, shutGit, machine = false) {
  const name = { claude: "Claude Code", cursor: "Cursor", copilot: "GitHub Copilot" }[tool], list = (a) => a.map((f) => `  ${f}`).join("\n");
  const reply = 'Please reply "confirmed" or tell me what to change. Replying changes no contract. It only records what I have set up.';
  const limit = ["Whoever edits the settings can take the lines out.", "This cannot show that no other AI was used."];
  if (answer !== "some") {
    const holds = tool === "claude"
      ? machine
        ? "In your project's folder, and in every folder inside it, Claude Code now stops my prompt before it goes out. Your files are closed to it from every folder on my machine."
        : "In your project's folder, Claude Code now stops my prompt before it goes out. In a test by the makers of these lines (Linux, one laptop) no request reached the AI model."
      : `I do not use ${name} in your project.`;
    return `${ANSWERS[answer]}\n\nHello,\n\nthat is ${answer === "no" ? "the answer I have set for your whole project" : "what I have set for your whole project: no AI until you say yes"}. ${holds}\n\n${tool === "claude" ? "What holds it: a few lines in Claude Code's own settings. I can show them to you." : tool === "cursor" ? "What holds it: my word, and a file that closes your project's files to Cursor's agent." : "What holds it: my word."}\n\nThe limits:\n${[...(tool === "copilot" ? limit.slice(1) : limit), ...(tool === "claude" ? [machine ? "They hold on my machine only." : "They hold when the tool is started in the top folder of your project, not in another folder."] : [])].map((l) => `- ${l}`).join("\n")}\n\n${reply}\n`;
  }
  return [
    ANSWERS.some, "", "Hello,", "", `this is how much AI may do in your code. I use ${name}, and I have set it up like this:`, "",
    ...(closed.length ? ["AI may not open or change:", list(closed), ""] : []),
    ...(read.length && tool === "claude" ? ["AI may read, and not change:", list(read), ""] : []),
    "Everything else: AI may read and change it.", "",
    `What holds it: a few lines in ${name}'s own settings. I can show them to you.`, "", "The limits:",
    ...[...limit, "A new folder is open until I add it to the list.", ...(closed.length ? ["The names of closed files can still reach the AI model."] : []), ...(tool === "claude" && closed.length && !shutGit ? ["Old copies of closed files in the project's history are not closed."] : []), ...(tool === "claude" ? [] : ["A command that the AI runs can still open a closed file."])].map((l) => `- ${l}`),
    "", reply, "",
  ].join("\n");
}
if (typeof module !== "undefined") module.exports = { ANSWERS, readPath, machineLines, readFolders, inside, claudeLines, cursorLines, copilotLines, clientMessage };
