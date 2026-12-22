// The page, opened as a client opens it: verify.html from a folder on the disk, with the browser's network switched
// off. It is given the one record this repository keeps (gate/test/fixtures/before-rules-two-ways/client-report.json,
// written by the real hook and the real report command, signed again two ways with a key that was deleted), then a copy with one count
// changed, then a file that is no record. Above everything else the page shows the client's minute: one plain
// answer for the kept record, and for the changed copy one sentence and nothing more.
// It needs a Chromium on this machine: set CHROMIUM_PATH to its program. Without one the test is skipped, and says so.
//
// WHAT THIS DOES NOT SHOW. The kept record was made before lines named their rules: it carries no rules, no map of
// folders, no witness's receipt and no comparison with session files, so the page's parts for those are seen here
// only as "not recorded" or "not checked". No record is made in this repository.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const executablePath = process.env.CHROMIUM_PATH;
const WEB = fileURLToPath(new URL("..", import.meta.url));
const KEPT = fileURLToPath(new URL("../../gate/test/fixtures/before-rules-two-ways/client-report.json", import.meta.url));

test("verify.html opened from a folder on the disk, network off: the kept record reads signed and unchanged with its key's fingerprint; one count changed reads changed and nothing it says is shown; a file that is no record is said to be none; and the page asks for nothing but itself", { skip: executablePath ? false : "no browser: set CHROMIUM_PATH to a Chromium program to run this test" }, async (t0) => {
  const out = mkdtempSync(join(tmpdir(), "verify-kept-"));
  copyFileSync(join(WEB, "verify.html"), join(out, "verify.html"));
  copyFileSync(KEPT, join(out, "client-report.json"));
  const record = JSON.parse(readFileSync(KEPT, "utf8"));
  const changed = JSON.parse(JSON.stringify(record));
  changed.report.counts.calls += 1;
  writeFileSync(join(out, "changed.json"), JSON.stringify(changed));
  writeFileSync(join(out, "no-record.json"), JSON.stringify({ hello: "there" }));
  const lines = record.report.lines.calls.lines + record.report.lines.decisions.lines;

  const browser = await chromium.launch({ executablePath });
  t0.after(() => browser.close());
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.setOffline(true);
  const page = await ctx.newPage();
  const errors: string[] = [], requests: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => void (m.type() === "error" && errors.push(m.text())));
  page.on("request", (r) => requests.push(r.url()));
  const pageUrl = pathToFileURL(join(out, "verify.html")).href;
  assert.match(pageUrl, /^file:\/\//);
  await page.goto(pageUrl);
  const open = async (name: string, want: string) => {
    await page.setInputFiles("#file", join(out, name));
    await page.waitForFunction(([v, n]) => document.querySelector("#verdict")?.getAttribute("data-verdict") === v && document.querySelector("#verdictText")?.textContent?.includes(n), [want, name]);
    return (await page.textContent("#verdictTitle"))!;
  };

  // The record as signed: green, the lines' chain, and the fingerprint of the key the record names.
  assert.equal(await open("client-report.json", "unchanged"), "Signed and unchanged");
  assert.equal(await page.getAttribute("#verdict", "class"), "verdict ok");
  assert.match((await page.textContent("#verdictText"))!, /client-report\.json is exactly as it was signed\./);
  assert.equal(await page.isVisible("#sample"), false, "it is not a sample, and is not called one");
  assert.equal(await page.textContent("#lines"), `Lines signed as written: ${lines} of ${lines}; chain unbroken.`);
  assert.equal(await page.textContent("#fingerprint"), "FFRRUM3jY6ZygK-Enc0vL7R8o-2ESSdTWudt4vK3Xio");
  await page.fill("#expected", "FFRRUM3jY6ZygK-Enc0vL7R8o-2ESSdTWudt4vK3Xio");
  assert.match((await page.textContent("#match")) ?? "", /^It matches/);
  await page.fill("#expected", "9urW70RteRPIFTXPk8UJ9zu6plfR2xxrb7szpmMD1AB");
  assert.equal(/^It matches/.test((await page.textContent("#match")) ?? ""), false, "another fingerprint is not said to match");
  await page.fill("#expected", ""); // with another key's fingerprint typed, the page gives no short answer at all
  // Made before the hook compared its log with session files: the page says not checked, never that every call was seen.
  assert.match((await page.textContent("#unseen"))!, /^Not (?:checked|recorded)\./);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "fits 390 px");
  // The client's minute, above everything else: the one plain answer `check-record.ts --line` prints for this
  // record, the key that signed it, and the four lines on what a record cannot show.
  assert.equal(await page.innerText("#minuteLine"), "This record is as it was signed. In the time it covers (13 December 2026, UTC), the AI was let through 3 times and refused 2 times.");
  assert.equal(await page.innerText("#minute .minute-key"), "Signed by key FFRRUM3jY6ZygK-Enc0vL7R8o-2ESSdTWudt4vK3Xio");
  assert.equal(await page.locator("#minuteLimits li").count(), 4);
  assert.match(await page.innerText("#minuteAccept"), /^I checked the record [0-9a-f]{64} on \d+ \w+ \d{4}, offline\. It was as signed\. I accept it for 13 December 2026 \(UTC\)\.$/);
  assert.equal(await page.isVisible("#minuteMap"), false, "this record carries no map, and none is shown");

  // One count edited after signing: changed, and nothing the file says is shown.
  assert.equal(await open("changed.json", "changed"), "Changed after signing");
  assert.equal(await page.getAttribute("#verdict", "class"), "verdict bad");
  assert.equal(await page.isVisible("#content"), false);
  assert.equal(await page.innerText("#minute"), "In one minute\n\nThis record is NOT as it was signed. Something in it was changed after signing, so nothing it says can be trusted. Ask your developer for the file again.", "one sentence, and nothing of the file");

  // A file that is no record: not read as one.
  await page.setInputFiles("#file", join(out, "no-record.json"));
  await page.waitForFunction(() => !["unchanged", "changed"].includes(document.querySelector("#verdict")?.getAttribute("data-verdict") ?? "unchanged"));
  assert.equal(await page.getAttribute("#verdict", "class"), "verdict bad");
  assert.equal(await page.isVisible("#content"), false);
  assert.equal(await page.isVisible("#minute"), false, "a file that is no record gets no short answer");

  assert.deepEqual(requests, [pageUrl], "the page asked for nothing but itself");
  assert.deepEqual(errors, []);
});
