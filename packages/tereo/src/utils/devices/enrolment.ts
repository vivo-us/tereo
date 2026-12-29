import { withTransaction } from "../transaction.js";
import { parseDevicePolicy } from "./policy.js";
import { OAuth2Error } from "../errors.js";
import db from "../db/index.js";
import env from "../../env.js";
import {
  DEVICE_CODE_TTL_SECONDS,
  DEVICE_POLL_INTERVAL_SECONDS,
  INITIAL_ACCESS_TOKEN_TTL_SECONDS,
  REGISTRATION_SCOPE,
  SLOW_DOWN_STEP_SECONDS,
  formatUserCode,
  hashCode,
  newSecretToken,
  newUserCode,
} from "./codes.js";

/** The service a device enrolment client belongs to, with its policy. */
export const enrolmentServiceOf = async (clientId: string) => {
  const service = await db.services.findByDeviceClientId(clientId);
  const policy = service ? parseDevicePolicy(service.devicePolicy) : null;
  if (!service || !policy || !service.isActive) return null;
  return { service, policy };
};

export interface StartRequest {
  serviceId: string;
  jkt: string;
  deviceName: string | null;
  deviceDescription: string | null;
  softwareId: string | null;
  softwareVersion: string | null;
  deviceId: string | null;
  ipAddress: string | null;
}

/**
 * Records a device authorization request (RFC 8628 section 3.1) and returns
 * its response: the device code and user code are new random values, stored
 * hashed.
 */
export const startDeviceAuthorization = async (input: StartRequest) => {
  const deviceCode = newSecretToken();
  // A clash of two live user codes is unlikely, not impossible: draw again.
  for (let attempt = 0; ; attempt++) {
    const userCode = newUserCode();
    try {
      await db.deviceAuthorizations.insert({
        deviceCodeHash: hashCode(deviceCode),
        userCodeHash: hashCode(userCode),
        serviceId: input.serviceId,
        jkt: input.jkt,
        deviceName: input.deviceName,
        deviceDescription: input.deviceDescription,
        softwareId: input.softwareId,
        softwareVersion: input.softwareVersion,
        deviceId: input.deviceId,
        ipAddress: input.ipAddress,
        pollIntervalSecs: DEVICE_POLL_INTERVAL_SECONDS,
        expiresAt: new Date(Date.now() + DEVICE_CODE_TTL_SECONDS * 1000),
      });
      const verificationUri = `${env.UI_BASE_URL}/device`;
      return {
        device_code: deviceCode,
        user_code: formatUserCode(userCode),
        verification_uri: verificationUri,
        verification_uri_complete: `${verificationUri}?user_code=${userCode}`,
        expires_in: DEVICE_CODE_TTL_SECONDS,
        interval: DEVICE_POLL_INTERVAL_SECONDS,
      };
    } catch (err) {
      if (attempt >= 3) throw err;
    }
  }
};

const deviceCodeError = (error: string, description: string) =>
  new OAuth2Error(error, description);

/**
 * The device code grant (RFC 8628 section 3.4): what a poll answers, and on
 * the first poll after approval, the single-use initial access token bound to
 * the key that started the request (`jkt`, from this poll's DPoP proof).
 */
export const pollDeviceCode = async (
  deviceCode: string,
  enrolmentClientId: string,
  jkt: string
) => {
  const row = await db.deviceAuthorizations.findByDeviceCodeHash(
    hashCode(deviceCode)
  );
  if (!row || row.service.deviceClientId !== enrolmentClientId) {
    throw deviceCodeError("invalid_grant", "Unknown device code");
  }
  if (row.jkt !== jkt) {
    throw deviceCodeError(
      "invalid_grant",
      "The DPoP proof is not from the key that started this request"
    );
  }

  // A pending poll records itself and answers an error: decided inside the
  // transaction, thrown once it commits.
  const outcome = await withTransaction(async (tx) => {
    await db.deviceAuthorizations.lockById(row.id, tx);
    const current = (await db.deviceAuthorizations.findByDeviceCodeHash(
      row.deviceCodeHash,
      tx
    ))!;
    const now = new Date();
    if (current.status === "issued") {
      throw deviceCodeError("invalid_grant", "The device code was used");
    }
    if (current.status === "denied") {
      throw deviceCodeError("access_denied", "The request was denied");
    }
    if (current.expiresAt <= now) {
      throw deviceCodeError("expired_token", "The device code expired");
    }
    if (current.status === "pending") {
      const tooSoon =
        current.lastPolledAt !== null &&
        now.getTime() - current.lastPolledAt.getTime() <
          current.pollIntervalSecs * 1000;
      await db.deviceAuthorizations.updateById(
        current.id,
        {
          lastPolledAt: now,
          ...(tooSoon && {
            pollIntervalSecs: current.pollIntervalSecs + SLOW_DOWN_STEP_SECONDS,
          }),
        },
        tx
      );
      return tooSoon
        ? deviceCodeError("slow_down", "Poll less often")
        : deviceCodeError(
            "authorization_pending",
            "The request is waiting for approval"
          );
    }
    const initialToken = newSecretToken();
    await db.deviceAuthorizations.updateById(
      current.id,
      {
        status: "issued",
        lastPolledAt: now,
        initialTokenHash: hashCode(initialToken),
        initialTokenExpiresAt: new Date(
          now.getTime() + INITIAL_ACCESS_TOKEN_TTL_SECONDS * 1000
        ),
      },
      tx
    );
    return {
      access_token: initialToken,
      token_type: "DPoP" as const,
      expires_in: INITIAL_ACCESS_TOKEN_TTL_SECONDS,
      scope: REGISTRATION_SCOPE,
    };
  });
  if (outcome instanceof OAuth2Error) throw outcome;
  return outcome;
};
