import { PERMISSIONS } from "../../definitions/permissions.js";
import { hasPermission } from "../../utils/permissions.js";
import type { DeviceChangePayload } from "../types.js";
import { userAccountRoom } from "./sessionEmitters.js";
import { getIO } from "./permissionEmitters.js";
import { logger } from "../../utils/logger.js";
import db from "../../utils/db/index.js";

/** Every name whose holder, by the permission hierarchy, reads devices. */
const DEVICE_READERS = [
  "tereo.admin",
  "tereo.devices.read",
  "tereo.devices.write",
  "tereo.devices.archive",
  "tereo.devices.delete",
  "tereo.devices.admin",
];

/** Users who list every device: holders of `tereo.devices.read` through global roles. */
const globalDeviceReaders = async (): Promise<string[]> => {
  const candidates = await db.roles.findGlobalHolderCandidates(DEVICE_READERS);
  const readers: string[] = [];
  for (const userId of candidates) {
    const permissions = await db.roles.getUserPermissions(userId, null);
    if (hasPermission(permissions, PERMISSIONS.DEVICES.READ)) {
      readers.push(userId);
    }
  }
  return readers;
};

/**
 * A device changed: its owners (`owners`, the previous one too after a move),
 * its organization's owners and admins, and global device readers refetch.
 * Who those are is worked out now, when the message is sent.
 */
export const notifyDeviceChanged = async (
  payload: Omit<DeviceChangePayload, "timestamp">,
  owners: string[]
) => {
  const members = await db.organizations.getMembers(payload.organizationId);
  const recipients = new Set([
    ...owners,
    ...members
      .filter((m) => m.memberRole === "owner" || m.memberRole === "admin")
      .map((m) => m.userId),
    ...(await globalDeviceReaders()),
  ]);
  if (recipients.size === 0) return;
  getIO()
    .to([...recipients].map(userAccountRoom))
    .emit("auth:devices:changed", { ...payload, timestamp: Date.now() });
  logger.debug(
    { payload, userCount: recipients.size },
    "Emitted device change"
  );
};
