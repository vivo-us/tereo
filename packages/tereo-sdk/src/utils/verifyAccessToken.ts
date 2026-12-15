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
  /** Core's PUBLIC_URL; the token's `iss` must equal it. */
  issuer: string;
  /** When given, the token's `aud` must contain one of these. */
  audience?: string | string[];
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

export class AccessTokenError extends Error {
  constructor(
    /** `malformed`, `unsupported`, `unknown_key`, `bad_signature`, `bad_issuer`, `bad_audience`, `expired`, `not_yet_valid` or `jwks_unavailable`. */
    readonly reason: string,
    message: string
  ) {
    super(message);
    this.name = "AccessTokenError";
  }
}

const decode = (part: string): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(
      Buffer.from(part, "base64url").toString()
    );
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    // Reported below as malformed.
  }
  throw new AccessTokenError("malformed", "token is not a JWT");
};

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
  const audiences = options.audience ? [options.audience].flat() : undefined;

  let keys = new Map<string, KeyObject>();
  let fetchedAt = 0;
  let attemptedAt = -Infinity;
  let refreshing: Promise<void> | undefined;

  const refresh = (): Promise<void> => {
    refreshing ??= (async () => {
      attemptedAt = now();
      const res = await doFetch(`${issuer}/.well-known/jwks.json`);
      if (!res.ok) throw new Error(`JWKS answered ${res.status}`);
      const body = (await res.json()) as {
        keys?: (JsonWebKey & { kid?: string })[];
      };
      const next = new Map<string, KeyObject>();
      for (const jwk of body.keys ?? []) {
        if (jwk.kty === "RSA" && jwk.kid) {
          next.set(jwk.kid, createPublicKey({ key: jwk, format: "jwk" }));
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
    if (mayFetch || (!known && !fetchedAt)) {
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
    const claims = decode(parts[1]) as AccessTokenClaims;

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

    if (
      typeof claims.iss !== "string" ||
      claims.iss.replace(/\/+$/, "") !== issuer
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
    if (audiences) {
      const present = [claims.aud ?? []].flat();
      if (!audiences.some((a) => present.includes(a))) {
        throw new AccessTokenError("bad_audience", "unexpected audience");
      }
    }
    return claims;
  };
}
