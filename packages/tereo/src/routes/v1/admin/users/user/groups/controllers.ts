import { UserGroupsFiltersSchema, UserGroupsQuerySchema } from "./schemas.js";
import { formatGroups } from "../../../../../../utils/transformers.js";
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

/**
 * A page of the groups the user belongs to, global and in any organization,
 * each with its organization's id and name (null for a global group).
 */
export const listUserGroups = async (req: Request, res: Response) => {
  const { id } = validateParams(UserIdParamSchema, req);
  const query = validateQuery(UserGroupsQuerySchema, req, {
    siblings: [UserGroupsFiltersSchema],
  });
  const { includeArchived } = validateQuery(UserGroupsFiltersSchema, req, {
    siblings: [UserGroupsQuerySchema],
  });
  await db.users.get(id);

  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const result = await db.groups.listUserGroupsPage(id, {
    includeArchived,
    take: query.limit,
    where,
    orderBy,
    countWhere,
  });
  const page = buildCursorPageResponse(result, query, { direction });
  const names = await db.organizations.getNames(
    page.data.flatMap((g) => (g.organizationId ? [g.organizationId] : []))
  );
  const data = (await formatGroups(page.data)).map((g) => ({
    ...g,
    organization: g.organizationId
      ? { id: g.organizationId, name: names.get(g.organizationId) ?? "" }
      : null,
  }));
  res.json({ ...page, data });
};
