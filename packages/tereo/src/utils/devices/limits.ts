import type { OwnerSlot } from "../db/deviceAuthorizations.js";
import type { DevicePolicy } from "./policy.js";
import type { Prisma } from "../db/prisma.js";
import db from "../db/index.js";
import env from "../../env.js";

type Tx = Prisma.TransactionClient;

/** The most devices one owner may hold for a service in one organization. */
export const ownerLimit = (policy: DevicePolicy): number =>
  Math.min(policy.maxPerOwner, env.DEVICE_MAX_PER_OWNER);

/**
 * How many of the service's devices `slot` holds in the organization: those
 * not revoked, and those approved but not yet registered (`exceptRequestId`
 * left out). Locks the slot first, until `tx` ends, so the caller's check and
 * the change it guards are not raced by another approval, registration or
 * move into the same slot.
 */
export const lockAndCountOwnerSlotTx = async (
  tx: Tx,
  slot: OwnerSlot,
  exceptRequestId: string | null
): Promise<number> => {
  await db.devices.lockOwnerSlot(slot, tx);
  const devices = await db.devices.countLiveForOwner(slot, tx);
  const approved = await db.deviceAuthorizations.countUnregisteredForOwner(
    slot,
    new Date(),
    exceptRequestId,
    tx
  );
  return devices + approved;
};
