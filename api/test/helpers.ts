// What the witness's tests ask of `setup()`: the witness's own routes (src/witness.ts) over a database in memory,
// a key made for the test, and a clock the test moves. Nothing is listened on: requests go straight to the routes.
import { ed25519 } from "@noble/curves/ed25519";
import { Hono } from "hono";
import { HttpError } from "../src/http-error.ts";
import { memoryWitnessStore } from "../src/witness-alone.ts";
import { witnessRoutes, witnessSigner } from "../src/witness.ts";

export function setup() {
  let clock = Math.floor(Date.now() / 1000);
  const now = () => clock;
  const db = memoryWitnessStore();
  const app = new Hono();
  app.onError((err, c) => (err instanceof HttpError ? c.json({ error: err.message, ...err.extra }, err.status as 400) : c.json({ error: "internal error" }, 500)));
  app.notFound((c) => c.json({ error: "not found" }, 404));
  witnessRoutes(app, { db, now, signer: witnessSigner(ed25519.utils.randomPrivateKey()), mode: "dev", lookups: (_c, next) => next() });
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const raw = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
    const res = await app.request(`http://witness.test${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: raw });
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json, headers: res.headers };
  };
  return {
    app,
    db,
    call,
    now,
    advance: (secs: number) => {
      clock += secs;
    },
  };
}
