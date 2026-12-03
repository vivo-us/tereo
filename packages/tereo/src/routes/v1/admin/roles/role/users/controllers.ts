import { ListRoleUsersQuerySchema } from "./schemas.js";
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

/**
 * A page of the role's direct assignments, one row each: a user holding the
 * role in two organizations appears twice, under two assignment ids.
 */
export const getRoleUsers = async (req: Request, res: Response) => {
  const params = validateParams(RoleIdParamSchema, req);
  const query = validateQuery(ListRoleUsersQuerySchema, req);

  // getAny: assignments survive archive, so the read-only user list must
  // stay visible for archived roles.
  await db.roles.getAny(params.id);
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const page = buildCursorPageResponse(
    await db.roles.listAssignmentsPage(params.id, {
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
    data: page.data.map((a) => ({
      id: a.id,
      userId: a.user.id,
      email: a.user.email,
      name: a.user.name,
      isActive: a.user.isActive,
      organizationId: a.organizationId,
      organization: a.organization,
      expiresAt: a.expiresAt,
      assignedAt: a.createdAt,
      via: { kind: "direct" as const },
    })),
  });
};
