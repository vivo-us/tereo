import { BadRequestError } from "../errors.js";
import db from "../db/index.js";

/**
 * A device's membership comes with its enrolment and ends with its
 * revocation: the member routes may not change its tier or remove it.
 */
export const assertNotDeviceMember = async (userId: string): Promise<void> => {
  if (await db.devices.isDeviceUser(userId)) {
    throw new BadRequestError(
      "device_member",
      "A device's membership follows the device; revoke the device instead"
    );
  }
};
