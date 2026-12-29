import { DeviceRegistrationSchema } from "../../routes/oauth/register/schemas.js";
import { InvalidDeviceKeyError, parseDeviceKey, publicJwk } from "./keys.js";
import { DEVICE_KEY_ALGORITHMS, parseDevicePolicy } from "./policy.js";
import type { RegistrationMetadata } from "./enrolment.js";
import { dpopToken, verifyDpopProof } from "./dpop.js";
import { hashCode, newSecretToken } from "./codes.js";
import { AppError, OAuth2Error } from "../errors.js";
import type { DeviceRow } from "../db/devices.js";
import type { DevicePolicy } from "./policy.js";
import { trimTrailing } from "../strings.js";
import { storedKeys } from "./keys.js";
import type { Request } from "express";
import db from "../db/index.js";
import env from "../../env.js";

const invalidMetadata = (description: string) =>
  new OAuth2Error("invalid_client_metadata", description);

/**
 * The 401 of a missing or bad registration or initial access token, with
 * the DPoP challenge (RFC 9449 section 7.1).
 */
export const invalidDpopToken = (description: string) =>
  new AppError(401, "invalid_token", description, {
    headers: {
      "WWW-Authenticate": `DPoP error="invalid_token", algs="${DEVICE_KEY_ALGORITHMS.join(" ")}"`,
    },
  });

/** The token of the request's `Authorization: DPoP <token>`, or a 401. */
export const requireDpopToken = (req: Request): string => {
  const token = dpopToken(req.headers.authorization);
  if (!token || token.length > 256) {
    throw invalidDpopToken("A DPoP-bound token is required");
  }
  return token;
};

/**
 * A registration request's metadata (RFC 7591 section 2), checked against the
 * policy: 1–2 public keys of allowed algorithms, one of them `boundJkt` when
 * given (the key the enrolment was approved for). Throws 400
 * `invalid_client_metadata`.
 */
export const parseRegistration = async (
  body: unknown,
  policy: DevicePolicy,
  boundJkt: string | null
): Promise<RegistrationMetadata> => {
  const parsed = DeviceRegistrationSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw invalidMetadata(
      `${issue.path.join(".") || "body"}: ${issue.message}`
    );
  }
  const keys = [];
  for (const jwk of parsed.data.jwks.keys) {
    try {
      keys.push(await parseDeviceKey(jwk, policy.allowedKeyAlgorithms));
    } catch (err) {
      if (err instanceof InvalidDeviceKeyError) {
        throw invalidMetadata(`jwks: ${err.message}`);
      }
      throw err;
    }
  }
  if (new Set(keys.map((k) => k.kid)).size !== keys.length) {
    throw invalidMetadata("jwks: each key needs its own kid");
  }
  if (boundJkt && !keys.some((k) => k.thumbprint === boundJkt)) {
    throw invalidMetadata(
      "jwks: must include the key the enrolment was approved for"
    );
  }
  return {
    clientName: parsed.data.client_name,
    keys: keys.map(({ thumbprint: _thumbprint, ...key }) => key),
    softwareId: parsed.data.software_id ?? null,
    softwareVersion: parsed.data.software_version ?? null,
  };
};

export const registrationClientUri = (clientId: string) =>
  `${trimTrailing(env.PUBLIC_URL, "/")}/oauth/register/${encodeURIComponent(clientId)}`;

/** The client information response (RFC 7591 section 3.2.1, RFC 7592 section 3). */
export const registrationResponse = (
  device: DeviceRow,
  registrationAccessToken: string
) => ({
  client_id: device.client.clientId,
  client_id_issued_at: Math.floor(device.createdAt.getTime() / 1000),
  client_name: device.name,
  jwks: { keys: storedKeys(device.keys).map(publicJwk) },
  token_endpoint_auth_method: "private_key_jwt",
  grant_types: ["client_credentials"],
  ...(device.softwareId && { software_id: device.softwareId }),
  ...(device.softwareVersion && { software_version: device.softwareVersion }),
  registration_access_token: registrationAccessToken,
  registration_client_uri: registrationClientUri(device.client.clientId),
  tereo_device_id: device.id,
});

/** A new registration access token and what the device row stores of it. */
export const newRegistrationToken = () => {
  const token = newSecretToken();
  return { token, hash: hashCode(token) };
};

/**
 * Authenticates an RFC 7592 call: the registration access token of an active
 * device named by the URL, presented as `DPoP` with a proof signed by one of
 * its registered keys. Returns the device and the hash of the token used.
 */
export const authenticateRegistration = async (
  req: Request,
  clientId: string
): Promise<{ device: DeviceRow; usedHash: string }> => {
  const token = requireDpopToken(req);
  const usedHash = hashCode(token);
  const device = await db.devices.findByRegistrationTokenHash(usedHash);
  if (!device || device.client.clientId !== clientId) {
    throw invalidDpopToken("Unknown or replaced registration access token");
  }
  if (device.status !== "active") {
    throw invalidDpopToken("The device is not active");
  }
  // Without a policy the device may still unenrol, with any key it holds.
  const allowed =
    parseDevicePolicy(device.service.devicePolicy)?.allowedKeyAlgorithms ??
    DEVICE_KEY_ALGORITHMS;
  const { jkt } = await verifyDpopProof(req, {
    accessToken: token,
    status: 401,
  });
  // Only keys of an algorithm the service still allows prove the device.
  const registered = await Promise.all(
    storedKeys(device.keys)
      .filter((k) => allowed.includes(k.alg))
      .map((k) => parseDeviceKey(k, allowed))
  );
  if (!registered.some((k) => k.thumbprint === jkt)) {
    throw invalidDpopToken(
      "The DPoP proof is not signed by one of the device's registered keys"
    );
  }
  return { device, usedHash };
};
