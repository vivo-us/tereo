import { getDefaultOrganizationId } from "../../../../../utils/defaultOrganization.js";
import { assertIfMatch, lockRow } from "../../../../../middleware/etag.js";
import { formatOrganization } from "../../../../../utils/transformers.js";
import { releaseRehomedGuestsTx } from "../../../../../utils/guests.js";
import { withTransaction } from "../../../../../utils/transaction.js";
import { requireOrgRole } from "../../../../../utils/orgRoleAuth.js";
import { hasPermission } from "../../../../../utils/permissions.js";
import type { Prisma } from "../../../../../utils/db/prisma.js";
import { validateUser } from "../../../../../utils/auth.js";
import { UpdateOrganizationSchema } from "./schemas.js";
import { logger } from "../../../../../utils/logger.js";
import db from "../../../../../utils/db/index.js";
import { OrgIdParamSchema } from "../schemas.js";
import type { Request, Response } from "express";
import {
  validateBody,
  validateParams,
  refuseQuery,
  refuseBody,
} from "../../../../../utils/validateReq.js";
import {
  disconnectOrganizationSocketsTx,
  notifyBucketAccessChangedTx,
  notifyOrgDeactivatedTx,
  notifyOrgMembershipChangedTx,
  notifySessionsRevokedTx,
} from "../../../../../utils/realtime.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
} from "../../../../../utils/errors.js";
import {
  logAuditTx,
  computeChanges,
  emitTx,
} from "../../../../../utils/outbox.js";

export const getOrganization = async (req: Request, res: Response) => {
  refuseQuery(req);
  const params = validateParams(OrgIdParamSchema, req);
  await requireOrgRole("member", req, params.id);
  // getAny: archived organizations stay viewable (read-only) by their
  // members and platform admins.
  const org = await db.organizations.getAny(params.id);
  res.json(formatOrganization(org));
};

export const updateOrganization = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const params = validateParams(OrgIdParamSchema, req);
  await requireOrgRole("owner", req, params.id);
  const body = validateBody(UpdateOrganizationSchema, req);

  const existing = await db.organizations.get(params.id);
  // Whether an organization is active is the platform's call, not its
  // owners': an owner could otherwise undo a deactivation.
  if (
    body.isActive !== undefined &&
    body.isActive !== existing.isActive &&
    !hasPermission(auth.permissions, "tereo.organizations.write")
  ) {
    throw new ForbiddenError(
      "Only tereo.organizations.write can activate or deactivate an organization"
    );
  }
  if (body.isActive === false && existing.isDefault) {
    throw new BadRequestError(
      "default_organization",
      "The default organization cannot be deactivated"
    );
  }

  if (body.slug) {
    const conflict = await db.organizations.getBySlugAny(body.slug);
    if (conflict && conflict.id !== params.id) {
      throw new ConflictError(
        conflict.archivedAt
          ? "An archived organization with this slug already exists"
          : "Organization with this slug already exists",
        "slug_taken"
      );
    }
  }

  const deactivating = body.isActive === false && existing.isActive;
  const { org, revoked } = await withTransaction(async (tx) => {
    await assertIfMatch(req, tx, () =>
      lockRow(tx, '"auth"."organizations"', params.id)
    );
    const updated = await db.organizations.update(params.id, body, tx);
    await logAuditTx(tx, {
      auth,
      organizationId: updated.id,
      action: "UPDATE",
      entityType: "Organization",
      entityId: updated.id,
      entityName: updated.name,
      changes: computeChanges(existing, updated),
    });
    await emitTx(tx, {
      organizationId: getDefaultOrganizationId(),
      eventType: "tereo.auth.organization.updated",
      entityType: "Organization",
      entityId: updated.id,
      data: formatOrganization(updated) as Record<string, unknown>,
    });
    const revoked = deactivating
      ? await revokeOrgTokensAndSessions(params.id, tx)
      : null;
    if (revoked) await notifyOrgTokensRevokedTx(tx, params.id, revoked);
    return { org: updated, revoked };
  });

  if (revoked) logOrgTokensRevoked(params.id, revoked);

  res.json(formatOrganization(org));
};

export const archiveOrganization = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const params = validateParams(OrgIdParamSchema, req);

  await withTransaction(async (tx) => {
    const archived = await db.organizations.archive(params.id, tx);
    await logAuditTx(tx, {
      auth,
      organizationId: archived.id,
      action: "ARCHIVE",
      entityType: "Organization",
      entityId: archived.id,
      entityName: archived.name,
      metadata: { slug: archived.slug },
    });
    await emitTx(tx, {
      organizationId: getDefaultOrganizationId(),
      eventType: "tereo.auth.organization.archived",
      entityType: "Organization",
      entityId: archived.id,
      data: formatOrganization(archived) as Record<string, unknown>,
    });
  });

  // No token revocation here: archive requires the org to already be
  // deactivated, and deactivation (PATCH isActive=false) revoked them.
  res.status(204).send();
};

export const restoreOrganization = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const params = validateParams(OrgIdParamSchema, req);

  const restored = await withTransaction(async (tx) => {
    const result = await db.organizations.restore(params.id, tx);
    // A guest re-homed while this organization was archived stays where
    // they went: a guest belongs to one organization.
    const released = await releaseRehomedGuestsTx(tx, auth, result.id);
    await logAuditTx(tx, {
      auth,
      organizationId: result.id,
      action: "RESTORE",
      entityType: "Organization",
      entityId: result.id,
      entityName: result.name,
      metadata: { slug: result.slug },
    });
    await emitTx(tx, {
      organizationId: getDefaultOrganizationId(),
      eventType: "tereo.auth.organization.restored",
      entityType: "Organization",
      entityId: result.id,
      data: formatOrganization(result) as Record<string, unknown>,
    });
    for (const { userId, revokedBuckets } of released) {
      await notifyOrgMembershipChangedTx(tx, userId, params.id);
      for (const bucketName of revokedBuckets) {
        await notifyBucketAccessChangedTx(tx, [userId], bucketName);
      }
    }
    return result;
  });

  res.json(formatOrganization(restored));
};

interface RevokedOrgTokens {
  refreshTokens: { id: string; userId: string }[];
  accessTokens: number;
  sessions: number;
}

/**
 * Revokes every token and SSO session issued under the organization, in the
 * deactivating transaction. The users are locked first, as for any session
 * end, and the revocation is by organization rather than by a list read
 * beforehand: a refresh in flight either finishes first and its successor is
 * revoked here, or waits and finds its token spent.
 */
async function revokeOrgTokensAndSessions(
  orgId: string,
  tx: Prisma.TransactionClient
): Promise<RevokedOrgTokens> {
  await db.users.lockForSessionEnd(tx, { organizationIds: [orgId] });
  const refreshTokens = await db.refreshTokens.revokeByOrganizationId(
    orgId,
    tx
  );
  const accessTokens = await db.accessTokens.revokeByOrganizationId(orgId, tx);
  const sessions = await db.userSessions.deleteByOrganizationId(orgId, tx);
  return { refreshTokens, accessTokens: accessTokens.length, sessions };
}

async function notifyOrgTokensRevokedTx(
  tx: Prisma.TransactionClient,
  orgId: string,
  { refreshTokens }: RevokedOrgTokens
): Promise<void> {
  // After the revocation, so the refresh it prompts fails; before the
  // sockets close, so they receive it.
  await notifyOrgDeactivatedTx(tx, orgId);

  // Clients know their session by its refresh token id.
  const sessionsByUser = new Map<string, string[]>();
  for (const { id, userId } of refreshTokens) {
    sessionsByUser.set(userId, [...(sessionsByUser.get(userId) ?? []), id]);
  }
  for (const [userId, sessionIds] of sessionsByUser) {
    await notifySessionsRevokedTx(tx, userId, sessionIds);
  }
  // Tokens issued for the org without a session have no session room.
  await disconnectOrganizationSocketsTx(tx, orgId);
}

function logOrgTokensRevoked(
  orgId: string,
  { refreshTokens, accessTokens, sessions }: RevokedOrgTokens
): void {
  logger.info(
    { orgId, refreshTokens: refreshTokens.length, accessTokens, sessions },
    "Revoked org tokens and sessions"
  );
}
