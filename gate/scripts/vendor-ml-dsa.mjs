#!/usr/bin/env node
// ML-DSA-65 (FIPS 204) for the places that can install no package: the GitHub check copied into a client's
// repository (it runs on Node alone, src/change-check.ts) and the page that checks a record (web/verify.html, which
// opens from a disk and loads nothing). Both need the second half of the two-signature suite `ainra-hybrid-v1`.
//
//   node gate/scripts/vendor-ml-dsa.mjs           writes gate/src/ml-dsa65.js and the code between the marks in web/verify.html
//   node gate/scripts/vendor-ml-dsa.mjs --check   changes nothing; fails when either does not hold what this would write
//
// WHAT IT WRITES. The code of @noble/post-quantum 0.2.1 (esm/ml-dsa.js, esm/_crystals.js, esm/utils.js) and of the
// @noble/hashes 1.6.0 it pins (esm/_assert.js, _u64.js, crypto.js, utils.js, sha3.js), from gate/node_modules (the
// root's in the open export), at the versions the lock file pins, joined into one file. Nothing in their code is
// changed: each module is put inside a function, each `import { a, b as c } from "x"` becomes
// `const { a, b: c } = <that module>`, and the word `export` is taken off. `export default` lines are dropped, and
// so are comment lines that read as an import or an export. It is the same library the AINRA SDK checks ML-DSA-65
// with (@ainra/sdk depends on @noble/post-quantum ^0.2.0), not new cryptography.
// It makes no network call. A test (gate/test/hybrid.test.ts) runs --check and compares this copy's answers with the
// package's own and with the AINRA SDK's `verifyHybrid` on the same keys and signatures.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const GATE = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = join(GATE, "..");
// gate/node_modules in this repository; the root's node_modules in the open export. The @noble/hashes that
// post-quantum pins sits inside it when another version is installed beside it, else beside it.
const PQ = [join(GATE, "node_modules", "@noble", "post-quantum"), join(ROOT, "node_modules", "@noble", "post-quantum")].find((d) => existsSync(d)) ?? join(GATE, "node_modules", "@noble", "post-quantum");
const HASHES = [join(PQ, "node_modules", "@noble", "hashes"), join(PQ, "..", "hashes")].find((d) => existsSync(join(d, "package.json")) && JSON.parse(readFileSync(join(d, "package.json"), "utf8")).version === "1.6.0") ?? join(PQ, "node_modules", "@noble", "hashes");
const WANT = { pq: "0.2.1", hashes: "1.6.0" };

/** The modules, in an order where each comes after what it imports. */
const MODULES = [
  { id: "hashes/_assert", file: join(HASHES, "esm", "_assert.js") },
  { id: "hashes/_u64", file: join(HASHES, "esm", "_u64.js") },
  { id: "hashes/crypto", file: join(HASHES, "esm", "crypto.js") },
  { id: "hashes/utils", file: join(HASHES, "esm", "utils.js") },
  { id: "hashes/sha3", file: join(HASHES, "esm", "sha3.js") },
  { id: "pq/utils", file: join(PQ, "esm", "utils.js") },
  { id: "pq/_crystals", file: join(PQ, "esm", "_crystals.js") },
  { id: "pq/ml-dsa", file: join(PQ, "esm", "ml-dsa.js") },
];
const RESOLVE = {
  "hashes/utils": { "@noble/hashes/crypto": "hashes/crypto", "./_assert.js": "hashes/_assert" },
  "hashes/sha3": { "./_assert.js": "hashes/_assert", "./_u64.js": "hashes/_u64", "./utils.js": "hashes/utils" },
  "pq/utils": { "@noble/hashes/_assert": "hashes/_assert", "@noble/hashes/utils": "hashes/utils" },
  "pq/_crystals": { "@noble/hashes/sha3": "hashes/sha3", "./utils.js": "pq/utils" },
  "pq/ml-dsa": { "@noble/hashes/sha3": "hashes/sha3", "./_crystals.js": "pq/_crystals", "./utils.js": "pq/utils" },
};
const varOf = (id) => "__" + id.replace(/[^A-Za-z0-9]/g, "_");
const names = (list) => list.split(",").map((s) => s.trim()).filter(Boolean).map((s) => s.split(/\s+as\s+/));

function moduleBody(m) {
  let text = readFileSync(m.file, "utf8").replace(/\r\n/g, "\n").replace(/\n\/\/# sourceMappingURL=.*\s*$/, "\n");
  const exported = [];
  text = text.replace(/^import \{([^}]*)\} from '([^']+)';$/gm, (_all, list, from) => {
    const to = RESOLVE[m.id]?.[from];
    if (!to) throw new Error(`${m.id} imports ${from}, which this script does not know`);
    return `const { ${names(list).map(([a, b]) => (b ? `${a}: ${b}` : a)).join(", ")} } = ${varOf(to)};`;
  });
  text = text.replace(/^export \{([^}]*)\};$/gm, (_all, list) => (exported.push(...names(list).map(([a, b]) => (b ? `${b}: ${a}` : a))), ""));
  text = text.replace(/^export default [^\n]*$/gm, "");
  // A comment that reads as an import or an export (hashes' utils.js has "// export { isBytes } from './_assert.js';")
  // is dropped, so that a reader of imports never takes it for one. No code is in such a line.
  text = text.replace(/^\/\/ (import|export) [^\n]*$/gm, "");
  text = text.replace(/^export (const|let|function|class|async function) ([A-Za-z0-9_$]+)/gm, (_all, kind, name) => (exported.push(name), `${kind} ${name}`));
  if (/^\s*(import|export)\b/m.test(text)) throw new Error(`${m.id} has an import or export this script does not know`);
  return `const ${varOf(m.id)} = (() => {\n${text.trim()}\nreturn { ${exported.join(", ")} };\n})();`;
}

/** The library as one block of code that ends by naming `ml_dsa65`. Read from the pinned packages only. */
export function bundle() {
  const pq = JSON.parse(readFileSync(join(PQ, "package.json"), "utf8")).version, hashes = JSON.parse(readFileSync(join(HASHES, "package.json"), "utf8")).version;
  if (pq !== WANT.pq || hashes !== WANT.hashes) throw new Error(`gate/node_modules holds @noble/post-quantum ${pq} with @noble/hashes ${hashes}; this copy is of ${WANT.pq} with ${WANT.hashes}`);
  return MODULES.map(moduleBody).join("\n");
}

const HEAD = [
  `// Written by gate/scripts/vendor-ml-dsa.mjs from @noble/post-quantum ${WANT.pq} and @noble/hashes ${WANT.hashes}. Do not edit it here.`,
  "// The code of those two libraries, joined into one file and not otherwise changed. Both are under the MIT licence:",
  "// noble-post-quantum - MIT License (c) 2024 Paul Miller (paulmillr.com); noble-hashes - MIT License (c) 2022 Paul",
  "// Miller (paulmillr.com). The licence's full text is in NOTICE.",
].join("\n");

/** gate/src/ml-dsa65.js: an ES module with one export, `ml_dsa65`. */
export function moduleFile() {
  return `${HEAD}\nconst ml_dsa65 = /* @__PURE__ */ (() => {\n${bundle()}\nreturn __pq_ml_dsa.ml_dsa65;\n})();\nexport { ml_dsa65 };\n`;
}

const BEGIN = "  // ── ML-DSA-65: BEGIN ──", END = "  // ── ML-DSA-65: END ──";
/** The page's copy: the same code, put inside the page's one script as `ML_DSA65`. */
export function pageBlock() {
  return `${BEGIN}\n  ${HEAD.split("\n").join("\n  ")}\n  const ML_DSA65 = (() => {\n${bundle()}\nreturn __pq_ml_dsa.ml_dsa65;\n})();\n${END}`;
}
const PAGE_BLOCK = /  \/\/ ── ML-DSA-65: BEGIN ──[\s\S]*?  \/\/ ── ML-DSA-65: END ──/;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes("--check");
  const modAt = join(GATE, "src", "ml-dsa65.js"), pageAt = join(ROOT, "web", "verify.html");
  const mod = moduleFile(), page = readFileSync(pageAt, "utf8");
  if (!PAGE_BLOCK.test(page)) {
    console.error("web/verify.html holds no ML-DSA-65 marks");
    process.exit(1);
  }
  const newPage = page.replace(PAGE_BLOCK, () => pageBlock());
  if (check) {
    let bad = 0;
    if ((() => { try { return readFileSync(modAt, "utf8"); } catch { return null; } })() !== mod) (console.error("gate/src/ml-dsa65.js is not what gate/scripts/vendor-ml-dsa.mjs writes"), bad++);
    if (newPage !== page) (console.error("web/verify.html's ML-DSA-65 block is not what gate/scripts/vendor-ml-dsa.mjs writes"), bad++);
    process.exit(bad ? 1 : 0);
  }
  writeFileSync(modAt, mod);
  writeFileSync(pageAt, newPage);
  console.log("wrote gate/src/ml-dsa65.js and the ML-DSA-65 block of web/verify.html (update the page's script hash)");
}
