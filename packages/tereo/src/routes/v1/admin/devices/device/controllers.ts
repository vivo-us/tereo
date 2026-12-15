import { BadRequestError, NotFoundError } from "../../../../../utils/errors.js";
import { parseDevicePolicy } from "../../../../../utils/devices/policy.js";
import { withTransaction } from "../../../../../utils/transaction.js";
import { assertIfMatch } from "../../../../../middleware/etag.js";
import { validateUser } from "../../../../../middleware/auth.js";
import type { Prisma } from "../../../../../utils/db/prisma.js";
import db from "../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  assertNotRevoked,
  formatDevice,
  moveDeviceTx,
  renameDeviceTx,
  requireReenrolmentTx,
  revokeDeviceTx,
} from "../../../../../utils/devices/lifecycle.js";
import {
  assertAdministersDevice,
  assertMayAdministerDevices,
} from "../../../../../utils/devices/access.js";
import {
  refuseBody,
  refuseQuery,
  validateBody,
  validateParams,
} from "../../../../../utils/validateReq.js";
import {
  AdminRenameDeviceSchema,
  DeviceParamsSchema,
  MoveDeviceSchema,
} from "./schemas.js";

/**
 * The device the URL names, if the caller may see it (`write` false) or
 * change it: through `tereo.devices.*`, or as its organization's owner or
 * admin. Locked when `tx` is given.
 */
const adminDevice = async (
  req: Request,
  write: boolean,
  tx?: Prisma.TransactionClient
) => {
  const auth = validateUser(req);
  await assertMayAdministerDevices(auth);
  const { deviceId } = validateParams(DeviceParamsSchema, req);
  if (tx) await db.devices.lockById(deviceId, tx);
  const device = await db.devices.findById(deviceId, tx);
  if (!device) throw new NotFoundError("Device not found");
  await assertAdministersDevice(auth, device.organizationId, write);
  return device;
};

export const getDevice = async (req: Request, res: Response) => {
  refuseQuery(req);
  res.json(formatDevice(await adminDevice(req, false)));
};

export const renameDevice = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  await assertMayAdministerDevices(auth);
  const { name } = validateBody(AdminRenameDeviceSchema, req);
  const device = await withTransaction(async (tx) =>
    renameDeviceTx(
      tx,
      await assertIfMatch(req, tx, () => adminDevice(req, true, tx)),
      name,
      auth
    )
  );
  res.json(formatDevice(device));
};

export const revokeDevice = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const device = await withTransaction(async (tx) =>
    revokeDeviceTx(tx, await adminDevice(req, true, tx), "admin", auth)
  );
  res.json(formatDevice(device));
};

export const requireDeviceReenrolment = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const device = await withTransaction(async (tx) =>
    requireReenrolmentTx(tx, await adminDevice(req, true, tx), "admin", auth)
  );
  res.json(formatDevice(device));
};

/**
 * Moves the device to another owner in its organization: an active person
 * there, or the organization itself when its service allows that.
 */
export const moveDevice = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  await assertMayAdministerDevices(auth);
  const body = validateBody(MoveDeviceSchema, req);
  const device = await withTransaction(async (tx) => {
    const current = await adminDevice(req, true, tx);
    assertNotRevoked(current);
    const sameOwner =
      body.owner.type === current.ownerType &&
      (body.owner.type === "organization" ||
        body.owner.userId === current.ownerUserId);
    if (sameOwner) {
      throw new BadRequestError(
        "device_same_owner",
        "The device already has this owner"
      );
    }
    const policy = parseDevicePolicy(current.service.devicePolicy);
    if (policy && !policy.ownerTypes.includes(body.owner.type)) {
      throw new BadRequestError(
        "device_owner_type",
        `This app's devices cannot be owned by ${body.owner.type === "user" ? "a person" : "an organization"}`
      );
    }
    if (
      body.keepKey &&
      !(current.ownerType === "user" && body.owner.type === "organization")
    ) {
      throw new BadRequestError(
        "invalid_request",
        "keepKey is only for a move from a person to the organization"
      );
    }
    if (body.owner.type === "user") {
      const target = await db.users.findById(body.owner.userId, tx);
      if (
        !target ||
        !target.isActive ||
        (target.userType !== "human" && target.userType !== "guest") ||
        !(await db.organizations.isActiveMember(
          target.id,
          current.organizationId,
          undefined,
          tx
        ))
      ) {
        throw new BadRequestError(
          "device_owner_not_member",
          "A device's owner must be an active person in its organization"
        );
      }
    }
    return moveDeviceTx(tx, current, body, auth);
  });
  res.json(formatDevice(device));
};
