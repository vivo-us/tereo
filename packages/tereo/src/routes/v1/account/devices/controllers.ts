import { formatDevice } from "../../../../utils/devices/lifecycle.js";
import { validateQuery } from "../../../../utils/validateReq.js";
import { validateUser } from "../../../../middleware/auth.js";
import { ListOwnDevicesQuerySchema } from "./schemas.js";
import db from "../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../utils/cursor.js";

/** The caller's own devices: those they own as a person. */
export const listOwnDevices = async (req: Request, res: Response) => {
  const auth = validateUser(req);
  const query = validateQuery(ListOwnDevicesQuerySchema, req);
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const page = buildCursorPageResponse(
    await db.devices.listPage(
      { ownerType: "user", ownerUserId: auth.userId },
      { take: query.limit, where, orderBy, countWhere }
    ),
    query,
    { direction }
  );
  res.json({ ...page, data: page.data.map(formatDevice) });
};
