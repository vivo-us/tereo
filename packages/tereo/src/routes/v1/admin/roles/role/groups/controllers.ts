import { ListRoleGroupsQuerySchema } from "./schemas.js";
import { RoleIdParamSchema } from "../../schemas.js";
import db from "../../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  validateParams,
  validateQuery,
} from "../../../../../../utils/validateReq.js";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../../../utils/cursor.js";

/** A page of the unarchived groups holding the role, archived roles included. */
export const getRoleGroups = async (req: Request, res: Response) => {
  const params = validateParams(RoleIdParamSchema, req);
  const query = validateQuery(ListRoleGroupsQuerySchema, req);

  await db.roles.getAny(params.id);
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const page = buildCursorPageResponse(
    await db.roles.listGroupsPage(params.id, {
      take: query.limit,
      where,
      orderBy,
      countWhere,
    }),
    query,
    { direction }
  );

  res.json({
    ...page,
    data: page.data.map(({ _count, ...g }) => ({
      ...g,
      memberCount: _count.members,
    })),
  });
};
