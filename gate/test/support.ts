// Shared test helpers: the test passports in specimens/, the directory and roots they verify against, and the one
// moment they were made for. These are test passports from a test registrar on a test root; none is a real passport.
import { readFileSync } from "node:fs";
import { Verifier } from "@ainra/middleware";

const F = new URL("../specimens/", import.meta.url);
export const read = (f: string) => JSON.parse(readFileSync(new URL(f, F), "utf8"));
const dir = read("directory.json"), roots = read("roots.json");
/** The specimens' names and public keys, and `now`: the moment the specimens verify at. */
export const H = read("holders.json");
export const NOW: number = H.now;
export const verifier = Verifier.fromDirectoryB64(dir, roots.root_ed25519, roots.root_slh)!;
export const bundle = (n: string) => Buffer.from(JSON.stringify(read(`bundle-${n}.json`))).toString("base64url");
