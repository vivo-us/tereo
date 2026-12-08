import { getDefaultOrganizationId } from "../../../../utils/defaultOrganization.js";
import { withTransaction } from "../../../../utils/transaction.js";
import { emitTx, logAuditTx } from "../../../../utils/outbox.js";
import { formatRole } from "../../../../utils/transformers.js";
import { ConflictError } from "../../../../utils/errors.js";
import { validateUser } from "../../../../utils/auth.js";
import type { Request, Response } from "express";
import db from "../../../../utils/db/index.js";
import {
  validateBody,
  validateQuery,
  refuseQuery,
} from "../../../../utils/validateReq.js";
import {
  pageWindow,
  buildCursorPageResponse,
} from "../../../../utils/cursor.js";
import {
  CreateRoleSchema,
  ListRolesQuerySchema,
  listRolesExtraQuerySchema,
} from "./schemas.js";

export const createRole = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const body = validateBody(CreateRoleSchema, req);

  const existing = await db.roles.getCustomByNameAny(body.name);
  if (existing) {
    throw new ConflictError(
      existing.archivedAt
        ? "An archived role with this name already exists"
        : "Role with this name already exists",
      "name_taken"
    );
  }

  const roleWithPermissions = await withTransaction(async (tx) => {
    const role = await db.roles.create(body, tx);
    const withPerms = await db.roles.get(role.id, tx);
    await logAuditTx(tx, {
      auth,
      action: "CREATE",
      entityType: "Role",
      entityId: withPerms.id,
      entityName: withPerms.name,
      metadata: {
        displayName: withPerms.displayName,
      },
    });
    await emitTx(tx, {
      organizationId: getDefaultOrganizationId(),
      eventType: "tereo.auth.role.created",
      entityType: "Role",
      entityId: withPerms.id,
      data: formatRole(withPerms) as Record<string, unknown>,
    });
    return withPerms;
  });

  res.status(201).json(formatRole(roleWithPermissions));
};

export const listRoles = async (req: Request, res: Response) => {
  const query = validateQuery(ListRolesQuerySchema, req, {
    siblings: [listRolesExtraQuerySchema],
  });

  const { where, orderBy, direction } = pageWindow(query);

  const { includeArchived, includeRetired } = validateQuery(
    listRolesExtraQuerySchema,
    req,
    {
      siblings: [ListRolesQuerySchema],
    }
  );

  const retired = includeRetired ? {} : { retiredAt: null };
  const result = await db.roles.getPaginated({
    take: query.limit,
    orderBy,
    where: { ...where, ...retired },
    includeArchived,
    countWhere: query.includeTotal ? { ...query.where, ...retired } : undefined,
  });

  const page = buildCursorPageResponse(result, query, { direction });
  res.json({ ...page, data: page.data.map(formatRole) });
};
