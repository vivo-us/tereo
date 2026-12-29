import { disconnectTokenSocketsTx } from "../realtime.js";
import type { Prisma } from "../db/prisma.js";
import db from "../db/index.js";

type Tx = Prisma.TransactionClient;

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
