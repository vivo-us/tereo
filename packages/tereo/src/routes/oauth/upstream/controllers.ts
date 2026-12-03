import { buildCursorPageResponse, pageWindow } from "../../../utils/cursor.js";
import { ListUpstreamProvidersQuerySchema } from "./schemas.js";
import { validateQuery } from "../../../utils/validateReq.js";
import type { Request, Response } from "express";
import db from "../../../utils/db/index.js";

/** A page of the active providers the sign-in page offers. */
export const listProviders = async (req: Request, res: Response) => {
  const query = validateQuery(ListUpstreamProvidersQuerySchema, req);
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const result = await db.identityProviders.listPage({
    activeOnly: true,
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });
  const page = buildCursorPageResponse(result, query, { direction });
  res.json({
    ...page,
    data: page.data.map(({ slug, displayName }) => ({ slug, displayName })),
  });
};
