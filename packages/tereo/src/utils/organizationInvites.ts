import { isSsoOnlyEmail, markEmailVerified, uiBase } from "./userLinks.js";
import { AppError, ConflictError, NotFoundError } from "./errors.js";
import { getDefaultOrganizationId } from "./defaultOrganization.js";
import { UserType } from "../../prisma/generated/client/index.js";
import { createUserInOrganizationTx } from "./userLifecycle.js";
import { notifyOrgMembershipChangedTx } from "./realtime.js";
import { emitTx, logAuditTx, notifyTx } from "./outbox.js";
import { hashFlowToken, hashPassword } from "./crypto.js";
import { SYSTEM_USER_ID } from "../definitions/index.js";
import { mapUniqueViolation } from "./prismaErrors.js";
import { withTransaction } from "./transaction.js";
import { isUsableAccount } from "./users.js";
import { normalizeEmail } from "./email.js";
import { randomBytes } from "node:crypto";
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

type UserRow = Awaited<ReturnType<typeof db.users.get>>;
type TokenInvite = NonNullable<
  Awaited<ReturnType<typeof db.organizationInvites.findByTokenHash>>
>;

const SYSTEM_ACTOR: Actor = { userId: SYSTEM_USER_ID, email: null };

const inviteNotFound = () =>
  new AppError(404, "invite_not_found", "This invitation is not valid");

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
  };
};

/** The invite addressed to the caller; 404 for another's, as for an unknown id. */
const findForAddressee = async (
  inviteId: string,
  email: string
): Promise<InviteRow> => {
  const invite = await db.organizationInvites.findById(inviteId);
  if (!invite || !isAddressedTo(invite, email)) {
    throw new NotFoundError("Invite not found");
  }
  return invite;
};

/**
 * Re-reads the invite with the address locked (so two accepts of one invite
 * run one after the other) and refuses one no longer pending or an
 * organization no longer active.
 */
const lockOpenInviteTx = async (
  tx: Prisma.TransactionClient,
  invite: InviteRow
) => {
  await db.organizationInvites.lockAddress(
    invite.organizationId,
    invite.email,
    tx
  );
  const current = await db.organizationInvites.findById(invite.id, tx);
  if (!current || !isOpen(current)) throw invitePending();
  const org = await db.organizations.getAny(current.organizationId, tx);
  if (!org.isActive) {
    throw new ConflictError(
      "This organization is inactive; it cannot take new members",
      "organization_not_active"
    );
  }
  return { invite: current, org };
};

/** Refuses an account that cannot become a member: a guest, a deactivated or expired account, a service account. */
const assertMayJoin = (user: UserRow) => {
  if (user.userType === UserType.guest) {
    throw new ConflictError(
      "A guest belongs to one organization only",
      "guest_not_allowed"
    );
  }
  if (
    user.id === SYSTEM_USER_ID ||
    user.userType === UserType.service_account ||
    !isUsableAccount(user)
  ) {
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
  { verifyEmail }: { verifyEmail: boolean }
) =>
  withTransaction(
    async (tx) => {
      await db.users.lockAuthority(userId, tx);
      const user = await db.users.get(userId, tx);
      const invite = await db.organizationInvites.findById(inviteId, tx);
      if (!invite) throw inviteNotFound();
      const { invite: open, org } = await lockOpenInviteTx(tx, invite);
      assertMayJoin(user);
      // The link proves the mailbox it went to, so only an account still
      // at that address may take the verification from it.
      if (verifyEmail && !isAddressedTo(open, user.email)) throw otherAccount();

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
  );

/** In-app accept by the signed-in user the invite is addressed to. */
export const acceptInviteInApp = async (
  auth: { userId: string; email: string },
  inviteId: string
) => {
  await findForAddressee(inviteId, auth.email);
  return acceptAsUser(inviteId, auth.userId, { verifyEmail: false });
};

/** Accept from the link by a signed-in user: the link must be for their address (403 otherwise). */
export const acceptInviteWithToken = async (
  auth: { userId: string; email: string },
  token: string
) => {
  const invite = await findByToken(token);
  if (!isAddressedTo(invite, auth.email)) throw otherAccount();
  return acceptAsUser(invite.id, auth.userId, {
    verifyEmail: invite.emailed,
  });
};

/**
 * Accept from the link by a person with no account, who creates it here:
 * the account (through the same steps as every other sign-up path), its
 * membership at the invite's role and the invite's answer are one
 * transaction. The address is verified only when the invite was emailed.
 * Refused where an account for the address exists (the page then asks them to
 * sign in) or the domain signs in only through a provider.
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
  const passwordHash = await hashPassword(password);

  return withTransaction(
    async (tx) => {
      const { invite, org } = await lockOpenInviteTx(tx, first);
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
  );
};

/** Ends the invite as declined. `by` is the signed-in user; without one the token itself is the credential. */
const declineTx = async (
  invite: InviteRow,
  by: { userId: string; email: string } | null
) => {
  if (!isOpen(invite)) throw invitePending();
  return withTransaction(async (tx) => {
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
    return formatInvite(declined);
  });
};

/** In-app decline by the signed-in user the invite is addressed to. */
export const declineInviteInApp = async (
  auth: { userId: string; email: string },
  inviteId: string
) => declineTx(await findForAddressee(inviteId, auth.email), auth);

/** Decline from the link; a signed-in caller must be the address it is for (403 otherwise). */
export const declineInviteWithToken = async (
  auth: { userId: string; email: string } | null,
  token: string
) => {
  const invite = await findByToken(token);
  if (auth && !isAddressedTo(invite, auth.email)) throw otherAccount();
  return declineTx(invite, auth);
};
