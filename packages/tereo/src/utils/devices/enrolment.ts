import type { DeviceAuthorizationRow } from "../db/deviceAuthorizations.js";
import { UserType } from "../../../prisma/generated/client/index.js";
import { parseDevicePolicy, type DevicePolicy } from "./policy.js";
import { lockAndCountOwnerSlotTx, ownerLimit } from "./limits.js";
import { SYSTEM_USER_ID } from "../../definitions/index.js";
import { withTransaction } from "../transaction.js";
import type { DeviceRow } from "../db/devices.js";
import type { Prisma } from "../db/prisma.js";
import type { DeviceKey } from "./keys.js";
import { OAuth2Error } from "../errors.js";
import { logAuditTx } from "../outbox.js";
import { randomUUID } from "crypto";
import db from "../db/index.js";
import env from "../../env.js";
import {
  emitDeviceEventTx,
  revokeDeviceTokensTx,
  type Actor,
} from "./lifecycle.js";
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

type Tx = Prisma.TransactionClient;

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

export interface RegistrationMetadata {
  clientName: string;
  keys: DeviceKey[];
  softwareId: string | null;
  softwareVersion: string | null;
}

/**
 * Creates the device an approved request stands for, in `tx`: its user (a
 * member of its organization), its private_key_jwt client, its row and its
 * service's default roles; or, for a re-enrolment, gives the existing device
 * new keys. The caller spent the initial access token in `tx`.
 */
export const registerDeviceTx = async (
  tx: Tx,
  request: DeviceAuthorizationRow,
  policy: DevicePolicy,
  metadata: RegistrationMetadata,
  registrationTokenHash: string
): Promise<{ device: DeviceRow; reenrolled: boolean }> => {
  const approver = request.decidedBy ?? SYSTEM_USER_ID;
  const actor: Actor = {
    userId: approver,
    email: (await db.users.get(approver, tx)).email,
  };

  const now = new Date();
  if (request.deviceId) {
    await db.devices.lockById(request.deviceId, tx);
    const existing = await db.devices.getById(request.deviceId, tx);
    // Only a device sent back to enrolment takes new keys: an active one
    // re-enrolled since the approval keeps its own.
    if (existing.status !== "reenrolment_required") {
      throw new OAuth2Error(
        "invalid_token",
        existing.status === "revoked"
          ? "The device was revoked"
          : "The device no longer awaits re-enrolment",
        401
      );
    }
    await db.deviceAuthorizations.endOtherReenrolments(
      existing.id,
      request.id,
      SYSTEM_USER_ID,
      now,
      tx
    );
    await revokeDeviceTokensTx(tx, existing.clientId);
    const device = await db.devices.updateById(
      existing.id,
      {
        status: "active",
        statusReason: null,
        keys: metadata.keys as unknown as Prisma.InputJsonValue,
        softwareId: metadata.softwareId,
        softwareVersion: metadata.softwareVersion,
        registrationTokenHash,
        previousTokenHash: null,
        supersededTokenHash: null,
        // Idle expiry counts from here, not from the device's first enrolment.
        lastSeenAt: now,
      },
      tx
    );
    await db.users.update(existing.userId, { isActive: true }, tx);
    await logAuditTx(tx, {
      auth: actor,
      organizationId: device.organizationId,
      action: "UPDATE",
      entityType: "Device",
      entityId: device.id,
      entityName: device.name,
      changes: { status: { old: existing.status, new: "active" } },
      metadata: {
        action: "reenrolled",
        keyIds: metadata.keys.map((k) => k.kid),
      },
    });
    await emitDeviceEventTx(tx, device, "tereo.auth.device.reenrolled");
    return { device, reenrolled: true };
  }

  const organizationId = request.organizationId!;
  const ownerType = request.ownerType!;
  // The approval counted this request against the owner's limit; the limit
  // or the devices held may have changed since.
  const held = await lockAndCountOwnerSlotTx(
    tx,
    {
      serviceId: request.serviceId,
      organizationId,
      ownerType,
      ownerUserId: ownerType === "user" ? request.ownerUserId : null,
    },
    request.id
  );
  if (held >= ownerLimit(policy)) {
    throw new OAuth2Error(
      "access_denied",
      "The device's owner already holds the most devices this app allows"
    );
  }
  const name = (request.deviceName ?? metadata.clientName).slice(0, 100);
  const userId = randomUUID();
  const clientId = `device-${userId}`;
  const client = await db.clients.insert(
    {
      clientId,
      clientSecret: null,
      clientType: "confidential",
      name: name.slice(0, 100),
      redirectUris: [],
      scopes: [],
      grantTypes: ["client_credentials"],
      audience: [],
      ownerId: SYSTEM_USER_ID,
      organizationId,
    },
    tx
  );
  await db.users.insert(
    {
      id: userId,
      email: `${clientId}@devices.tereo.internal`,
      name,
      passwordHash: "!",
      userType: UserType.device,
      oauthClientId: client.id,
    },
    tx
  );
  await db.organizations.addMember(organizationId, userId, "member", tx);
  if (policy.defaultRoleIds.length > 0) {
    await db.roles.replaceAssignments(
      tx,
      userId,
      organizationId,
      policy.defaultRoleIds
    );
  }
  const device = await db.devices.insert(
    {
      serviceId: request.serviceId,
      organizationId,
      userId,
      clientId: client.id,
      ownerType,
      ownerUserId: ownerType === "user" ? request.ownerUserId : null,
      enrolledByUserId: approver,
      name,
      description: request.deviceDescription,
      softwareId: metadata.softwareId,
      softwareVersion: metadata.softwareVersion,
      keys: metadata.keys as unknown as Prisma.InputJsonValue,
      registrationTokenHash,
      lastSeenAt: now,
    },
    tx
  );
  await logAuditTx(tx, {
    auth: actor,
    organizationId,
    action: "CREATE",
    entityType: "Device",
    entityId: device.id,
    entityName: device.name,
    metadata: {
      clientId,
      serviceId: request.serviceId,
      owner: { type: ownerType, id: request.ownerUserId ?? organizationId },
      keyIds: metadata.keys.map((k) => k.kid),
      roles: policy.defaultRoles,
    },
  });
  await emitDeviceEventTx(tx, device, "tereo.auth.device.enrolled");
  return { device, reenrolled: false };
};
