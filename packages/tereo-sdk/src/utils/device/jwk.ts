import type { JsonWebKey, KeyObject } from "node:crypto";
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomUUID,
  sign,
} from "node:crypto";

export type DeviceKeyAlgorithm = "ES256" | "ES384" | "ES512";

const PARAMS: Record<DeviceKeyAlgorithm, { namedCurve: string; hash: string }> =
  {
    ES256: { namedCurve: "P-256", hash: "sha256" },
    ES384: { namedCurve: "secp384r1", hash: "sha384" },
    ES512: { namedCurve: "secp521r1", hash: "sha512" },
  };

/** A key the device holds: the private JWK, and the RFC 7638 thumbprint that is its `kid`. */
export interface DeviceKey {
  kid: string;
  alg: DeviceKeyAlgorithm;
  privateJwk: JsonWebKey;
}

export const base64url = (data: Buffer | string): string =>
  Buffer.from(data).toString("base64url");

export const sha256Base64url = (value: string): string =>
  createHash("sha256").update(value).digest("base64url");

export const newJti = (): string => randomUUID();

/** RFC 7638 thumbprint of an EC public key. */
export function jwkThumbprint(jwk: JsonWebKey): string {
  const { crv, kty, x, y } = jwk;
  if (kty !== "EC" || !crv || !x || !y) {
    throw new Error("@tereo-io/sdk/device: only EC keys are supported");
  }
  return sha256Base64url(JSON.stringify({ crv, kty, x, y }));
}

export function publicJwk(jwk: JsonWebKey): JsonWebKey {
  const { crv, kty, x, y } = jwk;
  return { kty, crv, x, y };
}

export function generateDeviceKey(alg: DeviceKeyAlgorithm): DeviceKey {
  const { privateKey } = generateKeyPairSync("ec", {
    namedCurve: PARAMS[alg].namedCurve,
  });
  const privateJwk = privateKey.export({ format: "jwk" });
  return { kid: jwkThumbprint(privateJwk), alg, privateJwk };
}

/** The public half as registered with core (RFC 7591 `jwks`). */
export function registrationJwk(
  key: DeviceKey
): JsonWebKey & { kid: string; alg: string; use: string } {
  return {
    ...publicJwk(key.privateJwk),
    kid: key.kid,
    alg: key.alg,
    use: "sig",
  };
}

export function importPrivateKey(key: DeviceKey): KeyObject {
  return createPrivateKey({ key: key.privateJwk, format: "jwk" });
}

/** Compact JWS; ECDSA signatures are IEEE P1363 (r || s), as JWS requires, not DER. */
export function signJwt(
  key: DeviceKey,
  header: Record<string, unknown>,
  claims: Record<string, unknown>
): string {
  const signingInput = `${base64url(JSON.stringify({ alg: key.alg, ...header }))}.${base64url(JSON.stringify(claims))}`;
  const signature = sign(PARAMS[key.alg].hash, Buffer.from(signingInput), {
    key: importPrivateKey(key),
    dsaEncoding: "ieee-p1363",
  });
  return `${signingInput}.${base64url(signature)}`;
}

export function createPublicKeyFromJwk(jwk: JsonWebKey): KeyObject {
  return createPublicKey({ key: publicJwk(jwk), format: "jwk" });
}
