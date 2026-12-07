import { assertAdministersOrganization } from "../../../../utils/orgRoleAuth.js";
import { createIntegrationTx } from "../../../../utils/integrations.js";
import { formatIntegration } from "../../../../utils/transformers.js";
import { withTransaction } from "../../../../utils/transaction.js";
import { BadRequestError } from "../../../../utils/errors.js";
import { validateUser } from "../../../../utils/auth.js";
import { slugify } from "../../../../utils/services.js";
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
  CreateIntegrationSchema,
  ListIntegrationsQuerySchema,
} from "./schemas.js";

/**
 * Add an integration, org-bound when `organizationId` is given. The secret is
 * in this response and nowhere else — only its hash is stored.
 */
export const createIntegration = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const body = validateBody(CreateIntegrationSchema, req);

  const slug = body.slug ?? slugify(body.name);
  if (!slug) {
    throw new BadRequestError(
      "invalid_name",
      "Name has no letters to derive a slug from"
    );
  }

  // The integration's service account becomes a member of the organization.
  if (body.organizationId) {
    await assertAdministersOrganization(
      auth,
      body.organizationId,
      "You can bind an integration only to an organization you administer"
    );
  }

  const clientId = generateClientId();
  const { plainSecret, hashedSecret } = generateClientSecret();

  const integration = await withTransaction((tx) =>
    createIntegrationTx(
      tx,
      {
        slug,
        name: body.name,
        organizationId: body.organizationId ?? null,
        clientId,
        clientSecretHash: hashedSecret,
      },
      auth
    )
  );

  res.status(201).json({
    ...formatIntegration(integration),
    credentials: { clientId, clientSecret: plainSecret },
  });
};

export const listIntegrations = async (req: Request, res: Response) => {
  const query = validateQuery(ListIntegrationsQuerySchema, req);
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const result = await db.services.getIntegrationsPaginated({
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });
  const page = buildCursorPageResponse(result, query, { direction });
  res.json({ ...page, data: page.data.map(formatIntegration) });
};
