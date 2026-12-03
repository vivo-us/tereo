import { validateQuery } from "../../../../utils/validateReq.js";
import { getEventTypesQuerySchema } from "./schemas.js";
import type { Request, Response } from "express";
import db from "../../../../utils/db/index.js";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../utils/cursor.js";

export const listEventTypes = async (req: Request, res: Response) => {
  const query = validateQuery(getEventTypesQuerySchema, req);

  const { where, orderBy, direction, countWhere } = pageWindow(query);

  const result = await db.eventTypes.getPaginated({
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });

  // EventType's key is `eventType`, the schema's tiebreaker.
  res.json(buildCursorPageResponse(result, query, { direction }));
};
