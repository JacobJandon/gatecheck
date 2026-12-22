// A shell command line, read as the commands it would start.
//
// A rule that looks for "rm" in the text of a command line is wrong in two ways: it holds `grep "rm -rf" notes.txt`,
// where the words are data, and it misses `bash -c "rm -rf build"`, where they are a command inside a quoted string.
// This reader splits a line into the simple commands a shell would run and gives each back as its words, so a rule
// can ask "does any command here start with rm" and get the right answer for both.
//
// It reads: `;` `&&` `||` `|` `&` and new lines; 'single' and "double" quotes, $'...' and backslashes; comments;
// `$( ... )`, backticks and `<( ... )` at any depth, also inside double quotes; `( ... )` and `{ ...; }`; redirections
// (the file after `>` is not a command); here-documents (the body is data, unless it is fed to a shell, or written to
// a file that a later command in the same text starts; in a body whose tag is not quoted, `<<EOF`, the substitutions
// are read, because the shell runs them); variable
// assignments in front of a command; the words `if then else elif do while until time !`; the wrappers `sudo doas env
// nohup nice time timeout command exec builtin stdbuf setsid ionice xargs watch` (the wrapped command is given as a
// command of its own, and so is the whole line); `bash -c`, `sh -c` and the like, also behind another program
// (`docker run img sh -c "..."`, `su -c "..."`), `eval`, `ssh host ...`, and `find ... -exec ... ;` (the text or the
// words inside are read as commands); a command line held in one word behind `parallel`, `tmux`, `watch`, `env -S`,
// `sudo -s`, and behind any program's `-c` or `--command` when the word has a space in it (`script -c`, `flock -c`,
// `runuser -c`).
//
// Since 5 December 2026 it also reads three things it used to miss:
//   - a variable or an alias set in the same text (`r=rm; $r build`, `alias x='rm -rf build'; x`, `for c in rm ls; do
//     $c x; done`): each value the text gives the name is tried. A name set nowhere in the text (it comes from the
//     environment) cannot be known: the command is given back as `$NAME ...`, so a rule can hold it;
//   - a script file a command starts (`sh ./cleanup.sh`, `./cleanup.sh`, `source x`, `npm run clean`), when the caller
//     hands in a way to read files: the hook reads the file as it is on disk at that moment, the replay uses what an
//     earlier call in the same log wrote. Without that, a script file is still not followed;
//   - code handed to another language (`python -c`, `node -e`, `perl -e`, `ruby -e`, `php -r`, a here-document fed to
//     one, or a file one is started with). The code is NOT parsed as that language. It is searched for the calls that
//     start a shell command (`os.system("...")`, `subprocess.run([...])`, `execSync("...")`, backticks) and what they
//     start is read as commands; and for a short list of calls that delete, fetch, stop a process or change
//     permissions (`shutil.rmtree`, `fs.rmSync`, `requests.get`, `os.kill`...), each given back as the shell command
//     that does the same (`rm`, `curl`, `kill`, `chmod`), so the same rules hold it.
//
// It is still not a shell. It does not expand globs, it does not know a variable set outside the text, it does not
// see a call built while the code runs (`getattr(os, "sys" + "tem")`, base64, `eval`), a library call that is not on
// its list, a compiled program, or a Makefile's recipes; and a file can change between the moment it is read and the
// moment it runs. Where it cannot tell, it keeps the words it has: a line it reads badly is still given back as one
// command, never dropped.
//
// Since 13 December 2026 it also gives, for a rule that lets through only what reads (src/read-only.ts,
// `shellParts`): the files a command's output is sent to, how many here-documents the text holds, and for each word
// whether the shell would fill it in or expand it (a variable, a substitution, a pattern, braces), so that its final
// text is not known from the text read. Four things it used to drop are kept for that rule and for every other:
// `> file` with no command in front of it, `>& file` with a space, `<> file` (opened for writing too), and a command
// substitution inside `$(( ... ))` or `${name:-...}`.

/** Commands inside commands (`bash -c`, `$( ... )`, a script file, an alias) are followed this many levels down. */
const MAX_DEPTH = 8;
/** At most this many script files are read for one command line. */
const MAX_FILES = 16;
/** At most this many values are kept for one variable, and this many ways of filling in one command. */
const MAX_VALUES = 4;
const MAX_WAYS = 8;
/** The same two, for a caller that takes a variable that is not filled in (`unknown`). */
const MANY_WAYS = 48;

/** Where the reader stopped reading before the end of what the text would run:
 *   - "depth": a command inside a command, deeper than MAX_DEPTH levels, was not read;
 *   - "files": a script file past the first MAX_FILES was not read;
 *   - "values": a variable was given more values than are kept (MAX_VALUES; MAX_WAYS for the words of a `for`), or a
 *     command had more ways of being filled in than are tried (MAX_WAYS), so a value was never put in its place. */
export type ShellStop = "depth" | "files" | "values";

export interface ShellOptions {
  /** Gives the text of a file a command starts, or null when it cannot (no such file, too big, not text). Without it
   *  script files are not followed. The reader may ask for a path relative to a `cd` earlier in the same text. */
  file?: (path: string) => string | null;
  /** With more values than are tried, one more way keeps the variable as it is written (`$f`), and the reader does not
   *  stop: for a rule that reads a word with an unknown part by itself. More values are kept and tried then. */
  unknown?: boolean;
  /** Told each time the reader stops before the end (ShellStop). The commands it gives back are then not all the
   *  text would start: a rule that must not miss one has to treat the whole text as not read. Without it the reader
   *  stops without a word, as it always did. */
  stopped?: (where: ShellStop) => void;
  /** Told every file a command's input is taken from or its output is sent to (`< file`, `> file`, `<> file`),
   *  with the quotes taken off and the variables set in the same text filled in, once for each value. For a rule
   *  that must know what is opened: bash opens a connection for a file named /dev/tcp/host/port. */
  opened?: (file: string) => void;
  /** Told each text that a command of the line hands to a shell to read (`bash -c`, `eval`, a here-document of a
   *  shell, `echo '...' | sh`) and each substitution, as text: for a rule that reads commands as they are written
   *  (`shellParts`) and must not miss one written inside another. */
  nested?: (text: string) => void;
  /** Told, for every ssh command that is given a command for the host it connects to, the words of the ssh
   *  command and the commands read out of what it is given: those run on that host and not on this machine. */
  far?: (ssh: string[], commands: string[][]) => void;
}

interface Ctx {
  opts: ShellOptions;
  /** Every value the text read so far gives a variable. */
  vars: Map<string, string[]>;
  aliases: Map<string, string>;
  /** The folder a `cd` earlier in the text moved to, when it was written out. */
  cd: string | null;
  budget: { files: number };
}
const sub = (c: Ctx): Ctx => ({ ...c, vars: new Map([...c.vars].map(([k, v]) => [k, [...v]])), aliases: new Map(c.aliases) });

// A variable the shell would fill in is kept in a word between two marks until the values are known: U for one
// outside quotes (its value is split into words), Q for one inside double quotes. '$r' in single quotes is plain text
// and gets no mark.
const U = "\uE000";
const Q = "\uE002";
const END = "\uE001";
const MARK = /[\uE000\uE002]([A-Za-z_][A-Za-z0-9_]*)\uE001/g;
const WHOLE = /^\uE000([A-Za-z_][A-Za-z0-9_]*)\uE001$/;
const restore = (w: string): string => w.replace(MARK, (_all, name: string) => "$" + name);

interface Simple {
  words: string[];
  /** For each word: the shell fills it in or expands it, so what it ends up as is not known from the text. */
  open: boolean[];
  /** For each word: a pattern or braces stand in it outside quotes, so the shell looks it up on the disk. */
  glob: boolean[];
  /** The bodies of the here-documents this command reads. */
  here: string[];
  /** The files this command's output is sent to (`> file`, `>> file`). */
  out: string[];
  /** The files its input is taken from (`< file`). */
  in: string[];
  /** What stands between the brackets of each array it sets (`files=(config/*.json)`), as text. */
  arrays: string[];
  /** A "(" stands in front of it: it is the first command of a group. */
  group: boolean;
  /** What ended it: "|" hands its output to the next command; ")|" is a group whose output is handed on; "&&" and
   *  "||" go on by how it ended; "&" leaves it running. */
  sep: string;
}

const KEYWORDS = new Set(["if", "then", "else", "elif", "do", "while", "until", "time", "!", "{", "}", "fi", "done", "esac"]);
const SKIP_WHOLE = new Set(["for", "case", "select"]);
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "fish", "ash"]);
/** Database clients that take a statement on their line with `-c`. */
const SQL_CLIENTS = new Set(["psql", "duckdb"]);
/** Wrappers that run the command that follows. The value lists the options that take a value of their own. */
const WRAPPERS: Record<string, { valued: string[]; positional?: number }> = {
  sudo: { valued: ["-u", "-g", "-h", "-p", "-C", "-D", "-R", "-T", "-U", "--user", "--group", "--host", "--prompt", "--chdir"] },
  doas: { valued: ["-u", "-C"] },
  env: { valued: ["-u", "--unset", "-C", "--chdir", "-S", "--split-string"] },
  nohup: { valued: [] },
  nice: { valued: ["-n", "--adjustment"] },
  ionice: { valued: ["-c", "-n", "-p"] },
  time: { valued: ["-f", "-o"] },
  timeout: { valued: ["-s", "--signal", "-k", "--kill-after"], positional: 1 },
  command: { valued: [] },
  exec: { valued: ["-a"] },
  builtin: { valued: [] },
  stdbuf: { valued: ["-i", "-o", "-e"] },
  setsid: { valued: [] },
  strace: { valued: ["-e", "-o", "-p", "-s", "-u", "-E", "-P", "-O", "-S", "-X", "-b", "-a", "-I"] },
  ltrace: { valued: ["-e", "-o", "-p", "-s", "-u", "-a", "-n", "-l", "-x", "-F"] },
  flock: { valued: ["-w", "--timeout", "--wait", "-E", "--conflict-exit-code"], positional: 1 },
  taskset: { valued: [], positional: 1 },
  chrt: { valued: ["-T", "-P", "-D", "--sched-runtime", "--sched-period", "--sched-deadline"], positional: 1 },
  setpriv: { valued: ["--reuid", "--regid", "--groups", "--securebits", "--pdeathsig", "--inh-caps", "--ambient-caps", "--bounding-set"] },
  prlimit: { valued: ["-p", "--pid"] },
  unshare: { valued: ["-S", "-G", "--setuid", "--setgid"] },
  "systemd-run": { valued: ["-p", "--property", "-u", "--unit", "--slice", "-E", "--setenv", "--uid", "--gid"] },
  caffeinate: { valued: ["-t", "-w"] },
  unbuffer: { valued: [] },
  chronic: { valued: [] },
  valgrind: { valued: [] },
  faketime: { valued: ["-f"], positional: 1 },
  xargs: { valued: ["-I", "-i", "-n", "-P", "-L", "-l", "-d", "-E", "-e", "-s", "-a", "--max-args", "--max-procs", "--replace", "--delimiter", "--arg-file"] },
  watch: { valued: ["-n", "--interval", "-d"] },
};
const PARALLEL_VALUED = new Set(["-j", "--jobs", "-P", "--max-procs", "-a", "--arg-file", "-S", "--sshlogin", "--slf", "--sshloginfile", "-I", "-N", "-n", "--max-args", "-L", "-l", "--max-lines", "--colsep", "-C", "-d", "--delimiter", "-E", "--delay", "--timeout", "--retries", "--joblog", "--results", "--tagstring", "--tmpdir", "--workdir", "--wd", "--halt", "--load", "--memfree", "--nice", "--env", "--rpl"]);
const TMUX_VALUED = new Set(["-t", "-s", "-n", "-c", "-x", "-y", "-F", "-e", "-f", "-L", "-S", "-T", "-l", "-p"]);
const SSH_VALUED = new Set(["-b", "-c", "-D", "-E", "-e", "-F", "-I", "-i", "-J", "-L", "-l", "-m", "-O", "-o", "-p", "-Q", "-R", "-S", "-W", "-w"]);

/** `${name@P}`: the shell fills the variable's value in as it does a prompt, and runs every `$( ... )` in it. The
 *  value is text to the reader (`x='$(nmap evil.test)'`), so what runs is not known: the reader gives a command
 *  whose program is not known in its place. */
const PROMPT = /^\$\{!?[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]}]*\])?@P\}/;
/** Splits shell text into simple commands. Substitutions found on the way are added to `inner` as text to read. */
function split(text: string, inner: string[], info: { here: number; pipes: number } = { here: 0, pipes: 0 }): Simple[] {
  const out: Simple[] = [];
  let words: string[] = [];
  let opens: boolean[] = [], globs: boolean[] = [];
  let word = "";
  let has = false; // a word is open (it may be empty: "")
  let plain = true; // the open word has no quoted part
  let filled = false; // the shell fills the open word in or expands it: a variable, a substitution, a pattern, braces
  let globbed = false; // a pattern or braces stand in the open word outside quotes
  let redirect = false; // the next word is the file of a redirection
  let writes = false; // that redirection writes the file
  let string = false; // it is a here-string (`<<< word`): the word is the command's input
  const waiting: { tag: string; strip: boolean; quoted: boolean; into: Simple | null }[] = [];
  let current: Simple = { words, open: opens, glob: globs, here: [], out: [], in: [], arrays: [], group: false, sep: "" };
  let i = 0;
  const n = text.length;

  const endWord = () => {
    if (!has) return;
    if (redirect) {
      redirect = false;
      // A here-string is the command's input, like the body of a here-document. Any other word here is a file.
      if (string) current.here.push(word);
      else if (writes) current.out.push(word);
      else current.in.push(word);
      string = false;
    } else {
      words.push(word);
      opens.push(filled);
      globs.push(globbed);
    }
    word = "";
    has = false;
    plain = true;
    filled = globbed = false;
  };
  const endCommand = (sep = "") => {
    endWord();
    redirect = false;
    string = false;
    // A command with no words still counts when it writes a file: `> file` alone empties the file.
    if (words.length > 0 || current.here.length > 0 || current.out.length > 0 || current.in.length > 0) {
      current.sep = sep;
      out.push(current);
    } else if (sep === "|" && out.at(-1)?.sep === ")") out.at(-1)!.sep = ")|";
    for (const w of waiting) if (w.into === null) w.into = current;
    words = [];
    opens = [];
    globs = [];
    current = { words, open: opens, glob: globs, here: [], out: [], in: [], arrays: [], group: false, sep: "" };
  };
  /** Reads a balanced `( ... )` that starts after position `from` (the opening bracket is already passed). */
  const balanced = (from: number): [string, number] => {
    let depth = 1;
    let cases = 0; // `case` ... `esac` open at this level: the `)` after a pattern of one does not close the bracket
    let j = from;
    while (j < n) {
      const c = text[j];
      const starts = j === from || /[\s;&|(]/.test(text[j - 1]);
      if (starts && text.startsWith("case", j) && /\s/.test(text[j + 4] ?? "")) {
        cases++;
        j += 4;
      } else if (starts && cases > 0 && text.startsWith("esac", j) && (j + 4 >= n || /[\s;&|)]/.test(text[j + 4]))) {
        cases--;
        j += 4;
      } else if (c === "\\") j += 2;
      else if (c === "'") {
        const e = text.indexOf("'", j + 1);
        j = e < 0 ? n : e + 1;
      } else if (c === '"') {
        j++;
        while (j < n && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
        j++;
      } else if (c === "(") {
        depth++;
        j++;
      } else if (c === ")") {
        if (depth === 1 && cases > 0) {
          j++; // `case x in x) ...`: it ends the pattern
          continue;
        }
        depth--;
        if (depth === 0) return [text.slice(from, j), j + 1];
        j++;
      } else j++;
    }
    return [text.slice(from), n];
  };
  const backtick = (from: number): [string, number] => {
    let j = from;
    let body = "";
    while (j < n && text[j] !== "`") {
      if (text[j] === "\\" && j + 1 < n) {
        body += text[j + 1];
        j += 2;
      } else body += text[j++];
    }
    return [body, j + 1];
  };
  /** The command substitutions inside a stretch that is kept as text (`$(( ... ))`, `${name:-...}`): they still run,
   *  so each is added to `inner`. Reads from `from` until `stop` says to, and returns where it stopped. */
  const within = (from: number, stop: (j: number) => boolean): number => {
    let j = from;
    while (j < n && !stop(j)) {
      if (text[j] === "\\") j += 2;
      else if (text[j] === "$" && text[j + 1] === "(") j = dollar(j)[1];
      else if (text[j] === "`") {
        const [body, next] = backtick(j + 1);
        inner.push(body);
        j = next;
      } else j++;
    }
    return Math.min(j, n);
  };
  /** `$(` at position `at`: a command substitution, whose text is added to `inner`, or arithmetic, `$(( ... ))`,
   *  which is a number and no command (a command substitution inside it still runs, and is added). It is arithmetic
   *  only when the two brackets that open it are closed by two that stand together: `$((echo a); curl x)` opens a
   *  group inside a substitution, and the shell runs both commands. Gives what to put in the word, and where the
   *  text goes on. */
  function dollar(at: number): [string, number] {
    const [body, next] = balanced(at + 2);
    if (text[at + 2] === "(") {
      const [, close] = balanced(at + 3);
      if (close === next - 1 || close >= n) {
        within(at + 3, (j) => j >= close - 1);
        return [text.slice(at, next), next];
      }
    }
    inner.push(body);
    return ["$(...)", next];
  }

  while (i < n) {
    const c = text[i];
    if (c === "\n") {
      endCommand();
      i++;
      // The bodies of the here-documents opened on the line that just ended.
      while (waiting.length > 0) {
        const w = waiting.shift()!;
        const lines: string[] = [];
        const from = i;
        let to = i;
        while (i < n) {
          const e = text.indexOf("\n", i);
          const line = text.slice(i, e < 0 ? n : e);
          i = e < 0 ? n : e + 1;
          if ((w.strip ? line.replace(/^\t+/, "") : line) === w.tag) break;
          lines.push(line);
          to = i;
        }
        (w.into ?? current).here.push(lines.join("\n"));
        // A body whose tag is written with no quote and no backslash (`<<EOF`) is filled in by the shell before the
        // command gets it: a `$( ... )` or a backtick in it runs. With any quoting of the tag (`<<'EOF'`, `<<"EOF"`,
        // `<<\EOF`) the body is data and nothing in it runs.
        if (!w.quoted) within(from, (j) => j >= to);
      }
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") {
      endWord();
      i++;
      continue;
    }
    if (c === "\\") {
      if (text[i + 1] === "\n") i += 2; // a line that goes on
      else {
        // An escaped character is part of a word, and the word is no longer plain: `\;` is not a separator.
        word += text[i + 1] ?? "";
        has = true;
        plain = false;
        i += 2;
      }
      continue;
    }
    if (c === "'") {
      const e = text.indexOf("'", i + 1);
      word += text.slice(i + 1, e < 0 ? n : e);
      has = true;
      plain = false;
      i = e < 0 ? n : e + 1;
      continue;
    }
    if (c === "$" && text[i + 1] === "'") {
      let j = i + 2;
      while (j < n && text[j] !== "'") {
        if (text[j] === "\\" && j + 1 < n) {
          const x = text[j + 1];
          // A character written as a number: \x41, \101, \u0041, \U00000041.
          const wide = x === "U" ? /^[0-9a-fA-F]{1,8}/.exec(text.slice(j + 2, j + 10)) : null;
          if (wide && parseInt(wide[0], 16) <= 0x10ffff) {
            word += String.fromCodePoint(parseInt(wide[0], 16));
            j += wide[0].length + 2;
            continue;
          }
          const code = x === "x" ? /^[0-9a-fA-F]{1,2}/.exec(text.slice(j + 2, j + 4)) : x === "u" ? /^[0-9a-fA-F]{1,4}/.exec(text.slice(j + 2, j + 6)) : /[0-7]/.test(x) ? /^[0-7]{1,3}/.exec(text.slice(j + 1, j + 4)) : null;
          if (code) {
            word += String.fromCharCode(parseInt(code[0], x === "x" || x === "u" ? 16 : 8));
            j += code[0].length + (x === "x" || x === "u" ? 2 : 1);
          } else {
            word += x === "n" ? "\n" : x === "t" ? "\t" : x;
            j += 2;
          }
        } else word += text[j++];
      }
      has = true;
      plain = false;
      filled = true; // not every escape is decoded here (\cX), so the word is not known for sure
      i = j + 1;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < n && text[j] !== '"') {
        if (text[j] === "\\" && j + 1 < n) {
          word += '"\\$`\n'.includes(text[j + 1]) ? (text[j + 1] === "\n" ? "" : text[j + 1]) : "\\" + text[j + 1];
          j += 2;
        } else if (text[j] === "$" && text[j + 1] === "(") {
          const [piece, next] = dollar(j);
          word += piece;
          filled = true;
          j = next;
        } else if (text[j] === "`") {
          const [body, next] = backtick(j + 1);
          inner.push(body);
          word += "$(...)";
          filled = true;
          j = next;
        } else if (text[j] === "$" && /[A-Za-z_]/.test(text[j + 1] ?? "")) {
          let k = j + 1;
          while (k < n && /[A-Za-z0-9_]/.test(text[k])) k++;
          word += Q + text.slice(j + 1, k) + END;
          filled = true;
          j = k;
        } else if (text[j] === "$" && text[j + 1] === "{" && /^\{[A-Za-z_][A-Za-z0-9_]*\}/.test(text.slice(j + 1, j + 80))) {
          const e = text.indexOf("}", j + 2);
          word += Q + text.slice(j + 2, e) + END;
          filled = true;
          j = e + 1;
        } else {
          if (text[j] === "$") filled = true; // "$1", "$@", "${name:-x}", "$((1+2))": filled in inside the quotes too
          if (PROMPT.test(text.slice(j, j + 80))) inner.push(UNKNOWN);
          word += text[j++];
        }
      }
      has = true;
      plain = false;
      i = j + 1;
      continue;
    }
    if (c === "`") {
      const [body, next] = backtick(i + 1);
      inner.push(body);
      word += "$(...)";
      has = true;
      filled = true;
      i = next;
      continue;
    }
    if (c === "$" && text[i + 1] === "(") {
      const [piece, next] = dollar(i);
      word += piece;
      has = true;
      filled = true;
      i = next;
      continue;
    }
    if (c === "$" && text[i + 1] === "{") {
      const e = text.indexOf("}", i + 2);
      const name = e < 0 ? "" : text.slice(i + 2, e);
      has = true;
      filled = true;
      // ${name} is a variable to fill in; ${name:-x}, ${#name} and the like are kept as text. A command
      // substitution inside one (`${name:-$(...)}`) still runs.
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
        word += U + name + END;
        i = e + 1;
      } else {
        if (PROMPT.test(text.slice(i, i + 80))) inner.push(UNKNOWN);
        const end = Math.min(n, within(i + 2, (j) => text[j] === "}") + 1);
        word += text.slice(i, end);
        i = end;
      }
      continue;
    }
    if (c === "$" && /[A-Za-z_]/.test(text[i + 1] ?? "")) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(text[j])) j++;
      word += U + text.slice(i + 1, j) + END;
      has = true;
      filled = true;
      i = j;
      continue;
    }
    if ((c === "<" || c === ">") && text[i + 1] === "(") {
      const [body, next] = balanced(i + 2);
      inner.push(body);
      word += "<(...)";
      has = true;
      filled = true;
      i = next;
      continue;
    }
    if (c === "#" && !has) {
      const e = text.indexOf("\n", i);
      i = e < 0 ? n : e;
      continue;
    }
    if (c === "<" && text[i + 1] === "<" && text[i + 2] !== "<") {
      // A here-document: <<TAG, <<-TAG, <<'TAG', <<"TAG". The body starts after this line.
      if (has && plain && /^\d+$/.test(word)) {
        word = "";
        has = false;
      }
      endWord();
      info.here++;
      let j = i + 2;
      const strip = text[j] === "-";
      if (strip) j++;
      while (text[j] === " " || text[j] === "\t") j++;
      let tag = "";
      let quoted = false;
      while (j < n && !/[\s;&|<>()]/.test(text[j])) {
        if (text[j] === "'" || text[j] === '"') {
          const e = text.indexOf(text[j], j + 1);
          tag += text.slice(j + 1, e < 0 ? n : e);
          j = e < 0 ? n : e + 1;
          quoted = true;
        } else if (text[j] === "\\") {
          tag += text[j + 1] ?? "";
          j += 2;
          quoted = true;
        } else tag += text[j++];
      }
      if (tag) waiting.push({ tag, strip, quoted, into: current });
      i = j;
      continue;
    }
    if (c === "<" || c === ">") {
      // A redirection. A file-descriptor number just before it is not a word of the command.
      if (has && plain && /^\d+$/.test(word)) {
        word = "";
        has = false;
      }
      endWord();
      let j = i + 1;
      writes = c === ">" || text[i + 1] === ">"; // `<> file` opens the file for writing too, and makes it
      string = text[i] === "<" && text.startsWith("<<", i + 1);
      if (string) j = i + 3; // <<< a here-string: the next word is the command's input
      else while (text[j] === ">" || text[j] === "|") j++;
      if (text[j] === "&") {
        // >&2, <&3, >&- : the target is a descriptor, not a file. Anything else after it is a file, also after a
        // space: `>& file` sends both streams to the file.
        j++;
        let k = j;
        while (text[k] === " " || text[k] === "\t") k++;
        let m = k;
        while (m < n && /[\d-]/.test(text[m])) m++;
        if (m > k && (m >= n || /[\s;&|()<>]/.test(text[m]))) j = m;
        else if (k < n && !/[\n;&|()<>]/.test(text[k])) {
          j = k;
          redirect = true; // >&file, >& file
        }
      } else redirect = true;
      i = j;
      continue;
    }
    if (c === "&" && text[i + 1] === ">") {
      endWord();
      i += text[i + 2] === ">" ? 3 : 2;
      redirect = true;
      writes = true;
      continue;
    }
    if (c === "(" && has && plain && /^[A-Za-z_][A-Za-z0-9_]*\+?=$/.test(word)) {
      // An array: `name=( words )`. Its words are values. They are still read as a command, as they always were,
      // because an array is a common way to keep one for later (`cmd=(rm -rf x); "${cmd[@]}"`); not when the first
      // of them is written with a pattern, braces, a variable or a substitution (`files=(*.sh)`, `lines=($(cat
      // f))`), which names no program. A substitution among them runs either way, and is read. The value is kept as one that is not known from the text, so
      // that `$name` after it is not taken for a word.
      const [body, next] = balanced(i + 1);
      current.arrays.push(body);
      if (/[*?[\]{}$`]/.test(body.trim().split(/\s+/)[0] ?? "")) within(i + 1, (j) => j >= next - 1);
      else inner.push(body);
      word += "$(...)";
      filled = true;
      i = next;
      continue;
    }
    if (c === "(" && text[i + 1] !== ")" && text[i + 1] !== "(" && (has ? !(plain && /^[A-Za-z_][A-Za-z0-9_]*\+?=/.test(word)) : words.length > 0 && !KEYWORDS.has(words.at(-1)!) && !["for", "case", "select", "function", "coproc", "[[", "in"].includes(words[0]) && !["in", "time", "coproc"].includes(words.at(-1)!))) {
      // A bracket inside a command's words: a pattern, as bash (`.@(env|x)`, `*(a)`) and zsh (`.(env|x)`, `*(D)`,
      // `(#i).ENV`) read it. In any other shell it is a mistake and nothing runs. It is kept in the word, and the word
      // is one the shell expands. What stands in it is also read as a command, as it always was.
      const [body, next] = balanced(i + 1);
      inner.push(body);
      word += text.slice(i, next);
      has = true;
      filled = globbed = true;
      i = next;
      continue;
    }
    if (c === ";" || c === "&" || c === "|" || c === "(" || c === ")") {
      const alone = words.length === 0 && !has;
      endCommand(c === "|" && text[i + 1] === "|" ? "||" : c === "&" && text[i + 1] === "&" ? "&&" : c);
      if (c === "(" && alone) current.group = true;
      if (c === "|" && text[i + 1] !== "|") info.pipes++; // `|` and `|&`: a command's output is another's input
      i++;
      while (i < n && (text[i] === c || (c === "|" && text[i] === "&")) && c !== "(" && c !== ")") i++;
      continue;
    }
    // A character the shell expands outside quotes: a pattern (`*`, `?`, `[`), braces (`{a,b}`, `{1..3}`; not a
    // plain `{}`, `{1}` or `{upstream}`, which stay as written, and not the word `{` that opens a block), or a `$`
    // that no case above took (`$1`, `$@`, `$?`).
    if (c === "*" || c === "?" || c === "[" || c === "$" || (c === "{" && !/^\{([A-Za-z0-9_-]*\}|\s|$)/.test(text.slice(i, i + 64)))) {
      filled = true;
      if (c !== "$") globbed = true;
    }
    word += c;
    has = true;
    i++;
  }
  endCommand();
  for (const w of waiting) (w.into ?? current).here.push(""); // a here-document that never got its body
  return out;
}

/** The index of the first word after a wrapper's own options, or -1 when nothing follows. */
function afterOptions(words: string[], from: number, valued: string[], positional = 0): number {
  let i = from;
  while (i < words.length) {
    const w = words[i];
    if (w === "--") {
      i++;
      break;
    }
    if (!w.startsWith("-") || w === "-") break;
    if (valued.includes(w)) i += 2;
    else i++;
  }
  i += positional;
  return i < words.length ? i : -1;
}

const NAME_EQ = /^([A-Za-z_][A-Za-z0-9_]*)\+?=([\s\S]*)$/;
const DECL = new Set(["export", "declare", "local", "readonly", "typeset"]);
const base = (w: string) => w.replace(/^.*\//, "");
const sameFile = (a: string, b: string) => a === b || a === `./${b}` || b === `./${a}`;
const quote = (w: string) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(w) ? w : `'${w.replace(/'/g, `'\\''`)}'`);

/** The words of one command with its variables filled in: one list for every way the values known so far allow. A
 *  variable with no known value is written back as `$name`. */
function expand(words: string[], vars: Map<string, string[]>, opts: ShellOptions = {}): string[][] {
  const most = opts.unknown ? MANY_WAYS : MAX_WAYS;
  let more = false;
  const names: string[] = [];
  for (const w of words) for (const m of w.matchAll(MARK)) if (vars.has(m[1]) && !names.includes(m[1])) names.push(m[1]);
  if (names.length === 0) return [words.map(restore)];
  let ways: Map<string, string>[] = [new Map()];
  for (const name of names) {
    const next: Map<string, string>[] = [];
    for (const way of ways)
      for (const v of vars.get(name)!) {
        if (next.length < most) next.push(new Map(way).set(name, v));
        else if (opts.unknown) more = true;
        else opts.stopped?.("values"); // a way of filling the command in that is not tried
      }
    ways = next;
  }
  if (more) ways.push(new Map());
  return ways.map((way) => {
    const out: string[] = [];
    for (const w of words) {
      const whole = WHOLE.exec(w);
      // Outside quotes the value is split into words, as the shell does: c="rm -rf"; $c build
      if (whole && way.has(whole[1])) out.push(...way.get(whole[1])!.split(/\s+/).filter(Boolean));
      else out.push(w.replace(MARK, (_all, name: string) => way.get(name) ?? "$" + name));
    }
    return out;
  });
}

/** What a command tells the reader for the commands after it: a variable's value, an alias, a change of folder. */
function note(words: string[], ctx: Ctx): void {
  let w = words;
  while (w.length > 0 && KEYWORDS.has(w[0])) w = w.slice(1); // `then x=rm`, `{ x=rm`
  if (w.length === 0) return;
  const set = (name: string, value: string, max = MAX_VALUES) => {
    const list = ctx.vars.get(name) ?? [];
    if (!list.includes(value)) {
      if (list.length < (ctx.opts.unknown ? MANY_WAYS : max)) list.push(value);
      else if (ctx.opts.unknown) void (list.includes(`$${name}`) || list.push(`$${name}`));
      else ctx.opts.stopped?.("values"); // a value that is not kept: no command is read with it
    }
    ctx.vars.set(name, list);
  };
  if (w[0] === "for" && w[2] === "in" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(w[1] ?? "")) {
    for (const v of w.slice(3)) set(w[1], v, MAX_WAYS);
    return;
  }
  if (w[0] === "alias") {
    for (const x of w.slice(1)) {
      const m = /^([^=\s]+)=([\s\S]*)$/.exec(x);
      if (m) ctx.aliases.set(m[1], m[2]);
    }
    return;
  }
  if (w[0] === "cd" || w[0] === "pushd") {
    const to = w.slice(1).find((x) => !x.startsWith("-"));
    if (to && !to.includes("$") && to !== "-") ctx.cd = to.startsWith("/") || to.startsWith("~") || !ctx.cd ? to : `${ctx.cd}/${to}`;
    return;
  }
  let i = 0;
  if (DECL.has(w[0])) {
    i = 1;
    while (i < w.length && w[i].startsWith("-")) i++;
  }
  const found: [string, string][] = [];
  for (; i < w.length; i++) {
    const m = NAME_EQ.exec(w[i]);
    if (m) found.push([m[1], m[2]]);
    else if (!(DECL.has(w[0]) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(w[i]))) return; // a command, not a list of assignments
  }
  for (const [name, value] of found) set(name, value);
}

/** The text of a file a command starts, looked for in the folder a `cd` in the same text moved to, then as written. */
function fileText(path: string, ctx: Ctx): string | null {
  // No way to read files, or a name that is not written out: the caller sees the command itself and its words, and
  // says what a file it could not read means to it (the scope rule marks a shell started with one).
  if (!ctx.opts.file || path === "" || path.includes("$")) return null;
  if (ctx.budget.files >= MAX_FILES) {
    ctx.opts.stopped?.("files");
    return null;
  }
  const tries = path.startsWith("/") || path.startsWith("~") || !ctx.cd ? [path] : [`${ctx.cd}/${path}`, path];
  for (const p of tries) {
    const t = ctx.opts.file(p);
    if (typeof t === "string") {
      ctx.budget.files++;
      return t;
    }
  }
  return null;
}

// ---- Code handed to another language. Searched, not parsed.

type Lang = "python" | "node" | "perl" | "ruby" | "php";
const langOf = (name: string): Lang | null =>
  /^(python[\d.]*|pypy[\d.]*|ipython\d*)$/.test(name) ? "python"
  : /^(node|nodejs|deno|bun|tsx|ts-node)$/.test(name) ? "node"
  : /^perl[\d.]*$/.test(name) ? "perl"
  : /^ruby[\d.]*$/.test(name) ? "ruby"
  : /^php[\d.]*$/.test(name) ? "php"
  : null;
const EXT: Record<string, Lang> = { py: "python", js: "node", mjs: "node", cjs: "node", ts: "node", pl: "perl", rb: "ruby", php: "php" };
/** The option that hands a program its code as the next word. */
const CODE_FLAG: Record<Lang, RegExp> = {
  python: /^-[A-Za-z]*c$/,
  node: /^(-e|--eval|-p|--print|-pe)$/,
  perl: /^-[A-Za-z0-9]*[eE]$/,
  ruby: /^-[A-Za-z]*e$/,
  php: /^-r$/,
};
/** Options that take a value of their own, so the word after them is not the script file. */
const LANG_VALUED: Record<Lang, string[]> = {
  python: ["-m", "-W", "-X", "-Q"],
  node: ["-r", "--require", "--import", "--loader", "--experimental-loader", "--env-file", "-C", "--conditions", "--input-type"],
  perl: ["-I", "-M", "-m"],
  ruby: ["-I", "-r", "-C"],
  php: ["-d", "-c", "-f"],
};
const DQ = `"((?:[^"\\\\]|\\\\[\\s\\S])*)"`;
const SQ = `'((?:[^'\\\\]|\\\\[\\s\\S])*)'`;
const BQ = "`((?:[^`\\\\]|\\\\[\\s\\S])*)`";
const STR = `(?:${DQ}|${SQ})`;
const unescape = (t: string) => t.replace(/\\([\s\S])/g, (_all, c: string) => (c === "n" ? "\n" : c === "t" ? "\t" : c));
const strings = (list: string): string[] => [...list.matchAll(new RegExp(STR, "g"))].map((m) => unescape(m[1] ?? m[2] ?? ""));

/** Calls that hand a text to a shell. The first group that matched is that text. */
const SHELL_CALLS: Record<Lang, RegExp[]> = {
  python: [new RegExp(`\\b(?:os\\.system|os\\.popen|subprocess\\.(?:run|call|check_call|check_output|Popen|getoutput|getstatusoutput)|commands\\.getoutput)\\(\\s*[frbuFRBU]{0,2}${STR}`, "g")],
  node: [new RegExp(`\\b(?:execSync|exec)\\(\\s*(?:${DQ}|${SQ}|${BQ})`, "g"), new RegExp(`\\$${BQ}`, "g")],
  perl: [new RegExp(`\\b(?:system|exec)\\b\\s*\\(?\\s*${STR}`, "g"), new RegExp(BQ, "g"), /\bqx\s*[({/]([^)}/]*)[)}/]/g],
  ruby: [new RegExp(`\\b(?:system|exec|spawn|IO\\.popen|Open3\\.\\w+)\\b\\s*\\(?\\s*${STR}`, "g"), new RegExp(BQ, "g"), /%x\s*[({[]([^)}\]]*)[)}\]]/g],
  php: [new RegExp(`\\b(?:shell_exec|exec|system|passthru|popen|proc_open)\\s*\\(\\s*${STR}`, "g"), new RegExp(BQ, "g")],
};
/** Calls that start a program from a list of words. Group 1 is the list, or groups 1 to 2 the program and group 3 its list. */
const LIST_CALLS: Partial<Record<Lang, RegExp[]>> = {
  python: [/\bsubprocess\.(?:run|call|check_call|check_output|Popen)\(\s*\[([^\]]*)\]/g, /\bos\.exec[lv]p?e?\(\s*((?:"[^"]*"|'[^']*')\s*,[^)]*)\)/g],
  node: [new RegExp(`\\b(?:spawnSync|spawn|execFileSync|execFile)\\(\\s*(${STR})(?:\\s*,\\s*\\[([^\\]]*)\\])?`, "g")],
};
/** python modules that open connections, as an import names them. `urllib.parse`, `asyncio` and `ssl` alone are not
 *  among them: the first two are used for much else, and what they open is searched for by its call. */
const PY_NET = "socket|socketserver|telnetlib\\d?|ftplib|smtplib|poplib|imaplib|nntplib|http\\.client|httplib2?|urllib\\.request|urllib2|urllib3|requests\\w*|httpx|aiohttp|paramiko|pycurl|websockets?|dns|scapy|nmap\\d?|xmlrpc|asyncssh|fabric|pexpect|impacket|treq|twisted|tornado|pymysql|psycopg\\d?|redis|pymongo|ldap\\d?|smbclient|mechanize|selenium|playwright";
/** node's own modules that open connections, and a few packages that do. */
const NODE_NET = "net|https?|http2|tls|dgram|dns(?:\\/promises)?|ws|ssh2|undici|axios|got|node-fetch|request|superagent|needle|socket\\.io-client|puppeteer|playwright";
/** Calls that do, inside the language, what the rules look for in a shell command. Each is given as the command
 *  that does the same. A list, and a search of the text: a string that only mentions the call is also found. It can
 *  never be complete: a language has more ways to open a connection than a list holds, and code can build a name
 *  while it runs (`getattr(__import__("so" + "cket"), ...)`), decode itself, or load a file that is not read. */
const NATIVE: Record<Lang, [RegExp, string][]> = {
  python: [
    [/\b(?:os\.(?:remove|unlink|rmdir|removedirs)|shutil\.rmtree|send2trash)\s*\(|\.(?:unlink|rmdir)\(\s*(?:missing_ok\s*=\s*\w+)?\s*\)/, "rm"],
    [/\b(?:urllib\.request|urllib2|urlopen\s*\(|urlretrieve\s*\(|requests\.(?:get|post|put|delete|head|patch|request|Session)\b|httpx\.|http\.client|aiohttp\.|socket\.\w|ftplib\.|smtplib\.|paramiko\.)/, "curl"],
    [new RegExp(`\\b(?:import|from)\\s+(?:[\\w.]+(?:\\s+as\\s+\\w+)?\\s*,\\s*)*(?:${PY_NET})\\b|\\bfrom\\s+urllib\\s+import\\s+[\\w, ]*\\brequest\\b|(?:__import__|import_module)\\s*\\(\\s*['"](?:${PY_NET})\\b`), "curl"],
    [/\basyncio\.(?:open_connection|start_server)\b|\.(?:create_connection|open_connection|wrap_socket|get_server_certificate)\s*\(/, "curl"],
    [/\b(?:os\.kill|os\.killpg|signal\.pthread_kill)\s*\(/, "kill"],
    [/\bos\.(?:chmod|chown|lchown)\s*\(/, "chmod"],
  ],
  node: [
    [/\b(?:rmSync|unlinkSync|rmdirSync)\s*\(|\b(?:fs|fsp|fsPromises|promises)\.(?:rm|unlink|rmdir)\s*\(|\brimraf\b/, "rm"],
    [/\bfetch\s*\(|\bhttps?\.(?:get|request)\s*\(|\baxios\b|\bgot\s*\(|\bundici\b|node-fetch|XMLHttpRequest|\b(?:net|tls|http2|dgram|dns|dnsPromises)\.\w+\s*\(|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b/, "curl"],
    [new RegExp(`(?:\\brequire|\\bimport|\\bgetBuiltinModule)\\s*\\(\\s*['"\`](?:node:)?(?:${NODE_NET})['"\`]|\\bfrom\\s+['"](?:node:)?(?:${NODE_NET})['"]|\\bimport\\s+['"](?:node:)?(?:${NODE_NET})['"]`), "curl"],
    [/\bDeno\.(?:connect|connectTls|resolveDns|listen)\b|\bBun\.(?:connect|fetch|listen)\b|\bprocess\.binding\b/, "curl"],
    [/\bprocess\.kill\s*\(/, "kill"],
    [/\b(?:chmodSync|chownSync)\s*\(|\b(?:fs|fsp|fsPromises|promises)\.(?:chmod|chown)\s*\(/, "chmod"],
  ],
  perl: [
    [/\b(?:unlink|rmdir|rmtree|remove_tree)\b/, "rm"],
    [/\b(?:LWP\b|HTTP::|IO::Socket|IO::Async|Net::\w+|Mojo::|WWW::|Furl\b|AnyEvent|POE::|Socket\b)|\b(?:socket|connect)\s*\(|\b(?:inet_aton|inet_pton|gethostbyname|getaddrinfo)\b/, "curl"],
    [/\bkill\b\s*\(?\s*['"\-\w]/, "kill"],
    [/\b(?:chmod|chown)\b/, "chmod"],
  ],
  ruby: [
    [/\b(?:File\.(?:delete|unlink)|FileUtils\.(?:rm|rm_r|rm_rf|rm_f|remove|remove_dir|remove_entry\w*|rmtree|rmdir)|Dir\.(?:rmdir|delete|unlink))\b/, "rm"],
    [/\b(?:Net::\w+|URI\.open|open-uri|OpenURI|Faraday|HTTParty|RestClient|Excon|Typhoeus|Mechanize|TCPSocket|UDPSocket|Socket|Addrinfo|Resolv)\b|\brequire\s+['"](?:socket|net\/[\w-]+|resolv|httparty|faraday|rest-client)['"]/, "curl"],
    [/\bProcess\.kill\b/, "kill"],
    [/\b(?:File|FileUtils)\.(?:chmod|chown|chmod_R|chown_R)\b/, "chmod"],
  ],
  php: [
    [/\b(?:unlink|rmdir)\s*\(/, "rm"],
    [/\b(?:curl_\w+|fsockopen|pfsockopen|stream_socket_client|socket_connect|socket_create|gethostbyname|gethostbynamel|dns_get_record|getmxrr|checkdnsrr|ftp_connect|ftp_ssl_connect|ssh2_connect|imap_open|ldap_connect|mysqli_connect|pg_connect)\s*\(|\bnew\s+(?:SoapClient|mysqli|PDO)\b|\b(?:file_get_contents|fopen|copy|readfile|file|get_headers|simplexml_load_file|getimagesize)\s*\(\s*['"](?:https?|ftps?|ssh2\.\w+|tcp|udp|ssl|tls):/, "curl"],
    [/\bposix_kill\s*\(/, "kill"],
    [/\b(?:chmod|chown|chgrp)\s*\(/, "chmod"],
  ],
};

/** What follows a text handed to a shell when the code adds to it while it runs. */
const BUILT: Record<Lang, RegExp> = {
  python: /^\s*(?:\+|%|\.format\b|\.join\b)/,
  node: /^\s*(?:\+|\.concat\b)/,
  perl: /^\s*\./,
  ruby: /^\s*(?:\+|<<|%)/,
  php: /^\s*\./,
};
/** Stands for a word that the code fills in while it runs. To a rule it is a variable the text does not set. */
const UNKNOWN = "$_";
/** Whether a list of words in code holds one that is not a string written out. */
const unknown = (list: string): boolean => /[\w$@]/.test(list.replace(new RegExp(STR, "g"), ""));

function scan(lang: Lang, code: string, depth: number, out: string[][], ctx: Ctx): void {
  if (depth >= MAX_DEPTH) return void ctx.opts.stopped?.("depth");
  for (const re of SHELL_CALLS[lang]) {
    for (const m of code.matchAll(re)) {
      const text = m.slice(1).find((g) => g !== undefined);
      if (!text) continue;
      const after = code.slice(m.index + m[0].length);
      // perl and ruby start a program from a list of words: `exec("nmap", "evil.test")`, `system("nmap", host)`.
      if ((lang === "perl" || lang === "ruby") && /^\s*,/.test(after) && !/\s/.test(text)) {
        const rest = /^[^;)]*/.exec(after)![0];
        unwrap([unescape(text), ...strings(rest), ...(unknown(rest) ? [UNKNOWN] : [])], [], depth + 1, out, ctx);
        continue;
      }
      // A command the code puts together while it runs (`os.system("nmap " + host)`, an f-string, `"nmap #{host}"`):
      // the part that is not written out is given as a variable the text does not set.
      const built = BUILT[lang].test(after) || (lang === "python" && /^[^"']*[fF][rR]?["']/.test(m[0].slice(m[0].indexOf("("))) && text.includes("{")) || (lang === "ruby" && text.includes("#{"));
      read((lang === "ruby" ? unescape(text).replace(/#\{[^}]*\}/g, UNKNOWN) : unescape(text)) + (built ? ` ${UNKNOWN}` : ""), depth + 1, out, sub(ctx));
    }
  }
  for (const re of LIST_CALLS[lang] ?? []) {
    for (const m of code.matchAll(re)) {
      const words = lang === "node" ? [...strings(m[1]), ...strings(m[4] ?? "")] : strings(m[1]);
      // A word of the list that is not written out (`["nmap", host]`) is given as a variable the text does not set.
      if (words.length > 0) unwrap([...words, ...(unknown(lang === "node" ? (m[4] ?? "") : m[1]) ? [UNKNOWN] : [])], [], depth + 1, out, ctx);
    }
  }
  for (const [re, command] of NATIVE[lang]) if (re.test(code)) out.push([command, `(in ${lang} code)`]);
}

/** A file a command starts: read as shell text, or searched as another language's code, by how it is started, then
 *  by its first line, then by its name. */
function runFile(path: string, depth: number, out: string[][], ctx: Ctx, as?: Lang | "sh", shared = false): void {
  if (depth >= MAX_DEPTH) return void ctx.opts.stopped?.("depth");
  const text = fileText(path, ctx);
  // Not there, not text or too big (a compiled program, a script the caller cannot give): not followed. The command
  // that starts it is still given, with its words.
  if (text === null) return;
  let kind: Lang | "sh" | null = as ?? null;
  if (kind === null) {
    const first = /^#!\s*(\S+)(?:[ \t]+(\S+))?/.exec(text);
    if (first) {
      const program = base(first[1]) === "env" ? (first[2] ?? "") : base(first[1]);
      kind = SHELLS.has(program) ? "sh" : langOf(program);
      if (kind === null) return; // a program we do not read (awk, make, expect): its file is not followed
    } else kind = EXT[/\.([A-Za-z0-9]+)$/.exec(path)?.[1] ?? ""] ?? "sh";
  }
  if (kind === "sh") read(text, depth + 1, out, shared ? ctx : sub(ctx));
  else scan(kind, text, depth, out, ctx);
}

/** For an ssh command: the word that names the host, and the command it is given for that host ("" when none). */
export function sshRemote(w: string[]): { host: string; command: string } | null {
  let i = 1;
  while (i < w.length && w[i].startsWith("-")) i += SSH_VALUED.has(w[i]) ? 2 : 1;
  return i < w.length ? { host: w[i], command: w.slice(i + 1).join(" ") } : null;
}

function unwrap(words: string[], here: string[], depth: number, out: string[][], ctx: Ctx): void {
  let w = words;
  // Assignments and keywords in front of the command.
  for (;;) {
    if (w.length === 0) break;
    if (w[0] === "time" && w[1] === "-p") w = w.slice(2);
    else if (/^[A-Za-z_][A-Za-z0-9_]*\+?=/.test(w[0]) || KEYWORDS.has(w[0])) w = w.slice(1);
    else break;
  }
  if (w.length === 0) return;
  if (SKIP_WHOLE.has(w[0])) return; // `for x in a b c`: a list of words, not a command
  if (w[0] === "function") {
    // `function name { body; }`: what follows the name on the same line is the first command of the body, and it
    // runs when the function is called. (`function name() { ... }` and `name() { ... }` are split at the brackets,
    // so their body is already a command of its own.) The call itself is not followed: the body is read once, with
    // `$1` and the like left as they are written.
    unwrap(w.slice(2), here, depth, out, ctx);
    return;
  }
  out.push(w);
  // At the last level a command is still given, with its words, and nothing it would start is followed. That is
  // said (`stopped`) where there was something to follow, and nowhere else.
  const deeper = (): boolean => depth < MAX_DEPTH || (ctx.opts.stopped?.("depth"), false);
  const alias = ctx.aliases.get(w[0]);
  if (alias !== undefined) {
    if (!deeper()) return;
    // An alias set earlier in the text. It is taken out while its own text is read, as a shell does.
    ctx.aliases.delete(w[0]);
    read([alias, ...w.slice(1).map(quote)].join(" "), depth + 1, out, ctx);
    ctx.aliases.set(w[0], alias);
    return;
  }
  const name = w[0].replace(/^.*\//, ""); // /usr/bin/sudo is sudo
  if (name === "command" && /^-[pvV]*[vV]/.test(w[1] ?? "")) return; // `command -v rg` says where a program is, and starts nothing
  const wrap = WRAPPERS[name];
  // `flock FILE -c 'command line'` hands the line to a shell: read further down, with every other `-c`.
  if (wrap && !(name === "flock" && w.some((x) => x === "-c" || x === "--command"))) {
    if (name === "env") {
      // env -S 'command line': the value is split into the command and its words. Also -iS, -S joined to its
      // value, and --split-string.
      for (let i = 1; i < w.length; i++) {
        const long = /^--split-string(?:=([\s\S]*))?$/.exec(w[i]);
        const short = long || w[i].startsWith("--") ? null : /^-[A-Za-z]*?S([\s\S]*)$/.exec(w[i]);
        if (!long && !short) continue;
        const joined = (long ?? short)![1];
        const line = joined ? [joined, ...w.slice(i + 1)] : w.slice(i + 1);
        if (line.length > 0 && deeper()) read(line.join(" "), depth + 1, out, sub(ctx));
        return;
      }
    }
    let at = afterOptions(w, 1, wrap.valued, wrap.positional);
    if (name === "env") while (at >= 0 && at < w.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[at])) at++;
    if (at >= 0 && at < w.length && deeper()) {
      // `watch` hands its words to a shell as one line. A wrapper given one word with spaces in it (`sudo -s 'nmap
      // x'`, `watch 'nmap x'`) was given a command line: read as one.
      if (name === "watch" || /\s/.test(w[at].trim())) read(w.slice(at).join(" "), depth + 1, out, sub(ctx));
      else unwrap(w.slice(at), here, depth + 1, out, ctx);
    }
    return;
  }
  if (name === "sg") {
    // sg [-] group [-c] 'command line': the words after the group are handed to a shell as one line.
    let i = 1;
    if (w[i] === "-") i++;
    i++; // the group
    if (w[i] === "-c") i++;
    if (i < w.length && deeper()) read(w.slice(i).join(" "), depth + 1, out, sub(ctx));
    return;
  }
  if (name === "parallel") {
    // parallel [options] command [words] [::: values]: the command, often one quoted word, is run by a shell once
    // for each value, with the value put in for `{}`, or after the command when it holds no `{}`. Values written
    // in the text after one `:::` are put in; values that come from its input, from a file (`::::`) or from more
    // than one list are not known, and `{}` is left in their place.
    let i = 1;
    while (i < w.length && w[i].startsWith("-")) i += PARALLEL_VALUED.has(w[i]) ? 2 : 1;
    let j = i;
    while (j < w.length && !/^:{3,4}\+?$/.test(w[j])) j++;
    if (j === i || !deeper()) return;
    const line = w.slice(i, j).join(" ");
    const values = w[j] === ":::" && !w.slice(j + 1).some((x) => /^:{3,4}\+?$/.test(x)) ? w.slice(j + 1) : null;
    const put = (value: string) => (line.includes("{}") ? line.split("{}").join(value) : `${line} ${value}`);
    if (values === null || values.length === 0) read(put("{}"), depth + 1, out, sub(ctx));
    else {
      if (values.length > MAX_WAYS) ctx.opts.stopped?.("values");
      for (const value of values.slice(0, MAX_WAYS)) read(put(quote(value)), depth + 1, out, sub(ctx));
    }
    return;
  }
  if (name === "tmux") {
    // tmux new -d 'command', send-keys 'command' Enter, run-shell 'command', split-window 'command': a word that
    // is not an option, after the name of the tmux command, is handed to a shell or typed into one.
    let seen = false;
    for (let i = 1; i < w.length; i++) {
      if (w[i].startsWith("-")) {
        if (TMUX_VALUED.has(w[i])) i++;
      } else if (!seen) seen = true;
      else if (w[i].trim() !== "" && w[i] !== ";" && deeper()) read(w[i], depth + 1, out, sub(ctx));
    }
    return;
  }
  if (SHELLS.has(name)) {
    // bash -c 'script' [name args...]; options may be joined: -lc, -ec.
    let script: string | null = null;
    let file: string | null = null;
    for (let i = 1; i < w.length; i++) {
      if (w[i] === "--") continue;
      if (/^-[A-Za-z]*c[A-Za-z]*$/.test(w[i]) && !w[i].startsWith("--")) {
        script = w[i + 1] ?? null;
        break;
      }
      if (w[i] === "-o" || w[i] === "-O" || w[i] === "+o" || w[i] === "+O") {
        i++;
        continue;
      }
      if (!w[i].startsWith("-") && !w[i].startsWith("+")) {
        file = w[i]; // a script file: read when the caller gave a way to read files
        break;
      }
    }
    if (script !== null) {
      if (deeper()) read(script, depth + 1, out, sub(ctx));
    } else if (file !== null) runFile(file, depth, out, ctx, "sh");
    else if (here.length > 0 && deeper()) for (const body of here) read(body, depth + 1, out, sub(ctx)); // a shell fed by a here-document
    return;
  }
  if (name === "trap") {
    // trap 'commands' SIGNAL ...: the first word is kept and run as commands when the signal comes, or when the
    // shell ends. `trap - INT`, `trap '' INT` and `trap -p` run nothing.
    const rest = w.slice(1).filter((x) => x !== "--" && !/^-[lp]+$/.test(x));
    if (rest.length > 1 && rest[0] !== "-" && rest[0].trim() !== "" && deeper()) read(rest[0], depth + 1, out, ctx);
    return;
  }
  if (name === "eval") {
    if (w.length > 1 && deeper()) read(w.slice(1).join(" "), depth + 1, out, ctx);
    return;
  }
  if ((name === "source" || name === ".") && w[1] !== undefined) {
    runFile(w[1], depth, out, ctx, "sh", true);
    return;
  }
  if (name === "ssh") {
    let i = 1;
    while (i < w.length && w[i].startsWith("-")) i += SSH_VALUED.has(w[i]) ? 2 : 1;
    if (i + 1 < w.length && deeper()) {
      const from = out.length;
      read(w.slice(i + 1).join(" "), depth + 1, out, sub(ctx));
      ctx.opts.far?.(w, out.slice(from));
    }
    // With no command given, what it is fed from a here-document or a here-string goes to the shell on the far
    // side: read as commands. With one, it is that command's input.
    else if (i + 1 >= w.length && here.length > 0 && deeper()) for (const body of here) read(body, depth + 1, out, sub(ctx));
    return;
  }
  const lang = langOf(name);
  if (lang) {
    // python -c "code", node -e "code", perl -e 'code'; or a file; or code on standard input from a here-document.
    let i = name === "deno" && w[1] === "eval" ? 2 : name === "deno" && w[1] === "run" ? 2 : name === "bun" && w[1] === "run" ? 2 : 1;
    if (name === "deno" && w[1] === "eval" && w[2] !== undefined) {
      scan(lang, w[w.length - 1], depth, out, ctx);
      return;
    }
    // Modules an option loads before the code: `perl -MLWP::Simple -e ...`, `ruby -rsocket -e ...`, `python3 -m ftplib`.
    const load = (module: string): void => scan(lang, lang === "perl" ? `use ${module.replace(/^-/, "")};` : lang === "ruby" ? `require "${module}"` : lang === "python" ? `import ${module}` : "", depth, out, ctx);
    for (; i < w.length; i++) {
      if (CODE_FLAG[lang].test(w[i])) {
        if (w[i + 1] !== undefined) scan(lang, w[i + 1], depth, out, ctx);
        return;
      }
      const joined = lang === "perl" ? /^-[mM](.+)$/.exec(w[i]) : lang === "ruby" ? /^-r(.+)$/.exec(w[i]) : null;
      if (joined) load(joined[1]);
      if (LANG_VALUED[lang].includes(w[i])) {
        if ((w[i] === "-m" || w[i] === "-M" || w[i] === "-r") && lang !== "node" && w[i + 1] !== undefined) load(w[i + 1]);
        if (lang === "node" && (w[i] === "-r" || w[i] === "--require" || w[i] === "--import") && w[i + 1] !== undefined) runFile(w[i + 1], depth, out, ctx, lang); // a file loaded before the script
        if (lang === "python" && w[i] === "-m") return; // a module, not a file
        i++;
        continue;
      }
      if (w[i] === "-") break;
      if (!w[i].startsWith("-")) {
        runFile(w[i], depth, out, ctx, lang);
        return;
      }
    }
    for (const body of here) scan(lang, body, depth, out, ctx);
    return;
  }
  if (/^(npm|pnpm|yarn|bun)$/.test(name)) {
    // `npm run clean`, `npm test`, `yarn clean`: the script's text is in package.json.
    const rest = w.slice(1).filter((x) => !x.startsWith("-"));
    if (["exec", "x", "dlx"].includes(rest[0])) {
      // `npm exec -- grep -r x .`, `pnpm exec eslint .`, `npm exec -c 'command line'`
      const call = w.findIndex((x) => x === "-c" || x === "--call"), dash = w.indexOf("--"), at = dash > 0 ? dash + 1 : afterOptions(w, w.indexOf(rest[0]) + 1, ["-p", "--package", "-w", "--workspace"], undefined);
      if (!deeper()) return;
      if (call > 0 && w[call + 1] !== undefined && (dash < 0 || call < dash)) read(w[call + 1], depth + 1, out, sub(ctx));
      else if (at >= 0 && at < w.length) unwrap(w.slice(at), here, depth + 1, out, ctx);
      return;
    }
    const script = rest[0] === "run" || rest[0] === "run-script" ? rest[1] : /^(test|start|stop|restart)$/.test(rest[0] ?? "") ? rest[0] : name === "yarn" || name === "pnpm" ? rest[0] : undefined;
    if (script && deeper()) {
      const text = fileText("package.json", ctx);
      if (text !== null) {
        try {
          const body = (JSON.parse(text) as { scripts?: Record<string, unknown> }).scripts?.[script];
          if (typeof body === "string") read(body, depth + 1, out, sub(ctx));
        } catch {
          // not JSON: nothing to read
        }
      }
    }
    return;
  }
  // A shell started by some other program: `docker run img bash -c "..."`, `kubectl exec pod -- sh -c "..."`,
  // `su user -c "..."`, `flock file sh -c "..."`. The text after -c is read as commands.
  for (let i = 1; i + 2 < w.length || (name === "su" && i + 1 < w.length); i++) {
    if (name === "su" && w[i] === "-c") {
      if (deeper()) read(w[i + 1], depth + 1, out, sub(ctx));
      return;
    }
    if (SHELLS.has(w[i].replace(/^.*\//, "")) && /^-[A-Za-z]*c[A-Za-z]*$/.test(w[i + 1] ?? "") && w[i + 2] !== undefined) {
      if (deeper()) read(w[i + 2], depth + 1, out, sub(ctx));
      return;
    }
  }
  // Commands for later, or for a shell started by another program, fed from a here-document or a here-string:
  // `at now <<< 'command'`, `batch <<EOF`, `docker exec -i c bash <<EOF`.
  if (here.length > 0 && (name === "at" || name === "batch" || w.slice(1).some((x) => SHELLS.has(base(x)))) && deeper()) for (const body of here) read(body, depth + 1, out, sub(ctx));
  // A program that hands a command line to a shell with -c or --command (script, flock, runuser, sg, capsh, vagrant
  // ssh, a container's entrypoint, and any the reader does not know by name): a value with a space in it is read
  // as commands. A value of one word is not: `-c` is a count or a file to many programs.
  for (let i = 1; i < w.length; i++) {
    const value = w[i].startsWith("--command=") ? w[i].slice(10) : (w[i] === "--command" || (/^-[A-Za-z]*c$/.test(w[i]) && !w[i].startsWith("--"))) ? w[i + 1] : undefined;
    if (value !== undefined && /\S\s+\S/.test(value)) {
      // The text after `-c` of a database's client is SQL. Only its own sign for a shell command (`\! ls`) starts one.
      const said = w.slice(0, i).some((x) => SQL_CLIENTS.has(base(x))) ? (/^\s*(?:\\!|\.(?:shell|system)\s)(.*)$/s.exec(value)?.[1] ?? null) : value;
      if (said !== null && deeper()) read(said, depth + 1, out, sub(ctx));
      break;
    }
  }
  if (name === "find") {
    for (let i = 1; i < w.length; i++) {
      if (w[i] === "-exec" || w[i] === "-execdir" || w[i] === "-ok" || w[i] === "-okdir") {
        let j = i + 1;
        while (j < w.length && w[j] !== ";" && w[j] !== "+") j++;
        if (j > i + 1 && deeper()) unwrap(w.slice(i + 1, j), [], depth + 1, out, ctx);
        i = j;
      }
    }
    return;
  }
  // A file started by its path: ./cleanup.sh, scripts/release.sh, /opt/tools/x.
  if (w[0].includes("/")) runFile(w[0], depth, out, ctx);
}

function read(text: string, depth: number, out: string[][], ctx: Ctx): void {
  if (depth > MAX_DEPTH) return void ctx.opts.stopped?.("depth");
  if (depth > 0) ctx.opts.nested?.(restore(text));
  const inner: string[] = [];
  const all = split(text, inner);
  // A shell with no script of its own, at the end of a pipe, reads what the command before it prints: the words of an
  // `echo` or a `printf`, or the here-document of a `cat`. Any other command's output is not known here.
  all.forEach((s, at) => {
    const to = all[at + 1];
    if (s.sep !== "|" || !to || to.here.length > 0) return;
    let w = to.words;
    while (w.length > 0 && (KEYWORDS.has(w[0]) || base(w[0]) in WRAPPERS || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0]))) w = w.slice(1);
    if (w.length === 0 || !SHELLS.has(base(w[0])) || w.slice(1).some((x) => !/^-[a-z]*s?$|^-$/.test(x) || /c/.test(x))) return;
    const name = base(s.words[0] ?? "");
    const said = name === "echo" || name === "printf" ? [s.words.slice(1).filter((x) => !/^-[neE]+$/.test(x)).join(name === "printf" ? "\n" : " ").replaceAll("\\n", "\n")] : name === "cat" ? s.here : [];
    to.here.push(...said);
  });
  all.forEach((s, at) => {
    const ways = expand(s.words, ctx.vars, ctx.opts);
    for (const w of ways) {
      note(w, ctx);
      unwrap(w, s.here, depth, out, ctx);
    }
    if (ctx.opts.opened) for (const file of [...s.in, ...s.out]) for (const way of expand([file], ctx.vars, ctx.opts)) ctx.opts.opened(way.join(" "));
    // A script written from a here-document and started later in the same text (`cat > x.sh <<EOF ... EOF; sh x.sh`):
    // its body is read as commands.
    if (s.here.length === 0) return;
    const first = ways[0];
    const files = [...s.out.map(restore), ...(first[0] && base(first[0]) === "tee" ? first.slice(1).filter((w) => !w.startsWith("-")) : [])];
    if (files.length === 0) return;
    const started = all.slice(at + 1).some((t) => expand(t.words, ctx.vars).some((words) => {
      const w = words.filter((x, i) => !(i < words.length - 1 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(x) && words.slice(0, i).every((y) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(y))));
      if (w.length === 0) return false;
      if (files.some((f) => sameFile(w[0], f))) return true;
      const name = base(w[0]);
      const runs = SHELLS.has(name) || name === "source" || name === "." || name in WRAPPERS;
      return runs && w.slice(1).some((x) => files.some((f) => sameFile(x, f)));
    }));
    if (started) for (const body of s.here) read(body, depth + 1, out, sub(ctx));
  });
  for (const t of inner) read(t, depth + 1, out, sub(ctx));
}

/** Every command the shell text would start, each as its list of words, outermost first. A wrapped command
 *  (`sudo rm x`) is given twice: once whole and once as the command inside. */
export function shellWords(text: string, opts: ShellOptions = {}): string[][] {
  const out: string[][] = [];
  read(text, 0, out, { opts, vars: new Map(), aliases: new Map(), cd: null, budget: { files: 0 } });
  return out.map((w) => w.map(restore));
}

/** The same, each command as one line: its words joined by single spaces. A word that holds white space is put back
 *  in double quotes, so a rule can tell `git commit -m "do not git push"` from `git push`. The command's own name
 *  loses its folder: `/bin/rm x` is given as `rm x`. */
export function shellCommands(text: string, opts: ShellOptions = {}): string[] {
  return shellWords(text, opts).map((w) => w.map((x, i) => (i === 0 ? x.replace(/^\S*\//, "") : x === "" || /\s/.test(x) ? `"${x.replace(/\s+/g, " ")}"` : x)).join(" "));
}

/** One command of a shell text, as a rule that lets through only what reads needs it (src/read-only.ts). */
export interface ShellPart {
  /** Its words, quotes taken off. A variable is written `$name`, a substitution `$(...)`. Nothing is filled in. */
  words: string[];
  /** For each word: true when the shell fills it in or expands it (a variable, a substitution, an unquoted pattern
   *  or braces, a `$'...'` string), so that what it ends up as is not known from the text. */
  open: boolean[];
  /** For each word: true when a pattern or braces stand in it outside quotes, so that the shell looks it up. */
  glob: boolean[];
  /** The files its output is sent to: `> f`, `>> f`, `>| f`, `&> f`, `>& f`, `2> f`, `<> f`. */
  out: string[];
  /** The files its input is taken from: `< f`. */
  in: string[];
  /** What stands between the brackets of each array it sets (`files=(a *.json)`), as text. */
  arrays: string[];
  /** A "(" stands in front of it: it is the first command of a group. */
  group: boolean;
  /** The texts it is given as input: the bodies of its here-documents, and its here-strings (`<<< word`). */
  given: string[];
  /** What ended it: "|" when its output goes to the next command, ")|" when a group it ends does so; "&&", "||". */
  sep: string;
}
/** One level of a shell text: its commands as written (keywords, assignments and wrappers are NOT taken off, and no
 *  variable is filled in), the texts of the substitutions in it (`$( ... )`, backticks, `<( ... )`), each to be read
 *  the same way, how many here-documents it holds, and how many pipes (`|`, `|&`) join its commands. Unlike
 *  `shellWords` it follows nothing and guesses nothing. */
export function shellParts(text: string): { commands: ShellPart[]; inner: string[]; here: number; pipes: number } {
  const inner: string[] = [], info = { here: 0, pipes: 0 };
  const commands = split(text, inner, info).map((s) => ({ words: s.words.map(restore), open: s.open, glob: s.glob, out: s.out.map(restore), in: s.in.map(restore), arrays: s.arrays.map(restore), group: s.group, given: s.here.map(restore), sep: s.sep }));
  return { commands, inner, here: info.here, pipes: info.pipes };
}
