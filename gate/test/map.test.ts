// The map of folders (src/map.ts): the three answers, the closest folder, and everything that must stay closed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ANSWER_WORDS, answerFor, mapFingerprint, mapPathProblem, mapProblem, mapStop, mapStopUnder, writtenTwice, type ProjectMap } from "../src/map.ts";

const AT = new Date("2026-12-15T12:00:00Z");
const approval = { by: "the client's head of engineering", on: "2026-12-10", until: "2026-12-31T00:00:00Z" };
const MAP: ProjectMap = {
  gatecheck_map: 1,
  agreed: { by: "the client's head of engineering", on: "2026-12-10" },
  folders: [
    { path: "data/customers/", ai: "no", reason: "Personal data" },
    { path: "payments/", ai: "ask", contact: "The client's head of engineering" },
    { path: "payments/docs/", ai: "only", may: "read" },
    { path: "mail/", ai: "ask", contact: "The client's head of engineering", approval },
    { path: "web/", ai: "only", may: "change" },
    { path: "web/legal.html", ai: "only", may: "read" },
  ],
  rest: { ai: "only", may: "read" },
  shares: { "web-work": ["web/"] },
};
const code = (path: string, act: "read" | "change", at = AT, map: unknown = MAP) => mapStop(map, path, act, at)?.code ?? null;
const under = (path: string, act: "read" | "change", at = AT, map: unknown = MAP) => mapStopUnder(map, path, act, at)?.code ?? null;

test("the three answers, word for word", () => {
  assert.deepEqual(ANSWER_WORDS, { no: "No AI on our code.", ask: "Ask us first.", only: "Yes, but only this." });
});

test("no: neither read nor change; ask: closed until an approval holds; only: what it says and no more", () => {
  assert.equal(mapProblem(MAP), null);
  assert.equal(code("data/customers/list.csv", "read"), "folder_no");
  assert.equal(code("data/customers/list.csv", "change"), "folder_no");
  assert.equal(code("payments/pay.ts", "read"), "folder_ask");
  assert.equal(code("mail/send.ts", "change"), null);
  assert.equal(code("mail/send.ts", "read", new Date("2026-12-31T00:00:00Z")), "folder_ended");
  assert.equal(code("mail/send.ts", "read", new Date("2026-12-01T00:00:00Z")), "folder_ask");
  assert.equal(code("web/index.html", "change"), null);
  assert.equal(code("README.md", "read"), null);
  assert.equal(code("README.md", "change"), "folder_read_only");
});

test("the closest folder decides, in both directions, whatever the order of the list", () => {
  for (const folders of [MAP.folders, [...MAP.folders].reverse()]) {
    const map = { ...MAP, folders };
    assert.equal(code("payments/docs/how.md", "read", AT, map), null);
    assert.equal(code("payments/docs/how.md", "change", AT, map), "folder_read_only");
    assert.equal(code("web/legal.html", "change", AT, map), "folder_read_only");
  }
  assert.equal(answerFor(MAP, "web/a/b/c.ts").path, "web/");
  assert.equal(answerFor(MAP, "webshop/a.ts").path, null, "a name that only begins the same is another folder");
});

test("a folder is not opened by writing its name in another way", () => {
  for (const p of ["DATA/Customers/list.csv", "data/customers", "data/customers/", "Data/customers/a/b"]) assert.equal(code(p, "read"), "folder_no", p);
  const accent = { ...MAP, folders: [{ path: "caf\u00e9/", ai: "no" }] };
  assert.equal(code("cafe\u0301/x", "read", AT, accent), "folder_no");
  assert.equal(code("secrets/a", "read", AT, { ...MAP, folders: [{ path: "secrets", ai: "no" }] }), "folder_no", 'written without the "/"');
  for (const p of ["/etc/passwd", "../other/x", "web/../data/customers/x", "web/./x", "web//x", "web\\..\\data"]) assert.equal(code(p, "read"), "outside_project", p);
});

test("an agent never changes the map, its own settings or our folder, even where everything is open", () => {
  const open = { ...MAP, folders: [{ path: ".claude/", ai: "only", may: "change" }], rest: { ai: "only", may: "change" } };
  for (const p of ["gatecheck-map.json", "GateCheck-Map.json", ".claude/settings.json", ".claude", ".gatecheck/keys.json"]) assert.equal(code(p, "change", AT, open), "map_kept", p);
  assert.equal(code("gatecheck-map.json", "read", AT, open), null);
  assert.equal(under("", "change", AT, open), "map_kept");
});

test("a folder and all under it: closed as soon as one part is", () => {
  assert.equal(under("", "read"), "folder_no");
  assert.equal(under("data", "read"), "folder_no");
  assert.equal(under("web", "read"), null);
  assert.equal(under("web/", "change"), "folder_read_only", "web/legal.html may only be read");
  assert.equal(under("docs", "read"), null);
});

test("a map that does not read closes everything, and says why", () => {
  const bad: [unknown, RegExp][] = [
    [null, /not an object/],
    [{}, /gatecheck_map/],
    [{ ...MAP, gatecheck_map: 2 }, /gatecheck_map/],
    [{ ...MAP, rest: undefined }, /"rest" is missing/],
    [{ ...MAP, rest: { ai: "yes" } }, /"ai" is none of/],
    [{ ...MAP, rest: { ai: "only" } }, /"may" must say/],
    [{ ...MAP, rest: { ai: "no", may: "read" } }, /"may" stands beside/],
    [{ ...MAP, rest: { ai: "ask" } }, /"contact" is missing/],
    [{ ...MAP, folder: [] }, /does not know: folder/],
    [{ ...MAP, folders: {} }, /not a list/],
    [{ ...MAP, folders: [{ path: "a/", ai: "no" }, { path: "A", ai: "only", may: "change" }] }, /twice/],
    [{ ...MAP, folders: [{ path: "a/", ai: "no", approval }] }, /approval stands beside/],
    [{ ...MAP, folders: [{ path: "a/", ai: "ask", contact: "x", approval: { by: "x" } }] }, /approval cannot be read/],
    [{ ...MAP, folders: [{ path: "a/", ai: "no", maybe: 1 }] }, /does not know: maybe/],
    [{ ...MAP, agreed: { by: "a@b.example", on: "2026-12-10" } }, /address/],
    [{ ...MAP, agreed: approval }, /has an end/],
    [{ ...MAP, shares: { "Web Work": ["web/"] } }, /small letters/],
    [{ ...MAP, shares: { web: [] } }, /names no folder/],
    [{ ...MAP, shares: { web: ["../x"] } }, /cannot be used/],
  ];
  for (const [map, why] of bad) {
    assert.match(mapProblem(map) ?? "reads", why);
    assert.equal(code("web/index.html", "read", AT, map), "map_unreadable");
    assert.equal(under("web", "read", AT, map), "map_unreadable");
  }
  for (const p of ["", " a", "/a", "~/a", "C:/a", "a\\b", "a/*", "a/../b", "./a", "a//b", "a\nb", 7]) assert.notEqual(mapPathProblem(p), null, String(p));
  // A character that does not show itself makes one folder's name look like another's. A name in any letters reads.
  for (const [p, char] of [["do\u200bcs/", "U+200B"], ["\ufeffdocs/", "U+FEFF"], ["docs/\u202egpj/", "U+202E"], ["do\u00adcs/", "U+00AD"], ["docs\u{e0041}/", "U+E0041"]]) {
    assert.equal(mapPathProblem(p), `it has a character that does not show itself (${char}), so it can look like another folder's name`);
    assert.equal(code("web/index.html", "read", AT, { ...MAP, folders: [{ path: p, ai: "no" }] }), "map_unreadable", "and a map that holds one closes every folder");
  }
  for (const p of ["документи/", "日本語/", "café/", "ελληνικά και άλλα/", "a b/"]) assert.equal(mapPathProblem(p), null, p);
});

test("a reason names a folder of the map and never the path that was asked about", () => {
  for (const s of [mapStop(MAP, "data/customers/SECRETNAME.csv", "read", AT), mapStop(MAP, "SECRETNAME.md", "change", AT), mapStop(MAP, "/SECRETNAME", "read", AT)]) {
    assert.ok(s);
    assert.doesNotMatch(s.why, /SECRETNAME/i);
  }
});

test("the fingerprint is the same for another order of the keys, and another for another answer", () => {
  const { folders, ...others } = MAP;
  assert.equal(mapFingerprint({ folders, ...others }), mapFingerprint(MAP));
  assert.match(mapFingerprint(MAP), /^[0-9a-f]{64}$/);
  assert.notEqual(mapFingerprint({ ...MAP, rest: { ai: "no" } }), mapFingerprint(MAP));
});

test("a name written twice in one object is found, however it is spelled; the same name in two objects is not one", () => {
  for (const [text, says] of [
    ['{"rest":{"ai":"no"},"rest":{"ai":"only","may":"change"}}', '"rest" is written twice in one place'],
    ['{"a":[{"b":1,"\\u0062":2}]}', '"b" is written twice in one place'],
    ['{"a":{"x":1},"c":[1,{"y":{}}],"a":2}', '"a" is written twice in one place'],
  ] as const) assert.equal(writtenTwice(text), says);
  for (const text of ['{"a":{"a":{"a":1}},"b":{"a":2}}', '[{"a":1},{"a":1}]', '{"a":"a","b":"\\"a\\":1, {[:","A":":"}', "[]", '"a:a"', "7", JSON.stringify({ a: "}{", b: ["a", "a"], "a:": 1 })]) assert.equal(writtenTwice(text), null, text);
});
