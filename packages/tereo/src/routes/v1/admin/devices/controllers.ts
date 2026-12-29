import { administersDevicesOf } from "../../../../utils/devices/access.js";
import { formatDevice } from "../../../../utils/devices/lifecycle.js";
import { PERMISSIONS } from "../../../../definitions/permissions.js";
import { hasPermission } from "../../../../utils/permissions.js";
import { validateQuery } from "../../../../utils/validateReq.js";
import { validateUser } from "../../../../middleware/auth.js";
import { ForbiddenError } from "../../../../utils/errors.js";
import { ListDevicesQuerySchema } from "./schemas.js";
import type { Request, Response } from "express";
import db from "../../../../utils/db/index.js";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../utils/cursor.js";

/**
 * Lists devices. With `tereo.devices.read`, every organization's; otherwise
 * the caller names, with `filter[organizationId]`, an organization whose
 * owner or admin they are, and sees only its devices.
 */
export const listDevices = async (req: Request, res: Response) => {
  const auth = validateUser(req);
  const query = validateQuery(ListDevicesQuerySchema, req);
  if (!hasPermission(auth.permissions, PERMISSIONS.DEVICES.READ)) {
    const organizationId = query.filterClauses.organizationId?.[0]?.equals;
    if (
      typeof organizationId !== "string" ||
      !(await administersDevicesOf(auth, organizationId))
    ) {
      throw new ForbiddenError(
        `The following permission is required: ${PERMISSIONS.DEVICES.READ}, or filter[organizationId] naming an organization you administer`
      );
    }
  }
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const page = buildCursorPageResponse(
    await db.devices.listPage(
      {},
      { take: query.limit, where, orderBy, countWhere }
    ),
    query,
    { direction }
  );
  res.json({ ...page, data: page.data.map(formatDevice) });
};
