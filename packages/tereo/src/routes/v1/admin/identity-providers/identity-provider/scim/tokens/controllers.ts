import { getDefaultOrganizationId } from "../../../../../../../utils/defaultOrganization.js";
import { withTransaction } from "../../../../../../../utils/transaction.js";
import { logAuditTx } from "../../../../../../../utils/outbox.js";
import { validateUser } from "../../../../../../../utils/auth.js";
import { IdentityProviderIdParamSchema } from "../../schemas.js";
import { ListScimTokensQuerySchema } from "./schemas.js";
import db from "../../../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  validateParams,
  validateQuery,
  refuseQuery,
  refuseBody,
} from "../../../../../../../utils/validateReq.js";
import {
  assertMayGrantScim,
  mintToken,
} from "../../../../../../../utils/scim/tokens.js";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../../../../utils/cursor.js";
import {
  ConflictError,
  NotFoundError,
} from "../../../../../../../utils/errors.js";

export const MAX_LIVE_TOKENS = 2;

/** A page of the connection's tokens, revoked ones included. */
export const listScimTokens = async (req: Request, res: Response) => {
  const { id: providerId } = validateParams(IdentityProviderIdParamSchema, req);
  const query = validateQuery(ListScimTokensQuerySchema, req);
  const connection = await db.scim.getConnectionByProvider(providerId);
  if (!connection) throw new NotFoundError("SCIM connection not found");
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const result = await db.scim.listTokensPage(connection.id, {
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });
  const page = buildCursorPageResponse(result, query, { direction });
  res.json({
    ...page,
    data: page.data.map((t) => ({
      id: t.id,
      createdAt: t.createdAt,
      lastUsedAt: t.lastUsedAt,
      revokedAt: t.revokedAt,
    })),
  });
};

export const createScimToken = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { id: providerId } = validateParams(IdentityProviderIdParamSchema, req);
  const connection = await db.scim.getConnectionByProvider(providerId);
  if (!connection) throw new NotFoundError("SCIM connection not found");

  const { token, hash } = mintToken();
  const created = await withTransaction(async (tx) => {
    await assertMayGrantScim(auth, tx);
    await db.scim.lockConnection(connection.id, tx);
    const live = await db.scim.listLiveTokens(connection.id, tx);
    if (live.length >= MAX_LIVE_TOKENS) {
      throw new ConflictError(
        `A connection holds at most ${MAX_LIVE_TOKENS} live tokens; revoke one first`,
        "scim_token_limit"
      );
    }
    const row = await db.scim.createToken(
      { connectionId: connection.id, hash, createdBy: auth.userId },
      tx
    );
    await logAuditTx(tx, {
      auth,
      organizationId: getDefaultOrganizationId(),
      action: "CREATE",
      entityType: "ScimToken",
      entityId: row.id,
      entityName: "SCIM token",
      metadata: { providerId, connectionId: connection.id },
    });
    return row;
  });

  res.status(201).json({ id: created.id, token, createdAt: created.createdAt });
};
