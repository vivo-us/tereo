import { ssoProviderElsewhere } from "../../../../../../utils/identityProviders/resolve.js";
import { getDefaultOrganizationId } from "../../../../../../utils/defaultOrganization.js";
import { withTransaction } from "../../../../../../utils/transaction.js";
import { emitTx, logAuditTx } from "../../../../../../utils/outbox.js";
import { validateUser } from "../../../../../../utils/auth.js";
import db from "../../../../../../utils/db/index.js";
import { UserIdParamSchema } from "../schemas.js";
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
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../../../../../utils/errors.js";
import {
  CreateIdentityInviteSchema,
  ListIdentityInvitesQuerySchema,
} from "./schemas.js";
import {
  assertMayResetCredentials,
  assertNotGuest,
  assertNotServiceAccount,
  assertNotSystemUser,
} from "../guards.js";

const INVITE_TTL_MS = 7 * 24 * 3600 * 1000;

/** A page of the user's open invitations to link a provider. */
export const listIdentityInvites = async (req: Request, res: Response) => {
  const { id } = validateParams(UserIdParamSchema, req);
  const query = validateQuery(ListIdentityInvitesQuerySchema, req);
  await db.users.get(id);
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const result = await db.userIdentities.listInvitesPage(id, {
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });
  const page = buildCursorPageResponse(result, query, { direction });
  res.json({
    ...page,
    data: page.data.map((invite) => ({
      id: invite.id,
      provider: {
        id: invite.provider.id,
        slug: invite.provider.slug,
        displayName: invite.provider.displayName,
      },
      expiresAt: invite.expiresAt.toISOString(),
      createdAt: invite.createdAt.toISOString(),
    })),
  });
};

export const createIdentityInvite = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const { id } = validateParams(UserIdParamSchema, req);
  const { providerId } = validateBody(CreateIdentityInviteSchema, req);
  assertNotSystemUser(id);

  const user = await db.users.get(id);
  await assertNotServiceAccount(user);
  assertNotGuest(
    user,
    "user_not_invitable",
    "A guest signs in with a password and cannot be invited to an identity provider"
  );

  const invite = await withTransaction(
    async (tx) => {
      // An invite is a new way into the account, as a password reset is.
      await assertMayResetCredentials(auth, id, tx);
      const provider = await db.identityProviders
        .get(providerId, tx)
        .catch((err) => {
          if (err instanceof NotFoundError) {
            throw new BadRequestError(
              "unknown_provider",
              `Unknown identity provider: ${providerId}`
            );
          }
          throw err;
        });
      if (!provider.isActive) {
        throw new BadRequestError(
          "provider_inactive",
          "The identity provider is deactivated"
        );
      }
      // Claiming it would be refused: the domain's provider is the only way in.
      const required = await ssoProviderElsewhere(user.email, provider.id, tx);
      if (required) {
        throw new ConflictError(
          `Accounts at this domain must sign in with ${required.displayName}`,
          "sso_required"
        );
      }
      if (await db.userIdentities.getForUserAtProvider(id, provider.id, tx)) {
        throw new ConflictError(
          "The user is already linked to this provider",
          "already_linked"
        );
      }
      const issued = await db.userIdentities.upsertInvite(
        {
          userId: id,
          providerId: provider.id,
          createdBy: auth.userId,
          expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        },
        tx
      );
      await logAuditTx(tx, {
        auth,
        action: "CREATE",
        entityType: "IdentityInvite",
        entityId: issued.id,
        entityName: user.email,
        metadata: {
          userId: id,
          providerId: provider.id,
          provider: provider.slug,
          expiresAt: issued.expiresAt.toISOString(),
        },
      });
      await emitTx(tx, {
        organizationId: getDefaultOrganizationId(),
        eventType: "tereo.auth.user.identity-invite-created",
        entityType: "IdentityInvite",
        entityId: issued.id,
        data: {
          userId: id,
          email: user.email,
          providerId: provider.id,
          provider: provider.slug,
          expiresAt: issued.expiresAt.toISOString(),
        },
      });
      return issued;
    },
    { timeout: 30_000 }
  );

  res.status(201).json({
    providerId: invite.providerId,
    expiresAt: invite.expiresAt.toISOString(),
  });
};
