// The error a route throws to answer with a status and a message, and the JSON object type the routes share.
// Kept in a file of its own, with no import, so that a route module that needs nothing else of the API (the witness,
// witness.ts) can be run and read without the rest. http.ts hands the same class on to every other route module.
export type Json = Record<string, unknown>;

export class HttpError extends Error {
  readonly status: number;
  readonly extra: Json;
  constructor(status: number, message: string, extra: Json = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
export const bad = (msg: string, extra: Json = {}) => new HttpError(400, msg, extra);
