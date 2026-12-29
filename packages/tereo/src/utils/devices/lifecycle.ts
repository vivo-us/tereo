import { disconnectTokenSocketsTx } from "../realtime.js";
import { emitTx, logAuditTx } from "../outbox.js";
import type { DeviceRow } from "../db/devices.js";
import type { Prisma } from "../db/prisma.js";
import { ConflictError } from "../errors.js";
import { storedKeys } from "./keys.js";
import db from "../db/index.js";

type Tx = Prisma.TransactionClient;

export interface Actor {
  userId: string;
  email: string | null;
  clientId?: string;
  ceiling?: string[];
}

export type DeviceStatusReason = "moved" | "idle" | "admin" | "owner" | "self";

export type DeviceOwner =
  { type: "user"; id: string } | { type: "organization"; id: string };

export const ownerOf = (device: {
  ownerType: "user" | "organization";
  ownerUserId: string | null;
  organizationId: string;
}): DeviceOwner =>
  device.ownerType === "user"
    ? { type: "user", id: device.ownerUserId! }
    : { type: "organization", id: device.organizationId };

/** A device in the `/v1` API's shape. */
export const formatDevice = (d: DeviceRow) => ({
  id: d.id,
  clientId: d.client.clientId,
  userId: d.userId,
  service: { id: d.service.id, slug: d.service.slug, name: d.service.name },
  organization: {
    id: d.organization.id,
    name: d.organization.name,
    slug: d.organization.slug,
  },
  owner:
    d.ownerType === "user" && d.ownerUser
      ? {
          type: "user" as const,
          id: d.ownerUser.id,
          email: d.ownerUser.email,
          name: d.ownerUser.name,
        }
      : {
          type: "organization" as const,
          id: d.organization.id,
          name: d.organization.name,
        },
  enrolledBy: d.enrolledBy
    ? {
        id: d.enrolledBy.id,
        email: d.enrolledBy.email,
        name: d.enrolledBy.name,
      }
    : null,
  name: d.name,
  description: d.description,
  softwareId: d.softwareId,
  softwareVersion: d.softwareVersion,
  status: d.status,
  statusReason: d.statusReason,
  keys: storedKeys(d.keys).map((k) => ({ kid: k.kid, alg: k.alg })),
  lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
  createdAt: d.createdAt.toISOString(),
  updatedAt: d.updatedAt.toISOString(),
});

export type DeviceEventType =
  | "tereo.auth.device.enrolled"
  | "tereo.auth.device.reenrolled"
  | "tereo.auth.device.keys-rotated"
  | "tereo.auth.device.updated"
  | "tereo.auth.device.moved"
  | "tereo.auth.device.expired"
  | "tereo.auth.device.revoked";

/** The event every device change emits, to its organization and its service. */
export const emitDeviceEventTx = async (
  tx: Tx,
  device: DeviceRow,
  eventType: DeviceEventType,
  extra: Record<string, unknown> = {}
) => {
  await emitTx(tx, {
    organizationId: device.organizationId,
    serviceId: device.serviceId,
    eventType,
    entityType: "Device",
    entityId: device.id,
    data: {
      deviceId: device.id,
      clientId: device.client.clientId,
      serviceId: device.serviceId,
      organizationId: device.organizationId,
      owner: ownerOf(device),
      status: device.status,
      ...extra,
    },
  });
};

/** 409 `device_revoked` for a device that is: revocation is final. */
export const assertNotRevoked = (device: { status: string }) => {
  if (device.status === "revoked") {
    throw new ConflictError("This device is revoked", "device_revoked");
  }
};

/**
 * Ends the device's access tokens and closes their sockets, in `tx`.
 * Returns how many were revoked.
 */
export const revokeDeviceTokensTx = async (
  tx: Tx,
  clientRowId: string
): Promise<number> => {
  const jtis = await db.accessTokens.revokeByClientId(clientRowId, tx);
  if (jtis.length > 0) await disconnectTokenSocketsTx(tx, jtis);
  return jtis.length;
};

/**
 * Revokes the device for good: its tokens, its registration access tokens
 * and its user's sign-in end; its rows stay for the audit trail. The caller
 * locked the row.
 */
export const revokeDeviceTx = async (
  tx: Tx,
  device: DeviceRow,
  reason: DeviceStatusReason,
  actor: Actor
): Promise<DeviceRow> => {
  assertNotRevoked(device);
  const revokedTokens = await revokeDeviceTokensTx(tx, device.clientId);
  const updated = await db.devices.updateById(
    device.id,
    {
      status: "revoked",
      statusReason: reason,
      registrationTokenHash: null,
      previousTokenHash: null,
      supersededTokenHash: null,
    },
    tx
  );
  await db.users.update(device.userId, { isActive: false }, tx);
  await logAuditTx(tx, {
    auth: actor,
    organizationId: device.organizationId,
    action: "UPDATE",
    entityType: "Device",
    entityId: device.id,
    entityName: device.name,
    changes: { status: { old: device.status, new: "revoked" } },
    metadata: { action: "revoked", reason, revokedAccessTokens: revokedTokens },
  });
  await emitDeviceEventTx(tx, updated, "tereo.auth.device.revoked", { reason });
  return updated;
};

/**
 * Revokes the access tokens of the service's devices, in `tx`: for a service
 * deactivated or no longer declaring devices, whose devices get no new ones.
 * The devices themselves stay.
 */
export const revokeServiceDeviceTokensTx = async (
  tx: Tx,
  serviceId: string
): Promise<void> => {
  const clientIds = await db.devices.listClientIdsOfService(serviceId, tx);
  for (const clientId of clientIds) await revokeDeviceTokensTx(tx, clientId);
};

/**
 * Revokes the access tokens of the devices `ownerUserId` owns (in
 * `organizationId` when given), in `tx`: they end with the owner's own
 * access. The devices themselves stay; they get tokens again once the owner
 * is active and a member again.
 */
export const revokeOwnedDeviceTokensTx = async (
  tx: Tx,
  ownerUserId: string,
  organizationId: string | null
): Promise<void> => {
  const clientIds = await db.devices.listClientIdsOwnedBy(
    ownerUserId,
    organizationId,
    tx
  );
  for (const clientId of clientIds) await revokeDeviceTokensTx(tx, clientId);
};
