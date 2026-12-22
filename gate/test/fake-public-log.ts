// A FAKE public log, for tests only. It listens on 127.0.0.1, signs with a test key it makes when it starts, and is
// not Sigstore's Rekor or any real log: nothing it says shows that anything was filed anywhere.
//
// It answers the one write call of Rekor version 2 as that log's documentation describes it (POST
// /api/v2/log/entries with a `hashedRekordRequestV002`), keeps a real Merkle tree (RFC 9162 hashing), and answers
// with the entry, a proof and a checkpoint in signed-note form under its own name and key. It checks the request
// the way the documentation says the real log does: the key type must be PKIX_ED25519_PH, and the signature must be
// an Ed25519ph signature of the digest. That check is written here from RFC 8032, from the digest alone, with other
// code than the client uses to sign, so the two cannot agree on a mistake.
// It counts every request it gets, so a test can show that none was made.
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { ed25519 } from "@noble/curves/ed25519";

/** The name this FAKE log signs its checkpoints with. Not an address: nothing answers to it. */
export const FAKE_LOG_NAME = "fake-public-log.test/a-fake-for-tests";

const sha256 = (...parts: Uint8Array[]) => {
  const h = createHash("sha256");
  for (const p of parts) h.update(p);
  return h.digest();
};
const le = (b: Uint8Array) => BigInt("0x" + Buffer.from(b).reverse().toString("hex"));

/** Ed25519ph, checked from the SHA-512 digest of the message (RFC 8032, sections 5.1 and 5.1.7, empty context). */
export function fakeVerifyEd25519ph(sig: Uint8Array, digest: Uint8Array, publicKey: Uint8Array): boolean {
  try {
    if (sig.length !== 64 || digest.length !== 64 || publicKey.length !== 32) return false;
    const Point = ed25519.ExtendedPoint, L = ed25519.CURVE.n;
    const R = Point.fromHex(sig.subarray(0, 32)), A = Point.fromHex(publicKey), S = le(sig.subarray(32));
    if (S >= L) return false;
    const dom = Buffer.concat([Buffer.from("SigEd25519 no Ed25519 collisions", "latin1"), Buffer.from([1, 0])]);
    const k = le(createHash("sha512").update(dom).update(sig.subarray(0, 32)).update(publicKey).update(digest).digest()) % L;
    return Point.BASE.multiply(S).equals(R.add(A.multiply(k)));
  } catch {
    return false;
  }
}

/** The root of the leaf hashes `d` (RFC 9162, section 2.1.1), and the proof for the leaf at `m` (section 2.1.3.1). */
function fakeRoot(d: Buffer[]): Buffer {
  if (d.length === 1) return d[0];
  let k = 1;
  while (k * 2 < d.length) k *= 2;
  return sha256(Buffer.from([1]), fakeRoot(d.slice(0, k)), fakeRoot(d.slice(k)));
}
function fakeProof(m: number, d: Buffer[]): Buffer[] {
  if (d.length === 1) return [];
  let k = 1;
  while (k * 2 < d.length) k *= 2;
  return m < k ? [...fakeProof(m, d.slice(0, k)), fakeRoot(d.slice(k))] : [...fakeProof(m - k, d.slice(k)), fakeRoot(d.slice(0, k))];
}

export interface FakePublicLog {
  /** The address to give as GATECHECK_PUBLIC_LOG_URL: http://127.0.0.1:<port>. */
  url: string;
  /** The name on its checkpoints. */
  name: string;
  /** Its test public key, 32 bytes. */
  publicKey: Uint8Array;
  /** How many requests it has got, of any kind. */
  requests(): number;
  /** The text of each request body it got. */
  bodies: string[];
  /** How it behaves: "up", or "error" (answers 500), or "silent" (never answers). */
  mode: "up" | "error" | "silent";
  close(): Promise<void>;
}

/** Starts the FAKE log. `o.name` and `o.padding` are for tests that need another name on the checkpoint, or a tree
 *  that already holds entries (so that a proof has hashes in it). */
export async function startFakePublicLog(o: { name?: string; padding?: number } = {}): Promise<FakePublicLog> {
  const secret = ed25519.utils.randomPrivateKey(), publicKey = ed25519.getPublicKey(secret), name = o.name ?? FAKE_LOG_NAME;
  const keyId = sha256(Buffer.from(name, "utf8"), Buffer.from([0x0a, 0x01]), publicKey);
  const leaves: Buffer[] = [];
  for (let i = 0; i < (o.padding ?? 0); i++) leaves.push(sha256(Buffer.from([0]), Buffer.from(`fake entry ${i}`)));
  let requests = 0;
  const bodies: string[] = [];
  const log: FakePublicLog = { url: "", name, publicKey, requests: () => requests, bodies, mode: "up", close: async () => {} };
  const refuse = (res: import("node:http").ServerResponse, status: number, message: string) => void res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ code: status, message }));
  const server = createServer((req, res) => {
    let text = "";
    req.on("data", (c) => (text += c)).on("end", () => {
      requests++;
      bodies.push(text);
      if (log.mode === "silent") return; // takes the request and never answers
      if (log.mode === "error") return refuse(res, 500, "internal error (the fake log was told to fail)");
      if (req.method !== "POST" || req.url !== "/api/v2/log/entries") return refuse(res, 404, "the fake log has one call: POST /api/v2/log/entries");
      let r: any;
      try {
        r = JSON.parse(text).hashedRekordRequestV002;
      } catch {
        r = null;
      }
      const digest = Buffer.from(String(r?.digest ?? ""), "base64"), sig = Buffer.from(String(r?.signature?.content ?? ""), "base64");
      // Either spelling of a member's name is taken, as a protobuf JSON reader takes both.
      const verifier = r?.signature?.verifier, keyText = String(verifier?.public_key?.raw_bytes ?? verifier?.publicKey?.rawBytes ?? "");
      const der = Buffer.from(keyText, "base64"), keyDetails = verifier?.key_details ?? verifier?.keyDetails;
      if (keyDetails !== "PKIX_ED25519_PH") return refuse(res, 400, `unsupported key details: ${String(keyDetails)}`);
      if (der.length !== 44 || der.subarray(0, 12).toString("hex") !== "302a300506032b6570032100" || digest.length !== 64) return refuse(res, 400, "not an Ed25519 key in SPKI form with a SHA-512 digest");
      if (!fakeVerifyEd25519ph(sig, digest, der.subarray(12))) return refuse(res, 400, "the signature is not an Ed25519ph signature of that digest by that key");
      // The entry's body, as the documentation writes it: keys in order, no spaces.
      const body = Buffer.from(JSON.stringify({ apiVersion: "0.0.2", kind: "hashedrekord", spec: { hashedRekordV002: { data: { algorithm: "SHA2_512", digest: r.digest }, signature: { content: r.signature.content, verifier: { keyDetails, publicKey: { rawBytes: keyText } } } } } }), "utf8");
      const index = leaves.push(sha256(Buffer.from([0]), body)) - 1;
      const root = fakeRoot(leaves).toString("base64"), note = `${name}\n${leaves.length}\n${root}\n`;
      const signature = Buffer.concat([keyId.subarray(0, 4), ed25519.sign(Buffer.from(note, "utf8"), secret)]).toString("base64");
      res.writeHead(201, { "content-type": "application/json" }).end(
        JSON.stringify({
          logIndex: String(index),
          logId: { keyId: keyId.toString("base64") },
          kindVersion: { kind: "hashedrekord", version: "0.0.2" },
          integratedTime: "0",
          inclusionProof: { logIndex: String(index), rootHash: root, treeSize: String(leaves.length), hashes: fakeProof(index, leaves).map((h) => h.toString("base64")), checkpoint: { envelope: `${note}\n— ${name} ${signature}\n` } },
          canonicalizedBody: body.toString("base64"),
        }),
      );
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const address = server.address();
  log.url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  log.close = () =>
    new Promise<void>((r) => {
      server.closeAllConnections();
      server.close(() => r());
    });
  return log;
}
