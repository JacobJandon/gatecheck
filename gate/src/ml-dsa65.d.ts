// The types of gate/src/ml-dsa65.js (written by gate/scripts/vendor-ml-dsa.mjs): ML-DSA-65 of @noble/post-quantum 0.2.1.
export declare const ml_dsa65: {
  keygen(seed?: Uint8Array): { publicKey: Uint8Array; secretKey: Uint8Array };
  sign(secretKey: Uint8Array, msg: Uint8Array, ctx?: Uint8Array, random?: Uint8Array): Uint8Array;
  verify(publicKey: Uint8Array, msg: Uint8Array, sig: Uint8Array, ctx?: Uint8Array): boolean;
};
