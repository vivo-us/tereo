import { decodeProtectedHeader, importJWK, jwtVerify } from "jose";
import { algorithmOf, thumbprintOf } from "./keys.js";
import { DEVICE_KEY_ALGORITHMS } from "./policy.js";
import { trimTrailing } from "../strings.js";
import { OAuth2Error } from "../errors.js";
import type { Request } from "express";
import { spendJti } from "./replay.js";
import { createHash } from "crypto";
import env from "../../env.js";

/** How far a proof's `iat` may be from now, either way (RFC 9449 section 11.1). */
export const DPOP_IAT_WINDOW_SECONDS = 60;
const MAX_PROOF_LENGTH = 4096;

export interface DpopProof {
  /** RFC 7638 thumbprint of the proof's key: what a credential is bound to. */
  jkt: string;
}

/**
 * The URL a proof's `htu` must name: core's public URL and the request's path,
 * without query or fragment. Built from PUBLIC_URL, not the request, which a
 * proxy may have rewritten.
 */
export const expectedHtu = (req: Request): string =>
  `${trimTrailing(env.PUBLIC_URL, "/")}${trimTrailing(
    req.originalUrl.split("?")[0].split("#")[0],
    "/"
  )}`;

const sameUrl = (a: string, b: string): boolean => {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return (
      x.origin === y.origin &&
      trimTrailing(x.pathname, "/") === trimTrailing(y.pathname, "/")
    );
  } catch {
    return false;
  }
};

/** base64url SHA-256 of an access token, a proof's `ath` (RFC 9449 section 4.2). */
export const accessTokenHash = (token: string): string =>
  createHash("sha256").update(token, "ascii").digest("base64url");

/**
 * Checks the request's DPoP proof (RFC 9449 section 4.3): one `DPoP` header,
 * `typ` `dpop+jwt`, an allowed EC algorithm, a public `jwk` in the header,
 * `htm` and `htu` for this request, `iat` within a minute of now, `ath` for
 * `accessToken` when one is presented, and a `jti` never seen before. Throws
 * `invalid_dpop_proof` with `status` (400 at the token and authorization
 * endpoints, 401 where a token is presented); 503 without Redis.
 */
export const verifyDpopProof = async (
  req: Request,
  {
    accessToken,
    status = 400,
  }: { accessToken?: string; status?: 400 | 401 } = {}
): Promise<DpopProof> => {
  const fail = (description: string) =>
    status === 401
      ? new OAuth2Error("invalid_dpop_proof", description, 401)
      : new OAuth2Error("invalid_dpop_proof", description);

  const header = req.headers.dpop;
  if (typeof header !== "string" || header.length === 0) {
    throw fail("A DPoP proof is required");
  }
  if (header.length > MAX_PROOF_LENGTH || header.includes(",")) {
    throw fail("Send exactly one DPoP proof");
  }

  let protectedHeader: ReturnType<typeof decodeProtectedHeader>;
  try {
    protectedHeader = decodeProtectedHeader(header);
  } catch {
    throw fail("The DPoP proof is not a JWT");
  }
  const { typ, alg, jwk } = protectedHeader;
  if (typ !== "dpop+jwt") throw fail("The DPoP proof's typ must be dpop+jwt");
  if (
    typeof alg !== "string" ||
    !(DEVICE_KEY_ALGORITHMS as readonly string[]).includes(alg)
  ) {
    throw fail(
      `The DPoP proof's alg must be one of ${DEVICE_KEY_ALGORITHMS.join(", ")}`
    );
  }
  if (!jwk || "d" in jwk || algorithmOf(jwk) !== alg) {
    throw fail("The DPoP proof needs the public EC key for its alg in jwk");
  }

  let payload: Record<string, unknown>;
  try {
    const key = await importJWK(jwk, alg);
    ({ payload } = await jwtVerify(header, key, {
      typ: "dpop+jwt",
      algorithms: [alg],
      // iat is checked below, both ways.
      clockTolerance: DPOP_IAT_WINDOW_SECONDS,
    }));
  } catch {
    throw fail("The DPoP proof's signature does not verify");
  }

  const { jti, htm, htu, iat, ath } = payload;
  if (typeof jti !== "string" || jti.length === 0 || jti.length > 256) {
    throw fail("The DPoP proof needs a jti");
  }
  if (htm !== req.method) throw fail("The DPoP proof's htm does not match");
  if (typeof htu !== "string" || !sameUrl(htu, expectedHtu(req))) {
    throw fail("The DPoP proof's htu does not match this endpoint");
  }
  const now = Math.floor(Date.now() / 1000);
  if (
    typeof iat !== "number" ||
    Math.abs(now - iat) > DPOP_IAT_WINDOW_SECONDS
  ) {
    throw fail("The DPoP proof's iat is not current");
  }
  if (accessToken !== undefined && ath !== accessTokenHash(accessToken)) {
    throw fail("The DPoP proof's ath does not match the token");
  }

  const jkt = await thumbprintOf(
    jwk as { kty: string; crv: string; x: string; y: string }
  );
  if (!(await spendJti("dpop", jkt, jti, DPOP_IAT_WINDOW_SECONDS * 2))) {
    throw fail("The DPoP proof was used before");
  }
  return { jkt };
};

// The auth-scheme is case-insensitive (RFC 9110 section 11.1).
const DPOP_RE = /^dpop +(\S+) *$/i;

/** The token of an `Authorization: DPoP <token>` header, or null. */
export const dpopToken = (header: string | undefined): string | null =>
  header?.match(DPOP_RE)?.[1] ?? null;
