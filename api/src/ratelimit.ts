// A per-client token bucket for public, unauthenticated lookups, so nobody can enumerate passports, names or agents
// at speed. In memory (one API process); answers 429 with Retry-After. The client is the socket's address, or, behind
// our own TLS proxy (GATECHECK_TRUST_PROXY=1), the address that proxy appended last to X-Forwarded-For.
//
// What it holds about a client, and for how long. An address is held in this process's memory only, with a number of
// tokens and the time of its last request. Nothing here writes it to a disk or a log. It is forgotten once it has
// been idle for FORGET_AFTER_SECONDS (two minutes): on the next request from anyone, and, when no request comes, by
// a timer that runs every SWEEP_EVERY_MS (30 seconds) while any address is held. So an address stays in memory for
// at most two and a half minutes after its last request, and not at all once the process stops. Forgetting changes
// no answer: a bucket is full again after one idle minute, so an address forgotten after two starts as it would have.
// The timer never keeps the process alive. Tests: api/test/ratelimit-forgets.test.ts.
import type { Context, Next } from "hono";
import { getConnInfo } from "@hono/node-server/conninfo";

/** An address idle for longer than this is forgotten. */
export const FORGET_AFTER_SECONDS = 120;
/** How often the timer looks for idle addresses while any is held. */
export const SWEEP_EVERY_MS = 30_000;

export function clientKey(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    const xff = c.req.header("x-forwarded-for");
    if (xff) return xff.split(",").pop()!.trim();
  }
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "local"; // in-process requests (tests) have no socket
  }
}

export interface RateLimit {
  (c: Context, next: Next): Promise<Response | void>;
  /** How many addresses are held in memory at this moment. */
  held(): number;
}

export function rateLimit(o: { perMinute: number; trustProxy: boolean; now?: () => number; sweepEveryMs?: number }): RateLimit {
  const now = o.now ?? (() => Date.now() / 1000);
  const rate = o.perMinute / 60;
  // Kept in the order of each address's last request, oldest first: an address is taken out and put back at the end
  // every time it asks. So the idle ones are always at the front, and forgetting them costs no more than their number.
  const buckets = new Map<string, { tokens: number; at: number }>();
  const forget = (t: number) => {
    for (const [k, b] of buckets) {
      if (t - b.at <= FORGET_AFTER_SECONDS) break;
      buckets.delete(k);
    }
  };
  // The timer exists only while an address is held, and is unref'd: it never keeps the process alive.
  let timer: ReturnType<typeof setTimeout> | null = null;
  const arm = () => {
    if (timer || !buckets.size) return;
    timer = setTimeout(() => {
      timer = null;
      forget(now());
      arm();
    }, o.sweepEveryMs ?? SWEEP_EVERY_MS);
    timer.unref();
  };
  const limit = async (c: Context, next: Next) => {
    const t = now();
    forget(t);
    const key = clientKey(c, o.trustProxy);
    const b = buckets.get(key) ?? { tokens: o.perMinute, at: t };
    b.tokens = Math.min(o.perMinute, b.tokens + (t - b.at) * rate);
    b.at = t;
    buckets.delete(key);
    buckets.set(key, b);
    arm();
    if (b.tokens < 1) {
      const wait = Math.ceil((1 - b.tokens) / rate);
      return c.json({ error: `too many lookups; try again in ${wait} s` }, 429, { "retry-after": String(wait) });
    }
    b.tokens -= 1;
    await next();
  };
  return Object.assign(limit, { held: () => buckets.size });
}
