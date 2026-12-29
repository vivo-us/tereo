import { getDefaultOrganizationId } from "../../../../utils/defaultOrganization.js";
import { formatAdminUser, formatUser } from "../../../../utils/transformers.js";
import { withTransaction } from "../../../../utils/transaction.js";
import { emitTx, logAuditTx } from "../../../../utils/outbox.js";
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
  CreateUserSchema,
  IncludeDevicesSchema,
  ListUsersQuerySchema,
} from "./schemas.js";

export const createUser = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const body = validateBody(CreateUserSchema, req);

  const existing = await db.users.getByEmail(body.email);
  if (existing) throw new ConflictError("User with this email already exists");

  const user = await withTransaction(async (tx) => {
    const created = await db.users.create(body, tx);
    await logAuditTx(tx, {
      auth,
      action: "CREATE",
      entityType: "User",
      entityId: created.id,
      entityName: created.email,
      metadata: {
        email: created.email,
        name: created.name,
        userType: created.userType,
      },
    });
    await emitTx(tx, {
      organizationId: getDefaultOrganizationId(),
      eventType: "tereo.auth.user.created",
      entityType: "User",
      entityId: created.id,
      data: formatUser(created) as unknown as Record<string, unknown>,
    });
    return created;
  });

  res.status(201).json(formatAdminUser(user));
};

export const listUsers = async (req: Request, res: Response) => {
  const query = validateQuery(ListUsersQuerySchema, req, {
    siblings: [IncludeDevicesSchema],
  });
  const { includeDevices } = validateQuery(IncludeDevicesSchema, req, {
    siblings: [ListUsersQuerySchema],
  });
  // Asking for users by id finds them whatever they are, devices included.
  const devicesAsked =
    includeDevices ||
    query.filterClauses.userType?.[0]?.equals === "device" ||
    query.filterClauses.id !== undefined;

  const { where, orderBy, direction, countWhere } = pageWindow(
    query,
    devicesAsked ? {} : { userType: { not: "device" } }
  );

  const result = await db.users.getPaginated({
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });

  const page = buildCursorPageResponse(result, query, { direction });
  res.json({ ...page, data: page.data.map((u) => formatAdminUser(u)) });
};
