import { AppError, ConflictError, ForbiddenError } from "./errors.js";
import { getDefaultOrganizationId } from "./defaultOrganization.js";
import { UserType } from "../../prisma/generated/client/index.js";
import { createUserInOrganizationTx } from "./userLifecycle.js";
import { notifyOrgMembershipChangedTx } from "./realtime.js";
import { emitTx, logAuditTx, notifyTx } from "./outbox.js";
import { hashFlowToken, hashPassword } from "./crypto.js";
import { SYSTEM_USER_ID } from "../definitions/index.js";
import { mapUniqueViolation } from "./prismaErrors.js";
import { withTransaction } from "./transaction.js";
import { hasPermission } from "./permissions.js";
import { isUsableAccount } from "./users.js";
import { normalizeEmail } from "./email.js";
import { randomBytes } from "node:crypto";
import db from "./db/index.js";
import env from "../env.js";
import type {
  OrgMemberRole,
  Prisma,
} from "../../prisma/generated/client/index.js";
import {
  isEmailConfigured,
  isSsoOnlyEmail,
  markEmailVerified,
  uiBase,
} from "./userLinks.js";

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

const CLOCK_SKEW_MS = 60_000;

/** How the invite's email is doing: `null` when the invite was not emailed. */
export type EmailStatus = "pending" | "sent" | "failed" | "unknown" | null;

/**
 * The delivery state of each invite's email, from its linked notification:
 * `sent` once delivered, `failed` once every attempt is settled and none
 * went, else `pending`. `unknown` when an emailed invite has nothing to read
 * it from: no notification id (an invite made before the id was kept) or a
 * notification retention has dropped.
 *
 * The lookup is bounded by the oldest invite's `createdAt` (less a minute for
 * the two rows' clocks), since a notification is never older than the invite
 * it carries: the table is partitioned by day, so that keeps Postgres to the
 * partitions since then.
 */
export const emailStatusesOf = async (
  invites: Array<
    Pick<InviteRow, "id" | "emailed" | "emailNotificationId" | "createdAt">
  >
): Promise<Map<string, EmailStatus>> => {
  const linked = invites.filter((i) => i.emailNotificationId);
  const found = new Map(
    (
      await db.notifications.statusesByIds(
        linked.map((i) => i.emailNotificationId!),
        new Date(
          Math.min(...linked.map((i) => i.createdAt.getTime())) - CLOCK_SKEW_MS
        )
      )
    ).map((n) => [n.id, n.status])
  );
  return new Map(
    invites.map((i): [string, EmailStatus] => {
      if (!i.emailed) return [i.id, null];
      const status = i.emailNotificationId
        ? found.get(i.emailNotificationId)
        : undefined;
      if (status === undefined) return [i.id, "unknown"];
      return [
        i.id,
        status === "pending"
          ? "pending"
          : status === "sent"
            ? "sent"
            : "failed",
      ];
    })
  );
};

/** The invites as the admin API shows them, each with its email status. */
export const formatInvites = async (invites: InviteRow[]) => {
  const statuses = await emailStatusesOf(invites);
  return invites.map((i) => formatInvite(i, statuses.get(i.id) ?? null));
};

/** What every view of an invite shows. */
const formatInviteBase = (invite: InviteRow) => ({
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
});

/** The invite as the admin API shows it. `link` is the one place a token leaves core, and only when no email carried it. */
export const formatInvite = (
  invite: InviteRow,
  emailStatus: EmailStatus,
  link?: string
) => ({
  ...formatInviteBase(invite),
  emailStatus,
  ...(link !== undefined && { link }),
});

/** The invite as the invitee sees it: without `emailStatus`, which is the inviter's to know. */
export const formatInviteeInvite = formatInviteBase;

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
  to: "revoked" | "replaced",
  reason?: string,
  metadata?: Record<string, unknown>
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
    data: eventData(
      ended,
      to === "replaced" ? { reason: "replaced" } : reason ? { reason } : {}
    ),
  });
  await logAuditTx(tx, {
    auth,
    organizationId: ended.organizationId,
    action: "UPDATE",
    entityType: "organizationInvite",
    entityId: ended.id,
    entityName: ended.email,
    changes: { status: { old: "pending", new: to } },
    ...(metadata ? { metadata } : {}),
  });
  return ended;
};

const NAME_LIMIT = 100;

/** A name from another person, safe for a subject line and a sentence: one line, at most 100 characters. */
const clip = (value: string): string => {
  const line = value.replace(/[\p{Cc}\s]+/gu, " ").trim();
  return line.length > NAME_LIMIT ? `${line.slice(0, NAME_LIMIT - 1)}…` : line;
};

/**
 * The invitation email, plain text only (nothing is rendered as markup). The
 * inviter and organization names are other people's text, so they are clipped
 * and kept to one line; a blank inviter name reads as "Someone", never the
 * inviter's address.
 */
export const inviteEmailContent = ({
  inviterName,
  orgName,
  role,
  link,
  expiresAt,
}: {
  inviterName: string | null | undefined;
  orgName: string;
  role: OrgMemberRole;
  link: string;
  expiresAt: Date;
}) => {
  const who = clip(inviterName ?? "") || "Someone";
  const org = clip(orgName);
  return {
    subject: `${who} invited you to join ${org}`,
    text: `${who} invited you to join ${org} (role: ${role}).\n\nUse this link to accept:\n\n${link}\n\nThe link expires on ${expiresAt.toUTCString()}. If you weren't expecting this invitation, you can ignore this email.`,
  };
};

/** Queues the invitation email and records its notification on the invite. */
const sendInviteEmailTx = async (
  tx: Prisma.TransactionClient,
  {
    invite,
    inviterId,
    orgName,
    link,
  }: {
    invite: Pick<InviteRow, "id" | "email" | "role" | "expiresAt">;
    inviterId: string;
    orgName: string;
    link: string;
  }
) => {
  const inviter = await db.users.get(inviterId, tx);
  const { id } = await notifyTx(tx, {
    channel: "email",
    sensitive: true,
    recipients: [{ address: invite.email }],
    content: inviteEmailContent({
      inviterName: inviter?.name,
      orgName,
      role: invite.role,
      link,
      expiresAt: invite.expiresAt,
    }),
  });
  return db.organizationInvites.linkEmail(invite.id, id, tx);
};

/**
 * Invites the address to the organization at `role`, in one transaction: an
 * earlier pending invite for the address is replaced, and the link is emailed
 * when a default email connection exists (decided here, once, and stored as
 * `emailed`) or else returned to the inviter. Refuses only what the inviter
 * can already see: an address that is a member (409 `already_member`, or
 * `guest_not_allowed` for a guest), a device's address (409
 * `device_not_allowed`), and an inactive organization.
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
    if (existing?.userType === UserType.device) {
      throw new ConflictError(
        "A device belongs to the organization it was enrolled in",
        "device_not_allowed"
      );
    }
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

    const emailed = await isEmailConfigured(tx);
    const token = newInviteToken();
    const expiresAt = new Date(
      Date.now() + env.ORGANIZATION_INVITE_TTL_SECONDS * 1000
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
      await sendInviteEmailTx(tx, {
        invite,
        inviterId: auth.userId,
        orgName: org.name,
        link,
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
    return formatInvite(
      invite,
      emailed ? "pending" : null,
      emailed ? undefined : link
    );
  });
};

/** 404 `invite_not_found`: an unknown id or token, or another's, are not told apart. */
export const inviteNotFound = () =>
  new AppError(404, "invite_not_found", "This invitation is not valid");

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
      throw inviteNotFound();
    }
    const ended = await endInviteTx(tx, auth, invite, "revoked");
    if (!ended) {
      throw new ConflictError(
        "The invite is no longer pending",
        "invite_not_pending"
      );
    }
    return formatInvite(
      ended,
      (await emailStatusesOf([ended])).get(ended.id) ?? null
    );
  });

/**
 * Sends a pending, unexpired, emailed invite again: the token is replaced (the
 * link in the first email stops working), the email is queued anew and linked,
 * and `expiresAt` stays. The caller must be able to grant the invite's role
 * now (403, the ceiling create applies), and the inviter still must be able
 * to: one who lost that authority has the invite revoked, as an accept would,
 * and the resend is 409 `invite_not_pending`. Refuses what is not an open
 * invite (409 `invite_not_pending`), one that no email carried (409
 * `invite_not_emailed`: the inviter holds its link) and an inactive
 * organization. Nothing here looks at the address's account. Audited; no
 * event, since the invite's state does not change.
 *
 * `spend` runs once every one of those refusals has passed and before
 * anything is written, so only a resend that sends uses up the limiters; what
 * it throws (a 429) leaves the invite as it was.
 */
export const resendInvite = async ({
  auth,
  organizationId,
  inviteId,
  callerRole,
  spend,
}: {
  auth: Actor;
  organizationId: string;
  inviteId: string;
  /** The caller's role in the organization; null is the platform. */
  callerRole: OrgMemberRole | null;
  spend?: (invite: InviteRow) => Promise<void>;
}) =>
  withTransaction(async (tx) => {
    const found = await db.organizationInvites.findById(inviteId, tx);
    if (!found || found.organizationId !== organizationId) {
      throw inviteNotFound();
    }
    if (!mayInviteAs(callerRole, found.role)) {
      throw new ForbiddenError(
        `You cannot send an invitation as ${found.role}: that is above your own role`
      );
    }
    await db.organizationInvites.lockAddress(organizationId, found.email, tx);
    const current = await db.organizationInvites.findById(inviteId, tx);
    if (!current || !isOpen(current)) throw invitePending();
    if (!current.emailed) {
      throw new ConflictError(
        "This invite was not emailed: there is no email to send again",
        "invite_not_emailed"
      );
    }
    const org = await db.organizations.getAny(organizationId, tx);
    if (!org.isActive) {
      throw new ConflictError(
        "This organization is inactive; it cannot invite anyone",
        "organization_not_active"
      );
    }
    if (await revokeIfInviterLostAuthorityTx(tx, current)) return null;

    await spend?.(current);
    const token = newInviteToken();
    const link = `${uiBase()}/invite?token=${token}`;
    const rotated = await db.organizationInvites.rotateToken(
      current.id,
      hashInviteToken(token),
      tx
    );
    if (!rotated) throw invitePending();
    const invite = await sendInviteEmailTx(tx, {
      invite: rotated,
      inviterId: rotated.invitedBy,
      orgName: org.name,
      link,
    });
    await logAuditTx(tx, {
      auth,
      organizationId,
      action: "UPDATE",
      entityType: "organizationInvite",
      entityId: invite.id,
      entityName: invite.email,
      metadata: { resend: true },
    });
    return formatInvite(invite, "pending");
  }).then((sent) => {
    // The revocation is committed; the answer follows it.
    if (sent === null) throw invitePending();
    return sent;
  });

type UserRow = Awaited<ReturnType<typeof db.users.get>>;
type TokenInvite = NonNullable<
  Awaited<ReturnType<typeof db.organizationInvites.findByTokenHash>>
>;

const SYSTEM_ACTOR: Actor = { userId: SYSTEM_USER_ID, email: null };

const invitePending = () =>
  new ConflictError("The invite is no longer pending", "invite_not_pending");

const otherAccount = () =>
  new AppError(
    403,
    "invite_for_other_account",
    "This invitation is for another account; sign out and use that one"
  );

const isOpen = (invite: Pick<InviteRow, "status" | "expiresAt">) =>
  invite.status === "pending" && invite.expiresAt > new Date();

/** Whether the address is the one the invite is for. */
const isAddressedTo = (invite: Pick<InviteRow, "email">, email: string) =>
  normalizeEmail(invite.email) === normalizeEmail(email);

/** The invite the token names, in whatever state; 404 `invite_not_found` when none does. */
const findByToken = async (
  token: string,
  tx?: Prisma.TransactionClient
): Promise<TokenInvite> => {
  const invite = await db.organizationInvites.findByTokenHash(
    hashInviteToken(token),
    tx
  );
  if (!invite) throw inviteNotFound();
  return invite;
};

/**
 * What the invitation page shows. Says nothing about whether the address has
 * an account: whoever holds a link the inviter saw must not learn that.
 */
export const inspectInvite = async (token: string) => {
  const invite = await findByToken(token);
  if (!isOpen(invite)) throw inviteNotFound();
  return {
    organization: invite.organization,
    role: invite.role,
    inviter: { name: invite.inviter.name?.trim() || "Someone" },
    email: invite.email,
    expiresAt: invite.expiresAt.toISOString(),
    ssoOnly: await isSsoOnlyEmail(invite.email),
    emailed: invite.emailed,
  };
};

/**
 * The address on the user's account now. A token carries the address it was
 * issued with, which an admin may have changed since, so every check of "is it
 * for them" reads the account.
 */
export const currentEmailOf = async (userId: string): Promise<string> =>
  (await db.users.get(userId)).email;

/** The invite addressed to the account's current address; 404 for another's, as for an unknown id. */
const findForAddressee = async (
  inviteId: string,
  userId: string
): Promise<InviteRow> => {
  const invite = await db.organizationInvites.findById(inviteId);
  if (!invite || !isAddressedTo(invite, await currentEmailOf(userId))) {
    throw inviteNotFound();
  }
  return invite;
};

/**
 * Whether the inviter may still grant the invite's role: a platform
 * `tereo.organizations.write` holder may grant any; otherwise they must still
 * be a usable account and a member of the organization at or above the role
 * (a member invites nobody above member, and an inviter removed from the
 * organization or deactivated grants nothing). Creation requires the same
 * authority, so this only fails when it was lost since.
 */
const inviterMayStillGrant = async (
  tx: Prisma.TransactionClient,
  invite: Pick<InviteRow, "invitedBy" | "organizationId" | "role">
): Promise<boolean> => {
  const inviter = await db.users.get(invite.invitedBy, tx);
  if (!isUsableAccount(inviter)) return false;
  if (
    hasPermission(
      await db.roles.getUserPermissions(inviter.id, null, tx),
      "tereo.organizations.write"
    )
  ) {
    return true;
  }
  const membership = await db.organizations.getMembership(
    invite.organizationId,
    inviter.id,
    tx
  );
  return (
    inviter.userType !== UserType.guest &&
    membership !== null &&
    ROLE_LEVEL[membership.memberRole] >= ROLE_LEVEL.admin &&
    mayInviteAs(membership.memberRole, invite.role)
  );
};

/**
 * Revokes the invite (event and audit entry by the system) when its inviter
 * lost the authority to grant its role. True when it did, in which case the
 * caller commits and then answers 409 `invite_not_pending`.
 */
const revokeIfInviterLostAuthorityTx = async (
  tx: Prisma.TransactionClient,
  invite: InviteRow
): Promise<boolean> => {
  if (await inviterMayStillGrant(tx, invite)) return false;
  // Which condition failed, for whoever asks why the invite vanished: the
  // account is unusable, it left the organization (or is a guest), or its
  // role no longer reaches the invite's.
  const inviter = await db.users.get(invite.invitedBy, tx);
  const membership = await db.organizations.getMembership(
    invite.organizationId,
    invite.invitedBy,
    tx
  );
  const failed = !isUsableAccount(inviter)
    ? "deactivated"
    : inviter.userType === UserType.guest || membership === null
      ? "removed"
      : "demoted";
  await endInviteTx(
    tx,
    SYSTEM_ACTOR,
    invite,
    "revoked",
    "inviter_authority_lost",
    { reason: "inviter_authority_lost", failed }
  );
  return true;
};

/**
 * Re-reads the invite with the address locked (so two accepts of one invite
 * run one after the other) and refuses one no longer pending (409
 * `invite_not_pending`). With `tokenHash`, the invite must still carry that
 * token: a resend that replaced it since the lookup leaves the invite open,
 * but the old link no longer opens it, so it answers as an unknown token (404
 * `invite_not_found`). Without one the caller came by the invite's id.
 */
export const lockCurrentInviteTx = async (
  tx: Prisma.TransactionClient,
  invite: Pick<InviteRow, "id" | "organizationId" | "email">,
  tokenHash?: string
): Promise<InviteRow> => {
  await db.organizationInvites.lockAddress(
    invite.organizationId,
    invite.email,
    tx
  );
  const current = await db.organizationInvites.findById(invite.id, tx);
  if (tokenHash !== undefined && current?.tokenHash !== tokenHash) {
    throw inviteNotFound();
  }
  if (!current || !isOpen(current)) throw invitePending();
  return current;
};

/** `lockCurrentInviteTx`, and refuses an organization no longer active. */
export const lockOpenInviteTx = async (
  tx: Prisma.TransactionClient,
  invite: Pick<InviteRow, "id" | "organizationId" | "email">,
  tokenHash?: string
) => {
  const current = await lockCurrentInviteTx(tx, invite, tokenHash);
  const org = await db.organizations.getAny(current.organizationId, tx);
  if (!org.isActive) {
    throw new ConflictError(
      "This organization is inactive; it cannot take new members",
      "organization_not_active"
    );
  }
  return { invite: current, org };
};

/** Refuses an account that cannot become a member: a guest, a device, a deactivated or expired account, a service account. */
const assertMayJoin = (user: UserRow) => {
  if (user.userType === UserType.device) {
    throw new ConflictError(
      "A device belongs to the organization it was enrolled in",
      "device_not_allowed"
    );
  }
  if (user.userType === UserType.guest) {
    throw new ConflictError(
      "A guest belongs to one organization only",
      "guest_not_allowed"
    );
  }
  if (
    user.id === SYSTEM_USER_ID ||
    user.userType === UserType.service_account
  ) {
    throw new ConflictError(
      "A service account cannot join an organization by invitation",
      "service_account_not_allowed"
    );
  }
  if (!isUsableAccount(user)) {
    throw new ConflictError("This account is not active", "user_inactive");
  }
};

/** Ends the invite as accepted by the user, with its event and audit entry. */
const acceptedTx = async (
  tx: Prisma.TransactionClient,
  invite: InviteRow,
  user: Pick<UserRow, "id" | "email">,
  verifyEmail: boolean
) => {
  const accepted = await db.organizationInvites.setStatus(
    invite.id,
    "pending",
    "accepted",
    { acceptedUserId: user.id },
    tx
  );
  if (!accepted) throw invitePending();
  if (verifyEmail) {
    // The link went to the inbox, so following it proves the address.
    await markEmailVerified(tx, {
      userId: user.id,
      via: "link",
      email: user.email,
    });
  }
  await logAuditTx(tx, {
    auth: { userId: user.id, email: user.email },
    organizationId: accepted.organizationId,
    action: "UPDATE",
    entityType: "organizationInvite",
    entityId: accepted.id,
    entityName: accepted.email,
    changes: { status: { old: "pending", new: "accepted" } },
  });
  await emitTx(tx, {
    organizationId: accepted.organizationId,
    eventType: "tereo.auth.organization.invite-accepted",
    entityType: "organizationInvite",
    entityId: accepted.id,
    data: eventData(accepted, { userId: user.id }),
  });
};

/**
 * Accepts the invite as an existing user: they join at the invite's role
 * through the same steps as the admin API's add-member (a membership they
 * gained meanwhile is kept as it is). `verifyEmail` is for the link, whose
 * token proved the mailbox. The caller has checked the invite is addressed to
 * the user.
 */
const acceptAsUser = async (
  inviteId: string,
  userId: string,
  { verifyEmail, tokenHash }: { verifyEmail: boolean; tokenHash?: string }
) =>
  withTransaction(
    async (tx) => {
      await db.users.lockAuthority(userId, tx);
      const user = await db.users.get(userId, tx);
      const invite = await db.organizationInvites.findById(inviteId, tx);
      if (!invite) throw inviteNotFound();
      const { invite: open, org } = await lockOpenInviteTx(
        tx,
        invite,
        tokenHash
      );
      assertMayJoin(user);
      // Whoever answers must be at the invite's address now, whatever address
      // their token was issued for.
      if (!isAddressedTo(open, user.email)) throw otherAccount();
      if (await revokeIfInviterLostAuthorityTx(tx, open)) return null;

      let role = open.role;
      const existing = await db.organizations.getMembership(
        open.organizationId,
        user.id,
        tx
      );
      if (existing) {
        role = existing.memberRole;
      } else {
        const member = await db.organizations.addMember(
          open.organizationId,
          user.id,
          open.role,
          tx
        );
        await logAuditTx(tx, {
          auth: { userId: user.id, email: user.email },
          organizationId: open.organizationId,
          action: "CREATE",
          entityType: "OrganizationMember",
          entityId: member.id,
          entityName: user.email,
          metadata: {
            userId: user.id,
            memberRole: member.memberRole,
            inviteId: open.id,
          },
        });
        await emitTx(tx, {
          organizationId: getDefaultOrganizationId(),
          eventType: "tereo.auth.organization.member-added",
          entityType: "OrganizationMember",
          entityId: member.id,
          data: {
            organizationId: open.organizationId,
            userId: user.id,
            email: user.email,
            memberRole: member.memberRole,
          },
        });
        await notifyOrgMembershipChangedTx(tx, user.id, open.organizationId);
      }
      await acceptedTx(tx, open, user, verifyEmail);
      return {
        organization: { id: org.id, name: org.name, slug: org.slug },
        role,
      };
    },
    { timeout: 30_000 }
  ).then((joined) => {
    // The revocation is committed; the answer follows it.
    if (joined === null) throw invitePending();
    return joined;
  });

/** In-app accept by the signed-in user the invite is addressed to. */
export const acceptInviteInApp = async (
  auth: { userId: string; email: string },
  inviteId: string
) => {
  await findForAddressee(inviteId, auth.userId);
  return acceptAsUser(inviteId, auth.userId, { verifyEmail: false });
};

/** Accept from the link by a signed-in user: the link must be for their address (403 otherwise). */
export const acceptInviteWithToken = async (
  auth: { userId: string; email: string },
  token: string
) => {
  const invite = await findByToken(token);
  if (!isAddressedTo(invite, await currentEmailOf(auth.userId))) {
    throw otherAccount();
  }
  return acceptAsUser(invite.id, auth.userId, {
    verifyEmail: invite.emailed,
    tokenHash: hashInviteToken(token),
  });
};

/**
 * Accept from the link by a person with no account, who creates it here:
 * the account (through the same steps as every other sign-up path), its
 * membership at the invite's role and the invite's answer are one
 * transaction. Only for an invite that was emailed (409
 * `invite_requires_account` otherwise, whether or not an account exists), and
 * the address is verified by it. Refused where an account for the address
 * exists (the page then asks them to sign in) or the domain signs in only
 * through a provider.
 */
export const acceptInviteAsNewPerson = async ({
  token,
  name,
  password,
}: {
  token: string;
  name: string;
  password: string;
}) => {
  const first = await findByToken(token);
  if (!isOpen(first)) throw invitePending();
  // No email carried this link, so the inviter holds it: they could make an
  // account at any address. Only the mailbox holder may create one, so this
  // answers the same whether or not the address has an account.
  if (!first.emailed) {
    throw new ConflictError(
      "This invitation can only be accepted by an existing account: sign in, then accept it",
      "invite_requires_account"
    );
  }
  const passwordHash = await hashPassword(password);

  return withTransaction(
    async (tx) => {
      const { invite, org } = await lockOpenInviteTx(
        tx,
        first,
        hashInviteToken(token)
      );
      if (await revokeIfInviterLostAuthorityTx(tx, invite)) return null;
      if (await isSsoOnlyEmail(invite.email, tx)) {
        throw new ConflictError(
          "This address signs in through its identity provider: sign in that way, then accept the invitation",
          "sso_only_domain"
        );
      }
      const existing = await db.users.getByEmail(invite.email, tx);
      if (existing) {
        // Whatever the account is (inactive, a guest), the token holder only
        // learns that one exists: the signed-in accept says why it is refused.
        throw new ConflictError(
          "An account for this address exists: sign in, then accept the invitation",
          "user_exists"
        );
      }
      // An account for the address made since the lookup, by an invite from
      // another organization or any other path, hits the email's unique index.
      const user = await mapUniqueViolation(
        () =>
          createUserInOrganizationTx(
            tx,
            SYSTEM_ACTOR,
            {
              email: invite.email,
              name,
              firstName: null,
              lastName: null,
              passwordHash,
            },
            {
              organizationId: invite.organizationId,
              roleIds: [],
              memberRole: invite.role,
            },
            { via: "organization_invite", inviteId: invite.id },
            { inviteId: invite.id }
          ),
        "An account for this address exists: sign in, then accept the invitation",
        "user_exists"
      );
      await acceptedTx(tx, invite, user, invite.emailed);
      return {
        organization: { id: org.id, name: org.name, slug: org.slug },
        role: invite.role,
      };
    },
    { timeout: 30_000 }
  ).then((joined) => {
    // The revocation is committed; the answer follows it.
    if (joined === null) throw invitePending();
    return joined;
  });
};

/** Ends the invite as declined. `by` is the signed-in user; without one the token itself is the credential. */
const declineTx = async (
  invite: InviteRow,
  by: { userId: string; email: string } | null,
  tokenHash?: string
) => {
  if (!isOpen(invite)) throw invitePending();
  return withTransaction(async (tx) => {
    // A link a resend replaced since its lookup is no credential any more.
    if (tokenHash !== undefined)
      await lockCurrentInviteTx(tx, invite, tokenHash);
    const declined = await db.organizationInvites.setStatus(
      invite.id,
      "pending",
      "declined",
      {},
      tx
    );
    if (!declined) throw invitePending();
    await logAuditTx(tx, {
      auth: by ?? SYSTEM_ACTOR,
      organizationId: declined.organizationId,
      action: "UPDATE",
      entityType: "organizationInvite",
      entityId: declined.id,
      entityName: declined.email,
      changes: { status: { old: "pending", new: "declined" } },
      ...(by === null && { metadata: { via: "link" } }),
    });
    await emitTx(tx, {
      organizationId: declined.organizationId,
      eventType: "tereo.auth.organization.invite-declined",
      entityType: "organizationInvite",
      entityId: declined.id,
      data: eventData(declined),
    });
    return formatInviteeInvite(declined);
  });
};

/** In-app decline by the signed-in user the invite is addressed to. */
export const declineInviteInApp = async (
  auth: { userId: string; email: string },
  inviteId: string
) => declineTx(await findForAddressee(inviteId, auth.userId), auth);

/** Decline from the link; a signed-in caller must be the address it is for (403 otherwise). */
export const declineInviteWithToken = async (
  auth: { userId: string; email: string } | null,
  token: string
) => {
  const invite = await findByToken(token);
  if (auth && !isAddressedTo(invite, await currentEmailOf(auth.userId))) {
    throw otherAccount();
  }
  return declineTx(invite, auth, hashInviteToken(token));
};
