import { recordSessionsRevoked } from "../../../../utils/sessionEvents.js";
import { endUserSessions } from "../../../../utils/sessions.js";
import { validateUser } from "../../../../utils/auth.js";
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
  ListSessionsFiltersSchema,
  ListSessionsQuerySchema,
  RevokeAllSessionsSchema,
} from "./schemas.js";

export const getSessions = async (req: Request, res: Response) => {
  const user = validateUser(req);
  const query = validateQuery(ListSessionsQuerySchema, req, {
    siblings: [ListSessionsFiltersSchema],
  });
  const { excludeCurrent } = validateQuery(ListSessionsFiltersSchema, req, {
    siblings: [ListSessionsQuerySchema],
  });

  const { where, orderBy, direction, countWhere } = pageWindow(
    query,
    excludeCurrent && user.currentSessionId
      ? { id: { not: user.currentSessionId } }
      : undefined
  );
  const page = buildCursorPageResponse(
    await db.refreshTokens.listActivePage(user.userId, {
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
    data: page.data.map((rt) => ({
      id: rt.id,
      clientId: rt.client.clientId,
      clientName: rt.client.name,
      scopes: rt.scopes,
      createdAt: rt.createdAt.toISOString(),
      expiresAt: rt.expiresAt.toISOString(),
      isCurrent: rt.id === user.currentSessionId,
    })),
  });
};
export const revokeAllSessions = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const body = validateBody(RevokeAllSessionsSchema, req);

  const revoked = await endUserSessions(
    auth.userId,
    body.includeCurrentSession ? null : auth,
    recordSessionsRevoked(
      auth,
      { id: auth.userId, email: auth.email },
      { self: true }
    )
  );

  res.json({
    revokedCount: revoked.length,
    currentSessionRevoked:
      auth.currentSessionId !== null && revoked.includes(auth.currentSessionId),
  });
};
