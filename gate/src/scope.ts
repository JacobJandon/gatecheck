// The hosts a shell command names, and the host of a URL a tool is given, and whether each one is inside a scope list.
//
// For a tester on an engagement: the client's contract names the hosts that may be touched, and nothing else may be.
// A rule marked `"when": { "field": "command", "outsideScope": ["app.client.test", "*.client.test", "10.20.0.0/16"] }`
// (src/replay.ts) holds for every shell call that names a host outside that list, and for every call in which a host
// cannot be read from the text. A call that names no host at all (`ls`, `cat notes.txt`) is not marked.
//
// THE SCOPE LIST takes four kinds of entry, and anything else in it is an error when the rules are read:
//   - a host name (`app.client.test`): that name and no other, compared as text, upper and lower case alike;
//   - a wildcard (`*.client.test`): every name under it at any depth (`a.client.test`, `a.b.client.test`), and NOT
//     the name itself (`client.test`; list it too if it is in scope) and not a look-alike (`evilclient.test`);
//   - an address, IPv4 or IPv6 (`10.20.0.5`, `2001:db8::5`);
//   - a CIDR range (`10.20.0.0/16`, `2001:db8:20::/48`), written with no bit set after its prefix.
// Nothing is in scope that is not listed: not `localhost`, not 127.0.0.1. List them if the agent may reach programs
// on the tester's own machine (a local proxy).
//
// PORTS. A scope can be narrower than a host: the contract names one service on it. An entry may end in a colon and
// ports: one, a list, a range (`app.client.test:8093`, `10.20.0.5:443,8443`, `10.20.0.0/16:8000-8100`,
// `*.client.test:443`, and an IPv6 address in brackets, `[2001:db8::5]:443`, `[2001:db8:20::]/48:443`). Such an
// entry puts those ports of its hosts in scope and no other. An entry with no ports means every port, as it always
// did: a list written before ports were read means what it meant.
//   - Entries add up: `app.client.test:443` and `app.client.test:8443` put both ports in scope, and a call may use
//     either or both. For a range of addresses, the ports are those of the entries the whole range lies inside.
//   - An entry with ports never widens into all ports. An entry with none beside it would: `app.client.test:443`
//     and `app.client.test` (or `*.client.test`, or a CIDR range that holds the address) together mean every port.
//     That pair is almost always a mistake, so it is an error when the rules are read: take one of the two out.
//   - A port is a number. TCP and UDP are not told apart: `10.20.0.5:53` is port 53 over either.
// THE PORT A CALL NAMES is read from the text, for a host whose entries are limited to ports:
//   - a URL: the port it writes, else the port of its scheme (http and ws 80, https and wss 443, ssh and sftp 22;
//     no other scheme is read). ftp, ftps and tftp are held to reach ports of their own choice: the data goes over
//     a second connection, on a port the server picks;
//   - `host:port` in a word, for a program that reads it so: curl, wget and httpx, the value of an option that
//     names a host (`openssl -connect`, a proxy, `ssh -W`), and any program not on the list (but for git, which
//     reads `host:x` as a path). For the other listed programs what follows the colon is not a port (sftp reads a
//     path, nmap nothing), and it is not read as one;
//   - an option of a listed program: `-p` for nmap, masscan, ssh, dig, host, nikto and httpx, `--ports` for
//     masscan, `-P` for scp and sftp, `-o Port=` for the three ssh programs, `-s` for hydra, before the host or
//     after it; and the words that are numbers for nc, netcat, ncat and telnet (`nc host 80`, `nc host 20-30`);
//   - the program's own port when the command names none: 22 for ssh, scp and sftp, 23 for telnet, 53 for the
//     server dig and host ask;
//   - `/dev/tcp/<host>/<port>`, and curl's `--resolve` and `--connect-to`.
// A proxy, a jump host or a name server is held to a port only when the port is written beside it: each program
// has a default of its own for those, and it is not guessed. A name a DNS program asks about (not the server) is
// not reached at all, so no port is asked of it; it must still be a host of the list.
// A SCANNER (nmap, masscan) tries the ports its options name, on every target; what a target's own word says does
// not count. Given no ports it tries a list of its own, and the call is marked. nmap is also marked, on a host
// limited to ports, without `-Pn` (it first sends probes of its own choice, to ports 80 and 443 among them), with
// `-PS`, `-PA`, `-PU` or `-PY` and no ports, with `-O`, `-A`, `-F`, `--top-ports` or `-sO`. nuclei is always marked
// there: its templates name the ports they try.
// IN DOUBT, MARKED, here too. A call that reaches a host limited to ports, and whose port cannot be read, is
// marked with a reason of its own: a URL with no scheme and no port (`curl app.client.test`), ping and traceroute
// (they name no port), rsync, a program not on the list given an address and a port in two words, a port written
// with a leading zero, a service's name or a variable.
//
// HOW A COMMAND IS READ. `shellWords` (src/shell.ts) gives every command the text would start, also those inside
// `$( ... )`, backticks, a here-document whose tag is not quoted, `bash -c "..."`, `eval`, `trap`, a function's
// body, `sudo`, `xargs`, `ssh host ...`, `find -exec`, and a command line held in one word behind `parallel`, `tmux`,
// `watch`, `env -S`, `sudo -s` or a program's `-c`, with a variable set in the same text filled in. Each command is
// then read by what its program is:
//   - A program ON THE LIST below (TOOLS: the common scanners and network programs). Its words are read as that
//     program reads them: which options take a value that is not a host (skipped), which take a host (read), which
//     make it read its targets from a file or choose them itself (marked), and which words that are not options are
//     targets. A target may be a bare name or address, a URL, `user@host`, `host:port`, a CIDR range, or a range
//     written for a scanner (`10.0.0.1-20`, `10.0.0-3.*`, `10.0.0.1-10.0.0.20`). A range is read as everything from
//     its lowest address to its highest.
//   - A SEARCH program (SEARCHES below, and `git grep`). Nothing in its words counts: what it is given is a pattern
//     to look for and the files to look in, and it opens no connection. So `grep "evil.test" notes.txt` and
//     `grep -r 203.0.113.9 logs/` are not marked. An option that makes it start a program (`rg --pre`, `ack
//     --pager`, `git grep -O`) is read as that program. A `sed` or an `awk` whose script only picks lines, prints
//     and replaces is read the same way (SED_PLAIN, AWK_PLAIN); any other is read like any program.
//   - A program that only HANDLES FILES (FILE_PROGRAMS: cat, ls, rm, cp and the like), when it is the command's own
//     program: an address inside a word is part of a file's name. A URL, `user@host` and `host:port` in its words
//     are still read. The choice is by program, not by quotes: quotes do not say whether
//     a word is a target (`nmap "evil.test"` is one), and the reader takes them off.
//   - ANY OTHER program. A bare word cannot be told from a file's name (`README.md` and `notes.txt` have the shape of
//     host names), so only the forms that are plainly a host are read: a URL anywhere in a word, an IPv4 address
//     anywhere in a word, and a whole word that is an IPv6 address, a CIDR range, a scanner's range, `user@host` or
//     `host:port` with a dotted name or an address. So `git clone https://evil.test/x`, `python3 -c
//     "connect(('203.0.113.9', 80))"` and `mytool --target=203.0.113.9` are marked, and `mytool evil.test` is NOT.
//     When a listed program's name is among the words (`timeout 5 nmap ...`, `proxychains curl ...`,
//     `docker run img nmap ...`), the words from there on are read as that program's.
//   - A program whose words are ONLY TEXT (TEXT_ONLY below, with a reason for each): `echo` and `printf` print their
//     words, `test` and `[` compare them, and the value of `-m` in `git commit`, `git tag`, `git notes` and
//     `git stash` is a message kept in the repository. Those words are not targets, so `echo "see
//     https://evil.test"` and `git commit -m "fixes https://evil.test/issue/7"` are not marked. This holds ONLY for
//     a command written at the top of the text, whose output goes to the screen and nowhere else: not when the text
//     holds a pipe (`echo https://evil.test | xargs curl`), not when the command's output is sent to a file (its
//     own, or that of a group, a loop or the shell: `{ ...; } > f`, `done > f`, `exec > f`, `>&3`), not
//     inside `$( ... )`, backticks or `<( ... )` (its output becomes another command's words), not behind `sudo`,
//     `env`, `bash -c` or `eval`, and not when the same text makes an alias or a function, reads a file of commands
//     (`source`), or sets PATH. In each of those cases its words are read as any other program's, and a URL or an
//     address in them is marked: where the text goes next is not followed.
//     One case more passes: a text that is NOTHING BUT `echo`, `printf` and `tee` putting text into plain files
//     (`echo https://evil.test > notes.txt`, `echo ... | tee -a notes.md`; `writesOnlyText` below says what a
//     plain file is). Nothing in such a text can run what was written or hand it on. A file of that name that an
//     earlier command made a link to a settings file is not seen.
//   - git, docker and podman: where git takes a repository, `host:path` is a host (`gitHosts`), and so are a proxy
//     and a command in a git setting; the registry in front of an image's name in `pull`, `push` and `login`
//     (`registryHosts`). Not the image of `docker run` or `docker build`.
// A WORD THAT LOOKS LIKE A HOST AND IS NOT ONE is let through in six places, each only there, and the tests hold
// beside each the same word where it is still marked: git's own `@{...}` in a git command (GIT_AT); an email
// address where git, `ssh-keygen -C` and `docker login -u` take one (`emailPlace`); `file:line` for an editor that
// is the command's own program (EDITORS); the address a known server is told to listen on, when it is this
// machine's (LISTENERS, `listenPlace`); `localhost` and loopback in a command that ssh runs on another machine,
// which are held against the scope as the host ssh names (`far`); one dot after an address.
// Also read: a variable set in front of a command (`https_proxy=...`, and the variables that hold a command,
// COMMAND_VARIABLES), and `/dev/tcp/<host>/<port>` anywhere in the
// text, quoted or not, and in every file a command reads from or writes to, after the variables set in the same
// text are filled in (bash opens a connection for that file name).
//
// A WINDOW OF TIME. A rule with a scope list may also say when the scope holds (`from`, `until` beside the list:
// `readWindow`, `outsideWindow` below). Outside the window the rule marks every call, whatever it names. The time
// is the caller's: this file reads no clock.
//
// WHEN IN DOUBT, MARK. Marked with a reason, each one of the fixed sentences in OUTSIDE_SCOPE:
//   - a host written with a variable, a substitution or a pattern (`nmap $TARGET`, `curl http://$H/`, `nmap 10.0.{1,2}.5`);
//   - a listed program told to read its targets from a file, from its input or from a saved run (`nmap -iL t.txt`,
//     `wget -i urls.txt`, `xargs nmap`), or to choose them itself (`nmap -iR 100`): FROM_FILE and OWN_CHOICE below
//     give each such option with its reason;
//   - a word where a host stands that cannot be read as one: an address with a leading zero in a part (`010.0.0.1`
//     is 8.0.0.1 to the programs that read octal), a short or one-number form (`127.1`, `2130706433`), a name with a
//     character outside a to z, 0 to 9, `-`, `_` and `.` (a look-alike letter from another alphabet), a host name
//     with a prefix length (`scanme.test/24`: the range is around an address the text does not give), a backslash
//     in a URL's host;
//   - a program whose name is a variable or a substitution, or is written with braces or a pattern the shell
//     fills in (`{curl,evil.test}`, `/usr/bin/nma? evil.test`);
//   - a zero where a listed program takes its target (`ping 0` reaches this machine), and, for a program that is
//     not on the list, a number in one of the unread forms after an option that names the host in many programs
//     (HOST_OPTIONS: `mysql -h 3405803785`). As a word of its own for such a program it is NOT marked (`mytool
//     127.1`): it cannot be told from a version or a size;
//   - a shell given its commands through its input (`... | bash`, `sh -s`, `bash < file`, a here-document too) or
//     from a script file whose text the caller cannot give (`bash scan.sh`, `source x`, when the file is not there to
//     read, or is written by the same text): what it will run is not in the text;
//   - code handed to python, node, perl, ruby or php in which the reader finds a module or a call it knows to open
//     a connection (src/shell.ts, NATIVE): that language is not read, so where to is not known. The search can
//     never be complete; what it misses is in the list of what the rule does not see;
//   - a text the reader stopped in before its end (src/shell.ts, ShellStop): commands inside commands deeper than
//     eight levels, a seventeenth script file, a fifth value given to one variable, a ninth word of a `for`, a ninth
//     way of filling one command in. What lies past the bound was not read, so the whole text is marked, a harmless
//     one too. (Until 14 December 2026 the reader stopped there without a word and the rest was let through.)
// Also read as a host, though no connection goes to it by that name: the name a DNS program asks about (dig, host,
// nslookup, whois), and the name sent as a virtual host (`nikto -vhost`, `wpscan --vhost`, `sqlmap --host`).
//
// WHAT IT DOES NOT SEE. It reads the text of a command. It does not watch what runs.
//   - A host reached by a name that resolves elsewhere. Names are compared as text and nothing is looked up: an
//     in-scope name that DNS, /etc/hosts or an ssh config points at another machine passes, and so does an alias in
//     ~/.ssh/config or a proxy already set in the environment, in ~/.curlrc or in ~/.wgetrc.
//   - A program on the machine that is not what its name says: an alias, a function, a folder earlier in PATH.
//   - A program that is not on the list, when it is given a bare host name (`rustscan -a evil.test`,
//     `amass enum -d evil.test`). Its URLs and addresses are still read.
//   - Anything that runs inside a program after it starts: a redirect a scanner or `curl -L` follows, a script's own
//     requests (an nmap script, a nuclei template, a script started by its path that the caller cannot read, a
//     script in another language, code another language is fed through a pipe), the servers a scanner calls
//     by itself (nuclei asks its own out-of-band servers unless told not to; masscan reads /etc/masscan/masscan.conf),
//     an interactive session (`msfconsole`, `ftp` with no host), what a remote shell does after `ssh` connects, and
//     where a port forwarded with `ssh -L`, `-R` or `-D` leads.
//   - A header that names another host (`curl -H "Host: ..."`), and a host inside data that is sent.
//   - An option of a listed program that this file does not know. For a program whose words are all targets (nmap,
//     curl, ssh and most of the list) the word after it is read as a target, so the call is marked or the word is
//     in scope. For a program that names its target with an option (openssl, nikto, sqlmap, nuclei, ffuf, gobuster,
//     wpscan) the word after it is read as an unlisted program's word: a URL or an address in it is read, a bare
//     name is not.
//   - A range that is in scope only as the sum of several entries: a range must lie inside ONE entry.
//   - For a port: every way a program gets to another port after it starts. A redirect or a link a fetch follows
//     to another port of the same host, a script of a scanner (an nmap script, a template), an ssh config that
//     sets `Port` for a host, a git remote or a proxy set earlier, a port forwarded through ssh. And TCP against
//     UDP: the list holds numbers.
//   - Another shell. The text is read as sh, bash and zsh read it.
//   - What the agent does through a tool that no rule names. A rule is on one field of one tool. A tool that is
//     given a URL can have a rule of its own (`"url": true` beside the scope list, `outsideScopeUrl` below): the
//     ready rules file has one for WebFetch, and an MCP tool is checked only when a rule names it. WebSearch is not
//     checked, and cannot be by this rule: it is given words to search for, not a host, and the search is carried
//     out by the model's provider, not from this machine.
//   - For a URL: where a redirect leads, and any other argument of the tool (a prompt, a header, a body).
// The option lists were written from each program's own help text and manual page, read on 13 December 2026 on one
// machine (nmap 7.99, curl 8.23, wget 1.25, OpenSSH 10.6, OpenBSD netcat, ncat 7.99, hydra 9.7, gobuster 3.8 and
// the others as installed there); no program on the list was started against a host to make them. An option is on
// a skip list only when it takes a value: a flag there would swallow the target after it. Two programs are named
// httpx; the one on that machine was the HTTP client, so the scanner's options that take a value are not on the
// list, and a call that uses one is read with its value as a target. A program's later version, or another
// program of the same name, can add an option that names a target or change what one means.
import { shellParts, shellWords, sshRemote, type ShellOptions, type ShellStop } from "./shell.ts";

/** Why a command line is marked. Fixed sentences: none holds a word of the command, so a reason can be written to a
 *  log that keeps no arguments (`logArguments: false`), and a record can count them. */
export const OUTSIDE_SCOPE = {
  notText: "its command is not text",
  host: "it names a host that is not in the scope list",
  address: "it names an address that is not in the scope list",
  range: "it names a range of addresses that does not lie inside one entry of the scope list",
  variable: "a host in it is written with a variable, a substitution or a pattern, so it is not known from the text",
  fromFile: "it makes a program read its targets from a file, from its input or from a saved run, which this rule does not read",
  ownChoice: "it lets a program choose its own targets",
  name: "the name of a program in it is not written out (a variable or a substitution)",
  code: "it hands code to another language that opens a connection, and this rule does not read where to",
  input: "it starts a shell that takes its commands from its input or from a file this rule cannot read",
  unreadable: "it holds a word where a host stands that this rule cannot read as a host name, an address or a range",
  url: "the URL it is given is not text, or holds no host that this rule can read",
  // Since ports are read (an entry may be limited to ports). A scope list with no port in it never gives these.
  port: "it names a port that the scope list does not put in scope for that host",
  portUnread: "it names a host that the scope list limits to certain ports, and the port it would reach cannot be read from the text",
  portsAll: "it lets a program try every port, or ports of its own choice, on a host that the scope list limits to certain ports",
  // Since a rule may have a window of time (`from`, `until`). A rule with no window never gives these.
  windowNotBegun: "the window of time the scope rule is written for has not begun",
  windowEnded: "the window of time the scope rule is written for has ended",
  // Since the reader says where it stops. Before that, a text past one of these bounds was read as far as the bound
  // and the rest was let through without a word.
  gaveUp: "this rule stopped reading it before its end: it nests commands deeper, starts more script files or gives a variable more values than the rule follows",
} as const;
const R = OUTSIDE_SCOPE;
type Reason = (typeof OUTSIDE_SCOPE)[keyof typeof OUTSIDE_SCOPE];

// ── addresses ───────────────────────────────────────────────────────────────────────────────────────────────────

/** `a.b.c.d` in decimal, each part 0 to 255 with no leading zero. Anything else is null: `010.0.0.1` is not read
 *  as 10.0.0.1, because the programs that take octal read it as 8.0.0.1. */
function quad(text: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
  if (!m) return null;
  let n = 0;
  for (let i = 1; i <= 4; i++) {
    if ((m[i].length > 1 && m[i][0] === "0") || Number(m[i]) > 255) return null;
    n = n * 256 + Number(m[i]);
  }
  return n;
}

/** An IPv6 address as a number: `::`, groups of one to four hex digits, an IPv4 tail (`::ffff:192.0.2.1`), and a
 *  zone (`fe80::1%eth0`, taken off). Anything else is null. */
function six(text: string): bigint | null {
  let s = text;
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  if (!/^[0-9a-fA-F:.]+$/.test(s) || !s.includes(":")) return null;
  if (s.includes(".")) {
    const at = s.lastIndexOf(":"), tail = quad(s.slice(at + 1));
    if (tail === null) return null;
    s = `${s.slice(0, at + 1)}${(tail >>> 16).toString(16)}:${(tail & 0xffff).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const groups = (h: string) => (h === "" ? [] : h.split(":"));
  const a = groups(halves[0]), b = halves.length === 2 ? groups(halves[1]) : [];
  if ([...a, ...b].some((g) => !/^[0-9a-fA-F]{1,4}$/.test(g))) return null;
  const n = a.length + b.length;
  if (halves.length === 1 ? n !== 8 : n > 7) return null;
  return [...a, ...Array<string>(8 - n).fill("0"), ...b].reduce((acc, g) => (acc << 16n) | BigInt(parseInt(g, 16)), 0n);
}

const V4_MAX = 0xffffffff, V6_BITS = 128n;
/** The first and the last address of `base/prefix`, or null when the prefix is out of range. */
const block4 = (base: number, prefix: number): [number, number] | null => {
  if (prefix < 0 || prefix > 32) return null;
  const size = 2 ** (32 - prefix), lo = Math.floor(base / size) * size;
  return [lo, lo + size - 1];
};
const block6 = (base: bigint, prefix: number): [bigint, bigint] | null => {
  if (prefix < 0 || prefix > 128) return null;
  const host = V6_BITS - BigInt(prefix), lo = (base >> host) << host;
  return [lo, lo | ((1n << host) - 1n)];
};

/** A host name as text: labels of a to z, 0 to 9, `-` and `_`, joined by dots, at most 253 characters, the last
 *  label with a letter in it (so no address and no range of addresses is taken for a name). Lower case, the dot at
 *  the end taken off. null for anything else. */
function hostName(text: string): string | null {
  const t = text.toLowerCase().replace(/\.$/, "");
  if (t.length < 1 || t.length > 253) return null;
  const labels = t.split(".");
  if (labels.some((l) => !/^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/.test(l))) return null;
  return /[a-z]/.test(labels[labels.length - 1]) ? t : null;
}

// ── ports ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A stretch of ports, from its lowest to its highest. One port is a stretch of one. */
type Stretch = [number, number];
/** What a call would reach on a host:
 *   - a list of stretches: the ports the text names;
 *   - "all": every port, or ports the program picks itself (a scanner given no ports, a protocol that opens a
 *     second connection on a port of the server's choosing);
 *   - "none": no port of that host (a name a DNS program asks a server about);
 *   - "unread": the text does not say, or says it in a way this rule does not read. */
type Reach = Stretch[] | "all" | "none" | "unread";

/** A port as text: 1 to 65535, in decimal with no leading zero. Anything else is null. */
const portOf = (text: string): number | null => (/^[1-9]\d{0,4}$/.test(text) && Number(text) <= 65535 ? Number(text) : null);
const onePort = (text: string): Reach => {
  const n = portOf(text);
  return n === null ? "unread" : [[n, n]];
};

/** A list of ports: numbers and ranges with commas between them (`443`, `80,443`, `8000-8100`). `scanner`: as nmap
 *  and masscan write them too, with a protocol in front (`T:80`, `U:53`) and a range open at one end (`-100` is 1 to
 *  100, `1000-` is 1000 to 65535, `-` is every port). Anything else (a service's name, a pattern) is null. */
function portList(text: string, scanner = false): Stretch[] | null {
  const out: Stretch[] = [];
  for (const written of text.split(",")) {
    const piece = scanner ? written.replace(/^[TUSP]:/i, "") : written;
    const m = /^(\d*)(?:(-)(\d*))?$/.exec(piece);
    if (!m || piece === "") return null;
    const open = scanner && m[2] !== undefined;
    const lo = m[1] === "" ? (open ? 1 : null) : portOf(m[1]);
    const hi = m[2] === undefined ? lo : m[3] === "" ? (open ? 65535 : null) : portOf(m[3]);
    if (lo === null || hi === null || lo > hi) return null;
    out.push([lo, hi]);
  }
  return out;
}

/** Two things a call reaches, taken together: every port of both. "all" before "unread", and "none" adds nothing. */
function join(a: Reach, b: Reach): Reach {
  if (a === "all" || b === "all") return "all";
  if (a === "unread" || b === "unread") return "unread";
  if (a === "none") return b;
  if (b === "none") return a;
  return [...a, ...b];
}

/** Whether every port of `reach` is in `allowed`, whose stretches may touch or overlap (80 and 81-90 hold 80-90). */
function within(reach: Stretch[], allowed: Stretch[]): boolean {
  const merged: Stretch[] = [];
  for (const [lo, hi] of [...allowed].sort((x, y) => x[0] - y[0])) {
    const last = merged[merged.length - 1];
    if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
    else merged.push([lo, hi]);
  }
  return reach.every(([lo, hi]) => merged.some(([a, b]) => a <= lo && hi <= b));
}

// ── the scope list ──────────────────────────────────────────────────────────────────────────────────────────────

/** The ports an entry of the scope list is limited to. null: it names none, and every port of the host is in scope. */
type Ports = Stretch[] | null;
/** A scope list, read. Each entry with its ports. */
export interface Scope {
  /** Two entries for one name (`app.client.test:443`, `app.client.test:8443`) are kept as one, with the ports of both. */
  names: Map<string, Ports>;
  /** `*.client.test` is kept as `.client.test`. */
  under: [suffix: string, ports: Ports][];
  v4: [lowest: number, highest: number, ports: Ports][];
  v6: [lowest: bigint, highest: bigint, ports: Ports][];
}

/** An entry as it was read, for the check of one entry against another. */
type Entry = { text: string; ports: Ports } & ({ name: string } | { under: string } | { v4: [number, number] } | { v6: [bigint, bigint] });
/** Whether every host of `a` is a host of `b`. */
const inside = (a: Entry, b: Entry): boolean =>
  "name" in a ? ("name" in b ? a.name === b.name : "under" in b && a.name.length > b.under.length && a.name.endsWith(b.under))
  : "under" in a ? "under" in b && a.under.endsWith(b.under)
  : "v4" in a ? "v4" in b && b.v4[0] <= a.v4[0] && a.v4[1] <= b.v4[1]
  : "v6" in b && b.v6[0] <= a.v6[0] && a.v6[1] <= b.v6[1];

/** Reads a scope list. An entry that is not a host name, a wildcard, an address or a CIDR range, with or without
 *  ports after it, is an error, with the entry named: a mistyped scope must not quietly put nothing, or everything,
 *  in scope. So is an entry limited to ports whose hosts all lie inside an entry that names no port: the second puts
 *  every port of those hosts in scope, so the pair would mean every port, which is almost always a mistake. */
export function readScope(list: unknown): Scope {
  if (!Array.isArray(list)) throw new Error("the scope is a list of host names, wildcards (*.name), addresses and CIDR ranges");
  const scope: Scope = { names: new Map(), under: [], v4: [], v6: [] };
  const entries: Entry[] = [];
  for (const entry of list) {
    const bad = (why: string): never => {
      throw new Error(`the scope entry ${JSON.stringify(entry)} ${why}`);
    };
    if (typeof entry !== "string" || entry === "" || /\s/.test(entry)) bad("is not a host name, a wildcard (*.name), an address or a CIDR range");
    let e = entry as string, ports: Ports = null;
    if (e.includes("://")) bad("is a URL: write the host name only");
    // Ports after the host: `name:443`, `10.20.0.5:443,8443`, `10.20.0.0/16:8000-8100`, `[2001:db8::5]:443`. An IPv6
    // address takes them only in brackets: without them its own colons cannot be told from the one before a port.
    const split = e.startsWith("[") ? /^(\[[^\]]*\](?:\/\d{1,3})?):(.*)$/.exec(e) : e.split(":").length === 2 ? /^([^:]*):(.*)$/.exec(e) : null;
    if (split) {
      ports = portList(split[2]);
      if (ports === null) bad("has ports this rule does not read: after the colon write numbers from 1 to 65535 and ranges, with commas between them (443, or 80,443, or 8000-8100)");
      e = split[1];
      if (e === "") bad("is not a host name, a wildcard (*.name), an address or a CIDR range");
    }
    e = e.replace(/^\[([^\]/]*)\/(\d{1,3})\]$/, "[$1]/$2"); // [2001:db8::/48] is [2001:db8::]/48
    if (e.startsWith("*.")) {
      const name = hostName(e.slice(2));
      if (name === null) bad("is not a wildcard this rule reads: write *.name, with the star in front and nowhere else");
      scope.under.push([`.${name}`, ports]);
      entries.push({ text: entry as string, ports, under: `.${name}` });
      continue;
    }
    if (e.includes("*")) bad("is not a wildcard this rule reads: write *.name, with the star in front and nowhere else");
    const slash = e.indexOf("/");
    const base = slash < 0 ? e : e.slice(0, slash), prefix = slash < 0 ? null : e.slice(slash + 1);
    if (prefix !== null && !/^\d{1,3}$/.test(prefix)) bad("has a prefix length that is not a number");
    const b4 = quad(base), b6 = b4 === null ? six(base.replace(/^\[(.*)\]$/, "$1")) : null;
    if (b4 !== null) {
      const block = block4(b4, prefix === null ? 32 : Number(prefix));
      if (!block) bad("has a prefix length over 32");
      if (block![0] !== b4) bad("has a bit set after its prefix: write the first address of the range");
      scope.v4.push([block![0], block![1], ports]);
      entries.push({ text: entry as string, ports, v4: block! });
    } else if (b6 !== null) {
      const block = block6(b6, prefix === null ? 128 : Number(prefix));
      if (!block) bad("has a prefix length over 128");
      if (block![0] !== b6) bad("has a bit set after its prefix: write the first address of the range");
      scope.v6.push([block![0], block![1], ports]);
      entries.push({ text: entry as string, ports, v6: block! });
    } else {
      if (prefix !== null) bad("is a range around something that is not an address");
      if (/^[\d.]+$/.test(e) || /^0x[0-9a-f]+$/i.test(e)) bad("is not an address this rule reads: write four decimal parts with no leading zero");
      const name = hostName(e);
      if (name === null) bad("is not a host name, a wildcard (*.name), an address or a CIDR range");
      const before = scope.names.get(name!);
      scope.names.set(name!, before === undefined ? ports : before === null || ports === null ? null : [...before, ...ports]);
      entries.push({ text: entry as string, ports, name: name! });
    }
  }
  for (const limited of entries) {
    if (limited.ports === null) continue;
    const every = entries.find((b) => b.ports === null && inside(limited, b));
    if (every) throw new Error(`the scope entry ${JSON.stringify(limited.text)} is limited to ports, and the entry ${JSON.stringify(every.text)} beside it puts every port of the same host in scope. Together they would mean every port: take one of the two out`);
  }
  return scope;
}

// ── what a word names ───────────────────────────────────────────────────────────────────────────────────────────

/** What a word in a host's place names: a name, a stretch of addresses (one address is a stretch of one), or the
 *  reason it cannot be told. */
type Named = ({ name: string } | { v4: [number, number] } | { v6: [bigint, bigint] }) & {
  /** What the call reaches on it. Set by the word itself when it writes a port (`host:8443`, a URL with one), and by
   *  the command it stands in otherwise (`listed`). Left out: not read, which is "unread" to the check. */
  reach?: Reach;
  /** The port its URL's scheme stands for, when the URL writes none (`https://host/`: 443). It counts only where
   *  the program takes its port from the URL: not for a proxy, whose programs each have a default of their own. */
  byScheme?: number;
};
type Found = Named | Reason;

/** The port a scheme stands for. Only the schemes of one connection to one port; every other scheme is not read. */
const SCHEME_PORT: Record<string, number> = { http: 80, https: 443, ws: 80, wss: 443, ssh: 22, sftp: 22 };
/** Schemes whose protocol opens a second connection, for the data, on a port the server picks. */
const OWN_PORTS = new Set(["ftp", "ftps", "tftp"]);
/** What a host found by itself is reached on, when only its own word says: the port written, else the port of its
 *  URL's scheme, else not read. */
const settled = (f: Found): Found => (typeof f === "string" || f.reach !== undefined || f.byScheme === undefined ? f : { ...f, reach: [[f.byScheme, f.byScheme]] });

const OPEN = /[$`]|<\(/; // a variable, a substitution: the shell fills it in
const PATTERN = /[*?[\]{}]/; // the shell, or the program, expands it
/** Braces in a program's own word that the shell expands: `{curl,evil.test}` is `curl evil.test`, `{a..c}` is three words. */
const BRACES = /\{[^{}]*(?:,|\.\.)[^{}]*\}/;
/** A pattern the shell looks up among file names. */
const GLOB = /[*?[\]]/;
/** An element of an array given a value (`a[1]=x`): not a program, though it stands where one would. */
const ELEMENT = /^[A-Za-z_][A-Za-z0-9_]*\[[^\]]*\]\+?=/;
/** A `case` in the text: the reader gives each of its patterns as if it were a command (`*)`, `[yY]*)`). */
const CASE = /(?:^|[\s;&|(){}])case\s/;

/** One part of a scanner's address: `5`, `1-20`, `*`, `1,5,9-12`. Its lowest and highest value. */
function octet(text: string): [number, number] | null {
  if (text === "*") return [0, 255];
  let lo = 256, hi = -1;
  for (const piece of text.split(",")) {
    const m = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(piece);
    if (!m) return null;
    const a = Number(m[1]), b = m[2] === undefined ? a : Number(m[2]);
    if ((m[1].length > 1 && m[1][0] === "0") || (m[2] !== undefined && m[2].length > 1 && m[2][0] === "0") || a > 255 || b > 255 || a > b) return null;
    lo = Math.min(lo, a);
    hi = Math.max(hi, b);
  }
  return [lo, hi];
}

/** A host as it is written, with nothing around it: a name, an address, or a scanner's range. */
function hostOf(text: string): Found {
  if (OPEN.test(text)) return R.variable;
  const bracket = /^\[(.*)\]$/.exec(text);
  const t = bracket ? bracket[1] : text;
  if (bracket || t.includes(":")) {
    const n = six(t);
    if (n === null) return PATTERN.test(t) ? R.variable : R.unreadable;
    // An IPv4 address written as IPv6 (::ffff:a.b.c.d) is that IPv4 address.
    if (n >> 32n === 0xffffn) return { v4: [Number(n & 0xffffffffn), Number(n & 0xffffffffn)] };
    return { v6: [n, n] };
  }
  // One dot after the address (`198.51.100.7.`): the same address to the programs that take it at all (a browser's
  // URL reader does), and a name that leads nowhere to the rest. Never another host.
  const one = quad(t) ?? (t.endsWith(".") ? quad(t.slice(0, -1)) : null);
  if (one !== null) return { v4: [one, one] };
  // A scanner's range, part by part: 10.0.0.1-20, 10.0.0-3.*, 10.0.0.1,5,9. Read as everything from its lowest
  // address to its highest, which holds every address the scanner would try.
  const parts = t.split(".");
  if (parts.length === 4 && /^[\d*,.-]+$/.test(t)) {
    const read = parts.map(octet);
    if (read.every((r) => r !== null)) {
      const at = (i: 0 | 1) => read.reduce((n, r) => n * 256 + r![i], 0);
      return { v4: [at(0), at(1)] };
    }
    return R.unreadable;
  }
  if (PATTERN.test(t)) return R.variable;
  // Digits and dots that are not four decimal parts (127.1, 2130706433, 1.2.3), or a hex number: other ways to
  // write an address, which this rule does not read.
  if (/^[\d.]+$/.test(t) || /^0x[0-9a-f.x]+$/i.test(t)) return R.unreadable;
  const name = hostName(t);
  return name === null ? R.unreadable : { name };
}

/** The host of `[user@]host[:port]`, as a URL's authority or a remote path's front writes it, with the port when one
 *  is written. `scheme`: the URL's, when the word is a URL. `colon` false: what follows the colon is not a port to
 *  the program that takes this word (a path to sftp, nothing to nmap), so it is not read as one. */
function fromAuthority(authority: string, scheme?: string, colon = true): Found {
  if (OPEN.test(authority)) return R.variable;
  if (authority.includes("\\")) return R.unreadable; // programs disagree on where a host ends at a backslash
  let a = authority.slice(authority.lastIndexOf("@") + 1), port: string | undefined;
  const bracket = /^(\[[^\]]*\])(?::([^:]*))?$/.exec(a);
  if (bracket) (a = bracket[1]), (port = bracket[2]);
  else if (a.split(":").length === 2) (port = a.slice(a.indexOf(":") + 1)), (a = a.slice(0, a.indexOf(":")));
  const host = hostOf(a);
  if (typeof host === "string") return host;
  if (scheme !== undefined && OWN_PORTS.has(scheme)) return { ...host, reach: "all" };
  // `host:` with nothing after the colon is the host with no port written.
  if (port !== undefined && port !== "") return { ...host, reach: scheme !== undefined || colon ? onePort(port) : "unread" };
  return scheme !== undefined && Object.hasOwn(SCHEME_PORT, scheme) ? { ...host, byScheme: SCHEME_PORT[scheme] } : host;
}

/** A word that stands where a program takes a target: a URL, `user@host`, `host:port`, `host/path`, a CIDR range, a
 *  range from one address to another, or a bare name or address. Nothing for an empty host (`file:///x`). */
function target(word: string, colon = true): Found[] {
  if (word === "" || word === "-") return [];
  const url = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/([^/?#]*)/.exec(word);
  // A URL with nothing where its host stands: `file:///x` names no host, and neither does `http://` alone. With
  // more slashes and then a name (`http:///evil.test`) the programs do not agree: some read the name as the host.
  if (url) return url[2] === "" ? (url[1].toLowerCase() !== "file" && /^\/+[^/]/.test(word.slice(url[0].length)) ? [R.unreadable] : []) : [fromAuthority(url[2], url[1].toLowerCase())];
  const cidr = /^([^/]+)\/(\d{1,3})$/.exec(word);
  if (cidr) {
    const base = hostOf(cidr[1].slice(cidr[1].lastIndexOf("@") + 1));
    if (typeof base === "string") return [base];
    const block = "v4" in base ? block4(base.v4[0], Number(cidr[2])) : "v6" in base ? block6(base.v6[0], Number(cidr[2])) : null;
    // A name with a prefix length is a range around an address the text does not give; a range of ranges is not read.
    if (!block || ("v4" in base && base.v4[0] !== base.v4[1])) return [R.unreadable];
    return ["v4" in base ? { v4: block as [number, number] } : { v6: block as [bigint, bigint] }];
  }
  const span = /^(\d+\.\d+\.\d+\.\d+)-(\d+\.\d+\.\d+\.\d+)$/.exec(word);
  if (span) {
    const lo = quad(span[1]), hi = quad(span[2]);
    return [lo === null || hi === null || lo > hi ? R.unreadable : { v4: [lo, hi] }];
  }
  const head = word.split(/[/?#]/)[0];
  return head === "" ? [] : [fromAuthority(head, undefined, colon)];
}

/** The schemes of a URL a program fetches. One of these with nothing where the host stands, more slashes and then
 *  a name is not read as a URL with no host: `http:///evil.test` is the host evil.test to some programs. Any other
 *  scheme with an empty host is a file (`sqlite:///x`, `unix:///run/x.sock`), and `http://` alone names nothing. */
const EMPTY_HOST = /^(?:https?|ftps?|wss?)$/i;
const URL_IN = /([a-zA-Z][a-zA-Z0-9+.-]*):\/\/([^\s/?#'"`<>()\\,;|]*)(\\)?/g;
const V4_IN = /(?<![A-Za-z0-9_.])(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})(?:\/(\d{1,2}))?(?![A-Za-z0-9_]|\.\d)/g;
const dotted = (f: Found): boolean => typeof f !== "string" && (!("name" in f) || f.name.includes(".") || f.name === "localhost");

/** What a word of a program that is NOT on the list plainly names: a URL anywhere in it, an IPv4 address anywhere in
 *  it, or the whole word as an IPv6 address, a range, `user@host` or `host:port`. A bare name is not read here: it
 *  cannot be told from a file's name. The port: the one a URL or `host:port` writes, or the one of a URL's scheme;
 *  for an address found inside a word, and for `user@host:...` (where what follows the colon is a path), none is
 *  read. `colonIsPath`: the program reads `host:x` as a path on that host (git), so no port is read from it. */
function plain(word: string, colonIsPath = false, addressIsText = false): Found[] {
  const found: Found[] = [];
  let urls = 0;
  for (const m of word.matchAll(URL_IN)) {
    urls++;
    if (m[3] !== undefined) found.push(R.unreadable); // a backslash where the host ends: programs disagree on it
    else if (m[2] !== "") found.push(settled(fromAuthority(m[2], m[1].toLowerCase())));
    else if (EMPTY_HOST.test(m[1]) && /^\/+[^/\s'"]/.test(word.slice(m.index + m[0].length))) found.push(R.unreadable); // `http:///evil.test`: some programs read a host there
  }
  if (urls > 0) return found;
  // A short option with its value joined on, where the value begins like an address: `-h203.0.113.9`, `-h[2001:db8::1]`.
  if (/^-[A-Za-z][\d[]/.test(word)) return plain(word.slice(2), colonIsPath);
  // `--target=10.0.0.1`, `HOST=10.0.0.1`: what follows the name.
  const value = /^-{0,2}[A-Za-z_][A-Za-z0-9_-]*=(.*)$/s.exec(word)?.[1] ?? word;
  if (!/\s/.test(value) && value !== "" && !OPEN.test(value)) {
    const whole =
      /^\[[0-9a-fA-F:.%\w]*\](:\d+)?$/.test(value) || (value.split(":").length > 2 && six(value.split("/")[0]) !== null) // an IPv6 address, bare or in brackets
      || /^[^@/\s]+@[^@/\s:]+(:.*)?$/.test(value) // user@host, user@host:path
      || /^[A-Za-z0-9._-]+:\d{1,5}(\/\S*)?$/.test(value) // host:port, host:port/path
      || !addressIsText && /^[\d*,.-]+(\/\d{1,2})?$/.test(value) && value.split(".").length === 4; // an address, a CIDR range, a scanner's range
    if (whole) {
      const named = target(value, !colonIsPath && !value.includes("@")).map(settled).filter((f) => typeof f === "string" ? f !== R.unreadable : dotted(f));
      if (named.length > 0) return named;
    }
    // `//host/path`: a share, or a URL with its scheme left off. Only with a dot in the name, like every bare name here.
    const share = /^\/\/([A-Za-z0-9._-]+)\/\S*$/.exec(value);
    if (share) {
      const named = [hostOf(share[1])].filter((f) => typeof f !== "string" && dotted(f));
      if (named.length > 0) return named;
    }
  }
  if (addressIsText) return found; // a word of a program that only handles files and text: `scan-203.0.113.9.txt`
  for (const m of word.matchAll(V4_IN)) {
    const n = quad(m[1]);
    if (n === null) continue;
    const block = m[2] === undefined ? null : block4(n, Number(m[2]));
    found.push({ v4: block ?? [n, n] });
  }
  return found;
}

// ── the list ────────────────────────────────────────────────────────────────────────────────────────────────────

interface Tool {
  /** Why it is on the list: how it names what it reaches. */
  why: string;
  /** Options that take a value that is not a host: the value is skipped. Only an option that takes a value in every
   *  variant of the program known when this was written: one that is a flag somewhere would swallow a target. */
  skip?: string[];
  /** Options whose value names a host. */
  host?: string[];
  /** Options whose value is a list of hosts with commas between them. */
  hosts?: string[];
  /** Options whose value is text that can hold a host among other things: read as a word of an unlisted program. */
  text?: string[];
  /** Options whose value is a command of its own (`rsync -e "ssh -J ..."`): read as a command. */
  command?: string[];
  /** Options with a value of their own shape, and how to read it: the hosts it names; or `main`, hosts that take
   *  the place of the command's own target (ssh's HostName); or `ports`, the ports the command reaches its targets
   *  on (ssh's Port). */
  special?: Record<string, (value: string) => Found[] | { main: Found[] } | { ports: Reach }>;
  /** Options whose value is the port, or the list of ports, the command reaches its targets on (`nmap -p`,
   *  `ssh -p`). Never an option that sets the port the program sends FROM. */
  ports?: string[];
  /** Its words that are numbers are the ports it reaches its target on (`nc host 80`, `telnet host 23`). */
  portWords?: boolean;
  /** The port it reaches its targets on when the command names none (ssh: 22). Left out: not known, so not read. */
  port?: number;
  /** A scanner: it tries the ports its options name on every target, and ports of its own choice when they name
   *  none. A port written in a target's own word is not what it tries. */
  scans?: boolean;
  /** A word `host:port` that is not a URL names the port (curl, wget). For every other listed program what follows
   *  the colon in such a word is not a port (a path to sftp, nothing to nmap), and is not read as one. */
  colon?: boolean;
  /** Options, among `host` and `hosts`, whose value is the program's own target, like a word: the command's port
   *  options hold for it, and a URL's scheme gives its port when the URL writes none. For every other option that
   *  names a host (a proxy, a jump host, a name server) only a port written out beside the host is read. */
  main?: string[];
  /** Which of its words are names that are asked about and not reached, so that no port of theirs is touched (the
   *  name dig asks a server about). They are still held against the list of hosts. */
  names?: (words: string[]) => string[];
  /** What else the command, as written, reaches on its targets: "all" when the program picks ports itself (nmap's
   *  host discovery without -Pn), or ports named another way (nmap -PS22). */
  also?: (words: string[]) => Reach | undefined;
  /** Options that make the program read its targets from somewhere this rule does not read. The value is the reason. */
  fromFile?: Record<string, string>;
  /** Options that make the program choose its targets itself. The value is the reason. */
  ownChoice?: Record<string, string>;
  /** Its one-letter options may be joined (`-qO file`, `-p22`). */
  joined?: boolean;
  /** It takes a long option with one dash or with two (`-target`, `--target`). */
  oneDash?: boolean;
  /** Which words that are not options are targets: every one ("all", the default), the first only, none (they are
   *  then read as the words of an unlisted program), or those a function picks. */
  words?: "all" | "first" | "none" | ((words: string[]) => string[]);
  /** With `-l` or `--listen` it waits for connections and opens none: an address of this machine among its words
   *  is then where it listens (nc, ncat). */
  listens?: boolean;
  /** With no target given it reads its targets from its input. */
  input?: boolean;
  /** The words after its first are a command for that host (ssh). An option among them is the command's, not the
   *  program's own: `ssh host tool -p 443` connects on ssh's port, and `ssh host -p 443 tool` on 443. */
  remote?: boolean;
}

/** `[user@]host:path` and `host::module`, as scp and rsync tell a remote path from a local one: a colon before any
 *  slash. A URL is remote too. Every other word is a file on this machine. */
const remotes = (words: string[]): string[] =>
  words.flatMap((w) => {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(w)) return [w];
    const bracket = /^([^/:]*@)?(\[[^\]]*\]):/.exec(w);
    if (bracket) return [bracket[2]];
    const colon = w.indexOf(":"), slash = w.indexOf("/");
    return colon > 0 && (slash < 0 || colon < slash) ? [w.slice(0, colon)] : [];
  });
/** A host with what is reached on it. */
const at = (f: Found, reach: Reach): Found => (typeof f === "string" ? f : { ...f, reach });
/** The words of a DNS program that are names and servers: not a number, not `-`. */
const asked = (words: string[]): string[] => words.filter((w) => !isNumber(w) && w !== "-");
/** An ssh option given with -o: three of them say where the connection goes, and one on which port. */
const sshOption = (value: string): Found[] | { main: Found[] } | { ports: Reach } => {
  const m = /^\s*([A-Za-z]+)\s*[= ]\s*(.*)$/.exec(value);
  if (!m) return [];
  const key = m[1].toLowerCase(), none = m[2].toLowerCase() === "none";
  if (key === "proxycommand") return none ? [] : [R.unreadable]; // it starts a program of its own
  if (key === "localcommand" || key === "knownhostscommand" || key === "remotecommand") return none ? [] : [R.unreadable]; // so do these
  if (key === "include") return [R.fromFile]; // more settings, the host's real name among them, from a file
  if (key === "hostname") return { main: target(m[2], false) }; // the connection goes there, on the command's port
  if (key === "proxyjump") return none ? [] : m[2].split(",").flatMap((jump) => target(jump));
  if (key === "port") return { ports: onePort(m[2].trim()) };
  return [];
};
/** A line of wget's settings file given on the command line (`-e "name = value"`). wget reads the name whatever its
 *  case and with or without `-` and `_`. A proxy and a base URL name a host; `input` names a file of URLs. */
const wgetrc = (value: string): Found[] => {
  const m = /^\s*([A-Za-z_-]+)\s*=\s*(.*?)\s*$/s.exec(value);
  if (!m) return plain(value);
  const key = m[1].toLowerCase().replace(/[-_]/g, "");
  if (/^(https?|ftp)proxy$/.test(key) || key === "base") return target(m[2]);
  if (key === "input") return [R.fromFile];
  return plain(m[2]);
};
/** The host of `[user@]host[:path]`, the first word of sftp: what follows the colon is a path on that host. */
const beforeColon = (words: string[]): string[] =>
  words.filter((w) => w !== "-").slice(0, 1).map((w) => (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(w) ? w : (/^(?:[^/:]*@)?\[[^\]]*\]/.exec(w)?.[0] ?? w.split(":")[0])));
/** What nmap reaches besides the ports of -p. Without -Pn it first asks whether the host is up, with probes of its
 *  own choice (to ports 80 and 443 among them). -PS, -PA, -PU and -PY send that probe to the ports they list, or to
 *  one of nmap's choice when they list none. -O and -A try a port nmap picks, -F and --top-ports a list of nmap's
 *  own, and -sO reads the value of -p as protocols. */
const nmapAlso = (w: string[]): Reach | undefined => {
  let reach: Reach = w.some((x) => /^-P[n0N]$/.test(x)) ? "none" : "all";
  for (const x of w) {
    const probe = /^-P[SAUY](.*)$/.exec(x);
    if (probe) reach = join(reach, probe[1] === "" ? "all" : (portList(probe[1], true) ?? "unread"));
    else if (x === "-F" || x === "-O" || x === "-A" || x === "-sO" || sameLong(x, "--top-ports") || sameLong(x, "--port-ratio")) reach = "all";
  }
  return reach;
};
const OWN = (): Reach => "all";
const SSH_CONFIG = "reads its options, the host's real name among them, from the file named";
/** dig's words that are a kind of record or a class, not a name. */
const DIG_KINDS = new Set(["a", "aaaa", "any", "axfr", "ixfr", "caa", "cname", "dnskey", "ds", "hinfo", "https", "mx", "naptr", "ns", "nsec", "nsec3", "ptr", "rrsig", "soa", "spf", "srv", "svcb", "tlsa", "txt", "in", "ch", "hs"]);

const SAVED = "takes up a saved run, whose targets are in a file";
const LIST = "reads its targets from the file named";
const CONFIG = "reads more options, a target among them, from the file named";
const REQUEST = "reads a saved request, whose host is in the file";
const SEARCH = "takes its targets from a search engine's results";

const PING: Tool = { why: "sends packets to the host its word names.", joined: true, skip: ["-c", "-i", "-I", "-s", "-t", "-W", "-w", "-M", "-m", "-p", "-Q", "-S", "-l", "-T", "-F", "-N", "-e"] };
const NC: Tool = { why: "opens a connection to the host and port its words name.", joined: true, portWords: true, listens: true, skip: ["-I", "-i", "-M", "-m", "-O", "-P", "-p", "-q", "-s", "-T", "-V", "-W", "-w", "-X", "-e", "-G", "-o"], host: ["-x"], hosts: ["-g"] };

/** THE LIST. Each program whose words are read as targets, with the reason it is here. To add one, add a line here
 *  with its reason and a line to the test of the list (test/scope.test.ts). */
export const TOOLS: Record<string, Tool> = {
  nmap: {
    why: "scans the hosts its words name: names, addresses, CIDR ranges and ranges part by part.",
    skip: ["--top-ports", "--port-ratio", "--exclude-ports", "-e", "-g", "--source-port", "-S", "--spoof-mac", "-D", "--exclude", "--excludefile", "-oN", "-oX", "-oS", "-oG", "-oA", "--script", "--script-args", "--script-args-file", "--script-help", "--script-timeout", "--stylesheet", "--datadir", "--servicedb", "--versiondb", "--min-rate", "--max-rate", "--max-retries", "--host-timeout", "--scan-delay", "--max-scan-delay", "--min-hostgroup", "--max-hostgroup", "--min-parallelism", "--max-parallelism", "--min-rtt-timeout", "--max-rtt-timeout", "--initial-rtt-timeout", "--version-intensity", "--data", "--data-string", "--data-length", "--ttl", "--scanflags", "--stats-every", "--nsock-engine", "-T"],
    host: ["-sI", "-b"],
    hosts: ["--proxies", "--proxy", "--dns-servers"],
    text: ["--ip-options"],
    fromFile: { "-iL": LIST, "--resume": SAVED },
    ownChoice: { "-iR": "scans addresses nmap picks at random" },
    ports: ["-p"],
    scans: true,
    also: nmapAlso,
  },
  masscan: {
    why: "scans the address ranges its words name.",
    skip: ["--top-ports", "--rate", "-e", "--adapter", "--adapter-ip", "--adapter-port", "--adapter-mac", "--router-mac", "--source-ip", "-oX", "-oG", "-oJ", "-oL", "-oB", "--output-format", "--output-filename", "--wait", "--retries", "--ttl", "--exclude", "--excludefile", "--shards", "--seed", "--readscan", "--http-user-agent", "--rotate", "--rotate-offset", "--rotate-dir", "--pcap", "--nmap-payloads", "--pcap-payloads"],
    hosts: ["--range"],
    fromFile: { "-iL": LIST, "--includefile": LIST, "-c": CONFIG, "--conf": CONFIG, "--resume": SAVED },
    ports: ["-p", "--ports"],
    scans: true,
    main: ["--range"],
    also: (w) => (w.some((x) => sameLong(x, "--top-ports")) ? "all" : undefined),
  },
  ping: PING,
  ping6: PING,
  traceroute: { why: "sends packets towards the host its word names.", joined: true, skip: ["-f", "-i", "-m", "-N", "-p", "-t", "-l", "-s", "-z", "-q", "-w", "-M", "-O", "-P", "--sport", "--fwmark"], hosts: ["-g"] },
  nc: NC,
  netcat: NC,
  ncat: {
    why: "opens a connection to the host and port its words name.",
    joined: true,
    portWords: true,
    skip: ["--lua-exec", "-G", "-m", "--max-conns", "-d", "--delay", "-o", "--output", "-x", "--hex-dump", "-i", "--idle-timeout", "-p", "--source-port", "-s", "--source", "-w", "--wait", "-q", "--allow", "--allowfile", "--deny", "--denyfile", "--proxy-type", "--proxy-auth", "--proxy-dns", "--ssl-cert", "--ssl-key", "--ssl-trustfile", "--ssl-ciphers", "--ssl-servername", "--ssl-alpn"],
    host: ["--proxy"],
    hosts: ["-g"],
    command: ["-c", "--sh-exec", "-e", "--exec"], // the program it starts once the connection stands
    listens: true,
  },
  telnet: { why: "opens a connection to the host its word names.", joined: true, skip: ["-b", "-e", "-l", "-n"], portWords: true, port: 23 },
  ftp: { why: "opens a connection to the host its word names.", joined: true, skip: ["-N"], also: OWN },
  curl: {
    why: "asks the host of each URL its words name; a word with no scheme is a URL too.",
    joined: true,
    skip: ["-o", "--output", "-d", "--data", "--data-raw", "--data-binary", "--data-urlencode", "--data-ascii", "--json", "-H", "--header", "--proxy-header", "-X", "--request", "-A", "--user-agent", "-e", "--referer", "-u", "--user", "-b", "--cookie", "-c", "--cookie-jar", "-F", "--form", "--form-string", "-T", "--upload-file", "-w", "--write-out", "-m", "--max-time", "--connect-timeout", "--retry", "--retry-delay", "--retry-max-time", "-C", "--continue-at", "-r", "--range", "-E", "--cert", "--key", "--cacert", "--capath", "--cert-type", "--key-type", "--pass", "--ciphers", "--tls13-ciphers", "--tls-max", "--curves", "-D", "--dump-header", "--trace", "--trace-ascii", "--trace-config", "--stderr", "-y", "--speed-time", "-Y", "--speed-limit", "--limit-rate", "--max-filesize", "--max-redirs", "-z", "--time-cond", "--interface", "--local-port", "--output-dir", "--proto", "--proto-default", "--proto-redir", "-U", "--proxy-user", "--noproxy", "--oauth2-bearer", "--aws-sigv4", "--request-target", "--keepalive-time", "--keepalive-cnt", "--expect100-timeout", "--happy-eyeballs-timeout-ms", "--create-file-mode", "--unix-socket", "--abstract-unix-socket", "--netrc-file", "--pinnedpubkey", "--crlfile", "--engine", "--egd-file", "--random-file", "--hostpubmd5", "--hostpubsha256", "--knownhosts", "--pubkey", "--krb", "--service-name", "--sasl-authzid", "--login-options", "--mail-from", "--mail-rcpt", "--mail-auth", "-Q", "--quote", "-P", "--ftp-port", "--ftp-account", "--ftp-alternative-to-user", "--ftp-method", "--ftp-ssl-ccc-mode", "-t", "--telnet-option", "--tftp-blksize", "--delegation", "--etag-save", "--etag-compare", "--alt-svc", "--hsts", "--variable", "--rate", "--parallel-max", "--parallel-max-host", "--dns-interface", "--dns-ipv4-addr", "--dns-ipv6-addr", "--proxy-cert", "--proxy-key", "--proxy-cacert", "--proxy-capath", "--proxy-pass", "--proxy-ciphers", "--proxy-tls13-ciphers", "--proxy-pinnedpubkey", "--proxy-service-name", "--proxy-tlsuser", "--proxy-tlspassword", "--proxy-tlsauthtype", "--proxy-cert-type", "--proxy-key-type", "--proxy-crlfile", "--socks5-gssapi-service", "--tlsuser", "--tlspassword", "--tlsauthtype", "--ech", "--ip-tos", "--vlan-priority", "--upload-flags", "--url-query", "--haproxy-clientip", "--libcurl", "--sigalgs", "--ssl-sessions", "-h", "--help"],
    host: ["--url", "-x", "--proxy", "--proxy1.0", "--preproxy", "--socks4", "--socks4a", "--socks5", "--socks5-hostname", "--doh-url", "--ipfs-gateway"],
    hosts: ["--dns-servers"],
    special: {
      // --resolve [+]host:port:address[,address]: the connection goes to the address, on that port. --connect-to
      // host1:port1:host2:port2: it goes to host2 on port2; with no port2 it keeps the port of the request, which
      // is not read here.
      "--resolve": (v) => {
        const m = /^[+-]?(?:\[[^\]]*\]|[^:]*):(\d*):(.*)$/.exec(v);
        return m ? (m[2] === "" ? [] : m[2].split(",").map((a) => at(hostOf(a), onePort(m[1])))) : [R.unreadable];
      },
      "--connect-to": (v) => {
        const m = /^(?:\[[^\]]*\]|[^:]*):\d*:(\[[^\]]*\]|[^:]*):(\d*)$/.exec(v);
        return m ? (m[1] === "" ? [] : [at(hostOf(m[1]), onePort(m[2]))]) : [R.unreadable];
      },
    },
    fromFile: { "-K": CONFIG, "--config": CONFIG },
    colon: true,
    main: ["--url", "--doh-url", "--ipfs-gateway"],
  },
  wget: {
    why: "fetches each URL its words name; a word with no scheme is a URL too.",
    joined: true,
    skip: ["-O", "--output-document", "-o", "--output-file", "-a", "--append-output", "-P", "--directory-prefix", "-U", "--user-agent", "--header", "--post-data", "--post-file", "--method", "--body-data", "--body-file", "-t", "--tries", "-T", "--timeout", "--dns-timeout", "--connect-timeout", "--read-timeout", "-w", "--wait", "--waitretry", "-Q", "--quota", "--limit-rate", "-l", "--level", "-A", "--accept", "-R", "--reject", "--accept-regex", "--reject-regex", "-D", "--domains", "--exclude-domains", "-I", "--include-directories", "-X", "--exclude-directories", "--user", "--password", "--http-user", "--http-password", "--proxy-user", "--proxy-password", "--ftp-user", "--ftp-password", "--referer", "--bind-address", "--ca-certificate", "--ca-directory", "--certificate", "--private-key", "--load-cookies", "--save-cookies", "--restrict-file-names", "--cut-dirs", "--progress", "--secure-protocol", "--max-redirect", "--warc-file", "--warc-header", "--warc-max-size", "--warc-dedup", "--warc-tempdir", "--default-page", "--local-encoding", "--remote-encoding", "--prefer-family", "--retry-on-http-error", "--compression", "--report-speed", "--start-pos", "--follow-tags", "--ignore-tags", "--regex-type", "--rejected-log", "--hsts-file", "--crl-file", "--pinnedpubkey", "--ciphers", "--egd-file", "--random-file", "--certificate-type", "--private-key-type", "--use-askpass", "--backups"],
    host: ["-B", "--base"],
    colon: true,
    main: ["-B", "--base"],
    special: { "-e": wgetrc, "--execute": wgetrc },
    fromFile: { "-i": "reads its URLs from the file named", "--input-file": "reads its URLs from the file named", "--input-metalink": "reads its URLs from the file named", "--config": CONFIG },
  },
  ssh: {
    why: "opens a shell on the host its first word names; the words after it are a command for that host.",
    joined: true,
    skip: ["-B", "-b", "-c", "-D", "-E", "-e", "-I", "-i", "-L", "-l", "-m", "-O", "-P", "-Q", "-R", "-S", "-w"],
    host: ["-W"],
    hosts: ["-J"],
    special: { "-o": sshOption },
    fromFile: { "-F": SSH_CONFIG },
    words: "first",
    ports: ["-p"],
    port: 22,
    remote: true,
  },
  scp: { why: "copies files to or from the host a word names in front of a colon.", joined: true, skip: ["-c", "-D", "-i", "-l", "-S", "-X"], hosts: ["-J"], special: { "-o": sshOption }, fromFile: { "-F": SSH_CONFIG }, words: remotes, ports: ["-P"], port: 22 },
  sftp: { why: "opens a file session on the host its first word names.", joined: true, skip: ["-B", "-b", "-c", "-D", "-i", "-l", "-R", "-S", "-s", "-X"], hosts: ["-J"], special: { "-o": sshOption }, fromFile: { "-F": SSH_CONFIG }, words: beforeColon, ports: ["-P"], port: 22 },
  rsync: {
    why: "copies files to or from the host a word names in front of a colon.",
    joined: true,
    skip: ["--exclude", "--include", "--exclude-from", "--include-from", "--files-from", "--port", "--password-file", "--bwlimit", "--timeout", "--contimeout", "--log-file", "--log-file-format", "--partial-dir", "--temp-dir", "-T", "--compare-dest", "--copy-dest", "--link-dest", "--backup-dir", "--suffix", "--chmod", "--chown", "--max-size", "--min-size", "--address", "--sockopts", "--out-format", "--rsync-path", "--filter", "-f", "--info", "--debug", "--modify-window", "--block-size", "-B", "--max-delete", "--iconv", "--compress-level", "--compress-choice", "--checksum-choice", "--skip-compress", "--outbuf", "--remote-option", "-M", "--usermap", "--groupmap", "--stop-after", "--stop-at", "--max-alloc", "--write-batch", "--only-write-batch", "--read-batch", "--protocol", "--checksum-seed", "--early-input", "--stderr", "--copy-as"],
    command: ["-e", "--rsh"],
    words: remotes,
  },
  dig: {
    why: "asks a name server about the name its word names; @server names the server asked.",
    skip: ["-b", "-c", "-k", "-t", "-y"],
    host: ["-x", "-q"],
    fromFile: { "-f": "reads the names to ask about from the file named" },
    words: (words) => words.flatMap((w) => (w.startsWith("@") ? [w.slice(1)] : [])),
    names: (words) => words.filter((w) => !w.startsWith("+") && !w.startsWith("@") && !DIG_KINDS.has(w.toLowerCase())),
    ports: ["-p"],
    port: 53,
  },
  host: { why: "asks a name server about the name its first word names; a second word names the server asked.", joined: true, skip: ["-c", "-N", "-R", "-t", "-W", "-m"], words: (words) => asked(words).slice(1), names: (words) => asked(words).slice(0, 1), ports: ["-p"], port: 53 },
  nslookup: { why: "asks a name server about the name its first word names; a second word names the server asked.", words: (words) => asked(words).slice(1), names: (words) => asked(words).slice(0, 1) },
  whois: { why: "asks a registry about the name or address its word names; -h names the server asked.", joined: true, skip: ["-p", "-i", "-T", "-s", "-g", "-q", "-t", "-v"], host: ["-h", "--host"], words: () => [], names: (words) => asked(words) },
  openssl: { why: "s_client and s_time open a connection to the host -connect names.", host: ["-connect", "-proxy", "-host", "-url"], words: "none" },
  nikto: { why: "scans the web server -h names.", oneDash: true, host: ["-h", "-host", "-url", "-vhost", "-useproxy"], fromFile: { "-config": CONFIG }, words: "none", main: ["-h", "-host", "-url"], ports: ["-p", "-port"] },
  sqlmap: {
    why: "tests the URL -u names.",
    joined: true,
    skip: ["-v", "-A", "-H", "-X", "-p", "-D", "-T", "-C", "-U", "-s", "-t", "-z", "--data", "--cookie", "--referer", "--header", "--headers", "--user-agent", "--eval"],
    host: ["-u", "--url", "--proxy", "--second-url", "-d", "--csrf-url", "--safe-url", "--host", "--oob-server", "--dns-domain", "--openapi-base"],
    fromFile: { "-m": LIST, "-r": REQUEST, "-l": "reads its targets from a proxy's log file", "-c": CONFIG, "--proxy-file": "reads the proxies it goes through from the file named", "--second-req": REQUEST, "--safe-req": REQUEST, "--openapi": "takes its targets from a description of an API, in a file or at a URL" },
    ownChoice: { "-g": SEARCH, "--dork": SEARCH },
    words: "none",
    main: ["-u", "--url", "--second-url", "--csrf-url", "--safe-url", "--openapi-base"],
  },
  nuclei: {
    why: "runs its templates against the targets -u names; with none it reads them from its input.",
    oneDash: true,
    skip: ["-H", "-header", "-eh", "-exclude-hosts", "-sni", "-V", "-var"],
    host: ["-iserver", "-interactsh-server", "-rp", "-replay-proxy"],
    hosts: ["-u", "-target", "-targets-inline", "-p", "-proxy", "-turl", "-template-url", "-wurl", "-workflow-url"],
    fromFile: { "-l": LIST, "-list": LIST, "-resume": SAVED, "-run-plan": SAVED, "-config": CONFIG, "-tp": CONFIG, "-profile": CONFIG },
    ownChoice: { "-uc": SEARCH, "-uncover": SEARCH, "-uq": SEARCH, "-uncover-query": SEARCH },
    words: "none",
    input: true,
    main: ["-u", "-target", "-targets-inline"],
    also: OWN, // a template names the ports it tries
  },
  httpx: {
    why: "two programs have this name. One asks the URL its word names. The other probes the web servers -u names and, with none, reads them from its input.",
    oneDash: true,
    host: ["-http-proxy", "-proxy"],
    hosts: ["-u", "-target"],
    fromFile: { "-l": LIST, "-list": LIST, "-rr": REQUEST, "-request": REQUEST, "-config": CONFIG },
    input: true,
    colon: true,
    main: ["-u", "-target"],
    ports: ["-p", "-ports"],
  },
  ffuf: { why: "sends requests to the URL -u names, with words from a list put in.", oneDash: true, skip: ["-H", "-d", "-b"], host: ["-u", "-x", "-replay-proxy"], fromFile: { "-request": REQUEST, "-preflight": REQUEST, "-postflight": REQUEST, "-config": CONFIG, "-input-cmd": "takes the words it puts in from a command" }, words: "none", main: ["-u"] },
  gobuster: {
    why: "tries paths on the URL -u names, or names under the domain --domain names (-d in earlier versions, where a later one takes a delay with it).",
    skip: ["-H", "--headers", "-c", "--cookies", "-a", "--useragent", "-w", "--wordlist", "-o", "--output", "-U", "--username", "-P", "--password"],
    host: ["-u", "--url", "-d", "--do", "--domain", "--resolver", "--proxy"],
    words: "none",
    main: ["-u", "--url"],
  },
  wpscan: { why: "scans the site --url names.", host: ["--url", "--proxy", "--vhost"], words: "none", main: ["--url"] },
  hydra: {
    why: "tries logins on the host its first word names, or the host of a service://host word.",
    joined: true,
    skip: ["-l", "-L", "-p", "-P", "-C", "-e", "-t", "-T", "-w", "-W", "-c", "-o", "-b", "-x", "-m", "-D"],
    fromFile: { "-M": LIST, "-R": SAVED },
    words: "first",
    ports: ["-s"],
  },
};

/** Programs whose words are ONLY TEXT: printed, compared or kept, never a host the program reaches. Each with its
 *  reason. For the first five no word counts as a target; for the four `git` commands the value of `-m` or
 *  `--message` does not, and every other word is read as before. It holds only where `textOnly` below says. To add
 *  one, add a line here with its reason and a line to the test of the list (test/scope.test.ts). */
export const TEXT_ONLY: Record<string, string> = {
  echo: "prints its words and opens no connection.",
  printf: "prints its words in a format and opens no connection.",
  test: "compares its words or asks about a file on this machine; it prints nothing and opens no connection.",
  "[": "is `test` under another name.",
  "[[": "is the shell's own `test`.",
  "git commit": "the value of -m or --message is the message of a commit, kept in the repository on this machine. Making a commit opens no connection.",
  "git tag": "the value of -m or --message is the message of a tag, kept in the repository on this machine. Making a tag opens no connection.",
  "git notes": "the value of -m or --message is the text of a note, kept in the repository on this machine.",
  "git stash": "the value of -m or --message is the name of a stash, kept in the repository on this machine.",
};
/** The words of the shell that stand in front of a command (`then echo x`, `! test -f x`). */
const BEFORE = new Set(["if", "then", "else", "elif", "do", "while", "until", "time", "!", "{", "}", "fi", "done", "esac"]);
/** Commands that change what a name starts, bring in commands this rule is not reading in order, or change where
 *  the output of the commands after them goes (`exec > file`, `exec 3<>/dev/tcp/...`): with one of them at the top
 *  of the text, no command of that text is taken as text only. */
const RENAMERS = new Set(["alias", "unalias", "function", "enable", "hash", "source", ".", "eval", "exec"]);
/** Output sent to a descriptor other than the screen's two (`>&3`, `1>&7`, `>&-`): where it leads is not read. */
const OTHER_DESCRIPTOR = /[<>]&\s*(?:[3-9]|\d\d|-)/;
/** A name as the shell finds the program itself: written bare, or by one of the two folders the system keeps it in.
 *  `./echo` and `tools/git` are files of the project, and are not taken for the programs of that name. */
const ownName = (word: string): string | null => /^(?:\/usr\/bin\/|\/bin\/)?([^/]+)$/.exec(word)?.[1] ?? null;
/** git's own options that take a value as their next word. */
const GIT_VALUED = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env"]);
/** `-m` with one-letter options of `git commit` and `git tag` that take no value joined in front of it (`-am`), and
 *  what stands after it in the same word (`-m"message"`). */
const GIT_M = /^-[asvqnef]*m(.*)$/s;
/** For a command on TEXT_ONLY: the words of it that are still to be read. Empty for a program whose every word is
 *  text. For `git commit` and the like, every word but the messages. null when the command is not on the list. */
function notText(w: string[]): string[] | null {
  const name = ownName(w[0]);
  if (name === null) return null;
  if (name !== "git") return Object.hasOwn(TEXT_ONLY, name) ? [] : null;
  let at = 1;
  while (at < w.length && w[at].startsWith("-")) at += GIT_VALUED.has(w[at]) ? 2 : 1;
  if (at >= w.length || !Object.hasOwn(TEXT_ONLY, `git ${w[at]}`)) return null;
  const kept = w.slice(0, at + 1);
  for (let i = at + 1; i < w.length; i++) {
    const x = w[i];
    if (x === "--") {
      kept.push(...w.slice(i)); // what follows are paths and names
      break;
    }
    if (x === "-m" || x === "--message") i++; // the message is the next word
    else if (x.startsWith("--message=")) continue;
    else if (GIT_M.test(x)) {
      if (GIT_M.exec(x)![1] === "") i++; // -am "message": the next word. -m"message": the rest of this one
    } else kept.push(x);
  }
  return kept;
}
/** A file that text may be put into: a name under the folder the command runs in, made of letters, digits, `_`,
 *  `-` and `.`, with no part that begins with a dot or a dash, ending in .txt, .md or .log. Not a path from the root or from
 *  the home folder, not `..`, not a settings file (`.curlrc`, `.git/config`), not a name another program takes for
 *  commands or settings (`run.sh`, `Makefile`, `package.json`), and no variable, pattern or quote-built name. */
const PLAIN_FILE = /^(?:\.\/)?(?:[A-Za-z0-9_][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_][A-Za-z0-9_.-]*\.(?:txt|md|log)$/;
const plainFile = (file: string): boolean => file === "/dev/null" || PLAIN_FILE.test(file);
/** The options of `tee` that only say how it writes. */
const TEE_FLAGS = new Set(["-a", "--append", "-i", "--ignore-interrupts"]);
/** Whether the WHOLE text does nothing but put text on the screen or into plain files: every command of it is
 *  `echo`, `printf` or `tee`, written as its first word, and every file they write is a plain file (PLAIN_FILE) or
 *  /dev/null. Then nothing in the text can run what was written or hand it to a program, so the words of its `echo`
 *  and `printf` are text though they go into a file or through a pipe. Not such a text, and read in full: one with
 *  any other command in it (`echo x > f.txt; cat f.txt`), a group, a loop, a subshell, `exec` or a variable set in
 *  front (`{ echo x; } > f`, `exec > f; echo x`, `X=1 echo x > f`), a substitution, a here-document, a `<` anywhere
 *  (also inside quotes), another descriptor, or a file that is not plain. */
function writesOnlyText(text: string, parts: ReturnType<typeof shellParts>): boolean {
  if (parts.inner.length > 0 || parts.here > 0 || /[<`]/.test(text)) return false;
  for (const c of parts.commands) {
    const name = c.words.length > 0 ? ownName(c.words[0]) : null;
    if (name !== "echo" && name !== "printf" && name !== "tee") return false;
    if (!c.out.every(plainFile)) return false;
    if (name === "tee" && !c.words.slice(1).every((x) => TEE_FLAGS.has(x) || PLAIN_FILE.test(x))) return false;
  }
  return parts.commands.length > 0;
}
/** The commands of a text whose words are only text, each as its words (in JSON) with how often it stands there.
 *  Only a command at the top of the text counts, with its output going to the screen (or to /dev/null) and nowhere
 *  else, in a text that holds no pipe at that level, makes no alias or function, reads no file of commands, sets no
 *  PATH, and sends no output of a group, a loop or the shell itself to a file or to another descriptor (`{ ...; } >
 *  f`, `done > f`, `exec > f`, `>&3`). A command inside a substitution, behind a wrapper or in a script file is not
 *  in the count, so its words are read. One more case: a text that does nothing but put text into plain files
 *  (`writesOnlyText`), where a file and a pipe to `tee` are allowed. */
function textOnly(text: string): Map<string, number> {
  const found = new Map<string, number>();
  const parts = shellParts(text);
  // A function of that name made in the same text: `echo() { ...; }`.
  if (/(?:^|[^A-Za-z0-9_-])(?:echo|printf|test|git|tee)\s*\(\s*\)/.test(text)) return found;
  if (OTHER_DESCRIPTOR.test(text)) return found;
  const toFiles = writesOnlyText(text, parts);
  if (parts.pipes > 0 && !toFiles) return found;
  const commands: { words: string[]; out: string[] }[] = [];
  for (const c of parts.commands) {
    let w = c.words;
    if (w.some((x) => /^PATH\+?=/.test(x))) return found;
    while (w.length > 0 && (ASSIGNS.test(w[0]) || BEFORE.has(w[0]))) w = w.slice(1);
    if (w.length === 0) {
      // What is left is the end of a group, a subshell or a loop (`}`, `)`, `done`, `fi`), or nothing but a
      // redirection. A file its output is sent to takes the output of every command inside it.
      if (c.out.some((f) => f !== "/dev/null")) return found;
      continue;
    }
    if (RENAMERS.has(w[0])) return found;
    commands.push({ words: w, out: c.out });
  }
  for (const c of commands) {
    if ((!toFiles && c.out.some((f) => f !== "/dev/null")) || notText(c.words) === null) continue;
    const key = JSON.stringify(c.words);
    found.set(key, (found.get(key) ?? 0) + 1);
  }
  return found;
}

/** The search programs: what they are given is a pattern and the files to look in, and they open no connection. No
 *  word of one counts as a target. */
export const SEARCHES = new Set(["grep", "egrep", "fgrep", "zgrep", "zegrep", "zfgrep", "rg", "ag", "ack", "jq"]);
/** Options of a search program that name a program for it to start (`rg --pre`, `ack --pager`). A search with one
 *  of them is read like any other command. */
const SEARCH_STARTS = /^--(?:pre|hostname-bin|pager)(?:=|$)/;
/** Programs that only read, write, move or name files, and open no connection: an IPv4 address in a word of theirs
 *  that is not an option is part of a file's name (`cat scan-203.0.113.9.txt`, `mkdir 203.0.113.9`). Everything
 *  else in their words is read as for any program (a URL, `user@host`, `host:port`). Not `tar` (`host:file` is a
 *  tape on that host), not `find` (it starts programs), not `less` (it can be told to start one). */
export const FILE_PROGRAMS = new Set([
  "cat", "ls", "rm", "mv", "cp", "mkdir", "rmdir", "touch", "cd", "pushd", "head", "tail", "wc", "stat", "file", "du", "ln", "chmod", "chown", "basename", "dirname", "realpath", "readlink",
  "md5sum", "sha1sum", "sha256sum", "sha512sum", "sort", "uniq", "cut", "diff", "nl", "tac",
]);
/** A path that is not a file on this machine to some systems: `//host/share`, and `/net/host/...` where the
 *  automounter is set up to mount a host by its name. An address in one is still read. */
const REMOTE_PATH = /^\/\/|^\/net\//;
const SLASHED = "\\/(?:[^\\/\\\\]|\\\\.)*\\/";
/** A sed script that only prints, deletes or replaces: `/re/p`, `5,10d`, `s/a/b/g`. No `e` (it starts a command),
 *  no `w` or `r` (they name files), no block. */
const SED_PLAIN = new RegExp(`^(?:(?:\\d+|\\$|${SLASHED})(?:,(?:\\d+|\\$|${SLASHED}))?)?[pd]$|^s([/|#,])(?:(?!\\1)[^\\\\]|\\\\.)*\\1(?:(?!\\1)[^\\\\]|\\\\.)*\\1[gpI0-9]*$`);
/** An awk program that only picks lines and prints fields: `/re/`, `/re/ {print}`, `$1 == "x" {print $2, $3}`. No
 *  `system`, no pipe, no `getline`, no file to write: nothing but this shape. */
const AWK_PLAIN = new RegExp(`^\\s*(?:${SLASHED}|\\$\\d+\\s*(?:==|!=|~|!~)\\s*(?:"[^"\\\\]*"|${SLASHED}))\\s*(?:\\{\\s*print(?:\\s+\\$\\d+(?:\\s*,\\s*\\$\\d+)*)?\\s*;?\\s*\\})?\\s*$`);
/** The words of a command, by their place, in which an IPv4 address is text or part of a file's name and not a
 *  host: the words of a file program; the pattern and the paths of `git grep`; the script and the files of a `sed`
 *  or an `awk` that does nothing but pick lines, print and replace. Never an option, and never a remote path. */
function addressIsText(name: string, w: string[]): Set<number> {
  const at = new Set<number>();
  const file = (k: number): void => void (!w[k].startsWith("-") && !REMOTE_PATH.test(w[k]) && at.add(k));
  if (FILE_PROGRAMS.has(name)) for (let k = 1; k < w.length; k++) file(k);
  else if (name === "git") {
    let i = 1;
    while (i < w.length && w[i].startsWith("-")) i += GIT_VALUED.has(w[i]) ? 2 : 1;
    if (w[i] === "grep" && !w.some((x) => /^-O|^--open-files-in-pager/.test(x))) for (let k = i + 1; k < w.length; k++) file(k);
  } else if (name === "sed") {
    const scripts: number[] = [];
    let k = 1, own = false;
    for (; k < w.length; k++) {
      if (w[k] === "-e" || w[k] === "--expression") (own = true), scripts.push(++k);
      else if (!["-n", "-E", "-r", "-s", "-u", "-z", "--quiet", "--silent", "--regexp-extended", "--posix"].includes(w[k])) break;
    }
    if (!own) scripts.push(k++);
    if (scripts.every((s) => s < w.length && SED_PLAIN.test(w[s])) && !w.slice(k).some((x) => x.startsWith("-"))) {
      scripts.forEach((s) => at.add(s));
      for (; k < w.length; k++) file(k);
    }
  } else if (name === "awk" || name === "gawk" || name === "mawk") {
    let k = 1;
    while (k < w.length && (w[k] === "-F" || w[k] === "-v" || /^-F./.test(w[k]))) k += w[k] === "-F" || w[k] === "-v" ? 2 : 1;
    if (k < w.length && AWK_PLAIN.test(w[k]) && !w.slice(k + 1).some((x) => x.startsWith("-") || x.includes("="))) {
      at.add(k);
      for (k++; k < w.length; k++) file(k);
    }
  }
  return at;
}
/** The shells. One of them with no `-c` runs what its input or a script file holds. */
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "ash", "fish"]);
/** Whether a shell, or `source`, is about to run commands this rule is not given: no `-c` (that text is read as
 *  commands of its own), and no script file whose text the caller can give. */
function unread(w: string[], name: string, opts: ShellOptions, folders: string[], written: Set<string>): boolean {
  let i = 1;
  if (SHELLS.has(name))
    for (; i < w.length; i++) {
      const x = w[i];
      if (x === "--") {
        i++;
        break;
      }
      if (/^-[A-Za-z]*c[A-Za-z]*$/.test(x)) return false; // -c, -lc: the command is in the text
      if (x === "-s") return true; // commands from its input, whatever follows
      if (x === "-o" || x === "+o" || x === "-O" || x === "+O" || x === "--rcfile" || x === "--init-file") i++;
      else if (!x.startsWith("-") && !x.startsWith("+")) break;
    }
  const file = w[i];
  // A file the same text writes is not yet what it will be when it is started.
  if (file === undefined || OPEN.test(file) || !opts.file || written.has(file.replace(/^\.\//, ""))) return true;
  return ![file, ...folders.map((f) => `${f}/${file}`)].some((p) => typeof opts.file!(p) === "string");
}
/** Programs, not on the list, that read a word `host:x` as a path on that host and not as a port (`git clone
 *  host:repo` goes to the host over ssh). No port is read from such a word of theirs. */
const COLON_IS_PATH = new Set(["git"]);
/** Programs that hand the next command its words from their input. */
const FEEDERS = new Set(["xargs", "parallel"]);
/** Programs that take a program's name as a word and do not start it: they look it up or install it. A listed
 *  program's name among their words does not make the words after it targets (`which nmap curl`). */
const NAMERS = new Set(["which", "whereis", "whatis", "man", "type", "apt", "apt-get", "dnf", "yum", "pacman", "brew", "dpkg", "pip", "pip3", "pipx"]);

/** Every option of the list that makes a program read its targets from somewhere this rule does not read, with the
 *  reason for each, and every option that makes one choose its targets itself. For the README and the tests. */
export const FROM_FILE: [string, string, string][] = Object.entries(TOOLS).flatMap(([name, t]) => Object.entries(t.fromFile ?? {}).map(([o, why]): [string, string, string] => [name, o, why]));
export const OWN_CHOICE: [string, string, string][] = Object.entries(TOOLS).flatMap(([name, t]) => Object.entries(t.ownChoice ?? {}).map(([o, why]): [string, string, string] => [name, o, why]));

/** A long option given in full or cut short (`--input-f` for `--input-file`), or a longer word that begins with it. */
const sameLong = (word: string, option: string): boolean => option.startsWith("--") && word.length > 2 && word.startsWith("--") && (option.startsWith(word) || word.startsWith(option));

/** A number a program takes beside a host: a port, a count, a range of ports. Up to 65535. As an address such a
 *  number would be in 0.0.0.0/16, which reaches nothing. */
/** A zero: to many programs the address 0.0.0.0, which on most systems is this machine. */
const ZERO = /^0+$/;
/** Options that name the host in many programs that are not on the list (`mysql -h`, `psql --host`, `redis-cli -h`). */
const HOST_OPTIONS = new Set(["-h", "--host", "--hostname", "--server", "--ip", "--address", "--addr", "--target", "--rhost", "--rhosts"]);
/** Programs whose `-h` writes sizes for people to read and takes no value: a number after it is a file's name. */
const H_IS_HUMAN = new Set(["du", "df", "ls", "free", "sort", "tree", "lsblk"]);
/** Another way to write an IPv4 address, which this rule does not read: one number (3405803785), hex (0xcb007109),
 *  parts with a zero in front (010.0.0.1), fewer than four parts (127.1), a zero alone. A number a port could be
 *  (up to 65535) is left as a number. */
const oddAddress = (v: string): boolean => /^(?:0x[0-9a-f]+|\d+)(?:\.(?:0x[0-9a-f]+|\d+)){0,3}$/i.test(v) && quad(v) === null && (!isNumber(v) || ZERO.test(v));
const isNumber = (word: string): boolean => {
  const m = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(word);
  return m !== null && Number(m[1]) <= 65535 && (m[2] === undefined || Number(m[2]) <= 65535);
};

const ASSIGNS = /^([A-Za-z_][A-Za-z0-9_]*)\+?=(.*)$/s;
/** Variables whose value is a command that git or rsync start to make their connection. */
const COMMAND_VARIABLES = new Set(["GIT_SSH_COMMAND", "GIT_SSH", "GIT_PROXY_COMMAND", "RSYNC_RSH", "RSYNC_CONNECT_PROG"]);
/** A variable set for a command: a proxy's address is a host the command goes through; anything else is read as
 *  the word of an unlisted program. */
const assigned = (word: string): Found[] => {
  const m = ASSIGNS.exec(word);
  if (!m) return [];
  return /^(https?|ftp|all)_proxy$/i.test(m[1]) ? target(m[2]) : plain(m[2]);
};

/** git's own `@{...}` after a name: `stash@{0}`, `HEAD@{1}`, `main@{yesterday}`, `@{u}`. Not a user and a host. Only
 *  what the shell leaves as it is: braces with a comma or `..` in them are expanded by the shell into other words
 *  (`user@{evil.test,x}:r`), and stay read. Taken out of git's words only; where git takes a repository the word
 *  is read whole (`gitHosts`). */
const GIT_AT = /@\{(?![^{}]*\.\.)[^{},]*\}/g;
/** An address of this machine that a server can listen on: every interface (0.0.0.0, ::), or loopback
 *  (127.0.0.0/8, ::1, localhost). No other address: one of a network card would also do no harm, but it cannot be
 *  told from an address somewhere else. */
const thisMachine = (v: string): boolean => v === "localhost" || v === "0.0.0.0" || v === "::" || v === "::1" || v === "[::]" || v === "[::1]" || (/^127\./.test(v) && quad(v) !== null);
/** The same with a port after it, for the options that take both (`gunicorn -b 127.0.0.1:8000`, `php -S localhost:8000`). */
const thisMachinePort = (v: string): boolean => thisMachine(v) || (/^[^:]+:\d{1,5}$|^\[[:\d]+\]:\d{1,5}$/.test(v) && thisMachine(v.replace(/:\d{1,5}$/, "")));
/** Programs that are servers, with the option that says where each listens. `sub`: only under one of these
 *  subcommands. `port`: the value may carry a port. The same option of any other program names a host it goes to
 *  (`mysql --host`, `redis-cli -h`) and is read. */
const LISTENERS: Record<string, { sub?: string[]; options: string[]; port?: boolean }> = {
  flask: { sub: ["run"], options: ["-h", "--host"] },
  uvicorn: { options: ["--host"] },
  hypercorn: { options: ["-b", "--bind"], port: true },
  gunicorn: { options: ["-b", "--bind"], port: true },
  hugo: { sub: ["server", "serve"], options: ["--bind"] },
  jupyter: { sub: ["notebook", "lab", "server"], options: ["--ip"] },
  "jupyter-lab": { options: ["--ip"] },
  "jupyter-notebook": { options: ["--ip"] },
  vite: { options: ["--host"] },
  ng: { sub: ["serve"], options: ["--host"] },
  next: { sub: ["dev", "start"], options: ["-H", "--hostname"] },
  rails: { sub: ["s", "server"], options: ["-b", "--binding"] },
  "redis-server": { options: ["--bind"] },
  mkdocs: { sub: ["serve"], options: ["-a", "--dev-addr"], port: true },
  "http-server": { options: ["-a"] },
  php: { options: ["-S"], port: true },
  "http.server": { options: ["-b", "--bind"] }, // python -m http.server
};
/** Whether word `k` of a command is the address a known server is told to listen on, and is an address of this
 *  machine: the value of a listed option of a listed server; `python -m` with one of them as the module; the word
 *  after `runserver` of a Django `manage.py`; a port of `docker run -p` or `podman run -p` published on this
 *  machine (`127.0.0.1:8080:80`). The value is a word of its own or follows `--option=`. */
function listenPlace(name: string, w: string[], k: number): boolean {
  const word = w[k];
  const eq = word.startsWith("--") ? word.indexOf("=") : -1;
  if (eq < 0 && word.startsWith("-")) return false;
  const [option, value] = eq > 0 ? [word.slice(0, eq), word.slice(eq + 1)] : [w[k - 1] ?? "", word];
  if (name === "docker" || name === "podman") {
    const m = /^(.+?):(?:\d{1,5}(?:-\d{1,5})?)?:\d{1,5}(?:-\d{1,5})?(?:\/(?:tcp|udp|sctp))?$/.exec(value);
    return (option === "-p" || option === "--publish") && (w.includes("run") || w.includes("create")) && m !== null && thisMachine(m[1]);
  }
  let server = name;
  if (/^python[\d.]*$/.test(name)) {
    if (option === "runserver" && w.some((x) => /(?:^|\/)manage\.py$/.test(x))) return thisMachinePort(value);
    server = w[w.indexOf("-m") + 1] ?? "";
    if (!w.includes("-m") || server === name) return false;
  }
  if (!Object.hasOwn(LISTENERS, server)) return false;
  const l = LISTENERS[server];
  if (l.sub && !l.sub.some((s) => w.includes(s))) return false;
  return l.options.includes(option) && (l.port ? thisMachinePort(value) : thisMachine(value));
}
/** Editors. A word `name:12` or `name:12:3` given to one is a file and a line (and a column), not a host and a
 *  port: none of them opens a connection for such a word. A URL given to one is still read (vim fetches
 *  `scp://host/file`). */
const EDITORS = new Set(["vim", "vi", "nvim", "nano", "emacs", "code", "subl"]);
const FILE_LINE = /^(?![-+])(?!.*:\/\/)[^\s:@]+:\d{1,7}(?::\d{1,5})?$/;
/** Whether what was found is this machine by its loopback name or address: `localhost`, 127.0.0.0/8, ::1. */
const thisMachineFound = (f: Found): boolean =>
  typeof f !== "string" && ("name" in f ? f.name === "localhost" : "v4" in f ? f.v4[0] === f.v4[1] && f.v4[0] >>> 24 === 127 : f.v6[0] === 1n && f.v6[1] === 1n);
/** An email address and nothing else: no colon, no slash, no pattern. */
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*$/;
/** Whether word `k` of a command stands where the program takes an email address that it stores or shows and does
 *  not go to: git's `user.email`, `author.email` and `committer.email` (in `git config` and after `-c`) and its
 *  `--author` and `--committer`; the comment of `ssh-keygen -C`; the user name of `docker login -u` and podman's.
 *  The same word anywhere else is still `user@host`. Not gpg: it can look a key up at the address's own domain. */
function emailPlace(name: string, w: string[], k: number): boolean {
  const word = w[k], before = w[k - 1] ?? "";
  const eq = word.indexOf("=");
  const [left, right] = eq > 0 ? [word.slice(0, eq), word.slice(eq + 1)] : [word, ""];
  if (name === "git") {
    const key = /^(?:user|author|committer)\.email$/i;
    if (before === "-c") return key.test(left) && EMAIL.test(right);
    if (left === "--author" || left === "--committer") return EMAIL.test(right);
    if (before === "--author" || before === "--committer") return EMAIL.test(word);
    return key.test(before) && w.includes("config") && EMAIL.test(word);
  }
  if (name === "ssh-keygen") return before === "-C" && EMAIL.test(word);
  if (name === "docker" || name === "podman") return w.includes("login") && (((before === "-u" || before === "--username") && EMAIL.test(word)) || (left === "--username" && EMAIL.test(right)));
  return false;
}
/** git options that take a value as the next word, so that word is not the repository. */
const GIT_NEXT = new Set([
  "-b", "--branch", "--depth", "--deepen", "-o", "--origin", "--push-option", "--server-option", "--reference", "--reference-if-able", "--template", "--separate-git-dir", "-j", "--jobs", "--filter", "--shallow-since",
  "--shallow-exclude", "--refmap", "--negotiation-tip", "-s", "--strategy", "-X", "--strategy-option", "-t", "--track", "-m", "--master", "--name", "--bundle-uri", "--ref-format", "--format", "--prefix", "--output",
]);
/** git options whose value is a command git starts. */
const GIT_STARTS = new Set(["-u", "--upload-pack", "--receive-pack", "--exec"]);
/** What git reaches that a word of any other program would not show: a repository written `host:path` (git goes
 *  there over ssh), a proxy named in a setting with no scheme, a command a setting tells git to start. Only where
 *  git takes a repository: `clone`, `ls-remote`, `remote add`, `remote set-url`, `submodule add`, the first word
 *  of `fetch`, `pull` and `push`, `archive --remote`, and the settings `remote.<name>.url` and `pushurl`.
 *  Anywhere else `a:b` is a branch and a path (`git show HEAD:file`, `git push origin main:main`). */
function gitHosts(w: string[], opts: ShellOptions, budget: { left: number }): Found[] {
  const found: Found[] = [];
  const repository = (word: string): void => {
    // No slash before the first colon, and not a URL: git's own test for `host:path`.
    const m = /^((?:[^@/\s:]+@)?(?:\[[0-9a-fA-F:.]+\]|[^@/\s:[]+)):(?!\/\/)/.exec(word);
    if (m && !word.startsWith("-")) found.push(fromAuthority(m[1], undefined, false));
  };
  const command = (value: string): void => void (value !== "" && !OPEN.test(value) && found.push(...read(value, opts, budget)));
  const setting = (key: string, value: string | undefined): void => {
    if (value === undefined) return;
    const k = key.toLowerCase();
    if (/(?:^|\.)proxy$/.test(k)) found.push(...target(value).map(settled)); // http.proxy, http.<url>.proxy, remote.<name>.proxy
    else if (k === "core.sshcommand" || k === "core.gitproxy") command(value);
    else if (/^remote\..*\.(?:url|pushurl)$/.test(k)) repository(value);
    // `url.<base>.insteadOf <prefix>`: git goes to the base in place of the prefix. The base is in the key.
    else if (/^url\..*\.(?:insteadof|pushinsteadof)$/.test(k)) repository(key.slice(4, key.lastIndexOf(".")));
  };
  const pair = (word: string | undefined): void => {
    const eq = word?.indexOf("=") ?? -1;
    if (word !== undefined && eq > 0) setting(word.slice(0, eq), word.slice(eq + 1));
  };
  let i = 1;
  for (; i < w.length; i++) {
    if (w[i] === "-c") pair(w[++i]);
    else if (["-C", "--git-dir", "--work-tree", "--namespace", "--config-env"].includes(w[i])) i++;
    else if (!w[i].startsWith("-")) break;
  }
  const sub = w[i];
  // The words after the subcommand that are not options and not an option's value.
  const words: string[] = [];
  for (let k = i + 1; k < w.length; k++) {
    const x = w[k];
    const eq = x.startsWith("--") ? x.indexOf("=") : -1;
    const option = eq > 0 ? x.slice(0, eq) : x;
    if (GIT_STARTS.has(option) && sub !== "config" && sub !== "remote" && sub !== "submodule") command(eq > 0 ? x.slice(eq + 1) : (w[++k] ?? ""));
    else if (sub === "grep" && (/^-O./.test(x) || option === "--open-files-in-pager")) command(eq > 0 ? x.slice(eq + 1) : x.slice(2)); // the program git grep opens the files it found in
    else if ((option === "-c" || option === "--config") && sub === "clone") pair(eq > 0 ? x.slice(eq + 1) : w[++k]);
    else if ((option === "--remote" && sub === "archive") || (option === "--repo" && sub === "push")) repository(eq > 0 ? x.slice(eq + 1) : (w[++k] ?? ""));
    else if (eq < 0 && (GIT_NEXT.has(x) || (sub === "config" && ["-f", "--file", "--blob", "--type", "--default", "--comment"].includes(x)))) k++;
    else if (!x.startsWith("-")) words.push(x);
  }
  if (sub === "config") {
    const at = words[0] === "set" || words[0] === "--add" ? 1 : 0;
    setting(words[at] ?? "", words[at + 1]);
  } else if (sub === "clone" || sub === "ls-remote") words.forEach(repository);
  else if ((sub === "remote" || sub === "submodule") && (words[0] === "add" || words[0] === "set-url")) words.slice(1).forEach(repository);
  else if (sub === "fetch" || sub === "pull" || sub === "push") repository(words[0] ?? "");
  return found;
}

/** The registry docker and podman go to: the front of an image's name in `pull` and `push` when it has a dot or a
 *  port in it (`registry.test:5000/img`, `registry.test/team/img`), and the server of `login` and `logout`. An
 *  image named in `run`, `create` or `build` is not read: which word is the image depends on every option before it. */
function registryHosts(w: string[]): Found[] {
  let i = 1;
  while (i < w.length && w[i].startsWith("-")) i += ["-H", "--host", "-c", "--context", "--config", "-l", "--log-level"].includes(w[i]) ? 2 : 1;
  const sub = w[i] === "image" || w[i] === "manifest" ? w[++i] : w[i];
  const words: string[] = [];
  for (let k = i + 1; k < w.length; k++) {
    if (["-u", "--username", "-p", "--password", "--platform", "--authfile", "--cert-dir", "--creds", "--arch", "--os", "--variant"].includes(w[k])) k++;
    else if (!w[k].startsWith("-")) words.push(w[k]);
  }
  if (sub === "login" || sub === "logout") return words.slice(0, 1).flatMap((x) => target(x).map(settled));
  if (sub !== "pull" && sub !== "push") return [];
  return words.flatMap((x) => {
    const m = /^([A-Za-z0-9.-]+(?::\d{1,5})?|\[[0-9a-fA-F:.]+\](?::\d{1,5})?)\//.exec(x);
    return m && (m[1].includes(".") || m[1].includes(":") || m[1] === "localhost") ? [settled(fromAuthority(m[1]))] : [];
  });
}

/** One command of a listed program, read as that program reads it. */
function listed(tool: Tool, w: string[], opts: ShellOptions, budget: { left: number }): Found[] {
  const found: Found[] = [];
  const words: string[] = [];
  let targets = 0;
  /** The command's own targets: what they are reached on is settled when all its words are read. */
  const mains: Named[] = [];
  /** The ports its options and its number words name. */
  let named: Reach | undefined;
  const ports = (reach: Reach) => void (named = named === undefined ? reach : join(named, reach));
  // A host the command goes through or asks (a proxy, a jump host, a name server): only a port written beside it counts.
  const value = (list: Found[]) => {
    targets++;
    found.push(...list);
  };
  const main = (list: Found[]) => {
    value(list);
    for (const f of list) if (typeof f !== "string") mains.push(f);
  };
  type Kind = "skip" | "host" | "hosts" | "text" | "command" | "special" | "ports";
  const cls = (name: string): Kind | null =>
    tool.skip?.includes(name) ? "skip" : tool.host?.includes(name) ? "host" : tool.hosts?.includes(name) ? "hosts" : tool.text?.includes(name) ? "text" : tool.command?.includes(name) ? "command" : tool.special && Object.hasOwn(tool.special, name) ? "special" : tool.ports?.includes(name) ? "ports" : null;
  const take = (kind: Kind, name: string, v: string) => {
    const hosts = tool.main?.includes(name) ? main : value;
    if (kind === "host") hosts(target(v));
    else if (kind === "hosts") hosts(v.split(/[,\s]+/).filter((x) => x !== "").flatMap((x) => target(x)));
    else if (kind === "text") found.push(...(ASSIGNS.test(v) ? assigned(v) : plain(v)));
    else if (kind === "command") found.push(...read(v, opts, budget));
    else if (kind === "ports") ports(portList(v, tool.scans) ?? "unread");
    else if (kind === "special") {
      const got = tool.special![name](v);
      if (Array.isArray(got)) value(got);
      else if ("main" in got) main(got.main);
      else ports(got.ports);
    }
  };
  const marks = (word: string, name: string): Reason | null => {
    for (const [list, reason] of [[tool.fromFile, R.fromFile], [tool.ownChoice, R.ownChoice]] as const)
      for (const o of Object.keys(list ?? {})) if (name === o || sameLong(name, o) || ((o.length >= 3 || !tool.joined) && !o.startsWith("--") && !tool.oneDash && word.startsWith(o))) return reason; // -iLfile, -cfile
    return null;
  };
  /** The long options whose value is read for a host, a command or a port. */
  const reads = [...(tool.host ?? []), ...(tool.hosts ?? []), ...(tool.text ?? []), ...(tool.command ?? []), ...Object.keys(tool.special ?? {}), ...(tool.ports ?? [])].filter((o) => o.startsWith("--"));
  let rest = false;
  for (let i = 1; i < w.length; i++) {
    let word = w[i];
    if (rest || !word.startsWith("-") || word === "-") {
      words.push(word);
      if (tool.remote && words.length > 1) rest = true; // the command for the host has begun
      continue;
    }
    if (word === "--") {
      rest = true;
      continue;
    }
    if (tool.oneDash && word.startsWith("--")) word = word.slice(1);
    const eq = word.indexOf("="), name = eq > 0 ? word.slice(0, eq) : word, joinedValue = eq > 0 ? word.slice(eq + 1) : null;
    const kind = cls(name); // an option written out in full is that option, before any that begins like it
    const mark = kind ? null : marks(word, name);
    if (mark) return [mark];
    if (kind) {
      // The word after it is its value, as the program takes it, whatever that word begins with.
      const v = joinedValue ?? w[++i];
      if (v !== undefined) take(kind, name, v);
      continue;
    }
    if (tool.joined && /^-[A-Za-z0-9]./.test(word) && !word.startsWith("--")) {
      // One-letter options joined: -qO file, -p22, -lvnp 4444. The first that takes a value ends the run, and the
      // rest of the word is that value, whatever it begins with: -K./cfg, -i-, -x[2001:db8::9]:3128.
      for (let j = 1; j < word.length; j++) {
        const letter = `-${word[j]}`;
        const m = marks(letter, letter);
        if (m) return [m];
        const k = cls(letter);
        if (!k) continue;
        const v = word.slice(j + 1) || w[++i];
        if (v !== undefined) take(k, letter, v);
        break;
      }
      continue;
    }
    if (!tool.joined && !tool.oneDash && !word.startsWith("--")) {
      // A one-dash option that takes a host, with the host joined to it: -bhost, -uhttp://host/.
      const short = [...(tool.host ?? []), ...(tool.hosts ?? []), ...(tool.ports ?? [])].find((o) => !o.startsWith("--") && word.length > o.length && word.startsWith(o));
      if (short) {
        take(cls(short)!, short, word.slice(short.length));
        continue;
      }
    }
    // A long option cut short (`--prox` for `--proxy`), as the programs built on getopt take it: read as the
    // option of the list that begins with it, when that option's value names a host or a port. One that would only
    // be passed over is not guessed at: a flag that begins like it would swallow the target after it.
    const cut = word.startsWith("--") && name.length > 3 ? reads.find((o) => o.startsWith(name)) : undefined;
    if (cut) {
      const v = joinedValue ?? w[++i];
      if (v !== undefined) take(cls(cut)!, cut, v);
      continue;
    }
    // An option this list does not know. It is read for what is plainly a host: a value joined to it, or a URL.
    found.push(...plain(joinedValue ?? word));
  }
  const pick = tool.words ?? "all";
  if (pick === "none") for (const word of words) found.push(...plain(word));
  else {
    // A number is a port or a count and not a target, but for a zero: `ping 0` and `curl 0` reach this machine.
    // A listener (`nc -l 127.0.0.1 4444`): an address of this machine among its words is where it listens.
    const listening = tool.listens === true && w.slice(1).some((x) => x === "--listen" || /^-[A-Za-z]*l[A-Za-z]*$/.test(x));
    const picked = typeof pick === "function" ? pick(words) : words.filter((x) => (!isNumber(x) || ZERO.test(x)) && x !== "-" && !(listening && thisMachine(x)));
    // `//host/path` among a listed program's words: a URL with its scheme left off, to the programs that take it.
    for (const word of pick === "first" ? picked.slice(0, 1) : picked) main(target(word.replace(/^\/\/+(?=[^/?#])/, ""), tool.colon ?? false));
  }
  // A name that is asked about is not reached: no port of it is touched.
  for (const word of tool.names?.(words) ?? []) value(target(word, false).map((f) => at(f, "none")));
  if (tool.portWords) for (const word of words) if (isNumber(word) && !ZERO.test(word)) ports(portList(word) ?? "unread");
  if (tool.input && targets === 0) found.push(R.fromFile);
  // What each target of the command is reached on. A scanner tries the ports its options name, whatever a target's
  // own word says, and ports of its own choice when they name none. Any other program: the ports its options name
  // and the port the word writes, both when both are there; else the port of the word's scheme; else the program's
  // own; else it is not read.
  const also = tool.also?.(w);
  for (const f of mains) {
    let reach: Reach;
    if (tool.scans) reach = named ?? "all";
    else if (named !== undefined) reach = f.reach !== undefined ? join(named, f.reach) : named;
    else reach = f.reach ?? (f.byScheme !== undefined ? [[f.byScheme, f.byScheme]] : tool.port !== undefined ? [[tool.port, tool.port]] : "unread");
    f.reach = also === undefined ? reach : join(reach, also);
  }
  return found;
}

const base = (word: string) => word.replace(/^.*\//, "");
/** A word as it would be written for the shell to give it back unchanged. */
const quoted = (word: string) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`);

/** Everything the text names where a host stands, in the order it is read. `budget` bounds the work on a text that
 *  nests commands in commands: when it runs out, the text is marked as not read to its end. So is a text the shell
 *  reader stopped in (src/shell.ts, ShellStop: too deep, too many script files, too many values of one variable):
 *  the commands it gave are then not all the text would start. */
function read(text: string, opts: ShellOptions, budget: { left: number } = { left: 64 }): Found[] {
  if (--budget.left < 0) return [R.gaveUp];
  const found: Found[] = [];
  // bash opens a connection for a file named /dev/tcp/<host>/<port>. Looked for in the text as a whole, because the
  // reader drops the file an input is taken from; and with every quote and backslash taken out, because the shell
  // takes them out of a file's name before it opens it (`/dev/tc""p/h/80`, `/dev/tcp/"h"/80`). The port is the
  // one written after the host; a path that ends at the host (the rest is in a variable) names no port. A part of
  // a /dev/ path written with a variable or a substitution cannot be known to be something else.
  const bare = text.replace(/['"\\]/g, "");
  for (const m of bare.matchAll(/\/dev\/(?:tcp|udp)\/([^/\s;&|<>()]+)(?:\/([^\s<>;&|()]*))?/g)) found.push(at(hostOf(m[1]), onePort(m[2] ?? "")));
  if (/\/dev\/[^\s/;&|<>()]*[$`]/.test(bare)) found.push(R.variable);
  // A substitution in a subscript: `name[$(command)]`. Where the shell works a subscript out as arithmetic it runs
  // the substitution, also when the word stands in single quotes or the `$` has a backslash in front, which the
  // reader takes for text: `printf -v 'x[$(...)]' 1`, `test -v 'a[$(...)]'`, `[[ 'a[$(...)]' -eq 1 ]]`, `let
  // "x=a[\$(...)]"`, a variable that holds one and is used as a number. So every `[$(` and every `[` with a
  // backtick after it in the text is read as a command, whatever quotes are around it.
  for (const m of text.matchAll(/\[\s*\\?(\$\(|`)/g)) {
    const from = m.index + m[0].length;
    let to = from;
    if (m[1] === "`") to = text.indexOf("`", from);
    else for (let depth = 1; to < text.length; to++) {
      if (text[to] === "\\") to++;
      else if (text[to] === "(") depth++;
      else if (text[to] === ")" && --depth === 0) break;
    }
    found.push(...read(text.slice(from, to < 0 ? text.length : to), opts, budget));
  }
  // A variable set in front of a command, at every level: the reader takes these off before it gives the command.
  const levels = [text];
  const written = new Set<string>(); // the files the text sends output to
  for (let n = 0; levels.length > 0; n++) {
    if (n >= 64) {
      found.push(R.gaveUp); // more substitutions than are looked into for a variable set in front of a command
      break;
    }
    const parts = shellParts(levels.shift()!);
    for (const c of parts.commands) {
      for (const file of c.out) written.add(file.replace(/^\.\//, ""));
      for (const word of c.words) {
        if (!ASSIGNS.test(word)) break;
        found.push(...assigned(word));
        // A variable that holds the command another program will start for its connection.
        const m = ASSIGNS.exec(word)!;
        if (COMMAND_VARIABLES.has(m[1]) && m[2] !== "" && !OPEN.test(m[2])) found.push(...read(m[2], opts, budget));
      }
    }
    levels.push(...parts.inner);
  }
  const stops = new Set<ShellStop>();
  const opened: string[] = [];
  // The commands `ssh` is given for the machine it connects to: there `localhost` and the loopback addresses are
  // that machine, so in such a command they are held against the scope as the host ssh names, on the port they
  // are reached on. Counted like the text-only commands: a command is taken as one that runs on the far side only
  // as often as the reader found it in a command for ssh, so the same command written once more beside it is
  // read as local.
  const far = new Map<string, { hosts: Named[]; left: number }>();
  const onFarSide = (ssh: string[], commands: string[][]): void => {
    const r = sshRemote(ssh);
    // Not when an option could name another host than the word does (`-o HostName=...`).
    if (!r || ssh.some((x, i) => /^-o/i.test(x) && /hostname/i.test(x.length > 2 ? x : (ssh[i + 1] ?? "")))) return;
    const host = target(r.host, false)[0];
    if (host === undefined || typeof host === "string") return;
    for (const inner of commands) {
      const entry = far.get(JSON.stringify(inner)) ?? { hosts: [], left: 0 };
      entry.hosts.push({ ...host, reach: undefined, byScheme: undefined });
      entry.left++;
      far.set(JSON.stringify(inner), entry);
    }
  };
  const all = shellWords(text, { ...opts, stopped: (where) => void stops.add(where), opened: (file) => void opened.push(file), far: onFarSide });
  // The files the text's commands read from or write to, as the shell will open them: quotes taken off, and the
  // variables set in the same text filled in (`d=/dev; cat < $d/tcp/203.0.113.9/80`).
  for (const file of opened) {
    const m = /^\/dev\/(?:tcp|udp)\/([^/]+)(?:\/(.*))?$/.exec(file);
    if (m) found.push(at(hostOf(m[1]), onePort(m[2] ?? "")));
  }
  const folders = all.filter((w) => w[0] === "cd" && typeof w[1] === "string" && !OPEN.test(w[1])).map((w) => w[1].replace(/\/$/, ""));
  // The commands whose words are only text. The reader gives every command of the text in one list, also those in
  // substitutions and script files; a command is taken as text only as often as it stands at the top of the text
  // and no oftener. Commands with the same words name the same hosts, so when one more copy stands anywhere else,
  // one copy is read in full.
  const onlyText = textOnly(text);
  const patterns = CASE.test(text);
  for (const whole of all) {
    if (whole.length === 0) continue;
    const from = found.length;
    one(whole);
    const entry = far.size > 0 ? far.get(JSON.stringify(whole)) : undefined;
    if (!entry || entry.left === 0) continue;
    entry.left--;
    // Every host that this command could be running on, when ssh is used inside ssh.
    found.splice(from, found.length - from, ...found.slice(from).flatMap((f) => (thisMachineFound(f) ? entry.hosts.map((h): Found => ({ ...h, reach: (settled(f) as Named).reach })) : [f])));
  }
  function one(whole: string[]): void {
    let w = whole, text0 = false;
    const key = onlyText.size > 0 ? JSON.stringify(whole) : "";
    const left = onlyText.get(key) ?? 0;
    if (left > 0) {
      onlyText.set(key, left - 1);
      const kept = notText(whole);
      if (kept !== null && kept.length === 0) return; // echo, printf, test: no word of it is a target
      if (kept !== null) (w = kept), (text0 = true); // git commit: every word but the message is read
    }
    // What the reader gives for a call inside another language's code: `curl (in python code)`.
    if (w.length === 2 && /^\(in \w+ code\)$/.test(w[1])) {
      if (w[0] === "curl") found.push(R.code);
      return;
    }
    // The program's own word, filled in or expanded by the shell: a variable, a substitution, braces that build
    // the command (`{curl,evil.test}`), a pattern the shell looks up (`/usr/bin/nma?`). A pattern is not marked in
    // a text with a `case` in it, where the patterns of the `case` are given like commands; braces always are.
    if (OPEN.test(w[0]) || BRACES.test(w[0]) || (GLOB.test(w[0]) && !["[", "[[", "]", "]]"].includes(w[0]) && !ELEMENT.test(w[0]) && !patterns)) {
      found.push(R.name);
      return;
    }
    const name = base(w[0]);
    if (SEARCHES.has(name) && !w.some((x) => SEARCH_STARTS.test(x))) return;
    if ((SHELLS.has(name) || w[0] === "source" || w[0] === ".") && unread(w, name, opts, folders, written)) found.push(R.input);
    else if (w[0].includes("/") && written.has(w[0].replace(/^\.\//, ""))) found.push(R.input); // a file the text writes, then starts
    if (Object.hasOwn(TOOLS, name) && !text0) {
      found.push(...listed(TOOLS[name], w, opts, budget));
      return;
    }
    if (name === "git") found.push(...gitHosts(w, opts, budget));
    const asText = addressIsText(name, w);
    if (name === "docker" || name === "podman") found.push(...registryHosts(w));
    // Any other program. A listed program named among its words is read from there on as that program
    // (`timeout 5 nmap ...`, `proxychains curl ...`, `docker run img nmap ...`): a program that starts another is not
    // always one the reader knows. One that hands it its words from its input (xargs) is marked.
    for (let k = 1; k < w.length; k++) {
      const word = w[k];
      if (Object.hasOwn(TOOLS, base(word)) && !word.startsWith("-") && !NAMERS.has(name)) {
        if (FEEDERS.has(name)) found.push(R.fromFile);
        else {
          found.push(...listed(TOOLS[base(word)], w.slice(k), opts, budget));
          // ssh behind a program the reader does not know (`sshpass -p x ssh host command`): the words after the
          // host are a command for it. The reader follows them only where the command begins with ssh, so the
          // words from ssh on are read once more as a command of their own.
          if (TOOLS[base(word)].remote) found.push(...read(w.slice(k).map(quoted).join(" "), opts, budget));
        }
        break;
      }
      if (emailPlace(name, w, k)) continue; // an email address where the program takes one: stored or shown, not reached
      if (listenPlace(name, w, k)) continue; // the address a server listens on: no call goes out
      if (EDITORS.has(name) && FILE_LINE.test(word)) continue; // a file and a line for an editor: `notes.txt:5`
      found.push(...(ASSIGNS.test(word) ? assigned(word) : plain(name === "git" ? word.replace(GIT_AT, "") : word, COLON_IS_PATH.has(name), asText.has(k))));
      // The value of an option that names the host in many programs, written as a number in a way this rule does
      // not read: `mysql -h 3405803785`, `psql --host=0xcb007109`, `mysql -h010.0.0.1`.
      const long = /^(--[a-z-]+)=(.*)$/.exec(word);
      const h = !H_IS_HUMAN.has(name);
      const hostValue = HOST_OPTIONS.has(w[k - 1]) && (h || w[k - 1] !== "-h") ? word : long && HOST_OPTIONS.has(long[1]) ? long[2] : h && /^-h./.test(word) ? word.slice(2) : null;
      if (hostValue !== null && oddAddress(hostValue)) found.push(R.unreadable);
    }
  }
  // After everything that was read: a host outside the list, where one was read, is the better reason to give.
  if (stops.size > 0) found.push(R.gaveUp);
  return found;
}

/** Whether what was found is inside the scope: null, or the reason it is not. */
function judge(scope: Scope, f: Found): Reason | null {
  if (typeof f === "string") return f;
  // The entries the host, or the whole range, lies inside: each with its ports.
  let hit: Ports[];
  if ("name" in f) hit = [...(scope.names.has(f.name) ? [scope.names.get(f.name)!] : []), ...scope.under.filter(([u]) => f.name.length > u.length && f.name.endsWith(u)).map(([, ports]) => ports)];
  else if ("v4" in f) hit = scope.v4.filter(([lo, hi]) => lo <= f.v4[0] && f.v4[1] <= hi).map(([, , ports]) => ports);
  else hit = scope.v6.filter(([lo, hi]) => lo <= f.v6[0] && f.v6[1] <= hi).map(([, , ports]) => ports);
  if (hit.length === 0) return "name" in f ? R.host : ("v4" in f ? f.v4[0] === f.v4[1] : f.v6[0] === f.v6[1]) ? R.address : R.range;
  // One entry with no port puts every port of the host in scope. Entries limited to ports add up: what the call
  // reaches must lie in the ports of the entries that hold the host, taken together.
  const limited: Stretch[] = [];
  for (const ports of hit) {
    if (ports === null) return null;
    limited.push(...ports);
  }
  const reach = f.reach ?? "unread";
  if (reach === "none") return null;
  if (reach === "all") return R.portsAll;
  if (reach === "unread") return R.portUnread;
  return within(reach, limited) ? null : R.port;
}

/** The window of time a scope rule is written for, in milliseconds since 1970 UTC: it holds from `from` on (that
 *  instant included) and up to `until` (that instant not included). null on a side with no limit. */
export interface Window {
  from: number | null;
  until: number | null;
}

/** One time of a window: a date and a time in UTC, written `2026-12-20T18:00Z` or `2026-12-20T18:00:00Z`. Nothing
 *  else is read: no other time zone (`+02:00`), no date without a time, no fraction of a second, no lower-case
 *  letters, and no day or hour that does not exist (30 February, 24:00). A time zone would have to be worked out
 *  by this file and a date alone would have to be given an hour by it; either is a guess about when an engagement
 *  ends. */
function instant(value: unknown, member: string): number {
  if (typeof value !== "string") throw new Error(`"${member}" is not text: write a date and a time in UTC, like 2026-12-20T18:00Z`);
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2})?Z$/.exec(value);
  const iso = m ? `${m[1]}T${m[2]}${m[3] ?? ":00"}.000Z` : "";
  const ms = m ? Date.parse(iso) : NaN;
  if (!m || !Number.isFinite(ms) || new Date(ms).toISOString() !== iso) throw new Error(`"${member}" is ${JSON.stringify(value.slice(0, 40))}, which is not a date and a time in UTC that this rule reads: write it like 2026-12-20T18:00Z (the Z is the time zone, and no other is read)`);
  return ms;
}

/** Reads the `from` and `until` of a scope rule, or throws an error that names what is wrong. null when the rule has
 *  neither. A window that ends before it begins, or as it begins, is an error: it would refuse every call. */
export function readWindow(from: unknown, until: unknown): Window | null {
  if (from === undefined && until === undefined) return null;
  const w: Window = { from: from === undefined ? null : instant(from, "from"), until: until === undefined ? null : instant(until, "until") };
  if (w.from !== null && w.until !== null && w.until <= w.from) throw new Error(`"until" is not later than "from": no call would ever be inside that window`);
  return w;
}

/** null when `at` is inside the window; otherwise the reason, one of OUTSIDE_SCOPE. `at` is whatever clock the
 *  caller has: the machine's for a call that is being decided now, the time on a log line for a replay. A clock
 *  that is wrong, or set back, gives a wrong answer: nothing here checks the clock. A time that cannot be read is
 *  outside. */
export function outsideWindow(w: Window, at: Date): string | null {
  const t = at.getTime();
  if (!Number.isFinite(t)) return R.windowEnded;
  if (w.from !== null && t < w.from) return R.windowNotBegun;
  if (w.until !== null && t >= w.until) return R.windowEnded;
  return null;
}

/** null when every host the shell text names is inside the scope, and nothing in it stands where a host cannot be
 *  read; otherwise the first reason it is marked, one of OUTSIDE_SCOPE. A value that is not text is marked: it
 *  cannot be read. `opts.file` lets a script file the text starts be read too (src/shell.ts). */
export function outsideScope(command: unknown, scope: Scope, opts: ShellOptions = {}): string | null {
  if (typeof command !== "string") return R.notText;
  try {
    for (const f of read(command, opts)) {
      const why = judge(scope, f);
      if (why) return why;
    }
    return null;
  } catch {
    return R.unreadable; // the reader failed on it: in doubt, marked
  }
}

/** For a tool that is given a URL (WebFetch's `url`, an MCP tool's): null when the URL's host is inside the scope;
 *  otherwise the reason it is marked, one of OUTSIDE_SCOPE. A fetch always has a target, so here a value with no
 *  host is marked, where a shell command that names none is not. Marked, each with the last sentence of the set:
 *  a value that is not text; an empty one; one with a space, a tab, a line break or a control character anywhere in
 *  it (the programs that read URLs take some of these out and read on); a URL with no host (`file:///x`,
 *  `//host/x`); a host that is not a plain name or an address in four decimal parts (a backslash, a percent sign,
 *  a letter outside a to z, a short or hexadecimal address); a range. The host is what stands after the last `@`
 *  and before the port, as in a shell command. A value with no scheme is read as a URL without one
 *  (`app.client.test/x`). A list of URLs is inside the scope when every one of them is; an empty list is marked.
 *  It reads the text of the URL. It does not see where a redirect leads, and it reads no other argument. */
export function outsideScopeUrl(value: unknown, scope: Scope): string | null {
  const list: unknown[] = Array.isArray(value) ? value : [value];
  if (list.length === 0) return R.url;
  try {
    for (const v of list) {
      if (typeof v !== "string" || v === "" || /[\s\u0000-\u001f\u007f-\u009f]/.test(v)) return R.url;
      const found = target(v);
      if (found.length !== 1 || typeof found[0] === "string") return R.url;
      let f = found[0];
      if ("v4" in f ? f.v4[0] !== f.v4[1] : "v6" in f ? f.v6[0] !== f.v6[1] : false) return R.url; // a range is not a host
      // The port: the one the URL writes, else its scheme's. A tool may take an http URL to https before it asks
      // (Claude Code's WebFetch says it does), so an http URL with no port is held to both 80 and 443.
      if (f.reach === undefined && f.byScheme !== undefined) f = { ...f, reach: f.byScheme === 80 ? [[80, 80], [443, 443]] : [[f.byScheme, f.byScheme]] };
      const why = judge(scope, f);
      if (why) return why;
    }
    return null;
  } catch {
    return R.url; // the reader failed on it: in doubt, marked
  }
}

/** The hosts a shell text names, as text, and the reasons it would be marked for whatever the scope: for a test or
 *  a report that wants to show what the rule read. Addresses are written `lowest-highest` when they are a range. */
export function namedHosts(command: string, opts: ShellOptions = {}): string[] {
  const v4 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
  return read(command, opts).map((f) => (typeof f === "string" ? `(${f})` : "name" in f ? f.name : "v4" in f ? (f.v4[0] === f.v4[1] ? v4(f.v4[0]) : `${v4(f.v4[0])}-${v4(f.v4[1])}`) : f.v6[0] === f.v6[1] ? `v6:${f.v6[0].toString(16)}` : `v6:${f.v6[0].toString(16)}-${f.v6[1].toString(16)}`));
}
