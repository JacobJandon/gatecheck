// The witness by itself: only the witness's routes (witness.ts), on a loopback port, with a database in memory and a
// key made for this run and gone with it. Nothing else of the API is started or imported: no registrar, no orders,
// no console. It is what the command that makes a sample record starts, to get real receipts for the sample.
//
// It is a witness in test mode, on the machine that starts it. A witness run beside the log it signs is not outside
// that machine, and its receipts show a client nothing more than the developer's own key does. Its own key answer
// says so ("This witness runs in test mode. Do not rely on its receipts.").
import { DatabaseSync } from "node:sqlite";
import { serve } from "@hono/node-server";
import { ed25519 } from "@noble/curves/ed25519";
import { Hono } from "hono";
import { HttpError } from "./http-error.ts";
import { WITNESS_SCHEMA, witnessRoutes, witnessSigner, type WitnessStore } from "./witness.ts";

export interface WitnessAlone {
  /** The address heads are filed at, in full: http://127.0.0.1:<port>/v1/witness/heads */
  headsUrl: string;
  /** The witness key's fingerprint, as GET /v1/witness/key gives it. */
  fingerprint: string;
  /** Stops listening and closes the database. */
  close(): Promise<void>;
}

/** The witness's two tables in a database in memory, with the same text the API's own schema is made with. */
export function memoryWitnessStore(): WitnessStore & { close(): void } {
  const sql = new DatabaseSync(":memory:");
  sql.exec(WITNESS_SCHEMA);
  type Args = (string | number | null)[];
  return {
    get: <T>(q: string, ...args: Args) => sql.prepare(q).get(...args) as T | undefined,
    all: <T>(q: string, ...args: Args) => sql.prepare(q).all(...args) as T[],
    run: (q: string, ...args: Args) => sql.prepare(q).run(...args),
    tx<T>(fn: () => T): T {
      sql.exec("BEGIN IMMEDIATE");
      try {
        const out = fn();
        sql.exec("COMMIT");
        return out;
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      }
    },
    close: () => sql.close(),
  };
}

/** Starts the witness on 127.0.0.1, on a port the system picks. `now` is its clock, in seconds since 1970: the
 *  machine's own unless a test or a sample gives another. */
export function startWitnessAlone(o: { now?: () => number } = {}): Promise<WitnessAlone> {
  const db = memoryWitnessStore();
  const signer = witnessSigner(ed25519.utils.randomPrivateKey());
  const app = new Hono();
  app.onError((err, c) => (err instanceof HttpError ? c.json({ error: err.message, ...err.extra }, err.status as 400) : c.json({ error: "internal error" }, 500)));
  app.notFound((c) => c.json({ error: "not found" }, 404));
  witnessRoutes(app, { db, now: o.now ?? (() => Math.floor(Date.now() / 1000)), signer, mode: "dev", lookups: (_c, next) => next() });
  return new Promise((resolve) => {
    const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, (info) =>
      resolve({
        headsUrl: `http://127.0.0.1:${info.port}/v1/witness/heads`,
        fingerprint: signer.kid,
        close: () => new Promise<void>((done) => server.close(() => (db.close(), done()))),
      }),
    );
  });
}
