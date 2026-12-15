import { newJti, publicJwk, sha256Base64url, signJwt } from "./jwk.js";
import type { DeviceKey } from "./jwk.js";

export interface DpopProofInput {
  key: DeviceKey;
  method: string;
  /** The request URL; the query and fragment are left out of `htu`. */
  url: string;
  /** The access token being presented, bound by `ath`. */
  accessToken?: string;
  nonce?: string;
  /** Unix seconds. */
  now?: number;
}

/** RFC 9449 section 4 DPoP proof. */
export function createDpopProof(input: DpopProofInput): string {
  const url = new URL(input.url);
  url.search = "";
  url.hash = "";
  return signJwt(
    input.key,
    { typ: "dpop+jwt", jwk: publicJwk(input.key.privateJwk) },
    {
      jti: newJti(),
      htm: input.method.toUpperCase(),
      htu: url.toString(),
      iat: input.now ?? Math.floor(Date.now() / 1000),
      ...(input.accessToken ? { ath: sha256Base64url(input.accessToken) } : {}),
      ...(input.nonce ? { nonce: input.nonce } : {}),
    }
  );
}

export interface ClientAssertionInput {
  key: DeviceKey;
  clientId: string;
  /** The token endpoint URL. */
  audience: string;
  /** Unix seconds. */
  now?: number;
  /** Seconds the assertion stays valid; core accepts at most 300. Default 60. */
  ttlSeconds?: number;
}

/** RFC 7523 client assertion for `private_key_jwt`. */
export function createClientAssertion(input: ClientAssertionInput): string {
  const now = input.now ?? Math.floor(Date.now() / 1000);
  return signJwt(
    input.key,
    { typ: "JWT", kid: input.key.kid },
    {
      iss: input.clientId,
      sub: input.clientId,
      aud: input.audience,
      jti: newJti(),
      iat: now,
      exp: now + Math.min(input.ttlSeconds ?? 60, 300),
    }
  );
}
