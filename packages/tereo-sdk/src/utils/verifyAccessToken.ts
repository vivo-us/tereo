import type { JsonWebKey, KeyObject } from "node:crypto";
import { createPublicKey, verify } from "node:crypto";
import { trimTrailingSlashes } from "./url.js";

/** The `tereo_device` claim on a token issued to an enrolled device. */
export interface TereoDeviceClaim {
  id: string;
  /** The slug of the service the device enrolled with. */
  service: string;
  owner: { type: "user" | "organization"; id: string };
}

export interface AccessTokenClaims {
  iss: string;
  sub: string;
  aud?: string | string[];
  exp: number;
  iat?: number;
  nbf?: number;
  jti?: string;
  scope?: string;
  client_id?: string;
  org_id?: string;
  tereo_device?: TereoDeviceClaim;
  [claim: string]: unknown;
}

export interface AccessTokenVerifierOptions {
  /** Core's PUBLIC_URL; the token's `iss` must equal it, and its JWKS comes from its discovery document. */
  issuer: string;
  /** The token's `aud` must contain one of these: the service's slug, as a rule. */
  audience: string | string[];
  /** Clock skew allowed on `exp` and `nbf`. Default 30. */
  leewaySeconds?: number;
  /** How long fetched keys are used before a refresh is tried. Default 3600. */
  jwksTtlSeconds?: number;
  /** Least time between JWKS fetches, so unknown `kid`s cannot hammer core. Default 30. */
  minRefetchSeconds?: number;
  fetch?: typeof fetch;
  /** Milliseconds since the epoch. */
  now?: () => number;
}

export type AccessTokenErrorReason =
  | "malformed"
  | "unsupported"
  | "unknown_key"
  | "bad_signature"
  | "bad_issuer"
  | "bad_audience"
  | "expired"
  | "not_yet_valid"
  /** A claim has the wrong type, such as a `tereo_device` of the wrong shape. */
  | "invalid_claims"
  | "jwks_unavailable";

export class AccessTokenError extends Error {
  constructor(
    readonly reason: AccessTokenErrorReason,
    message: string
  ) {
    super(message);
    this.name = "AccessTokenError";
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const decode = (part: string): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(
      Buffer.from(part, "base64url").toString()
    );
    if (isObject(value)) return value;
  } catch {
    // Reported below as malformed.
  }
  throw new AccessTokenError("malformed", "token is not a JWT");
};

const isDeviceClaim = (value: unknown): value is TereoDeviceClaim =>
  isObject(value) &&
  typeof value.id === "string" &&
  typeof value.service === "string" &&
  isObject(value.owner) &&
  (value.owner.type === "user" || value.owner.type === "organization") &&
  typeof value.owner.id === "string";

function checkClaims(claims: Record<string, unknown>): AccessTokenClaims {
  const bad = (claim: string) =>
    new AccessTokenError("invalid_claims", `${claim} is malformed`);
  if (typeof claims.sub !== "string") throw bad("sub");
  if (
    claims.aud !== undefined &&
    typeof claims.aud !== "string" &&
    !(
      Array.isArray(claims.aud) &&
      claims.aud.every((a) => typeof a === "string")
    )
  ) {
    throw bad("aud");
  }
  for (const claim of ["iat", "nbf"] as const) {
    if (claims[claim] !== undefined && typeof claims[claim] !== "number") {
      throw bad(claim);
    }
  }
  if (
    claims.tereo_device !== undefined &&
    !isDeviceClaim(claims.tereo_device)
  ) {
    throw bad("tereo_device");
  }
  return claims as AccessTokenClaims;
}

/**
 * Verifies core's RS256 `at+jwt` access tokens in-process against its JWKS.
 * Identity (who the token names) keeps verifying through a core outage while
 * keys are cached; what the caller may do still comes from introspection or
 * the permission check, which a signature cannot answer.
 */
export function createAccessTokenVerifier(
  options: AccessTokenVerifierOptions
): (token: string) => Promise<AccessTokenClaims> {
  const issuer = trimTrailingSlashes(options.issuer);
  const doFetch = options.fetch ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const leeway = options.leewaySeconds ?? 30;
  const ttl = (options.jwksTtlSeconds ?? 3600) * 1000;
  const minRefetch = (options.minRefetchSeconds ?? 30) * 1000;
  const audiences = [options.audience].flat();
  if (audiences.length === 0 || audiences.some((a) => !a)) {
    throw new TypeError("createAccessTokenVerifier needs an audience");
  }

  let jwksUri: string | undefined;
  let keys = new Map<string, KeyObject>();
  let fetchedAt = 0;
  let attemptedAt = -Infinity;
  let refreshing: Promise<void> | undefined;

  const getJson = async (url: string): Promise<Record<string, unknown>> => {
    const res = await doFetch(url);
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    const body: unknown = await res.json();
    if (!isObject(body)) throw new Error(`${url} answered no JSON object`);
    return body;
  };

  const discoverJwksUri = async (): Promise<string> => {
    if (jwksUri) return jwksUri;
    const doc = await getJson(
      `${issuer}/.well-known/oauth-authorization-server`
    );
    if (
      typeof doc.issuer !== "string" ||
      trimTrailingSlashes(doc.issuer) !== issuer
    ) {
      throw new Error("discovery names another issuer");
    }
    if (typeof doc.jwks_uri !== "string") {
      throw new Error("discovery names no jwks_uri");
    }
    jwksUri = doc.jwks_uri;
    return jwksUri;
  };

  const refresh = (): Promise<void> => {
    refreshing ??= (async () => {
      attemptedAt = now();
      const body = await getJson(await discoverJwksUri());
      const next = new Map<string, KeyObject>();
      for (const jwk of Array.isArray(body.keys) ? body.keys : []) {
        if (
          !isObject(jwk) ||
          jwk.kty !== "RSA" ||
          typeof jwk.kid !== "string" ||
          (jwk.alg !== undefined && jwk.alg !== "RS256") ||
          (jwk.use !== undefined && jwk.use !== "sig")
        ) {
          continue;
        }
        try {
          next.set(
            jwk.kid,
            createPublicKey({ key: jwk as JsonWebKey, format: "jwk" })
          );
        } catch {
          // One unusable key leaves the others usable.
        }
      }
      keys = next;
      fetchedAt = now();
    })().finally(() => {
      refreshing = undefined;
    });
    return refreshing;
  };
  async function keyFor(kid: string): Promise<KeyObject> {
    const known = keys.get(kid);
    const stale = now() - fetchedAt > ttl;
    if (known && !stale) return known;
    const mayFetch = now() - attemptedAt >= minRefetch;
    // A refresh under way is awaited by every caller, so a burst of unknown
    // kids costs one fetch.
    if (refreshing || mayFetch || (!known && !fetchedAt)) {
      try {
        await refresh();
      } catch (err) {
        // A cached key still verifies while core is unreachable.
        if (!keys.has(kid)) {
          throw new AccessTokenError(
            "jwks_unavailable",
            `could not fetch core's keys: ${(err as Error).message}`
          );
        }
      }
    }
    const key = keys.get(kid);
    if (!key) throw new AccessTokenError("unknown_key", `no key ${kid}`);
    return key;
  }

  return async (token) => {
    const parts = token.split(".");
    if (parts.length !== 3) {
      throw new AccessTokenError("malformed", "token is not a JWT");
    }
    const header = decode(parts[0]);
    if (header.alg !== "RS256") {
      throw new AccessTokenError("unsupported", "only RS256 is accepted");
    }
    const type = String(header.typ ?? "").toLowerCase();
    if (type !== "at+jwt" && type !== "application/at+jwt") {
      throw new AccessTokenError("unsupported", "token is not an at+jwt");
    }
    if (typeof header.kid !== "string") {
      throw new AccessTokenError("malformed", "token has no kid");
    }
    const payload = decode(parts[1]);

    const key = await keyFor(header.kid);
    const valid = verify(
      "sha256",
      Buffer.from(`${parts[0]}.${parts[1]}`),
      key,
      Buffer.from(parts[2], "base64url")
    );
    if (!valid) {
      throw new AccessTokenError("bad_signature", "signature does not verify");
    }

    const claims = checkClaims(payload);
    if (
      typeof claims.iss !== "string" ||
      trimTrailingSlashes(claims.iss) !== issuer
    ) {
      throw new AccessTokenError("bad_issuer", "unexpected issuer");
    }
    const seconds = Math.floor(now() / 1000);
    if (typeof claims.exp !== "number" || claims.exp + leeway <= seconds) {
      throw new AccessTokenError("expired", "token expired");
    }
    if (typeof claims.nbf === "number" && claims.nbf - leeway > seconds) {
      throw new AccessTokenError("not_yet_valid", "token not valid yet");
    }
    const present = [claims.aud ?? []].flat();
    if (!audiences.some((a) => present.includes(a))) {
      throw new AccessTokenError("bad_audience", "unexpected audience");
    }
    return claims;
  };
}
