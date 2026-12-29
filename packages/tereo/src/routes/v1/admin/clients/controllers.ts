import { getDefaultOrganizationId } from "../../../../utils/defaultOrganization.js";
import { withTransaction } from "../../../../utils/transaction.js";
import { formatClient } from "../../../../utils/transformers.js";
import { emitTx, logAuditTx } from "../../../../utils/outbox.js";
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
  generateClientId,
  generateClientSecret,
} from "../../../../utils/crypto.js";
import {
  CreateClientSchema,
  IncludeDevicesSchema,
  ListClientsQuerySchema,
} from "./schemas.js";
import {
  assertMayChangeAudience,
  canManageAllClients,
  verifyAudience,
  verifyScopes,
} from "./utils.js";

export const createClient = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const body = validateBody(CreateClientSchema, req);

  await verifyScopes(body.scopes);
  const audience = await verifyAudience(body.audience);
  if (audience.length > 0) assertMayChangeAudience(auth);
  const clientId = generateClientId();

  const isPublic = body.clientType === "public";
  let plainSecret: string | undefined;
  let hashedSecret: string | null = null;

  if (!isPublic) {
    const secret = generateClientSecret();
    plainSecret = secret.plainSecret;
    hashedSecret = secret.hashedSecret;
  }

  const newClient = await withTransaction(async (tx) => {
    const client = await db.clients.create(
      {
        ...body,
        audience,
        clientId,
        clientSecret: hashedSecret,
        ownerId: auth.userId,
      },
      tx
    );

    const fullClient = await db.clients.get(client.id, tx);
    await logAuditTx(tx, {
      auth,
      action: "CREATE",
      entityType: "OAuthClient",
      entityId: fullClient.id,
      entityName: fullClient.name,
      metadata: {
        clientId: fullClient.clientId,
        clientType: fullClient.clientType,
        grantTypes: fullClient.grantTypes,
        scopes: fullClient.scopes,
        audience: fullClient.audience,
      },
    });
    await emitTx(tx, {
      organizationId: getDefaultOrganizationId(),
      eventType: "tereo.auth.client.created",
      entityType: "OAuthClient",
      entityId: fullClient.id,
      data: formatClient(fullClient) as Record<string, unknown>,
    });
    return fullClient;
  });

  const created = await db.clients.getWithRelations(newClient.id);
  res.status(201).json(formatClient(created, !isPublic, plainSecret));
};

/** All clients for a tereo.clients.admin; anyone else sees the ones they own. */
export const listClients = async (req: Request, res: Response) => {
  const auth = validateUser(req);
  const query = validateQuery(ListClientsQuerySchema, req, {
    siblings: [IncludeDevicesSchema],
  });
  const { includeDevices } = validateQuery(IncludeDevicesSchema, req, {
    siblings: [ListClientsQuerySchema],
  });

  const { where, orderBy, direction, countWhere } = pageWindow(query, {
    ...(canManageAllClients(auth) ? {} : { ownerId: auth.userId }),
    ...(includeDevices ? {} : { device: { is: null } }),
  });

  const result = await db.clients.getPaginated({
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });

  const page = buildCursorPageResponse(result, query, { direction });
  res.json({ ...page, data: page.data.map((c) => formatClient(c)) });
};
