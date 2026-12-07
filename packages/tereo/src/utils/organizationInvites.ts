import { UserType } from "../../prisma/generated/client/index.js";
import { ConflictError, NotFoundError } from "./errors.js";
import { emitTx, logAuditTx, notifyTx } from "./outbox.js";
import { withTransaction } from "./transaction.js";
import { normalizeEmail } from "./email.js";
import { hashFlowToken } from "./crypto.js";
import { randomBytes } from "node:crypto";
import { uiBase } from "./userLinks.js";
import db from "./db/index.js";
import env from "../env.js";
import type {
  OrgMemberRole,
  Prisma,
} from "../../prisma/generated/client/index.js";

/** 32 random bytes, base64url: shown once, in the invite's link. */
export const newInviteToken = (): string =>
  randomBytes(32).toString("base64url");

/** Only this hash is stored; the token is a high-entropy lookup key. */
export const hashInviteToken = (token: string): string => hashFlowToken(token);

const ROLE_LEVEL: Record<OrgMemberRole, number> = {
  member: 0,
  admin: 1,
  owner: 2,
};

/** Whether a caller with `callerRole` may invite at `role`; null is the platform, which may invite any. */
export const mayInviteAs = (
  callerRole: OrgMemberRole | null,
  role: OrgMemberRole
): boolean => callerRole === null || ROLE_LEVEL[role] <= ROLE_LEVEL[callerRole];

type InviteRow = NonNullable<
  Awaited<ReturnType<typeof db.organizationInvites.findById>>
>;

/** The invite as the API shows it. `link` is the one place a token leaves core, and only when no email carried it. */
export const formatInvite = (invite: InviteRow, link?: string) => ({
  id: invite.id,
  organizationId: invite.organizationId,
  email: invite.email,
  role: invite.role,
  status: invite.status,
  emailed: invite.emailed,
  invitedBy: invite.invitedBy,
  expiresAt: invite.expiresAt.toISOString(),
  createdAt: invite.createdAt.toISOString(),
  respondedAt: invite.respondedAt?.toISOString() ?? null,
  acceptedUserId: invite.acceptedUserId,
  ...(link !== undefined && { link }),
});

const eventData = (
  invite: InviteRow,
  extra: Record<string, unknown> = {}
): Record<string, unknown> => ({
  inviteId: invite.id,
  organizationId: invite.organizationId,
  email: invite.email,
  role: invite.role,
  invitedBy: invite.invitedBy,
  status: invite.status,
  ...extra,
});

type Actor = Parameters<typeof logAuditTx>[1]["auth"];

/** Ends a pending invite as `revoked` or `replaced`, with its event and audit entry; null when it was no longer pending. */
const endInviteTx = async (
  tx: Prisma.TransactionClient,
  auth: Actor,
  invite: InviteRow,
  to: "revoked" | "replaced"
): Promise<InviteRow | null> => {
  const ended = await db.organizationInvites.setStatus(
    invite.id,
    "pending",
    to,
    {},
    tx
  );
  if (!ended) return null;
  await emitTx(tx, {
    organizationId: ended.organizationId,
    eventType: "tereo.auth.organization.invite-revoked",
    entityType: "organizationInvite",
    entityId: ended.id,
    data: eventData(ended, to === "replaced" ? { reason: "replaced" } : {}),
  });
  await logAuditTx(tx, {
    auth,
    organizationId: ended.organizationId,
    action: "UPDATE",
    entityType: "organizationInvite",
    entityId: ended.id,
    entityName: ended.email,
    changes: { status: { old: "pending", new: to } },
  });
  return ended;
};

/**
 * Invites the address to the organization at `role`, in one transaction: an
 * earlier pending invite for the address is replaced, and the link is emailed
 * when a default email connection exists (decided here, once, and stored as
 * `emailed`) or else returned to the inviter. Refuses only what the inviter
 * can already see: an address that is a member (409 `already_member`, or
 * `guest_not_allowed` for a guest), and an inactive organization.
 */
export const createInvite = async ({
  auth,
  organizationId,
  email,
  role,
}: {
  auth: Actor;
  organizationId: string;
  email: string;
  role: OrgMemberRole;
}) => {
  const address = normalizeEmail(email);
  return withTransaction(async (tx) => {
    const org = await db.organizations.getAny(organizationId, tx);
    if (!org.isActive) {
      throw new ConflictError(
        "This organization is inactive; it cannot invite anyone",
        "organization_not_active"
      );
    }
    await db.organizationInvites.lockAddress(organizationId, address, tx);

    const existing = await db.users.getByEmail(address, tx);
    if (existing) {
      const membership = await db.organizations.getMembership(
        organizationId,
        existing.id,
        tx
      );
      if (membership) {
        if (existing.userType === UserType.guest) {
          throw new ConflictError(
            "This address belongs to a guest of the organization",
            "guest_not_allowed"
          );
        }
        throw new ConflictError(
          "This address already belongs to a member of the organization",
          "already_member"
        );
      }
    }

    const pending = await db.organizationInvites.findPendingForEmail(
      organizationId,
      address,
      tx
    );
    if (pending) await endInviteTx(tx, auth, pending, "replaced");

    const emailed = Boolean(
      await db.notificationConnections.getDefault("email", tx)
    );
    const token = newInviteToken();
    const expiresAt = new Date(
      Date.now() + env.ORG_INVITE_TTL_DAYS * 24 * 60 * 60 * 1000
    );
    const invite = await db.organizationInvites.create(
      {
        organizationId,
        email: address,
        role,
        emailed,
        invitedBy: auth.userId,
        tokenHash: hashInviteToken(token),
        expiresAt,
      },
      tx
    );
    const link = `${uiBase()}/invite?token=${token}`;

    if (emailed) {
      const inviter = await db.users.get(auth.userId, tx);
      const who = inviter?.name ?? inviter?.email ?? "Someone";
      await notifyTx(tx, {
        channel: "email",
        sensitive: true,
        recipients: [{ address }],
        content: {
          subject: `${who} invited you to join ${org.name}`,
          text: `${who} invited you to join ${org.name} (role: ${role}).\n\nUse this link to accept:\n\n${link}\n\nThe link expires on ${expiresAt.toUTCString()}. If you weren't expecting this invitation, you can ignore this email.`,
        },
      });
    }

    await logAuditTx(tx, {
      auth,
      organizationId,
      action: "CREATE",
      entityType: "organizationInvite",
      entityId: invite.id,
      entityName: invite.email,
      metadata: { role, emailed },
    });
    await emitTx(tx, {
      organizationId,
      eventType: "tereo.auth.organization.invite-created",
      entityType: "organizationInvite",
      entityId: invite.id,
      data: eventData(invite),
    });
    return formatInvite(invite, emailed ? undefined : link);
  });
};

/** Revokes a pending invite of the organization: 404 for another's, 409 `invite_not_pending` for one already answered. */
export const revokeInvite = async ({
  auth,
  organizationId,
  inviteId,
}: {
  auth: Actor;
  organizationId: string;
  inviteId: string;
}) =>
  withTransaction(async (tx) => {
    const invite = await db.organizationInvites.findById(inviteId, tx);
    if (!invite || invite.organizationId !== organizationId) {
      throw new NotFoundError("Invite not found");
    }
    const ended = await endInviteTx(tx, auth, invite, "revoked");
    if (!ended) {
      throw new ConflictError(
        "The invite is no longer pending",
        "invite_not_pending"
      );
    }
    return formatInvite(ended);
  });
