import { formatUserIdentity } from "../../../../../../utils/identityProviders/identities.js";
import { ListUserIdentitiesQuerySchema } from "./schemas.js";
import db from "../../../../../../utils/db/index.js";
import { UserIdParamSchema } from "../schemas.js";
import type { Request, Response } from "express";
import {
  validateParams,
  validateQuery,
} from "../../../../../../utils/validateReq.js";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../../../utils/cursor.js";

/** A page of the identities linked to the user. */
export const listUserIdentities = async (req: Request, res: Response) => {
  const { id } = validateParams(UserIdParamSchema, req);
  const query = validateQuery(ListUserIdentitiesQuerySchema, req);
  await db.users.get(id);
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const result = await db.userIdentities.listForUserPage(id, {
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });
  const page = buildCursorPageResponse(result, query, { direction });
  res.json({ ...page, data: page.data.map(formatUserIdentity) });
};
