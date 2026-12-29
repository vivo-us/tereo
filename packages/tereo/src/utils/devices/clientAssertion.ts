import { decodeJwt, decodeProtectedHeader, importJWK, jwtVerify } from "jose";
import { publicJwk, storedKeys } from "./keys.js";
import type { DeviceRow } from "../db/devices.js";
import { parseDevicePolicy } from "./policy.js";
import { trimTrailing } from "../strings.js";
import { OAuth2Error } from "../errors.js";
import { spendJti } from "./replay.js";
import env from "../../env.js";

/** How far ahead a client assertion may expire (RFC 7523 section 3). */
export const MAX_ASSERTION_LIFETIME_SECONDS = 300;
const CLOCK_SKEW_SECONDS = 30;

const invalidClient = (description: string) =>
  new OAuth2Error("invalid_client", description, 401);

/** The `client_id` a client assertion names as its issuer, unverified. */
export const assertionClientId = (assertion: string): string | null => {
  try {
    const { iss, sub } = decodeJwt(assertion);
    return typeof iss === "string" && iss === sub ? iss : null;
  } catch {
    return null;
  }
};

/**
 * Authenticates a device by its `private_key_jwt` client assertion (RFC 7523
 * section 3, RFC 7521 section 4.2): signed by one of its registered keys with
 * an algorithm its service allows, `iss` and `sub` its client_id, `aud` the
 * issuer or the token endpoint, expiring within five minutes, with a `jti`
 * never seen before. Throws 401 `invalid_client`; 503 without Redis.
 */
export const verifyClientAssertion = async (
  assertion: string,
  device: DeviceRow
): Promise<void> => {
  const clientId = device.client.clientId;
  const policy = parseDevicePolicy(device.service.devicePolicy);
  if (!policy) throw invalidClient("Client authentication failed");

  let header: ReturnType<typeof decodeProtectedHeader>;
  try {
    header = decodeProtectedHeader(assertion);
  } catch {
    throw invalidClient("The client assertion is not a JWT");
  }
  // A key whose algorithm the service no longer allows stops signing, as
  // registration and rotation already refuse it.
  const keys = storedKeys(device.keys).filter(
    (k) =>
      policy.allowedKeyAlgorithms.includes(k.alg) &&
      k.alg === header.alg &&
      (header.kid === undefined || k.kid === header.kid)
  );
  if (keys.length === 0) {
    throw invalidClient(
      "The client assertion is not signed by a registered key"
    );
  }

  const tokenEndpoint = `${trimTrailing(env.PUBLIC_URL, "/")}/oauth/token`;
  let payload: Record<string, unknown> | null = null;
  for (const key of keys) {
    try {
      ({ payload } = await jwtVerify(
        assertion,
        await importJWK(publicJwk(key), key.alg),
        {
          algorithms: [key.alg],
          issuer: clientId,
          subject: clientId,
          audience: [env.ISSUER, tokenEndpoint],
          clockTolerance: CLOCK_SKEW_SECONDS,
          requiredClaims: ["exp", "jti"],
        }
      ));
      break;
    } catch {
      // Try the device's other key, if it has one.
    }
  }
  if (!payload) throw invalidClient("The client assertion does not verify");

  const now = Math.floor(Date.now() / 1000);
  const { exp, jti } = payload;
  if (
    typeof exp !== "number" ||
    exp > now + MAX_ASSERTION_LIFETIME_SECONDS + CLOCK_SKEW_SECONDS
  ) {
    throw invalidClient(
      `The client assertion must expire within ${MAX_ASSERTION_LIFETIME_SECONDS} seconds`
    );
  }
  if (typeof jti !== "string" || jti.length === 0 || jti.length > 256) {
    throw invalidClient("The client assertion needs a jti");
  }
  if (
    !(await spendJti(
      "assertion",
      clientId,
      jti,
      exp - now + CLOCK_SKEW_SECONDS
    ))
  ) {
    throw invalidClient("The client assertion was used before");
  }
};
