// A file pattern as a test on a name (src/pattern.ts): the same answers a regular expression gives, and never long.
import { test } from "node:test";
import assert from "node:assert/strict";
import { classTest, literal, nameTest, starTest, type Step } from "../src/pattern.ts";

/** Numbers from a fixed seed: the same cases on every run. */
const numbers = (seed: number) => () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

/** Milliseconds of work this process has done, not the time on the clock: a full machine makes a quick reader wait. */
const worked = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };

test("THE STEPS AND A REGULAR EXPRESSION AGREE on 60,000 patterns and names made from a fixed seed: letters in both cases, runs, one character, classes, and choices that may be left out or come again", () => {
  const next = numbers(7), pick = <T>(l: T[]) => l[Math.floor(next() * l.length)], any = (c: string) => c !== "/";
  const simple: [Step, string][] = [[literal("a", true), "a"], [literal("b", true), "b"], [literal("é", true), "é"], [literal("😀", true), "😀"], [{ run: any }, "[^/]*"], [{ one: any }, "[^/]"], [{ one: classTest("[a-c]", true)! }, "[a-c]"], [{ one: classTest("[^a]", true)! }, "[^a]"]];
  const made = (most: number): [Step[], string] => {
    const l = Array.from({ length: Math.floor(next() * most) }, () => pick(simple));
    return [l.map(([s]) => s), l.map(([, r]) => r).join("")];
  };
  let yes = 0;
  for (let i = 0; i < 60_000; i++) {
    let [steps, source] = made(5);
    if (i % 2) {
      const a = made(3), b = made(3), [none, again, sign] = pick([[false, false, ""], [true, false, "?"], [false, true, "+"], [true, true, "*"]] as [boolean, boolean, string][]);
      steps = [...steps, { choice: [a[0], b[0]], none, again }, ...made(1)[0]];
      source += `(?:${a[1]}|${b[1]})${sign}`;
    }
    const name = Array.from({ length: Math.floor(next() * 7) }, () => pick(["a", "A", "b", "c", "é", "É", "😀", "/", "."])).join("");
    const want = new RegExp(`^${source}$`, "iu").test(name);
    assert.equal(nameTest(steps).test(name), want, `${source} on ${JSON.stringify(name)}`);
    if (want) yes++;
  }
  assert.ok(yes > 5000, `${yes} of the names fitted their pattern, so the test asks both ways`);
  // `*` in a name of the map's list of secret files.
  for (const [pattern, name, want] of [["*.pem", "a.pem", true], ["*.pem", ".pem", true], ["*.pem", "a.pem.txt", false], ["service-account*.json", "service-account-1.json", true], ["*.tfstate.*", "a.tfstate.backup", true], ["a*a", "a", false], ["a*b*c", "abc", true], ["a*b*c", "acb", false], ["*", "", true], ["a*", "a/b", false], [".env", ".env", true]] as const) assert.equal(starTest(pattern).test(name), want, `${pattern} on ${name}`);
});

test("NO PATTERN TAKES LONG, however it is written: ones that hold a regular expression for minutes are answered at once", () => {
  const any = (c: string) => c !== "/", run: Step = { run: any }, a = literal("a", true), x = literal("x", true), name = "a".repeat(255), started = worked();
  let steps: Step[] = [{ choice: [[run]], none: false, again: true }, x];
  assert.equal(nameTest(steps).test(name), false, "+(*)x");
  steps = [...Array.from({ length: 60 }, () => [run, a]).flat(), x];
  assert.equal(nameTest(steps).test(name), false, "*a*a*a…x");
  steps = [a];
  for (let i = 0; i < 4; i++) steps = [{ choice: [steps, [a, a]], none: false, again: true }];
  assert.equal(nameTest([...steps, x]).test(name), false, "+(+(+(+(a)|aa)|aa)|aa)x");
  assert.equal(starTest(`${"*a".repeat(40)}x`).test(name), false);
  const took = worked() - started;
  assert.ok(took < 2000, `${took.toFixed(0)} ms`);
});
