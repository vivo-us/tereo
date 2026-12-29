import { parseDevicePolicy } from "../../../../utils/devices/policy.js";
import { withTransaction } from "../../../../utils/transaction.js";
import { validateParams } from "../../../../utils/validateReq.js";
import type { DeviceRow } from "../../../../utils/db/devices.js";
import { storedKeys } from "../../../../utils/devices/keys.js";
import type { Prisma } from "../../../../utils/db/prisma.js";
import { logAuditTx } from "../../../../utils/outbox.js";
import { ClientParamsSchema } from "./schemas.js";
import type { Request, Response } from "express";
import db from "../../../../utils/db/index.js";
import {
  authenticateRegistration,
  invalidDpopToken,
  newRegistrationToken,
  parseRegistration,
  registrationResponse,
} from "../../../../utils/devices/registration.js";
import {
  revokeDeviceTx,
  emitDeviceEventTx,
} from "../../../../utils/devices/lifecycle.js";

type Tx = Prisma.TransactionClient;

const deviceActor = (device: DeviceRow) => ({
  userId: device.userId,
  email: null,
  clientId: device.client.clientId,
});

/**
 * Locks the device and spends the token it was called with, returning a new
 * one (RFC 7592 section 3 leaves rotation to the server). The token last
 * used stays valid until a newer one is first used, so a lost response never
 * strands the device: a retry with it gets a new token and leaves the newer
 * unused one valid too. The first use of a newer token ends every older one.
 */
const rotateTokenTx = async (
  tx: Tx,
  device: DeviceRow,
  usedHash: string
): Promise<{ device: DeviceRow; token: string }> => {
  await db.devices.lockById(device.id, tx);
  const current = await db.devices.getById(device.id, tx);
  const newer =
    usedHash === current.registrationTokenHash ||
    usedHash === current.supersededTokenHash;
  const retry = !newer && usedHash === current.previousTokenHash;
  if (current.status !== "active" || !(newer || retry)) {
    throw invalidDpopToken("Unknown or replaced registration access token");
  }
  const next = newRegistrationToken();
  const updated = await db.devices.updateById(
    device.id,
    newer
      ? {
          registrationTokenHash: next.hash,
          previousTokenHash: usedHash,
          supersededTokenHash: null,
        }
      : {
          registrationTokenHash: next.hash,
          supersededTokenHash: current.registrationTokenHash,
        },
    tx
  );
  return { device: updated, token: next.token };
};

/** RFC 7592 section 2.1: the device's registration, with a new token. */
export const readRegistration = async (req: Request, res: Response) => {
  const { clientId } = validateParams(ClientParamsSchema, req);
  const { device, usedHash } = await authenticateRegistration(req, clientId);
  const result = await withTransaction((tx) =>
    rotateTokenTx(tx, device, usedHash)
  );
  res.json(registrationResponse(result.device, result.token));
};

/**
 * RFC 7592 section 2.2: replaces the device's metadata. A new `jwks`
 * rotates its keys (one or two, so a new key can overlap the old).
 */
export const updateRegistration = async (req: Request, res: Response) => {
  const { clientId } = validateParams(ClientParamsSchema, req);
  const { device, usedHash } = await authenticateRegistration(req, clientId);
  const policy = parseDevicePolicy(device.service.devicePolicy);
  if (!policy) throw invalidDpopToken("The service no longer enrols devices");
  // What GET answers besides the metadata is read-only and ignored, so a
  // client may send back what it read with its changes (RFC 7592 section
  // 2.2); `client_id`, if sent, must still be this one.
  const {
    client_id: bodyClientId,
    client_id_issued_at: _issuedAt,
    tereo_device_id: _deviceId,
    registration_access_token: _token,
    registration_client_uri: _uri,
    ...rest
  } = (req.body ?? {}) as Record<string, unknown>;
  if (bodyClientId !== undefined && bodyClientId !== clientId) {
    throw invalidDpopToken("client_id does not match the URL");
  }
  const metadata = await parseRegistration(rest, policy, null);

  const result = await withTransaction(async (tx) => {
    const rotated = await rotateTokenTx(tx, device, usedHash);
    const before = storedKeys(rotated.device.keys)
      .map((k) => k.kid)
      .sort();
    const after = metadata.keys.map((k) => k.kid).sort();
    const keysChanged = before.join(",") !== after.join(",");
    const renamed = metadata.clientName !== rotated.device.name;
    const updated = await db.devices.updateById(
      device.id,
      {
        name: metadata.clientName,
        keys: metadata.keys as unknown as Prisma.InputJsonValue,
        softwareId: metadata.softwareId,
        softwareVersion: metadata.softwareVersion,
      },
      tx
    );
    if (renamed) {
      await db.users.update(device.userId, { name: metadata.clientName }, tx);
    }
    if (keysChanged || renamed) {
      await logAuditTx(tx, {
        auth: deviceActor(device),
        organizationId: device.organizationId,
        action: "UPDATE",
        entityType: "Device",
        entityId: device.id,
        entityName: updated.name,
        changes: {
          ...(keysChanged && { keys: { old: before, new: after } }),
          ...(renamed && {
            name: { old: rotated.device.name, new: updated.name },
          }),
        },
        metadata: { action: "self_updated" },
      });
    }
    if (keysChanged) {
      await emitDeviceEventTx(tx, updated, "tereo.auth.device.keys-rotated", {
        keyIds: after,
      });
    }
    if (renamed) {
      await emitDeviceEventTx(tx, updated, "tereo.auth.device.updated", {
        name: updated.name,
      });
    }
    return { device: updated, token: rotated.token };
  });
  res.json(registrationResponse(result.device, result.token));
};

/** RFC 7592 section 2.3: the device unenrols itself; it is revoked for good. */
export const deleteRegistration = async (req: Request, res: Response) => {
  const { clientId } = validateParams(ClientParamsSchema, req);
  const { device, usedHash } = await authenticateRegistration(req, clientId);
  await withTransaction(async (tx) => {
    const { device: current } = await rotateTokenTx(tx, device, usedHash);
    await revokeDeviceTx(tx, current, "self", deviceActor(device));
  });
  res.status(204).send();
};
