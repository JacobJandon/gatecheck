# For an AI agent that works in this repository

- Read `README.md`, then `CONTRIBUTING.md`. Every change comes with a test that fails without it.
- Nothing is built. Node 22.18 or later runs the TypeScript files as they are.
- `npm ci`, then `npm run typecheck` and `npm test`. All of it passes, or the change is not ready.
- Never write that something works or holds unless a test shows it. Put the limit beside the claim.
- A change to what leaves the machine, or to what a file holds, changes `docs/what-we-collect.md` with it.
- Tests run on fixtures and on 127.0.0.1. Reach no other host.
- Never open, print or commit a key, a token or an `.env` file.
