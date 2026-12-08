import { enqueueSsoOnlySessionSweep } from "../../../../../../jobs/ssoOnlySessionSweep.js";
import { getDefaultOrganizationId } from "../../../../../../utils/defaultOrganization.js";
import { assertOrgAssignableRoles } from "../../../../../../utils/orgRoleAssignment.js";
import { formatDomain } from "../../../../../../utils/identityProviders/format.js";
import { mapUniqueViolation } from "../../../../../../utils/prismaErrors.js";
import { CreateDomainSchema, ListDomainsQuerySchema } from "./schemas.js";
import { withTransaction } from "../../../../../../utils/transaction.js";
import { ConflictError } from "../../../../../../utils/errors.js";
import { logAuditTx } from "../../../../../../utils/outbox.js";
import { validateUser } from "../../../../../../utils/auth.js";
import { IdentityProviderIdParamSchema } from "../schemas.js";
import db from "../../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  validateBody,
  validateParams,
  validateQuery,
  refuseQuery,
} from "../../../../../../utils/validateReq.js";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../../../utils/cursor.js";
import {
  assertMayAddScimDomain,
  assertMayAutoAcceptInto,
  assertMayChangeSsoOnly,
  assertProviderActive,
  emitDomainTx,
} from "./utils.js";

export const listDomains = async (req: Request, res: Response) => {
  const { id } = validateParams(IdentityProviderIdParamSchema, req);
  const query = validateQuery(ListDomainsQuerySchema, req);
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const result = await db.identityProviders.listDomainsPage(id, {
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });
  const page = buildCursorPageResponse(result, query, { direction });
  res.json({ ...page, data: page.data.map(formatDomain) });
};

export const createDomain = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const { id: providerId } = validateParams(IdentityProviderIdParamSchema, req);
  const body = validateBody(CreateDomainSchema, req);

  if (body.autoAccept) await assertMayAutoAcceptInto(auth, body.organizationId);
  await db.organizations.get(body.organizationId);
  if (await db.identityProviders.findDomain(body.domain)) {
    throw new ConflictError(
      "This domain is already claimed by an identity provider",
      "domain_taken"
    );
  }
  await assertOrgAssignableRoles(
    auth,
    body.organizationId,
    body.roleIds,
    new Set()
  );

  const created = await withTransaction(async (tx) => {
    await db.identityProviders.lockForUpdate(providerId, tx);
    await assertMayAddScimDomain(auth, providerId, tx);
    if (body.ssoOnly) {
      await assertProviderActive(providerId, tx);
      await assertMayChangeSsoOnly(auth, tx);
    }
    const domain = await mapUniqueViolation(
      () =>
        db.identityProviders.createDomain(
          {
            providerId,
            domain: body.domain,
            organizationId: body.organizationId,
            autoAccept: body.autoAccept,
            ssoOnly: body.ssoOnly,
            createdBy: auth.userId,
          },
          tx
        ),
      "This domain is already claimed by an identity provider",
      "domain_taken"
    );
    await db.identityProviders.setDomainRoles(domain.id, body.roleIds, tx);
    await logAuditTx(tx, {
      auth,
      organizationId: getDefaultOrganizationId(),
      action: "CREATE",
      entityType: "IdentityProviderDomain",
      entityId: domain.id,
      entityName: domain.domain,
      metadata: {
        providerId,
        organizationId: body.organizationId,
        autoAccept: body.autoAccept,
        ssoOnly: body.ssoOnly,
        roleIds: body.roleIds,
      },
    });
    await emitDomainTx(
      tx,
      "tereo.auth.identity-provider.domain-created",
      providerId,
      await db.identityProviders.getDomain(providerId, domain.id, tx)
    );
    return domain;
  });

  if (created.ssoOnly) {
    await enqueueSsoOnlySessionSweep(
      {
        actor: { userId: auth.userId, email: auth.email },
        providerId,
        domainId: created.id,
      },
      created.updatedAt
    );
  }

  res
    .status(201)
    .json(
      formatDomain(await db.identityProviders.getDomain(providerId, created.id))
    );
};
