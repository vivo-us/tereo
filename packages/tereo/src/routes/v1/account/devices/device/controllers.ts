import { withTransaction } from "../../../../../utils/transaction.js";
import { DeviceParamsSchema, RenameDeviceSchema } from "./schemas.js";
import { assertIfMatch } from "../../../../../middleware/etag.js";
import { validateUser } from "../../../../../middleware/auth.js";
import type { Prisma } from "../../../../../utils/db/prisma.js";
import { NotFoundError } from "../../../../../utils/errors.js";
import db from "../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  formatDevice,
  renameDeviceTx,
  revokeDeviceTx,
} from "../../../../../utils/devices/lifecycle.js";
import {
  refuseBody,
  refuseQuery,
  validateBody,
  validateParams,
} from "../../../../../utils/validateReq.js";

/** The caller's own device, locked when `tx` is given; anyone else's is a 404. */
const ownDevice = async (req: Request, tx?: Prisma.TransactionClient) => {
  const auth = validateUser(req);
  const { deviceId } = validateParams(DeviceParamsSchema, req);
  if (tx) await db.devices.lockById(deviceId, tx);
  const device = await db.devices.findById(deviceId, tx);
  if (
    !device ||
    device.ownerType !== "user" ||
    device.ownerUserId !== auth.userId
  ) {
    throw new NotFoundError("Device not found");
  }
  return device;
};

export const getOwnDevice = async (req: Request, res: Response) => {
  refuseQuery(req);
  res.json(formatDevice(await ownDevice(req)));
};

export const renameOwnDevice = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const { name } = validateBody(RenameDeviceSchema, req);
  const device = await withTransaction(async (tx) =>
    renameDeviceTx(
      tx,
      await assertIfMatch(req, tx, () => ownDevice(req, tx)),
      name,
      auth
    )
  );
  res.json(formatDevice(device));
};

export const revokeOwnDevice = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const device = await withTransaction(async (tx) =>
    revokeDeviceTx(tx, await ownDevice(req, tx), "owner", auth)
  );
  res.json(formatDevice(device));
};
