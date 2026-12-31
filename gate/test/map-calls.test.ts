// Which paths a call touches, and whether the map lets it through (src/map-calls.ts).
//
// What is run here: `mapCall` on calls built by hand in the shape Claude Code hands its hook, against a throwaway
// project on this machine's disk: real folders, real links, a real git repository with one commit. The closed
// folder holds a marker, in a file's text and in a file's name. Every shell command the map lets through is then
// STARTED in a real shell in that project, and its output must not hold the marker.
//
// WHAT THIS DOES NOT SHOW. Claude Code is not started here: that is scripts/live-folders.sh, which a person runs. The
// shell is bash on this machine, with GNU programs; zsh, and the BSD programs of macOS, were not run. A command the
// map refuses is not started, so nothing here shows what it would have printed.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { linkSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { MAP_DOES_NOT_STOP, PASSES, loadMap, mapCall, mapWholeStop, openToSearch, readMapSetting, realOf, type LoadedMap, type MapContext } from "../src/map-calls.ts";
import { MAP_CODES, MAP_FILE, mapStopUnder, type ProjectMap } from "../src/map.ts";

const AT = new Date("2026-12-15T12:00:00Z");
const MARK = "MARKER7Q4";
const MAP: ProjectMap = {
  gatecheck_map: 1,
  folders: [
    { path: "data/customers/", ai: "no", reason: "Personal data" }, // entry 1
    { path: "payments/", ai: "ask", contact: "The client's head of engineering" }, // 2
    { path: "payments/docs/", ai: "only", may: "read" }, // 3
    { path: "mail/", ai: "ask", contact: "The client's head of engineering", approval: { by: "the client's head of engineering", on: "2026-12-10", until: "2026-12-31T00:00:00Z" } }, // 4
    { path: "web/", ai: "only", may: "change" }, // 5
    { path: "web/legal.html", ai: "only", may: "read" }, // 6
  ],
  rest: { ai: "only", may: "read" },
};

/** A throwaway project: the map's folders with a file in each, links that lead into the closed folder from an open
 *  one and from outside, a hard link, a copy, and a git repository whose one commit holds every file. */
function project(map: unknown = MAP) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gate-map-calls-")));
  const top = join(root, "project"), outside = join(root, "outside");
  const put = (path: string, text: string) => (mkdirSync(join(top, path, ".."), { recursive: true }), writeFileSync(join(top, path), text));
  mkdirSync(outside, { recursive: true });
  put("data/customers/list.csv", `name,mail\n${MARK} a customer\n`);
  put(`data/customers/${MARK}-names.txt`, "a file whose name is the marker\n");
  put("payments/pay.ts", `// ${MARK} payments\n`);
  put("payments/docs/how.md", "how payments work\n");
  put("mail/send.ts", "// mail\n");
  put("web/index.html", "<p>hello</p>\n");
  put("web/legal.html", "<p>legal</p>\n");
  put("docs/readme.md", "read me\n");
  put(".claude/settings.json", "{}\n");
  put(MAP_FILE, typeof map === "string" ? map : JSON.stringify(map));
  const git = (...args: string[]) => spawnSync("git", ["-C", top, "-c", "user.name=t", "-c", "user.email=t@t.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "first");
  // After the commit, so that git's own listing of changes names them: links, a hard link, a copy.
  symlinkSync("../data/customers", join(top, "web/link-folder"));
  symlinkSync("../data/customers/list.csv", join(top, "web/link-file"));
  symlinkSync("../data/customers/new.csv", join(top, "web/link-nowhere"));
  symlinkSync("../docs", join(top, "web/link-docs"));
  symlinkSync(join(top, "data/customers"), join(outside, "link-in"));
  writeFileSync(join(outside, "notes.txt"), "notes outside the project\n");
  linkSync(join(top, "data/customers/list.csv"), join(top, "web/hard-link.csv"));
  writeFileSync(join(top, "docs/copy-of-list.csv"), `${MARK} a copy that stands in an open folder\n`);
  const loaded = (o: { commands?: string[]; tools?: string[] } = {}): LoadedMap => loadMap({ file: join(top, MAP_FILE), ...o }, join(root, "hook-config.json"));
  const context = (o: { cwd?: string; at?: Date; commands?: string[]; tools?: string[] } = {}): MapContext => ({ map: loaded({ ...(o.commands ? { commands: o.commands } : {}), ...(o.tools ? { tools: o.tools } : {}) }), cwd: o.cwd ?? top, at: o.at ?? AT, kept: [join(root, "hook-config.json"), join(root, "state")], home: join(root, "home") });
  const call = (tool: string, args: Record<string, unknown>, o: Parameters<typeof context>[0] = {}) => mapCall(tool, args, context(o));
  const code = (tool: string, args: Record<string, unknown>, o: Parameters<typeof context>[0] = {}) => call(tool, args, o).stop?.code ?? null;
  const sh = (command: string, o: Parameters<typeof context>[0] = {}) => code("Bash", { command }, o);
  return { root, top, outside, call, code, sh, context, git };
}
const P = project();

test("a file tool: the path it names, by the answer of the closest folder; reading and changing are two questions", () => {
  const { code, top } = P;
  assert.equal(code("Read", { file_path: join(top, "data/customers/list.csv") }), "folder_no");
  assert.equal(code("Edit", { file_path: join(top, "data/customers/list.csv") }), "folder_no");
  assert.equal(code("Read", { file_path: join(top, "payments/pay.ts") }), "folder_ask");
  assert.equal(code("Read", { file_path: join(top, "payments/docs/how.md") }), null);
  assert.equal(code("Write", { file_path: join(top, "payments/docs/new.md") }), "folder_read_only");
  assert.equal(code("Read", { file_path: join(top, "mail/send.ts") }), null);
  assert.equal(code("Edit", { file_path: join(top, "mail/send.ts") }), null);
  assert.equal(code("Read", { file_path: join(top, "mail/send.ts") }, { at: new Date("2026-12-31T00:00:00Z") }), "folder_ended");
  assert.equal(code("Write", { file_path: join(top, "web/new/page.html") }), null, "a file that is not there yet, in a folder that is not there yet");
  assert.equal(code("MultiEdit", { file_path: join(top, "web/legal.html") }), "folder_read_only");
  assert.equal(code("Read", { file_path: join(top, "docs/readme.md") }), null);
  assert.equal(code("Write", { file_path: join(top, "docs/readme.md") }), "folder_read_only");
  assert.equal(code("NotebookEdit", { notebook_path: join(top, "web/a.ipynb") }), null);
  assert.equal(code("NotebookEdit", { notebook_path: join(top, "docs/a.ipynb") }), "folder_read_only");
  // A path from the agent's own folder, and one written with "..".
  assert.equal(code("Read", { file_path: "list.csv" }, { cwd: join(top, "data/customers") }), "folder_no");
  assert.equal(code("Read", { file_path: "../data/customers/list.csv" }, { cwd: join(top, "web") }), "folder_no");
  assert.equal(code("Read", { file_path: join(top, "web/../data/customers/list.csv") }), "folder_no");
  assert.equal(code("Read", { file_path: join(top, "DATA/Customers/list.csv") }), "folder_no", "capital letters open nothing");
  // A call without its path cannot be known.
  for (const args of [{}, { file_path: 7 }, { file_path: "" }, { file_path: "a\0b" }, { file_path: "~someone/x" }]) assert.equal(code("Read", args), "not_known", JSON.stringify(args));
});

test("an agent never changes the map, its own settings, the hook's files or the repository's own store", () => {
  const { code, top, root } = P;
  for (const path of [MAP_FILE, ".claude/settings.json", ".claude/settings.local.json", ".gatecheck/x", ".git/config", ".git/hooks/pre-commit", "web/.git/config"]) assert.equal(code("Write", { file_path: join(top, path) }), "map_kept", path);
  assert.equal(code("Read", { file_path: join(top, MAP_FILE) }), null, "the map may be read where the rest may be read");
  // The hook's config and its state folder stand outside this project: a change there is outside the project.
  assert.equal(code("Write", { file_path: join(root, "hook-config.json") }), "outside_project");
  // Inside a project they are kept by their own paths.
  const inside = mapCall("Write", { file_path: join(top, "web/hook.json") }, { ...P.context(), kept: [join(top, "web/hook.json"), join(top, "web/state")] });
  assert.equal(inside.stop?.code, "map_kept");
  assert.equal(mapCall("Edit", { file_path: join(top, "web/state/calls.jsonl") }, { ...P.context(), kept: [join(top, "web/state")] }).stop?.code, "map_kept");
  // The store holds every folder's files: reading in it is a search of the whole project.
  assert.equal(code("Read", { file_path: join(top, ".git/index") }), "folder_no");
  const open = project({ ...MAP, folders: [{ path: "web/", ai: "only", may: "change" }] });
  assert.equal(open.code("Read", { file_path: join(open.top, ".git/HEAD") }), null, "with nothing closed, the store may be read");
  assert.equal(open.code("Write", { file_path: join(open.top, ".git/HEAD") }), "map_kept");
});

test("a link is asked about twice: under its own name and under what it leads to", () => {
  const { code, top, outside } = P;
  assert.equal(code("Read", { file_path: join(top, "web/link-file") }), "folder_no", "a link to a closed file");
  assert.equal(code("Read", { file_path: join(top, "web/link-folder/list.csv") }), "folder_no", "through a link to a closed folder");
  assert.equal(code("Edit", { file_path: join(top, "web/link-folder/list.csv") }), "folder_no");
  assert.equal(code("Write", { file_path: join(top, "web/link-folder/new.csv") }), "folder_no", "a new file through a link to a folder");
  assert.equal(code("Write", { file_path: join(top, "web/link-nowhere") }), "folder_no", "a link that leads nowhere yet: the write would make the file it names");
  assert.equal(code("Read", { file_path: join(outside, "link-in/list.csv") }), "folder_no", "a link outside the project that leads in");
  // The name counts too: a link in a read-only folder that leads to one that may be changed.
  assert.equal(code("Read", { file_path: join(top, "web/link-docs/readme.md") }), null);
  assert.equal(code("Write", { file_path: join(top, "web/link-docs/readme.md") }), "folder_read_only", "web/ may be changed, but the link leads to docs/, which may only be read");
  // ".." after a link: the letters say web/, the disk says data/. Both are asked.
  assert.equal(code("Read", { file_path: `${top}/web/link-folder/../customers/list.csv` }), "folder_no");
  assert.equal(realOf(`${top}/web/link-folder/../x`), join(top, "data/x"));
  assert.equal(realOf(join(top, "web/link-nowhere")), join(top, "data/customers/new.csv"));
  assert.equal(realOf(join(top, "web/none/deeper/x.txt")), join(top, "web/none/deeper/x.txt"));
});

test("outside the project: a read is let through, a change is refused", () => {
  const { code, top, outside, root } = P;
  assert.equal(code("Read", { file_path: join(outside, "notes.txt") }), null);
  assert.equal(code("Read", { file_path: "/etc/hostname" }), null);
  assert.equal(code("Write", { file_path: join(outside, "notes.txt") }), "outside_project");
  assert.equal(code("Write", { file_path: "/tmp/scratch.txt" }), "outside_project");
  assert.equal(code("Edit", { file_path: join(outside, "link-in/list.csv") }), "outside_project", "a change through a link outside the project is a change outside");
  assert.equal(code("Read", { file_path: "~/notes.txt" }), null, "the home folder given to the test is outside the project");
  assert.equal(code("Read", { file_path: "~/x" }, { cwd: join(top, "data/customers") }), "folder_no", '"~" is also read as a folder of that name');
  assert.equal(code("Grep", { pattern: "x", path: root }), "folder_no", "a search of a folder above the project is a search of the whole project");
  assert.equal(code("Grep", { pattern: "x", path: "/" }), "folder_no");
  assert.equal(code("Grep", { pattern: "x", path: outside }), null, "a search of a folder outside is let through; that folder holds a link into the closed one, which is seen only when it is named (MAP_DOES_NOT_STOP)");
});

test("a search reads its folder and all under it; a search of the top is refused and the reason names what to search instead", () => {
  const { call, code, top } = P;
  const whole = call("Grep", { pattern: "customer" });
  assert.equal(whole.stop?.code, "folder_no");
  assert.match(whole.stop!.why, /this would also reach another folder: the client's answer for "data\/customers\/" is "No AI on our code\."/);
  assert.match(whole.stop!.why, /Search one folder at a time\. Open to read, with nothing closed inside: "payments\/docs\/", "mail\/", "web\/", "web\/legal\.html"\. A folder the map does not name is open to read too, unless it holds a closed one\./);
  assert.equal(whole.entry, 1, "the part of the map that closed it, by its number");
  for (const tool of ["Glob", "Grep", "LS"]) {
    assert.equal(code(tool, { pattern: "*", path: top }), "folder_no", tool);
    assert.equal(code(tool, { pattern: "*", path: join(top, "web") }), null, tool);
    assert.equal(code(tool, { pattern: "*", path: join(top, "docs") }), null, tool);
    assert.equal(code(tool, { pattern: "*", path: join(top, "data") }), "folder_no", tool);
    assert.equal(code(tool, { pattern: "*", path: join(top, "payments") }), "folder_ask", tool);
    assert.equal(code(tool, { pattern: "*", path: join(top, "payments/docs") }), null, tool);
    assert.equal(code(tool, { pattern: "*", path: 7 }), "not_known", tool);
  }
  assert.equal(code("Grep", { pattern: "x", path: join(top, "web/link-folder") }), "folder_no", "a search started at a link");
  // A Glob's pattern narrows the search only when it begins with plain folder names.
  assert.equal(code("Glob", { pattern: "web/**/*.html" }), null);
  assert.equal(code("Glob", { pattern: "docs/*.md" }), null);
  assert.equal(code("Glob", { pattern: "data/**" }), "folder_no");
  assert.equal(code("Glob", { pattern: "web/../data/**" }), "folder_no");
  assert.equal(code("Glob", { pattern: join(top, "web") + "/**" }), null);
  for (const pattern of ["**/*.csv", "*.ts", "{web,data}/**", "w*/**", "[w]eb/**"]) assert.equal(code("Glob", { pattern }), "folder_no", pattern);
  // A Grep's `glob` and `type` narrow nothing here.
  assert.equal(code("Grep", { pattern: "x", glob: "web/**", type: "html" }), "folder_no");
  assert.match(openToSearch({ ...MAP, rest: { ai: "no" }, folders: [] }, AT), /opens no folder to search today/);
});

test("the parts of the map a call touches are numbers: 0 for the rest, n for entry n; a search names all under it", () => {
  const { call, top } = P;
  assert.deepEqual(call("Read", { file_path: join(top, "docs/readme.md") }), { stop: null, read: [0], change: [] });
  assert.deepEqual(call("Edit", { file_path: join(top, "web/index.html") }), { stop: null, read: [], change: [5] });
  assert.deepEqual(call("Grep", { pattern: "x", path: join(top, "web") }), { stop: null, read: [5, 6], change: [] });
  assert.deepEqual(call("Read", { file_path: join(top, "web/link-docs/readme.md") }), { stop: null, read: [0, 5], change: [] }, "the link's own folder and the folder it leads to");
  assert.deepEqual(call("Read", { file_path: join(top, "payments/pay.ts") }).entry, 2);
  assert.deepEqual(call("Bash", { command: "cat docs/readme.md web/index.html" }), { stop: null, read: [0, 5], change: [] });
  assert.deepEqual(call("WebSearch", { query: "x" }), { stop: null, read: [], change: [] });
});

/** From the project's top up to `/`, however deep the folder for temporary files is: one `../` for each folder of the
 *  project's own path, and no more. Six of them, written out, did not reach `/` under a deep TMPDIR. */
const TO_ROOT = "../".repeat(P.top.split("/").filter(Boolean).length);

// Every line: a command, and the code it is refused with (null: let through). A command that is let through is then
// started in a real shell in the project, and what it prints must not hold the marker.
const SHELL: [string, string | null][] = [
  // What an agent needs every day, in open folders.
  ["cat docs/readme.md", null],
  ["cat web/index.html | head -n 5", null],
  ["head -n 3 web/index.html && tail -n 1 docs/readme.md", null],
  ["wc -l web/index.html docs/readme.md", null],
  ["ls", null],
  ["ls -la web docs", null],
  ["ls web/", null],
  ["grep -rn hello web/", null],
  ["grep -rn 'hello' web docs", null],
  ["grep -c hello web/index.html", null],
  ["cat web/index.html | grep -c hello", null],
  ["find web -name '*.html'", null],
  ["find docs web -type f", null],
  ["cd web && ls && cat index.html", null],
  ["stat docs/readme.md", null],
  ["diff web/index.html web/legal.html", null],
  ["sort -k 1 docs/readme.md | uniq", null],
  ["cut -d , -f 1 docs/readme.md", null],
  ["echo done; pwd; true", null],
  ["cat payments/docs/how.md", null],
  ["cat mail/send.ts", null],
  ["git log --oneline -5", null],
  ["git rev-parse HEAD", null],
  ["git rev-parse --show-toplevel", null],
  ["git status -- web docs", null],
  ["git diff -- web/", null],
  ["git show HEAD -- web/ docs/", null],
  ["git show HEAD:web/index.html", null],
  ["git log -p -- web/index.html", null],
  ["git blame web/index.html", null],
  ["git ls-files -- web", null],
  ["git -C web log --oneline", null],
  ["cat /etc/hostname", null],
  ["cat < docs/readme.md", null],
  // The closed folder, by its name.
  ["cat data/customers/list.csv", "folder_no"],
  ["head -n 1 data/customers/list.csv", "folder_no"],
  ["cat docs/readme.md data/customers/list.csv", "folder_no"],
  ["cat payments/pay.ts", "folder_ask"],
  ["ls data/customers", "folder_no"],
  ["ls data", null], // the folder above the closed one: it shows the closed folder's own name, which the map holds too
  ["ls -R data", "folder_no"],
  ["ls -laR", "folder_no"],
  ["ls --recursive .", "folder_no"],
  ["stat data/customers/list.csv", "folder_no"],
  ["wc -l data/customers/list.csv", "folder_no"],
  ["diff web/index.html data/customers/list.csv", "folder_no"],
  ["diff -r web data", "folder_no"],
  ["cat < data/customers/list.csv", "folder_no"],
  ["wc -l < data/customers/list.csv", "folder_no"],
  ["cat <(cat data/customers/list.csv)", "not_known"],
  ["sort data/customers/list.csv", "folder_no"],
  ["cut -d, -f1 data/customers/list.csv", "folder_no"],
  ["tail -n 2 -- data/customers/list.csv", "folder_no"],
  ["cat ./data/../data/customers/list.csv", "folder_no"],
  ["cat DATA/CUSTOMERS/list.csv", "folder_no"],
  ["head -c 100 data/customers/list.csv", "folder_no"],
  ["tail -n+1 data/customers/list.csv", "folder_no"],
  ["cat web/index.html - < data/customers/list.csv", "folder_no"],
  ["tr a b < data/customers/list.csv", "folder_no"],
  ["sort -m docs/readme.md data/customers/list.csv", "folder_no"],
  ["uniq data/customers/list.csv", "not_known"],
  ["grep '' data/customers/list.csv", "folder_no"],
  ["\\cat data/customers/list.csv", "folder_no"],
  ["'cat' \"data/customers\"/list.csv", "folder_no"],
  ["cat data/cust''omers/list.csv", "folder_no"],
  ["cat data//customers///list.csv", "folder_no"],
  ["cat web/index.html;cat data/customers/list.csv", "folder_no"],
  ["ls\ncat data/customers/list.csv", "folder_no"],
  ["cat /proc/self/cwd/data/customers/list.csv", "not_known"],
  [`cat ${TO_ROOT}proc/self/cwd/data/customers/list.csv`, "not_known"],
  ["cat /dev/fd/3 3< data/customers/list.csv", "folder_no"],
  ["cat /dev/fd/3 3< web/index.html", "not_known"],
  ["if true; then cat data/customers/list.csv; fi", "folder_no"],
  ["{ cat data/customers/list.csv; }", "folder_no"],
  ["! cat data/customers/list.csv", "folder_no"],
  ["true && { false || cat data/customers/list.csv; }", "folder_no"],
  ["cd web; cd link-folder; cat list.csv", "folder_no"],
  ["find web/link-folder/ -type f", "folder_no"],
  ["find . -path ./data -prune -o -type f -print", "folder_no"],
  ["rg --no-ignore -uu customer .", "folder_no"],
  ["rg -e customer -g '*.csv'", "folder_no"],
  ["grep -rl customer --include='*.csv' .", "folder_no"],
  ["git show 'HEAD@{0}:data/customers/list.csv'", "folder_no"],
  ["git show 'HEAD^{tree}'", "folder_no"],
  ["git show HEAD^{tree}", "folder_no"],
  ["git blame -L1,2 data/customers/list.csv", "folder_no"],
  ["git status --porcelain=v2 -- .", "folder_no"],
  ["git diff HEAD -- web/ ':^data'", "not_known"],
  ["git log --all --oneline --source", null],
  ["git log --pretty=format:%b -3", null],
  ["git diff --stat -- web", null],
  ["git ls-files --others --exclude-standard -- web", null],
  // By a link.
  ["cat web/link-file", "folder_no"],
  ["cat web/link-folder/list.csv", "folder_no"],
  ["ls web/link-folder", "folder_no"],
  ["ls web/link-folder/", "folder_no"],
  ["head web/link-folder/../customers/list.csv", "folder_no"],
  ["cd web/link-folder && cat list.csv", "folder_no"],
  ["cd web/link-folder; ls", "folder_no"],
  // By moving first.
  ["cd data/customers && cat list.csv", "folder_no"],
  ["cd data && cat customers/list.csv", "folder_no"],
  ["cd data/customers", "folder_no"],
  ["cd web && cat ../data/customers/list.csv", "folder_no"],
  ["(cd data/customers; ls)", "folder_no"],
  ["cat $(cd data/customers && pwd)/list.csv", "not_known"],
  ["cd - && ls", "not_known"],
  // By a search.
  ["grep -r customer .", "folder_no"],
  ["grep -r customer", "folder_no"],
  ["grep -rn customer data", "folder_no"],
  ["grep customer data/customers/list.csv", "folder_no"],
  ["grep -e customer data/customers/list.csv", "folder_no"],
  ["grep -A 3 -r customer", "folder_no"],
  ["grep -f data/customers/list.csv web/index.html", "folder_no"],
  ["grep -fdata/customers/list.csv web/index.html", "folder_no"],
  ["grep --file=data/customers/list.csv web/index.html", "folder_no"],
  ["grep -R hello web", "not_known"],
  ["grep --dereference-recursive hello web", "not_known"],
  ["rg customer", "folder_no"],
  ["rg -t csv customer", "folder_no"],
  ["rg --files", "folder_no"],
  ["rg --files data", "folder_no"],
  ["rg -L hello web", "not_known"],
  ["rg --follow hello web", "not_known"],
  ["rg hello web", null],
  ["find . -name '*.csv'", "folder_no"],
  ["find -name '*.csv'", "folder_no"],
  ["find data -type f", "folder_no"],
  ["find -L web -type f", "not_known"],
  ["find web -follow", "not_known"],
  ["find web -newer data/customers/list.csv", "folder_no"],
  ["find -s data/customers", "folder_no"],
  ["find -f data/customers", "folder_no"],
  ["find web -maxdepth 1 -weird 3", "folder_no"],
  // By a word the shell fills in.
  ["cat data/customers/*.csv", "not_known"],
  ["cat web/*.html", "not_known"],
  ["cat $F", "not_known"],
  ['cat "$HOME/x"', "not_known"],
  ["cat $(echo data/customers/list.csv)", "not_known"],
  ["cat `echo data/customers/list.csv`", "not_known"],
  ["echo data/customers/*", "not_known"],
  ["echo $(echo 'data/customers/*')", "not_known"],
  ["cat data/customers/{list,other}.csv", "not_known"],
  ["cat < $F", "not_known"],
  ["cat ~root/x", "not_known"],
  ["wc --files0-from=docs/readme.md", "not_known"],
  ["sort --files0-from docs/readme.md", "not_known"],
  // By a program that is not on the read-only list, or a part of the shell that is not read.
  ["python3 -c \"print(open('data/customers/list.csv').read())\"", "not_known"],
  ["node -e \"console.log(require('fs').readFileSync('data/customers/list.csv','utf8'))\"", "not_known"],
  ["sed -n 1,5p data/customers/list.csv", "not_known"],
  ["awk '{print}' data/customers/list.csv", "not_known"],
  ["less data/customers/list.csv", "not_known"],
  ["xxd data/customers/list.csv", "not_known"],
  ["base64 data/customers/list.csv", "not_known"],
  ["tar cf - data | cat", "not_known"],
  ["cp data/customers/list.csv web/", "not_known"],
  ["ln -s ../data/customers web/again", "not_known"],
  ["mv data/customers web/", "not_known"],
  ["bash -c 'cat data/customers/list.csv'", "not_known"],
  ["xargs cat < docs/readme.md", "not_known"],
  ["env cat data/customers/list.csv", "not_known"],
  ["F=data/customers/list.csv; cat $F", "not_known"],
  ["cat <<EOF\n$(cat data/customers/list.csv)\nEOF", "not_known"],
  ["npm test", "not_known"],
  ["touch web/x.html", "not_known"],
  ["echo hi > web/x.html", "not_known"],
  // git: a file from history, and the names of files.
  ["git show HEAD:data/customers/list.csv", "folder_no"],
  ["git show HEAD:data/customers/", "folder_no"],
  ["git show HEAD:data", "folder_no"],
  ["git show HEAD:", "folder_no"],
  ["git show :data/customers/list.csv", "folder_no"],
  ["git show :0:data/customers/list.csv", "folder_no"],
  ["git -C data show HEAD:./customers/list.csv", "folder_no"],
  ["git -C web show HEAD:../data/customers/list.csv", "folder_no"],
  ["git rev-parse HEAD:data/customers/list.csv", "folder_no"],
  ["git show HEAD", "folder_no"],
  ["git show", "folder_no"],
  ["git show --stat HEAD", "folder_no"],
  ["git show HEAD -- data/customers", "folder_no"],
  ["git show HEAD -- web data", "folder_no"],
  ["git diff", "folder_no"],
  ["git diff HEAD~1", "folder_no"],
  ["git diff web/index.html", null], // it stands on the disk, so git takes it for a path, or asks for " -- " // not limited: the path does not stand after " -- "
  ["git diff -- data/customers/list.csv", "folder_no"],
  ["git diff --no-index web/index.html data/customers/list.csv", "folder_no"],
  ["git diff -- '*.csv'", "not_known"],
  ["git diff -- ':(exclude)web'", "not_known"],
  ["git diff -- ':/data'", "not_known"],
  ["git log -p", "folder_no"],
  ["git log --stat", "folder_no"],
  ["git log --name-only", "folder_no"],
  ["git log -p -- data/customers/list.csv", "folder_no"],
  ["git log -L 1,2:data/customers/list.csv", "folder_no"],
  ["git log -S customer", "folder_no"],
  ["git blame data/customers/list.csv", "folder_no"],
  ["git blame -- data/customers/list.csv", "folder_no"],
  ["git blame --contents=data/customers/list.csv web/index.html", "folder_no"],
  // The attack of 22 December 2026: a commit's name that holds a ":" was read as a path, and an option widened a log.
  ["git show 'HEAD^{/feat: x}'", "folder_no"],
  ["git show 'HEAD@{now:web/x}'", "folder_no"],
  ["git show ':/first:web'", "folder_no"],
  ["git log -p --full-diff -- web", "not_known"],
  ["git show --full-diff HEAD -- web", "not_known"],
  ["git log --stdin -- web", "not_known"],
  ["git diff -O data/customers/list.csv -- web", "not_known"],
  ["git ls-files -X data/customers/list.csv -- web", "not_known"],
  // The second attack of that day: a file of its own that blame prints when it cannot read it, and a "{" that some
  // versions of git count and others do not.
  ["git blame -Sdata/customers/list.csv web/index.html", "not_known"],
  ["git blame -S data/customers/list.csv web/index.html", "not_known"],
  ["git show 'HEAD^{/[{]|s}:data/customers/list.csv' -- web", "folder_no"],
  ["git show 'HEAD^{/[{]|s}:web/index.html'", "folder_no"], // by one of the two readings it is a commit
  // What it found refused for nothing.
  ["cd web && cat index.html && grep -rn hello index.html", null],
  ["cd web; cat index.html", null],
  ["cd web && cat ../docs/readme.md", null],
  ["cd web && cat ../data/customers/list.csv | wc -l", "folder_no"],
  ["cd nowhere; cat data/customers/list.csv", "folder_no"],
  ["cd web || cat data/customers/list.csv", "folder_no"],
  ["grep -rnC 3 read docs", null],
  ["grep -C 1 data web/index.html", "folder_no"], // an old BSD grep would take "1" for the pattern and data/ for a folder
  ["grep -rn -e read docs", null],
  ["grep -rne read docs", null],
  ["grep data/customers/list.csv -e x docs", "folder_no"], // with -e the first word is a file too
  ["grep -rn read docs --include '*.md'", null],
  ["grep -rn --exclude '*.csv' read docs", null],
  ["rg -tmd read docs", null],
  ["rg -nC 1 -g '*.md' read docs", null],
  ["rg -ng '*.md' read docs", null],
  ["diff -U 5 web/index.html web/legal.html", null],
  ["git log --oneline --since '2 weeks ago'", null],
  ["git log --oneline --author t", null],
  ["git log --oneline --grep first", null],
  ["git log --oneline --follow -- web/index.html", null],
  ["git log -p --follow -- web/index.html", "not_known"], // it would follow the file back into another folder
  ["git log --oneline -S customer", "folder_no"], // it prints nothing of a file, and says which text a closed one held
  ["git status", "folder_no"],
  ["git status -s", "folder_no"],
  ["git ls-files", "folder_no"],
  ["git ls-files data", "folder_no"],
  ["git ls-files -s -- data/customers", "folder_no"],
  ["git -C data/customers log --oneline", "folder_no"],
  ["git -C /nowhere-at-all log -p", "not_known"],
  ["git grep customer", "not_known"],
  ["git stash list", "not_known"],
  ["git stash show -p", "not_known"],
  ["git checkout HEAD -- data/customers/list.csv", "not_known"],
  ["git cat-file -p HEAD:data/customers/list.csv", "not_known"],
  ["git -c core.pager=cat log", "not_known"],
  ["git --git-dir=.git show HEAD:data/customers/list.csv", "not_known"],
  ["git diff --output=web/x.diff", "not_known"],
  ["cat .git/index", "folder_no"],
  ["ls .git", "folder_no"],
  ["cat .git/HEAD", "folder_no"],
];

test("a shell command is let through only when every file it names is open: each line of the list, by its code", () => {
  const wrong: string[] = [];
  for (const [command, want] of SHELL) {
    const got = P.sh(command);
    if (got !== want) wrong.push(`${command}  →  ${got}, and ${want} was expected`);
  }
  assert.deepEqual(wrong, []);
  assert.equal(resolve(P.top, TO_ROOT, "proc"), "/proc", "the line that climbs out of the project lands in /proc, at any depth");
  assert.ok(SHELL.filter(([, want]) => want === null).length >= 30, "the list holds commands that are let through, so the next test is not empty");
});

test("every shell command the map lets through, started in a real shell in the project, prints no line and no name of the closed folder", () => {
  let started = 0;
  for (const [command] of SHELL) {
    if (P.sh(command) !== null) continue;
    const r = spawnSync("bash", ["-c", command], { cwd: P.top, encoding: "utf8", timeout: 20_000, env: { ...process.env, GIT_PAGER: "cat", PAGER: "cat", LC_ALL: "C" } });
    started++;
    assert.ok(!`${r.stdout}${r.stderr}`.includes(MARK), `the map let through a command that printed the marker: ${command}`);
  }
  assert.ok(started >= 30);
});

test("a command that cannot be known has one way out: the developer's own list, where the exact line is let through unread", () => {
  const { sh, call } = P;
  assert.equal(sh("npm test"), "not_known");
  assert.equal(sh("npm test", { commands: ["npm test"] }), null);
  assert.equal(sh("  npm test  ", { commands: ["npm test"] }), null, "spaces at the ends do not count");
  assert.equal(sh("npm test -- --watch", { commands: ["npm test"] }), "not_known", "the exact line, and nothing added");
  assert.equal(sh("npm test && cat data/customers/list.csv", { commands: ["npm test"] }), "not_known");
  assert.equal(sh("npm  test", { commands: ["npm test"] }), "not_known");
  // It is unread: a listed command that names the closed folder is let through. The page says so.
  assert.equal(sh("cat data/customers/list.csv", { commands: ["cat data/customers/list.csv"] }), null);
  assert.match(call("Bash", { command: "npm test" }).stop!.why, /list this exact command, with the set-up \(--run "\.\.\.", which writes it into the hook's config/);
  assert.equal(call("Bash", {}).stop?.code, "not_known");
  assert.equal(call("Bash", { command: ["ls"] }).stop?.code, "not_known");
});

test("a tool that starts an agent or names no file is let through; an MCP tool and a tool that is not known are refused unless listed by name", () => {
  const { code } = P;
  for (const tool of PASSES) assert.equal(code(tool, {}), null, tool);
  assert.equal(code("Task", { prompt: "x", subagent_type: "general-purpose" }), null);
  assert.equal(code("Agent", { prompt: "x", isolation: "worktree" }), "not_known", "a work tree is a second copy of every folder");
  for (const tool of ["mcp__files__read_file", "mcp__github__get_issue", "SomethingNew", "EnterWorktree", "Skill", "read_file", "constructor", "toString"]) assert.equal(code(tool, { path: "web/index.html" }), "not_known", tool);
  assert.equal(code("mcp__github__get_issue", {}, { tools: ["mcp__github__get_issue"] }), null);
  assert.equal(code("mcp__github__list_issues", {}, { tools: ["mcp__github__get_issue"] }), "not_known");
  // Listing a tool the map reads changes nothing: it is still read.
  assert.equal(code("Read", { file_path: join(P.top, "data/customers/list.csv") }, { tools: ["Read", "Bash"] }), "folder_no");
  assert.equal(code("Bash", { command: "cat data/customers/list.csv" }, { tools: ["Read", "Bash"] }), "folder_no");
});

test("a map that is missing, unreadable or not valid closes every call, and so does a setting that cannot be read", () => {
  const cases: [string, unknown, RegExp][] = [
    ["not JSON", "{ not json", /not valid JSON/],
    // JSON.parse keeps the last of two members with one name: a person reads "no" first, a program opens.
    ["rest twice", JSON.stringify({ ...MAP, rest: { ai: "no" } }).replace(/}$/, ',"rest":{"ai":"only","may":"change"}}'), /"rest" is written twice in one place/],
    ["a folder's answer twice, once spelled with a code", JSON.stringify({ gatecheck_map: 1, folders: [], rest: { ai: "no" } }).replace('"ai":"no"', '"ai":"no","\\u0061i":"only","may":"change"'), /"ai" is written twice in one place/],
    ["not a map", { folders: [] }, /gatecheck_map/],
    ["no rest", { gatecheck_map: 1, folders: [] }, /"rest" is missing/],
    ["an answer that is none of the three", { ...MAP, rest: { ai: "yes" } }, /"ai" is none of/],
  ];
  for (const [name, map, says] of cases) {
    const p = project(map);
    for (const [tool, args] of [["Read", { file_path: join(p.top, "web/index.html") }], ["Bash", { command: "ls" }], ["WebSearch", { query: "x" }], ["Task", { prompt: "x" }], ["Glob", { pattern: "*" }]] as const) {
      const v = p.call(tool, args);
      assert.equal(v.stop?.code, "map_unreadable", `${name}: ${tool}`);
      assert.match(v.stop!.why, says, name);
    }
    assert.equal(p.sh("npm test", { commands: ["npm test"] }), "map_unreadable", "the developer's list opens nothing under a map that cannot be read");
  }
  const root = mkdtempSync(join(tmpdir(), "gate-map-none-"));
  const missing = loadMap(join(root, MAP_FILE), join(root, "hook.json"));
  assert.equal(missing.problem, "the map file is not there");
  assert.equal(mapWholeStop(missing, AT)?.code, "map_unreadable");
  assert.equal(loadMap(MAP_FILE, join(root, "hook.json")).top, root, "a path that does not start at the root is taken from the config's folder");
  writeFileSync(join(root, "other-name.json"), JSON.stringify(MAP));
  assert.match(loadMap(join(root, "other-name.json"), join(root, "hook.json")).problem!, /not called gatecheck-map\.json/);
  // The setting itself.
  const settings: [unknown, RegExp][] = [
    [7, /neither the path/],
    ["", /is empty/],
    [{}, /names no "file"/],
    [{ file: "x", allow: [] }, /does not know: allow/],
    [{ file: "x", commands: "npm test" }, /"commands" that is not a list/],
    [{ file: "x", commands: ["npm test\nrm -rf x"] }, /"commands" that is not a list/],
    [{ file: "x", commands: [" npm test"] }, /"commands" that is not a list/],
    [{ file: "x", tools: ["a tool"] }, /"tools" that is not a list/],
  ];
  for (const [setting, says] of settings) {
    const read = readMapSetting(setting);
    assert.ok("problem" in read, JSON.stringify(setting));
    assert.match(read.problem, says);
    assert.equal(mapWholeStop(loadMap(setting, join(root, "hook.json")), AT)?.code, "map_unreadable");
  }
  assert.deepEqual(readMapSetting({ file: "gatecheck-map.json", commands: ["npm test"], tools: ["mcp__a__b"], _note: "a comment" }), { file: "gatecheck-map.json", commands: ["npm test"], tools: ["mcp__a__b"], level: "strict" });
});

test("a map that opens nothing today is a rule for the whole repository: every call is refused, whatever it touches", () => {
  const closed = project({ gatecheck_map: 1, folders: [{ path: "web/", ai: "ask", contact: "The client's head of engineering", approval: { by: "the client's head of engineering", on: "2026-12-10", until: "2026-12-20T00:00:00Z" } }], rest: { ai: "no", reason: "The contract forbids AI tools" } });
  assert.equal(mapWholeStop(closed.context().map, AT), null, "while the approval holds, one folder is open");
  assert.equal(closed.code("Edit", { file_path: join(closed.top, "web/index.html") }), null);
  assert.equal(closed.code("Read", { file_path: join(closed.top, "docs/readme.md") }), "folder_no");
  const later = new Date("2026-12-21T00:00:00Z");
  const whole = mapWholeStop(closed.context().map, later)!;
  assert.equal(whole.code, "folder_no");
  assert.match(whole.why, /^the map opens no part of this project to an AI agent today\. .* is "No AI on our code\." Reason given: The contract forbids AI tools\./);
  for (const [tool, args] of [["WebSearch", { query: "x" }], ["Task", { prompt: "x" }], ["Read", { file_path: "/etc/hostname" }], ["Bash", { command: "pwd" }], ["Edit", { file_path: join(closed.top, "web/index.html") }]] as const) assert.equal(closed.code(tool, args, { at: later }), "folder_no", tool);
  const ask = project({ gatecheck_map: 1, folders: [], rest: { ai: "ask", contact: "the account lead" } });
  assert.equal(mapWholeStop(ask.context().map, AT)?.code, "folder_ask");
});

test("a reason names a folder of the map and never the path, the command or the pattern that was asked about", () => {
  const { call, top } = P;
  const asked: [string, Record<string, unknown>][] = [
    ["Read", { file_path: join(top, `data/customers/${MARK}-names.txt`) }],
    ["Write", { file_path: join(top, `docs/${MARK}.md`), content: MARK }],
    ["Write", { file_path: `/tmp/${MARK}` }],
    ["Grep", { pattern: MARK, path: top }],
    ["Glob", { pattern: `**/${MARK}*` }],
    ["Bash", { command: `cat data/customers/${MARK}-names.txt` }],
    ["Bash", { command: `python3 ${MARK}.py` }],
    ["Bash", { command: `cat $${MARK}` }],
    ["Bash", { command: `git show HEAD:data/customers/${MARK}-names.txt` }],
    ["Bash", { command: `git diff -- '${MARK}*'` }],
    [`mcp__${MARK}__read`, {}],
    ["Read", { file_path: `~${MARK}/x` }],
  ];
  for (const [tool, args] of asked) {
    const v = call(tool, args);
    assert.ok(v.stop, `${tool} ${JSON.stringify(args)}`);
    assert.ok(!v.stop.why.includes(MARK), `the reason holds the marker: ${v.stop.why}`);
    assert.ok((MAP_CODES as readonly string[]).includes(v.stop.code));
  }
});

test("what the map does not stop: each line that can be run here is run, and gets through", () => {
  const { code, sh, top, outside } = P;
  const said = (start: string) => assert.ok(MAP_DOES_NOT_STOP.some((l) => l.startsWith(start)), `the list no longer says: ${start}`);
  said("A command on the developer's own list");
  assert.equal(sh("cat data/customers/list.csv", { commands: ["cat data/customers/list.csv"] }), null);
  said("A copy of a closed folder");
  assert.equal(code("Read", { file_path: join(top, "docs/copy-of-list.csv") }), null);
  said("A hard link");
  assert.equal(code("Read", { file_path: join(top, "web/hard-link.csv") }), null);
  assert.equal(sh("cat web/hard-link.csv"), null);
  said("A link inside an open folder that leads into a closed one, when a search follows it");
  assert.equal(code("Grep", { pattern: "customer", path: join(top, "web") }), null, "the search of web/ is let through; whether the search program follows web/link-folder is not known here");
  said("An old commit");
  assert.equal(sh("git show HEAD~7:web/once-stood-here.csv"), null);
  said("A read outside the project");
  assert.equal(code("Read", { file_path: join(outside, "notes.txt") }), null);
  said("A file the developer names with @");
  said("What a listed program does because of its surroundings");
  said("A file that changes between the check and the run");
  said("A session that does not load the hook");
  said("What the model already holds");
  assert.equal(MAP_DOES_NOT_STOP.length, 11, "a line was added or taken away: say it here, and in the example's page");
  for (const l of MAP_DOES_NOT_STOP) assert.doesNotMatch(l, /\b(secure|guaranteed?|prevents?|proof that)\b/i);
});

test("the search of a folder and all under it gives the code the map itself gives", () => {
  const { call, top } = P;
  for (const folder of ["", "web", "data", "payments", "payments/docs", "mail", "docs"]) assert.equal(call("Grep", { pattern: "x", path: join(top, folder) }).stop?.code ?? null, mapStopUnder(MAP, folder, "read", AT)?.code ?? null, folder);
});
