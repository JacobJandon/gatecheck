// A file pattern (`*`, `?`, `[...]`, bash's `@(...)` forms) as a test on a name, with no pattern that takes long.
//
// The words of a command are written by the AI, so the pattern is not ours. Written as a regular expression, one such as
// `+(*)x` or `*a*a*a*a*a*a*b` makes the engine try every way to cut a name into parts, and a name of forty letters is
// enough to hold the hook for longer than it has. Here a pattern is a list of steps, and what is kept after each step is
// only WHERE in the name it can stand: each place is counted once, however many ways lead to it.

/** One step of a pattern. `one`: one character of a kind. `run`: any number of characters of a kind, none too. `choice`:
 *  one of several patterns; `none`: or nothing; `again`: and again, as often as it fits. */
export type Step = { one: (c: string) => boolean } | { run: (c: string) => boolean } | { choice: Step[][]; none: boolean; again: boolean };
/** A test on a name, as a regular expression gives one. */
export interface NameTest { test(name: string): boolean }

/** The places in the name the pattern can stand at after `steps`, begun at the places of `from`. */
function reach(steps: Step[], name: string[], from: Uint8Array): Uint8Array {
  let at = from;
  for (const s of steps) {
    const next = new Uint8Array(name.length + 1);
    if ("one" in s) {
      for (let p = 0; p < name.length; p++) if (at[p] && s.one(name[p])) next[p + 1] = 1;
    } else if ("run" in s) {
      let on = 0;
      for (let p = 0; p <= name.length; p++) {
        on ||= at[p];
        next[p] = on;
        if (on && p < name.length && !s.run(name[p])) on = 0;
      }
    } else {
      if (s.none) next.set(at);
      for (let fresh = at, more = true; more; ) {
        more = false;
        const found = new Uint8Array(name.length + 1);
        for (const one of s.choice) {
          const to = reach(one, name, fresh);
          for (let p = 0; p <= name.length; p++) if (to[p] && !next[p]) (next[p] = found[p] = 1), (more = s.again);
        }
        fresh = found;
      }
    }
    at = next;
  }
  return at;
}
/** Whether the whole of a name is what the steps say. */
export const nameTest = (steps: Step[]): NameTest => ({
  test: (name) => {
    const chars = [...name], from = new Uint8Array(chars.length + 1);
    from[0] = 1;
    return reach(steps, chars, from)[chars.length] === 1;
  },
});
/** One character as written; `anyCase`: capital letters are not told apart. */
export const literal = (c: string, anyCase: boolean): Step => ({ one: anyCase ? (x) => x === c || x.toLowerCase() === c.toLowerCase() || x.toUpperCase() === c.toUpperCase() : (x) => x === c });

/** A name with `*` in it for any run of characters, and no other sign: its first part begins the name, its last ends it,
 *  and the others stand between them in their order. */
export function starTest(pattern: string): NameTest {
  const parts = pattern.split("*"), first = parts[0], last = parts[parts.length - 1];
  return {
    test: (name) => {
      if (parts.length === 1) return name === pattern;
      if (name.includes("/") || name.length < first.length + last.length || !name.startsWith(first) || !name.endsWith(last)) return false;
      let at = first.length;
      for (const part of parts.slice(1, -1)) {
        const found = name.indexOf(part, at);
        if (found < 0 || found + part.length > name.length - last.length) return false;
        at = found + part.length;
      }
      return true;
    },
  };
}

/** One class of characters (`[a-z]`), written as a regular expression writes it, as a test on one character. Null when
 *  it does not read as one. */
export function classTest(body: string, anyCase: boolean): ((c: string) => boolean) | null {
  try {
    const one = new RegExp(`^${body}$`, anyCase ? "iu" : "u"); // One class, tried on one character: nothing to try twice. nosemgrep: pattern-from-text
    return (c) => one.test(c);
  } catch {
    return null;
  }
}
