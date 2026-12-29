import { PERMISSIONS } from "../../definitions/permissions.js";
import type { AuthContext } from "../../middleware/auth.js";
import { hasPermission } from "../permissions.js";
import type { DevicePolicy } from "./policy.js";
import { BadRequestError } from "../errors.js";
import db from "../db/index.js";

type Caller = Pick<
  AuthContext,
  "userId" | "permissions" | "ceiling" | "userType"
>;

/**
 * Whether the caller manages `organizationId`'s devices as its owner or admin:
 * an active membership of that tier in an active organization. A delegated
 * token's scopes cap that authority as they cap `requireOrgRole`'s.
 */
export const administersDevicesOf = async (
  caller: Caller,
  organizationId: string
): Promise<boolean> => {
  if (caller.userType === "guest" || caller.userType === "device") return false;
  if (
    caller.ceiling &&
    !hasPermission(caller.ceiling, "tereo.organizations.write")
  ) {
    return false;
  }
  return db.organizations.isActiveMember(caller.userId, organizationId, [
    "admin",
    "owner",
  ]);
};

export interface EnrolmentRights {
  /** May enrol a device they own themselves. */
  maySelfEnrol: boolean;
  /** May enrol for another member or for the organization. */
  mayEnrolOthers: boolean;
}

/**
 * What the caller may enrol in `organizationId` under `policy`. Enrolling for
 * themselves needs an active membership, the policy's `selfEnrol` and its
 * `enrolPermission` (when set) in that organization; for anyone else, the
 * organization's owner or admin tier, or `tereo.devices.write`.
 */
export const enrolmentRights = async (
  caller: Caller,
  organizationId: string,
  policy: DevicePolicy
): Promise<EnrolmentRights> => {
  const member =
    caller.userType !== "device" &&
    (await db.organizations.isActiveMember(caller.userId, organizationId));
  let maySelfEnrol =
    member && policy.selfEnrol && policy.ownerTypes.includes("user");
  if (maySelfEnrol && policy.enrolPermission) {
    const inOrg = await db.roles.getUserPermissions(
      caller.userId,
      organizationId
    );
    maySelfEnrol = hasPermission(inOrg, policy.enrolPermission);
  }
  const mayEnrolOthers =
    caller.userType !== "device" &&
    (hasPermission(caller.permissions, PERMISSIONS.DEVICES.WRITE) ||
      (await administersDevicesOf(caller, organizationId)));
  return { maySelfEnrol, mayEnrolOthers };
};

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
