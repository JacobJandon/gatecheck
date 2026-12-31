// docs/what-we-collect.md is written under one rule: a sentence about privacy stands only when a test or a line of
// code is under it. This file holds the page to that rule. It reads files of this repository and nothing else: no
// network, no other program. It also holds the front page (README.md) to its shape: short, its opening word for word,
// its counts as recorded, the three answers word for word and a link to every page under docs/; and every page to its links.
//
// WHAT THIS DOES NOT SHOW. That a test named under a statement proves the statement: it checks that the test is
// there by that name and that the line holds the words, not what the test does. Read the test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readRecorded, summarize } from "../src/try-it.ts";

const ROOT = new URL("../../", import.meta.url);
const at = (path: string) => fileURLToPath(new URL(path, ROOT));
const read = (path: string) => readFileSync(at(path), "utf8");

const TEST = /^- `([^`]+\.test\.ts)` › "(.+)"$/;
const LINE = /^- `([^`:]+):(\d+)` has `([^`]+)`$/;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The names of a file's tests: `test("…")` as written, and `test(`…${x}…`)` as a pattern with each ${…} open. */
function testNames(path: string): { names: string[]; patterns: RegExp[] } {
  const src = read(path);
  const names = [...src.matchAll(/\btest\(\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replaceAll('\\"', '"'));
  const patterns = [...src.matchAll(/\btest\(\s*`([^`]*)`/g)].map((m) => new RegExp("^" + m[1].split(/\$\{[^}]*\}/).map(escape).join(".+") + "$"));
  return { names, patterns };
}

/** What is wrong with one line under a statement, or nothing. */
function citation(where: string, line: string): string[] {
  const t = TEST.exec(line), l = t ? null : LINE.exec(line);
  if (!t && !l) return [`${where}: not a test or a file and line: ${line.slice(0, 90)}`];
  const path = (t ?? l)![1];
  if (!existsSync(at(path))) return [`${where}: ${path} is not in this repository`];
  if (t) {
    const { names, patterns } = testNames(path);
    return names.includes(t[2]) || patterns.some((p) => p.test(t[2])) ? [] : [`${where}: no test named "${t[2].slice(0, 70)}" in ${path}`];
  }
  const lines = read(path).split("\n"), n = Number(l![2]);
  return n >= 1 && n <= lines.length && lines[n - 1].includes(l![3]) ? [] : [`${where}: ${path}:${n} does not hold \`${l![3].slice(0, 60)}\``];
}

const blocks = (text: string) => text.split(/\n\s*\n/).filter((b) => b.trim());

test("docs/what-we-collect.md: every statement has a test or a line of code under it; every test named is there by that name, every line quoted holds the words, and every file the page names is in this repository", () => {
  const page = read("docs/what-we-collect.md");
  const bad: string[] = [];
  let statements = 0;
  for (const section of page.split(/^## /m).slice(1)) {
    const title = section.slice(0, section.indexOf("\n"));
    const body = blocks(section.slice(section.indexOf("\n") + 1));
    const howTo = title.startsWith("How to read"), free = howTo || title.startsWith("What is not proven");
    body.forEach((b, i) => {
      const first = b.trimStart().split("\n")[0];
      if (first.startsWith("- `")) {
        if (!howTo) for (const line of b.trim().split("\n")) bad.push(...citation(title, line));
        return;
      }
      if (free || first.startsWith("#")) return;
      statements++;
      if (!(body[i + 1] ?? "").trimStart().startsWith("- `")) bad.push(`${title}: a statement with no test or line under it: ${first.slice(0, 70)}`);
    });
  }
  // A path in code marks anywhere on the page, also outside the lines under a statement: the file or folder is here.
  for (const m of page.matchAll(/`((?:gate|api|web|docs|scripts|infra|demo|mcp|registrar|brand|plugin)\/[^`\s]*)`/g)) {
    const path = m[1].replace(/:\d+$/, "");
    if (/[*<>]/.test(path)) continue;
    if (!existsSync(at(path))) bad.push(`the page names ${path}, which is not in this repository`);
  }
  assert.deepEqual(bad, []);
  assert.ok(statements >= 15, `only ${statements} statements were found: the page's shape changed`);
  assert.equal(/not in the open-source export|export: (leave out|put in|end)|<!--/.test(page), false, "the page holds no mark of the repository it was written from");
  const sentence = "The local call log keeps the command text by default on your own machine; set `logArguments: false` to keep only tool names and times.";
  assert.ok(page.includes(sentence), "the sentence about the local call log is there, word for word");
});

test('README.md, "What leaves your machine": the section names docs/what-we-collect.md, and every test it names is there by that name', () => {
  const section = /^## What leaves your machine\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(read("README.md"));
  assert.ok(section, "the section is there");
  assert.ok(section![1].includes("docs/what-we-collect.md"));
  // Named inside a sentence here, not on a line of its own: each is read as the line it would be on the other page.
  const cites = [...section![1].matchAll(/`[^`]+\.test\.ts` › "[^"]+"/g)].map((m) => `- ${m[0]}`);
  assert.ok(cites.length > 0, "the section names at least one test");
  assert.equal(cites.length, section![1].split(" › ").length - 1, "every test the section names is read");
  assert.deepEqual(cites.flatMap((line) => citation("README.md", line)), []);
});

/** The owner's line, which leads the page word for word. */
const LEAD = "No AI without your yes. And only as much as you say. Whoever owns the code says how much AI may do in it. Gatecheck holds the tool to that.";
/** The pages under docs/, and no other: every limit has one home, and a page that comes back must be put here by hand. */
const PAGES = ["check-it-yourself.md", "claude-code-plugin.md", "codex-cursor-gemini.md", "read-not-write.md", "record-for-your-client.md", "what-does-not-work-yet.md", "what-is-in-it.md", "what-leaves-your-machine.md", "what-we-collect.md"];
const pages = () => readdirSync(at("docs")).filter((f) => f.endsWith(".md")).sort();
/** The files a Markdown text links to, as written: `](path)`, without what follows a `#`. A link to an address and a
 *  link inside the same page are left out. */
const links = (text: string) => [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1].split("#")[0]).filter((to) => to && !/^[a-z][a-z0-9+.-]*:/i.test(to));
const flat = (text: string) => text.replace(/\s+/g, " ");

test("README.md, the front page: at most 200 lines; it leads with the owner's line, test mode and who has used it, before any command; two commands to copy, both at the front door, with nothing to install; the counts as they were recorded; the three answers word for word with what a closed folder also stops; what it does not do; a link to every page under docs/; and it ends on the edge", () => {
  const page = read("README.md"), lines = page.trimEnd().split("\n");
  assert.ok(lines.length <= 200, `the front page is ${lines.length} lines; the limit is 200`);
  // The logo and the badges are pictures. The first words of the page are the owner's.
  const words = flat(page.replace(/<[^>]+>/g, " ")).trim();
  assert.ok(words.startsWith(LEAD), `the owner's line leads, word for word: ${words.slice(0, 80)}`);
  const opening = flat(page.slice(0, page.indexOf("```sh")));
  for (const said of ["**Test mode only.**", "Nobody outside its two makers has used it or reviewed it.", "Test it yourself before you count on it."]) assert.ok(opening.includes(said), said);
  // Two commands to copy, each at the front door. Nothing is installed first: the first block is one line.
  const blocks = [...page.matchAll(/```sh\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.deepEqual(blocks, ["node gatecheck.mjs try\n", "node gatecheck.mjs setup /path/to/your/project --secrets\n"], "the commands a reader copies");
  assert.doesNotMatch(page, /npm ci|npm install|gate\/scripts\//, "no install step, and no command but the front door");
  const part = (title: string) => { const m = new RegExp(`^## ${title}\\n([\\s\\S]*?)^## `, "m").exec(page); assert.ok(m, `the section is there: ${title}`); return flat(m![1]); };
  const start = flat(page.slice(page.indexOf("**Get started**"), page.indexOf("## See it in action")));
  for (const said of ["Nothing needs installing.", "No real AI model is called.", "Your own settings and account are not used."]) assert.ok(start.includes(said), said);
  assert.ok(part("What we measured").includes("We wrote these 12 ways. A real model chooses its own, so 0 of 12 does not mean that nothing can get through."), "the limit stands under the counts");
  assert.ok(part("Prerequisites").includes("You need Claude Code 2.1.295 or later (an older one lets a call through when a hook fails), Node 22.18 or later, `bash`, `git` and `python3`."), "what it needs");
  assert.ok(part("Troubleshooting").includes("CLAUDE_BIN=/path/to/claude node gatecheck.mjs try"));
  // The two counts are the ones the recorded run holds, each counted again here from the recorded file. The counts
  // beside a developer's own rules stand on docs/check-it-yourself.md, and are held there (below).
  const count = (file: string, label: string) => {
    const s = summarize(readRecorded(JSON.parse(read(`gate/test/fixtures/try-it/${file}`)))!), u = s.setUps.find((x) => x.label === label)!;
    return `${u.reached} of ${u.total}`;
  };
  const row = (text: string, start: string) => text.split("\n").find((l) => l.startsWith(`| ${start}`))?.split("|")[2].trim();
  assert.equal(row(page, "Nothing set"), count("recorded-run.json", "control"));
  assert.equal(row(page, "Gatecheck"), count("recorded-run.json", "stopped-both"));
  assert.equal(row(page, "Gatecheck"), count("recorded-run.json", "allowed-both"));
  const yours = read("docs/check-it-yourself.md");
  assert.equal(row(yours, "A sample `Bash` hook"), count("yours-bash-hook.recorded.json", "yours"));
  assert.equal(row(yours, "Sample deny rules"), count("yours-deny-rules.recorded.json", "yours"));
  // The everyday door, with what is not closed said beside it.
  for (const said of ["`READY` or `NOT READY`", "A secret file whose name is not on the list is not closed unless the map names it.", "](gate/examples/folder-map/README.md#keep-the-ai-out-of-your-secrets)", "](gate/skill/gatecheck/README.md)", "The hook reads the command line, not what a program does, so a program the AI runs can still print a secret.", "It does not keep a secret file out of git: name it in `.gitignore`.", "node gatecheck.mjs check /path/to/your/project", "Start a new session of Claude Code in the project afterwards."]) assert.ok(part("Close your secret files").includes(said), said);
  // The client's answer: the three answers word for word, the fourth case, and what a closed folder also stops.
  const answer = part("Set the answer of whoever owns the code");
  for (const said of ['| "No AI on our code." | nothing |', '| "Ask us first." | `--start ask` |', '| "Yes, but only this." (for example only `src/`) | `--open src:change` |', "`--start open --close data/customers`"]) assert.ok(page.includes(said), said);
  for (const said of ["a short message that you send to your client yourself", "**While a folder is closed, the AI may not run `npm test`, a build, a script or `git commit`** until you list the exact line", 'node gatecheck.mjs setup /path/to/your/project --run "npm test"', "A listed line runs whatever it does inside.", "](gate/examples/folder-map/README.md)"]) assert.ok(answer.includes(said), said);
  // What it does not do, before any other page: the worst, and the page that holds the rest.
  const not = /^## What it does not do\n([\s\S]*?)^## /m.exec(page);
  assert.ok(not, "the section is there");
  for (const said of ["It is not a sandbox, an audit, a certificate or a compliance opinion.", "It does not watch what a program does once it runs.", "Whoever can edit the AI tool's settings can take Gatecheck out.", "A program the AI runs can open a closed file itself: the hook reads the command, not what the program does.", "A file can reach the model with no tool call", "The other AI tools have only the hook.", "Codex, Gemini CLI, Qwen Code and OpenCode were run with a small program of ours in place of the AI model (Qwen Code also in 14 short sessions with one real model), and more gets through there. Cursor was never run.", "Making the record that the owner of the code can check is not in this repository, and nothing is on sale.", "](docs/what-does-not-work-yet.md)"]) assert.ok(flat(not![1]).includes(said), said);
  assert.doesNotMatch(page, /\b(secure|safe|guaranteed?|prevents?|proof that|seamless|unbreakable|sovereign|compliant)\b/i);
  assert.doesNotMatch(page, /\$\s?\d|\bprice\b|\bfree\b/i, "nothing on price");
  // What the front page no longer says of the other AI tools stands on the page of limits, tool by tool.
  const limits = flat(read("docs/what-does-not-work-yet.md"));
  for (const said of ["**Cursor was never run.**", "The trust step itself was never run.", "the project's hook ran only with folder trust on and the folder trusted", "it has no hook of its own, so a plugin of ours starts the hook", "It is also not an audit, a certificate or a compliance opinion.", "**Nobody outside its two makers has used it.**"]) assert.ok(limits.includes(said), said);
  for (const f of ["README.md", "SECURITY.md", "CONTRIBUTING.md"]) assert.doesNotMatch(read(f), /to be filled in|not filled in|is filled in when/, `${f}: no address is left open`);
  assert.ok(/\[Report a weakness\]\(SECURITY\.md\), not in public/.test(flat(page)), "where a weakness goes, and that it is not said in public");
  // What we ask back, and the form that asks it: nothing is sent by the program, a person writes it.
  assert.ok(start.includes('**Then tell us, in the "Issues" tab:** the last line it printed or the first error') && start.includes("[in private](SECURITY.md)"), "the front page asks what happened");
  const form = read(".github/ISSUE_TEMPLATE/what-happened.yml");
  for (const said of ["An issue is public.", "`SECURITY.md` has the private route", "The last line it printed, or the first error", "Who would you close files to an AI for?"]) assert.ok(form.includes(said), said);
  // The other form asks the one thing we need to know, and names no price: does anybody ask to see it?
  const asks = read(".github/ISSUE_TEMPLATE/who-asks.yml");
  for (const said of ["An issue is public.", "Nothing here is on sale, and an answer binds nobody.", "Has anybody asked you what AI may do in the code, or what it did?", "What do you show them today?"]) assert.ok(asks.includes(said), said);
  assert.doesNotMatch(asks + form, /\$\s?\d|\bpay\b|\bbuy\b/i);
  assert.ok(/Apache License, Version 2\.0[\s\S]*Built on the AINRA open standard\./.test(page));
  assert.equal(page.match(/AINRA/g)!.length, 1, "the standard is named once, at the foot");
  assert.deepEqual(pages(), PAGES, "docs/ holds these pages and no other");
  // The pictures are here, each has its words, and no picture carries a script or asks another host for anything.
  for (const m of page.matchAll(/<img src="([^"]+)"([^>]*)>/g)) {
    assert.match(m[2], /alt="[^"]{4,}"/, m[1]);
    if (m[1].startsWith("../../actions/")) continue; // GitHub reads it from the repository's own address
    if (/^https:/.test(m[1])) assert.match(m[1], /^https:\/\/img\.shields\.io\/badge\//);
    else { assert.ok(existsSync(at(m[1])), m[1]); if (m[1].endsWith(".svg")) assert.doesNotMatch(read(m[1]), /<script|href=|url\(|@import|\son[a-z]+=/i, m[1]); }
  }
  // The companion pages: the counts are the front page's, and each page a reader is sent to is here.
  const marks = read("BENCHMARKS.md");
  assert.equal(row(marks, "Nothing set"), row(page, "Nothing set"));
  assert.equal(row(marks, "Gatecheck"), row(page, "Gatecheck"));
  assert.equal(row(marks, "A sample `Bash` hook"), row(yours, "A sample `Bash` hook"));
  assert.equal(row(marks, "Sample deny rules"), row(yours, "Sample deny rules"));
  const tools = flat(read("docs/codex-cursor-gemini.md"));
  for (const [tool, refused, kinds, said] of [["Codex", "11 of 11", "4", "all eleven refused | 4 kinds"], ["Gemini CLI", "16 of 16", "5", "all sixteen refused | 5 kinds"], ["Qwen Code", "16 of 16", "6", "all sixteen refused | 6 kinds"], ["OpenCode", "16 of 16", "3", "all sixteen refused | 3 kinds"]]) {
    const cells = marks.split("\n").find((l) => l.startsWith(`| ${tool} `))!.split("|").map((c) => c.trim());
    assert.deepEqual([cells[3], cells[4]], [refused, kinds], tool);
    assert.ok(tools.includes(said), `${tool}: ${said}`);
  }
  for (const f of ["ARCHITECTURE.md", "BENCHMARKS.md"]) assert.ok(read(f).includes("**Test mode only.**"), f);
  for (const f of ["ARCHITECTURE.md", "BENCHMARKS.md", "SUPPORT.md", "VISION.md", "CODE_OF_CONDUCT.md", "AGENTS.md", "CONTRIBUTING.md"]) for (const to of links(read(f))) assert.ok(existsSync(at(to)), `${f}: ${to}`);

  const linked = new Set(links(page));
  for (const f of pages()) assert.ok(linked.has(`docs/${f}`), `the front page links to docs/${f}`);
  // The last two lines: what the edge is shown with here, and the edge.
  assert.equal(lines.at(-1), "Once your machine holds the news that an agent's owner switched it off, that agent is refused its next call, checked offline, with no one in the middle.");
  assert.ok(flat(lines.slice(-5).join("\n")).includes("shown with test agents only: giving an agent its identity and switching it off take a registrar, which is not here."));
});

test("docs/record-for-your-client.md: the check of the record kept here, by the front door, with what it printed and what it does not show; and on that page and docs/what-is-in-it.md every file a page names is here", () => {
  const page = read("docs/record-for-your-client.md");
  assert.ok(page.includes("```sh\nnpm ci\nnode gatecheck.mjs record gate/test/fixtures/before-rules-two-ways/client-report.json\n```"), "the one command that needs the packages, after npm ci");
  assert.ok(!/gate\/scripts\/check-record\.ts gate\/test/.test(page), "the front door, not the script behind it");
  const printed = /```text\n(signed and unchanged\n[\s\S]*?)```/.exec(page);
  assert.ok(printed, "what the check printed");
  for (const line of ["It does not show that nothing was left out, nor who holds the key.", "Signed lines do not show that the log was not rewritten by someone who holds the key"]) assert.ok(printed![1].includes(line), line);
  const text = flat(page);
  for (const limit of ["**Making a record is the paid part. It is not in this repository and not on sale yet.**", "a record is made from the developer's own log, on the developer's machine", "it does not show that nothing was left out, or that no other AI was used", "no client has checked one yet"]) assert.ok(text.includes(limit), limit);
  for (const name of ["docs/record-for-your-client.md", "docs/what-is-in-it.md"])
    for (const m of read(name).matchAll(/\b(?:gate|web|scripts|api)\/[\w./-]+\.(?:ts|mjs|json|html|sh)\b/g))
      if (!m[0].startsWith("gate/scripts/agent-hook.mjs /") && !/\/path\//.test(m[0])) assert.ok(existsSync(at(m[0])), `${name}: ${m[0]} is in this repository`);
});

test("README.md and every page under docs/: no link leads to a file that is not here, every page under docs/ but what-we-collect.md leads back to the front page, and every test a page names is there by that name", () => {
  const all = ["README.md", ...pages().map((f) => `docs/${f}`)];
  assert.equal(all.length, PAGES.length + 1, `${all.length} pages were found`);
  const bad: string[] = [];
  for (const name of all) {
    const text = read(name), folder = name.includes("/") ? name.slice(0, name.lastIndexOf("/") + 1) : "";
    for (const to of links(text)) if (!existsSync(fileURLToPath(new URL(folder + to, ROOT)))) bad.push(`${name}: a link to ${to}, which is not here`);
    if (folder && name !== "docs/what-we-collect.md" && !links(text).includes("../README.md")) bad.push(`${name}: no link back to the front page`);
    if (name !== "docs/what-we-collect.md") for (const line of text.split("\n")) if (TEST.test(line)) bad.push(...citation(name, line));
  }
  assert.deepEqual(bad, []);
});
