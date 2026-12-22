// Loaded before the tests (`--import`, in each package.json): the throwaway folders a test file makes with mkdtempSync
// are removed when that file ends well. When one of its tests failed they stay, to be looked at, and a line says where.
//
// WHAT IT DOES NOT DO. A folder that a program started by a test makes for itself stays, and so does one that a test
// closed to writing.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

const disk = fs as unknown as { mkdtempSync: (...asked: unknown[]) => string };
const made: string[] = [], make = disk.mkdtempSync;
disk.mkdtempSync = (...asked) => {
  const at = make(...asked);
  made.push(at);
  return at;
};
syncBuiltinESMExports(); // the files that import { mkdtempSync } get this one

process.on("exit", (code) => {
  if (made.length === 0) return;
  if (code !== 0) return console.error(`a test failed, so the folders this file made are kept (${made.length}): ${made[0]} is the first`);
  for (const at of made) {
    try {
      fs.rmSync(at, { recursive: true, force: true });
    } catch {
      // closed to writing by its test
    }
  }
});
