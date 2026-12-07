import { formatGroup, formatGroups } from "../../../../utils/transformers.js";
import { authorizeGroup, requireGroupOrgAdmin } from "./group/middleware.js";
import { withTransaction } from "../../../../utils/transaction.js";
import { hasPermission } from "../../../../utils/permissions.js";
import { validateUser } from "../../../../middleware/auth.js";
import { ForbiddenError } from "../../../../utils/errors.js";
import type { Request, Response } from "express";
import db from "../../../../utils/db/index.js";
import {
  validateBody,
  validateQuery,
  refuseQuery,
} from "../../../../utils/validateReq.js";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../utils/cursor.js";
import {
  notifyGroupChangeTx,
  createGroup as createGroupChange,
} from "../../../../utils/groups.js";
import {
  CreateGroupSchema,
  CreateGroupScopeSchema,
  ListGroupsFiltersSchema,
  ListGroupsQuerySchema,
} from "./schemas.js";

/**
 * Lists groups. A caller without `tereo.groups.read` names one organization they
 * administer (or hold `tereo.organizations.write` over), and sees only its groups.
 */
export const listGroups = async (req: Request, res: Response) => {
  const auth = validateUser(req);
  const query = validateQuery(ListGroupsQuerySchema, req, {
    siblings: [ListGroupsFiltersSchema],
  });
  const filters = validateQuery(ListGroupsFiltersSchema, req, {
    siblings: [ListGroupsQuerySchema],
  });
  if (!hasPermission(auth.permissions, "tereo.groups.read")) {
    const organizationId = query.filterClauses.organizationId?.[0]?.equals;
    if (typeof organizationId !== "string" || organizationId === "global") {
      throw new ForbiddenError(
        "The following permission is required: tereo.groups.read"
      );
    }
    await requireGroupOrgAdmin(req, organizationId, "read");
  }

  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const result = await db.groups.list({
    includeArchived: filters.includeArchived,
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });
  const page = buildCursorPageResponse(result, query, { direction });
  res.json({ ...page, data: await formatGroups(page.data) });
};

export const createGroup = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const { organizationId = null } = validateBody(CreateGroupScopeSchema, req);
  const { grantable, callerOrgRole } = await authorizeGroup(
    req,
    { organizationId },
    "write"
  );
  const body = validateBody(CreateGroupSchema, req);

  const change = await withTransaction(async (tx) =>
    notifyGroupChangeTx(
      tx,
      await createGroupChange(
        { mode: "admin", auth, grantable, callerOrgRole },
        {
          organizationId,
          slug: body.slug,
          name: body.name,
          description: body.description ?? null,
          roleIds: body.roleIds,
        },
        tx
      )
    )
  );

  res.status(201).json(formatGroup(change.group, 0));
};
