import { validateQuery } from "../../../../../utils/validateReq.js";
import { ListNotificationsQuerySchema } from "./schemas.js";
import db from "../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  pageWindow,
  buildCursorPageResponse,
} from "../../../../../utils/cursor.js";

export const listNotifications = async (req: Request, res: Response) => {
  const query = validateQuery(ListNotificationsQuerySchema, req);
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const result = await db.notifications.list({
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });
  res.json(buildCursorPageResponse(result, query, { direction }));
};
