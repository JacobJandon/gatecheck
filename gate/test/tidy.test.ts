// The folders the tests make are gone when a file ends well, and kept when one of its tests failed (./tidy.ts). Each
// case is a small test file of its own, run by Node's test runner the way package.json runs all of them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const TIDY = new URL("./tidy.ts", import.meta.url).href;

for (const passes of [true, false])
  test(`${passes ? "a test file that ends well leaves none of its folders" : "a test file with a failed test keeps its folders, and says where the first one is"}`, () => {
    const place = mkdtempSync(join(tmpdir(), "gate-tidy-")), file = join(place, "one.test.mjs"), made = join(place, "made-");
    writeFileSync(file, `
import { test } from "node:test";
import { mkdtempSync, writeFileSync } from "node:fs";
test("makes two folders", () => {
  for (const n of [1, 2]) writeFileSync(mkdtempSync(${JSON.stringify(made)}) + "/f", "x");
  if (${!passes}) throw new Error("as asked");
});
`);
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT; // this one is a run of its own
    const r = spawnSync(process.execPath, ["--import", TIDY, "--test", file], { encoding: "utf8", env });
    assert.equal(r.status, passes ? 0 : 1, r.stdout + r.stderr);
    const left = readdirSync(place).filter((n) => n.startsWith("made-"));
    assert.equal(left.length, passes ? 0 : 2);
    assert.equal(/the folders this file made are kept \(2\): (\S+) is the first/.exec(r.stdout + r.stderr)?.[1]?.startsWith(made) ?? false, !passes);
  });

test("every package.json that runs these tests loads it", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  let seen = 0;
  for (const at of ["package.json", "gate/package.json", "api/package.json", "web/package.json", "mcp/package.json"]) {
    if (!existsSync(join(root, at))) continue; // the public copy has one for all, this repository one for each part
    const run = (JSON.parse(readFileSync(join(root, at), "utf8")) as { scripts?: { test?: string } }).scripts?.test;
    if (run === undefined) continue;
    seen++;
    assert.match(run, /--import \S*tidy\.ts .*--test /, at);
  }
  assert.ok(seen > 0);
});
