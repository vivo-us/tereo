import { calculateJwkThumbprint, importJWK, type JWK } from "jose";
import type { DeviceKeyAlgorithm } from "./policy.js";

/** The algorithm each curve signs with (RFC 7518 section 3.4). */
const ALGORITHM_BY_CURVE: Record<string, DeviceKeyAlgorithm> = {
  "P-256": "ES256",
  "P-384": "ES384",
  "P-521": "ES512",
};

/** A registered public key as a device row stores it. */
export interface DeviceKey {
  kty: "EC";
  crv: string;
  x: string;
  y: string;
  kid: string;
  alg: DeviceKeyAlgorithm;
}

const BASE64URL = /^[A-Za-z0-9_-]+$/;

export class InvalidDeviceKeyError extends Error {}

/** The algorithm a public EC JWK signs with, or null for any other key. */
export const algorithmOf = (jwk: unknown): DeviceKeyAlgorithm | null => {
  if (!jwk || typeof jwk !== "object") return null;
  const { kty, crv } = jwk as { kty?: unknown; crv?: unknown };
  if (kty !== "EC" || typeof crv !== "string") return null;
  return ALGORITHM_BY_CURVE[crv] ?? null;
};

/** RFC 7638 thumbprint (SHA-256, base64url) of a public EC key. */
export const thumbprintOf = (jwk: {
  kty: string;
  crv: string;
  x: string;
  y: string;
}): Promise<string> =>
  calculateJwkThumbprint(
    { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
    "sha256"
  );

/**
 * A JWK a device sent, checked and reduced to what is stored: a public EC key
 * on an allowed curve, never a private one. Its `kid` is its thumbprint when
 * it names none. Throws InvalidDeviceKeyError with the reason.
 */
export const parseDeviceKey = async (
  jwk: unknown,
  allowed: readonly DeviceKeyAlgorithm[]
): Promise<DeviceKey & { thumbprint: string }> => {
  if (!jwk || typeof jwk !== "object" || Array.isArray(jwk)) {
    throw new InvalidDeviceKeyError("each key must be a JWK object");
  }
  const key = jwk as Record<string, unknown>;
  if ("d" in key) {
    throw new InvalidDeviceKeyError('a key must be public: remove "d"');
  }
  const alg = algorithmOf(key);
  if (!alg) {
    throw new InvalidDeviceKeyError(
      "each key must be an EC key on P-256, P-384 or P-521"
    );
  }
  if (!allowed.includes(alg)) {
    throw new InvalidDeviceKeyError(
      `${alg} keys are not allowed; use one of ${allowed.join(", ")}`
    );
  }
  if (key.alg !== undefined && key.alg !== alg) {
    throw new InvalidDeviceKeyError(`a ${key.crv} key's alg must be ${alg}`);
  }
  if (key.use !== undefined && key.use !== "sig") {
    throw new InvalidDeviceKeyError("a key's use must be sig");
  }
  if (
    typeof key.x !== "string" ||
    typeof key.y !== "string" ||
    !BASE64URL.test(key.x) ||
    !BASE64URL.test(key.y)
  ) {
    throw new InvalidDeviceKeyError("a key needs base64url x and y");
  }
  if (
    key.kid !== undefined &&
    (typeof key.kid !== "string" ||
      key.kid.length === 0 ||
      key.kid.length > 128)
  ) {
    throw new InvalidDeviceKeyError("a key's kid must be 1-128 characters");
  }
  const crv = key.crv as string;
  try {
    // Refuses a point off the curve.
    await importJWK({ kty: "EC", crv, x: key.x, y: key.y }, alg);
  } catch {
    throw new InvalidDeviceKeyError("a key is not a valid point on its curve");
  }
  const thumbprint = await thumbprintOf({ kty: "EC", crv, x: key.x, y: key.y });
  return {
    kty: "EC",
    crv,
    x: key.x,
    y: key.y,
    kid: (key.kid as string | undefined) ?? thumbprint,
    alg,
    thumbprint,
  };
};

/** The stored keys of a device row, dropping anything malformed. */
export const storedKeys = (value: unknown): DeviceKey[] =>
  Array.isArray(value)
    ? value.filter(
        (k): k is DeviceKey =>
          !!k &&
          typeof k === "object" &&
          typeof (k as DeviceKey).kid === "string" &&
          algorithmOf(k) !== null
      )
    : [];

/** The public JWK a stored key is published as. */
export const publicJwk = (key: DeviceKey): JWK => ({
  kty: key.kty,
  crv: key.crv,
  x: key.x,
  y: key.y,
  kid: key.kid,
  alg: key.alg,
  use: "sig",
});
