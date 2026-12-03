import { setAccessLog } from "../../../../../../../../../middleware/accessLog.js";
import { validateQuery } from "../../../../../../../../../utils/validateReq.js";
import { resolveObjectById, serializeVersions } from "./utils.js";
import db from "../../../../../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../../../../../../utils/cursor.js";
import {
  byIdListVersionsParamsSchema,
  listVersionsQuerySchema,
} from "./schemas.js";

export const listObjectVersionsById = async (req: Request, res: Response) => {
  const { bucket, object, history } = await resolveObjectById(
    req,
    "read",
    byIdListVersionsParamsSchema
  );
  const query = validateQuery(listVersionsQuerySchema, req);

  setAccessLog(res, {
    bucketId: bucket.id,
    objectId: object.id,
    operation: "LIST_VERSIONS",
  });

  const { where, orderBy, direction, countWhere } = pageWindow(
    query,
    history ? undefined : { isCurrent: true }
  );

  const result = await db.objectVersions.listPaginated({
    objectId: object.id,
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });

  const page = buildCursorPageResponse(result, query, { direction });
  res.json({
    ...page,
    data: await serializeVersions(req, bucket.name, page.data),
  });
};
