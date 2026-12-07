import { PERMISSIONS } from "../../../../definitions/permissions.js";
import { validateQuery } from "../../../../utils/validateReq.js";
import { hasPermission } from "../../../../utils/permissions.js";
import { validateUser } from "../../../../middleware/auth.js";
import type { Request, Response } from "express";
import db from "../../../../utils/db/index.js";
import {
  pageWindow,
  buildCursorPageResponse,
} from "../../../../utils/cursor.js";
import {
  AccountOrganizationsSearchSchema,
  ListAccountOrganizationsQuerySchema,
} from "./schemas.js";

/**
 * The caller's active memberships; with `filter[q]`, those that match — or, for
 * a holder of `tereo.organizations.support.write` through this token, every active
 * organization that matches.
 */
export const listAccountOrganizations = async (req: Request, res: Response) => {
  const auth = validateUser(req);
  const query = validateQuery(ListAccountOrganizationsQuerySchema, req, {
    siblings: [AccountOrganizationsSearchSchema],
  });
  validateQuery(AccountOrganizationsSearchSchema, req, {
    siblings: [ListAccountOrganizationsQuerySchema],
  });
  const search = query.filterClauses.q?.[0]?.equals;

  const supportSearch =
    search !== undefined &&
    hasPermission(auth.permissions, PERMISSIONS.ORGANIZATIONS.SUPPORT_ACCESS);

  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const result = await db.organizations.searchActive({
    userId: auth.userId,
    membersOnly: !supportSearch,
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });

  const page = buildCursorPageResponse(result, query, { direction });
  res.json({
    ...page,
    data: page.data.map(({ id, name, slug, memberRole }) => ({
      id,
      name,
      slug,
      memberRole,
      member: memberRole !== null,
    })),
  });
};
