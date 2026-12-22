// What a person reads of the check on the client's repository (src/change-check.ts): the answer in one word, one
// line of why for each folder, what the developer's statement says, what to do next, and what the check does not
// show. Three forms of the same text: lines for a terminal (`checkText`), Markdown for GitHub's own result page
// (`checkMarkdown`), and one HTML file that needs nothing else (`checkHtml`).
//
// THE SENTENCE THAT IS ALWAYS THERE. Every form of every result carries CHECK_SHOWS, word for word: the check shows
// what the developer signed for, and cannot prove that no other AI was used. A test makes each kind of result in
// each form and looks for it.
//
// NAMES ARE HOSTILE TEXT. A folder's name comes from the client's own map; a file's name comes from the change, and
// whoever sends a change chooses it. A name is never written into a page as it is:
//   - `shownName` first makes it one line of visible characters: every character that moves a cursor, hides, or
//     turns the direction of writing becomes \u{…}, and a long name is cut;
//   - in a terminal it then stands between quotation marks;
//   - in HTML it is escaped and stands in <code>;
//   - in Markdown it stands in a code span, fenced by more back-ticks than it holds: nothing in a code span is read
//     as markup, as a link, or as a person's name to notify.
// Folder names are shown: this is the client's own repository. No file's content is ever shown, because none is read.
//
// What this file is not: it decides nothing. It is not a website: no motion, no script, no image, no link, the
// reader's own fonts. Node's own modules only (the check is copied into the client's repository).
import { createHash } from "node:crypto";
import { CHECK_DOES_NOT_SHOW, CHECK_SHOWS, NEVER_ON_GITHUB, RESULT_WORDS, type CheckResult, type CheckRow, type Piece, type Result } from "./change-check.ts";

/** What the command knows beside the result: the two commits as full ids, and whether the client chose to go on. */
export interface CheckFacts {
  base: string | null;
  head: string | null;
  /** The command was started with `--not-known warn`. */
  warn?: boolean;
}

/** The longest a name is shown. */
export const NAME_MAX = 120;
/** A name as one line of visible characters. Controls (C0, C1, DEL), line and paragraph separators, marks that turn
 *  the direction of writing, characters of no width, the soft hyphen, tag characters, half pairs and the "\" itself
 *  are written as \u{…}; a name longer than NAME_MAX is cut and says so. */
export function shownName(name: string): string {
  let out = "", n = 0;
  for (const ch of name) {
    if (++n > NAME_MAX) return `${out}… (cut)`;
    const c = ch.codePointAt(0)!;
    const hidden = c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0x5c || c === 0xad || c === 0x61c || (c >= 0x200b && c <= 0x200f) || (c >= 0x2028 && c <= 0x202e) || (c >= 0x2060 && c <= 0x206f) || c === 0xfeff || (c >= 0xd800 && c <= 0xdfff) || (c >= 0xfff9 && c <= 0xfffb) || (c >= 0xe0000 && c <= 0xe007f);
    out += hidden ? `\\u{${c.toString(16)}}` : ch;
  }
  return out;
}

export const escapeHtml = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
/** Our own words as Markdown text: the characters Markdown or HTML reads as markup inside a line are escaped. */
const mdWords = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/([\\`*_[\]|~])/g, "\\$1");
/** A name as a Markdown code span. The fence is longer than any run of back-ticks in the name, and a space stands
 *  on each side, so the span cannot be ended from inside. */
export function mdName(name: string): string {
  const shown = shownName(name);
  const longest = Math.max(0, ...(shown.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence} ${shown} ${fence}`;
}

type Form = "text" | "md" | "html";
const piece = (p: Piece, form: Form): string => (typeof p === "string" ? (form === "html" ? escapeHtml(p) : form === "md" ? mdWords(p) : p) : form === "html" ? `<code>${escapeHtml(shownName(p.name))}</code>` : form === "md" ? mdName(p.name) : `"${shownName(p.name)}"`);
const line = (l: Piece[], form: Form) => l.map((p) => piece(p, form)).join("");

const KIND_WORDS: Record<Exclude<CheckRow["kind"], "folder">, string> = {
  map: "The map",
  keys: "The list of accepted keys",
  gatecheck: "The folder .gatecheck/",
  claude: "The AI tool's settings",
  workflow: "The workflow file",
  link: "A link",
  submodule: "A submodule",
  name: "A file name",
};
/** What a row is about: a folder of the map by its name, the rest in words, or one of the things a person decides. */
const rowTitle = (r: CheckRow): Piece[] => (r.kind !== "folder" ? [KIND_WORDS[r.kind]] : r.folder === null || r.folder === undefined ? ["Everything the map does not name"] : [{ name: r.folder }]);
/** The files of a row: how many, and the first of their names. */
function rowFiles(r: CheckRow): Piece[] {
  const names: Piece[] = r.names.flatMap((n, i) => [...(i ? [", "] : []), n === null ? "a name that is not text" : { name: n }]);
  return [`${r.files} changed file${r.files === 1 ? "" : "s"}: `, ...names, ...(r.files > r.names.length ? [` and ${r.files - r.names.length} more`] : [])];
}
const TITLE = "Gatecheck check";
const STATEMENT_TITLE = "The developer's statement";
const NEXT_TITLE = "What to do next";
const NOT_TITLE = "What this check does not show";
const WARN = "The client chose to go on when the answer is Not known (--not-known warn). The answer is still Not known.";
const facts = (r: CheckResult, f: CheckFacts) => `Checked at ${r.at}. Base ${f.base ?? "not found"}. Head ${f.head ?? "not found"}. Map ${r.map ?? "not read"}.`;
const notNeeded = "No folder of this change needed a statement.";

/** The result as lines for a terminal. */
export function checkText(r: CheckResult, f: CheckFacts): string {
  const out = [`${TITLE}: ${RESULT_WORDS[r.answer]}`, line(r.headline, "text"), CHECK_SHOWS];
  if (f.warn && r.answer === "not_known") out.push(WARN);
  for (const row of r.rows) out.push(`\n${RESULT_WORDS[row.result]}: ${line(rowTitle(row), "text")}\n  ${line(row.why, "text")}\n  ${line(rowFiles(row), "text")}`);
  if (r.whole === null) out.push(`\n${STATEMENT_TITLE}`, ...(r.statement.needed ? [] : [`  ${notNeeded}`]), ...r.statement.lines.map((l) => `  ${line(l, "text")}`));
  out.push(`\n${NEXT_TITLE}`, ...r.next.map((l) => `  - ${line(l, "text")}`));
  out.push(`\n${NOT_TITLE}`, ...CHECK_DOES_NOT_SHOW.map((l) => `  - ${l}`), `  - ${NEVER_ON_GITHUB}`);
  out.push(`\n${facts(r, f)}`);
  return out.join("\n") + "\n";
}

/** The result as Markdown, for GitHub's own result page (the job's summary). No name stands at the start of a line. */
export function checkMarkdown(r: CheckResult, f: CheckFacts): string {
  const out = [`## ${TITLE}: ${RESULT_WORDS[r.answer]}`, `**${line(r.headline, "md")}**`, mdWords(CHECK_SHOWS)];
  if (f.warn && r.answer === "not_known") out.push(mdWords(WARN));
  if (r.rows.length) out.push(r.rows.map((row) => `- **${RESULT_WORDS[row.result]}:** ${line(rowTitle(row), "md")}. ${line(row.why, "md")} (${line(rowFiles(row), "md")})`).join("\n"));
  if (r.whole === null) out.push(`### ${STATEMENT_TITLE}`, [...(r.statement.needed ? [] : [notNeeded]), ...r.statement.lines.map((l) => line(l, "md"))].map((l) => `- ${l}`).join("\n"));
  out.push(`### ${NEXT_TITLE}`, r.next.map((l) => `- ${line(l, "md")}`).join("\n"));
  out.push(`### ${NOT_TITLE}`, [...CHECK_DOES_NOT_SHOW, NEVER_ON_GITHUB].map((l) => `- ${mdWords(l)}`).join("\n"));
  out.push(mdWords(facts(r, f)));
  return out.join("\n\n") + "\n";
}

/** The colours of the page, for each answer a mark on its ground: 4.5 to 1 or more in both appearances (a test works
 *  them out). White and green first: Allowed is the green one. */
export const PALETTE = {
  light: { ground: "#ffffff", ink: "#17171a", dim: "#55555e", line: "#d4d4ce", allowed: "#0b5c33", allowedGround: "#e6f4ea", stopped: "#8f1a1a", stoppedGround: "#fdeaea", unknown: "#6b4700", unknownGround: "#fbf0d6" },
  dark: { ground: "#101013", ink: "#ededf0", dim: "#a9a9b4", line: "#3a3a43", allowed: "#8fdfae", allowedGround: "#10291b", stopped: "#ffa3a3", stoppedGround: "#331414", unknown: "#e9c46a", unknownGround: "#2e250d" },
} as const;
const vars = (p: Record<keyof typeof PALETTE.light, string>) => Object.entries(p).map(([k, v]) => `--${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${v};`).join("");
/** The page's one style sheet: solid colours, the reader's own fonts and text size, no motion, no image. */
export const PAGE_STYLE = `:root{${vars(PALETTE.light)}color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{${vars(PALETTE.dark)}}}
*{box-sizing:border-box}
html{background:var(--ground);-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;color:var(--ink);font:100%/1.5 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;overflow-wrap:anywhere}
main{max-width:43rem;margin:0 auto;padding:2rem 1.125rem 3rem}
p,ul{margin:0 0 .75rem}
.kind{margin:0 0 .375rem;color:var(--dim);font-size:.8125rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase}
h1{margin:0 0 .75rem;font-size:2.25rem;line-height:1.1;letter-spacing:-.02em;font-weight:700}
h2{margin:2rem 0 .625rem;padding-top:.875rem;border-top:1px solid var(--line);font-size:1.125rem;line-height:1.3;font-weight:650}
.answer{margin:0 0 1rem;padding:1rem 1.125rem;border-radius:.75rem;border:1px solid currentColor}
.answer p{margin:0;color:var(--ink)}
.answer p+p{margin-top:.5rem}
.allowed{color:var(--allowed);background:var(--allowed-ground)}
.stopped{color:var(--stopped);background:var(--stopped-ground)}
.not_known{color:var(--unknown);background:var(--unknown-ground)}
.shows{font-weight:600}
.rows{list-style:none;margin:0;padding:0}
.rows li{margin:0 0 .625rem;padding:.75rem .875rem;border:1px solid var(--line);border-radius:.625rem}
.rows p{margin:0}
.rows p+p{margin-top:.25rem}
.tag{display:inline-block;margin-right:.5rem;padding:.0625rem .5rem;border-radius:1rem;font-size:.8125rem;font-weight:700;border:1px solid currentColor}
.where{font-weight:650}
.small{color:var(--dim);font-size:.875rem}
ul{padding-left:1.375rem}
li{margin:0 0 .375rem}
code{font:.875em/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;word-break:break-all}
footer{margin-top:2rem;padding-top:.875rem;border-top:1px solid var(--line)}
@media (prefers-contrast:more){:root{--dim:var(--ink);--line:var(--ink)}}
@media print{main{max-width:none;padding:0}.answer,.rows li{break-inside:avoid}}`;
const STYLE_HASH = createHash("sha256").update(PAGE_STYLE, "utf8").digest("base64");

/** The result as one HTML file that needs nothing else: no script, no link, no image, one style sheet inside it. */
export function checkHtml(r: CheckResult, f: CheckFacts): string {
  const e = escapeHtml, tag = (x: Result) => `<span class="tag ${x}">${e(RESULT_WORDS[x])}</span>`;
  const list = (items: string[]) => `<ul>\n${items.map((x) => `<li>${x}</li>`).join("\n")}\n</ul>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'sha256-${STYLE_HASH}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>${e(`${TITLE}: ${RESULT_WORDS[r.answer]}`)}</title>
<style>${PAGE_STYLE}</style>
</head>
<body>
<main>
<header>
<p class="kind">${e(TITLE)}</p>
<div class="answer ${r.answer}" id="answer">
<h1>${e(RESULT_WORDS[r.answer])}</h1>
<p>${line(r.headline, "html")}</p>
<p class="shows">${e(CHECK_SHOWS)}</p>
${f.warn && r.answer === "not_known" ? `<p>${e(WARN)}</p>\n` : ""}</div>
</header>
${r.rows.length ? `<section id="rows">\n<h2>Folder by folder</h2>\n<ul class="rows">\n${r.rows.map((row) => `<li><p>${tag(row.result)}<span class="where">${line(rowTitle(row), "html")}</span></p><p>${line(row.why, "html")}</p><p class="small">${line(rowFiles(row), "html")}</p></li>`).join("\n")}\n</ul>\n</section>\n` : ""}${r.whole === null ? `<section id="statement">\n<h2>${e(STATEMENT_TITLE)}</h2>\n${list([...(r.statement.needed ? [] : [e(notNeeded)]), ...r.statement.lines.map((l) => line(l, "html"))])}\n</section>\n` : ""}<section id="next">
<h2>${e(NEXT_TITLE)}</h2>
${list(r.next.map((l) => line(l, "html")))}
</section>
<section id="not">
<h2>${e(NOT_TITLE)}</h2>
${list([...CHECK_DOES_NOT_SHOW, NEVER_ON_GITHUB].map(e))}
</section>
<footer>
<p class="small">${e(facts(r, f))}</p>
<p class="small">Made by the command change-check of Gatecheck, in the client's own repository. This page makes no network requests: it holds no script, no link and no image.</p>
</footer>
</main>
</body>
</html>
`;
}
