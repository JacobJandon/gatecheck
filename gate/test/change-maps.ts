// The two maps of the tests of the check on the client's repository: one in each direction. Kept apart from
// change-support.ts, which makes developers' statements, so that the tests of the check alone need nothing else.
import type { ProjectMap } from "../src/map.ts";

const ROLE = "the client's head of engineering";
/** Everything closed except what the list opens. Parts: 1 web/ (change), 2 docs/ (read only), 3 tools/ (ask, no
 *  approval), 4 mail/ (ask, approved until 20 December), 5 old/ (ask, approval ended on 10 December). */
export const CLOSED_FIRST: ProjectMap = {
  gatecheck_map: 1,
  agreed: { by: ROLE, on: "2026-12-01" },
  folders: [
    { path: "web/", ai: "only", may: "change" },
    { path: "docs/", ai: "only", may: "read" },
    { path: "tools/", ai: "ask", contact: ROLE },
    { path: "mail/", ai: "ask", contact: ROLE, approval: { by: ROLE, on: "2026-12-01", until: "2026-12-20T00:00:00Z" } },
    { path: "old/", ai: "ask", contact: ROLE, approval: { by: ROLE, on: "2026-12-01", until: "2026-12-10T00:00:00Z" } },
  ],
  rest: { ai: "no", reason: "The client's own code" },
};
/** Everything open except what the list closes. Parts: 1 payments/ (no), 2 data/customers/ (no). */
export const OPEN_FIRST: ProjectMap = {
  gatecheck_map: 1,
  agreed: { by: ROLE, on: "2026-12-01" },
  folders: [
    { path: "payments/", ai: "no", reason: "Payment code" },
    { path: "data/customers/", ai: "no", reason: "Personal data" },
  ],
  rest: { ai: "only", may: "change" },
};
