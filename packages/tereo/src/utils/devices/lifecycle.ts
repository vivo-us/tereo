import { disconnectTokenSocketsTx } from "../realtime.js";
import type { DeviceRow } from "../db/devices.js";
import type { Prisma } from "../db/prisma.js";
import { storedKeys } from "./keys.js";
import db from "../db/index.js";

type Tx = Prisma.TransactionClient;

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
