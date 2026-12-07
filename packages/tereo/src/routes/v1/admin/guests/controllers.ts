import { InviteGuestSchema, ListGuestsQuerySchema } from "./schemas.js";
import { formatAdminUser } from "../../../../utils/transformers.js";
import { withTransaction } from "../../../../utils/transaction.js";
import { validateUser } from "../../../../utils/auth.js";
import type { Request, Response } from "express";
import db from "../../../../utils/db/index.js";
import {
  validateBody,
  validateQuery,
  refuseQuery,
} from "../../../../utils/validateReq.js";
import {
  disconnectTokenSocketsTx,
  notifyOrgRolesChangedTx,
} from "../../../../utils/realtime.js";
import {
  inviteGuest as invite,
  visibleGuestsWhere,
} from "../../../../utils/guests.js";
import {
  pageWindow,
  buildCursorPageResponse,
} from "../../../../utils/cursor.js";

export const inviteGuest = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const body = validateBody(InviteGuestSchema, req);

  const result = await withTransaction(async (tx) => {
    const result = await invite(tx, auth, body);
    await disconnectTokenSocketsTx(tx, result.revokedJtis);
    await notifyOrgRolesChangedTx(tx, result.user.id, result.organizationId);
    return result;
  });

  res.status(result.created ? 201 : 200).json({
    user: {
      ...formatAdminUser(result.user),
      organizationId: result.organizationId,
    },
    created: result.created,
    ...(result.passwordSetupUrl !== undefined && {
      passwordSetupUrl: result.passwordSetupUrl,
    }),
  });
};

export const listGuests = async (req: Request, res: Response) => {
  const auth = validateUser(req);
  const query = validateQuery(ListGuestsQuerySchema, req);

  const visible = await visibleGuestsWhere(auth);
  const { where, orderBy, direction, countWhere } = pageWindow(query, {
    userType: "guest",
    ...(visible && { AND: [visible] }),
  });

  const result = await db.users.getPaginated({
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });

  const page = buildCursorPageResponse(result, query, { direction });
  const memberships = await db.organizations.listLiveMemberships(
    page.data.map((u) => u.id)
  );
  const orgOf = new Map(memberships.map((m) => [m.userId, m.organizationId]));
  res.json({
    ...page,
    data: page.data.map((u) => ({
      ...formatAdminUser(u),
      organizationId: orgOf.get(u.id) ?? null,
    })),
  });
};
