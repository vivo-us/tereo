import type { AuthContext } from "../../middleware/auth.js";
import { PERMISSIONS } from "../../definitions/permissions.js";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from "../errors.js";
import type { DevicePolicy } from "./policy.js";
import { hasPermission } from "../permissions.js";
import db from "../db/index.js";

type Caller = Pick<AuthContext, "userId" | "permissions" | "ceiling" | "userType">;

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

/**
 * 404 unless the caller may see (`write` false) or change (`write` true) a
 * device of `organizationId` through the admin API: with `tereo.devices.read`
 * or `tereo.devices.write`, or as its organization's owner or admin. A device
 * they may not see is reported as missing.
 */
export const assertAdministersDevice = async (
  caller: Caller,
  organizationId: string,
  write: boolean
): Promise<void> => {
  const global = write ? PERMISSIONS.DEVICES.WRITE : PERMISSIONS.DEVICES.READ;
  if (hasPermission(caller.permissions, global)) return;
  if (await administersDevicesOf(caller, organizationId)) return;
  if (!write) throw new NotFoundError("Device not found");
  if (hasPermission(caller.permissions, PERMISSIONS.DEVICES.READ)) {
    throw new ForbiddenError(
      `The following permission is required: ${PERMISSIONS.DEVICES.WRITE}`
    );
  }
  throw new NotFoundError("Device not found");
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

/**
 * 403 for a caller who may administer no device at all: without
 * `tereo.devices.read` and the owner or admin of no active organization.
 * Checked before the device is looked up, so such a caller learns nothing.
 */
export const assertMayAdministerDevices = async (
  caller: Caller
): Promise<void> => {
  if (hasPermission(caller.permissions, PERMISSIONS.DEVICES.READ)) return;
  if (caller.userType !== "guest" && caller.userType !== "device") {
    const memberships = await db.organizations.getUserOrganizations(
      caller.userId
    );
    for (const org of memberships) {
      if (
        org.isActive &&
        (org.memberRole === "owner" || org.memberRole === "admin") &&
        (await administersDevicesOf(caller, org.id))
      ) {
        return;
      }
    }
  }
  throw new ForbiddenError(
    `The following permission is required: ${PERMISSIONS.DEVICES.READ}, or the owner or admin tier of an organization`
  );
};
