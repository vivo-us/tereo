import { findPage, type PageArgs } from "./page.js";
import { normalizeEmail } from "../email.js";
import { prisma } from "./prisma.js";
import type {
  OrganizationInviteStatus,
  Prisma,
} from "../../../prisma/generated/client/index.js";

type Tx = Prisma.TransactionClient;

/** Stores the address as users' are: trimmed and lower-cased. */
export const create = (
  data: Prisma.OrganizationInviteUncheckedCreateInput,
  tx: Tx = prisma
) =>
  tx.organizationInvite.create({
    data: { ...data, email: normalizeEmail(data.email) },
  });

/** The organization's pending invite for the address (stored normalised, so matched exactly). */
export const findPendingForEmail = (
  organizationId: string,
  email: string,
  tx: Tx = prisma
) =>
  tx.organizationInvite.findFirst({
    where: {
      organizationId,
      email: normalizeEmail(email),
      status: "pending",
    },
  });

/**
 * Serializes invites to one address in one organization for the transaction,
 * so two concurrent invites cannot both find no pending one and then collide
 * on the one-pending-invite index.
 */
export const lockAddress = async (
  organizationId: string,
  email: string,
  tx: Tx
) => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`organization-invite:${organizationId}:${normalizeEmail(email)}`}, 0))`;
};

/** Records the notification that carries the invite's email. */
export const linkEmail = (
  id: string,
  emailNotificationId: string,
  tx: Tx = prisma
) =>
  tx.organizationInvite.update({
    where: { id },
    data: { emailNotificationId },
  });

/**
 * Replaces a pending, unexpired invite's token hash.
 * Null when it was no longer open: another request answered, revoked or
 * replaced it first.
 */
export const rotateToken = async (id: string, tokenHash: string, tx: Tx) => {
  const rows = await tx.organizationInvite.updateManyAndReturn({
    where: { id, status: "pending", expiresAt: { gt: new Date() } },
    data: { tokenHash },
  });
  return rows[0] ?? null;
};

export const findById = (id: string, tx: Tx = prisma) =>
  tx.organizationInvite.findUnique({ where: { id } });

/** The pending, unexpired invite whose token has this hash. */
export const findPendingByTokenHash = (tokenHash: string, tx: Tx = prisma) =>
  tx.organizationInvite.findFirst({
    where: { tokenHash, status: "pending", expiresAt: { gt: new Date() } },
  });

/** One page of an organization's invites (`pageWindow`). */
export const listForOrganization = (
  organizationId: string,
  page: PageArgs<Prisma.OrganizationInviteWhereInput>
) =>
  findPage(page, {
    scope: { organizationId },
    findMany: (q) => prisma.organizationInvite.findMany(q),
    count: (q) => prisma.organizationInvite.count(q),
  });

/** The invite whose token has this hash, in whatever state, with what the invitee's page shows. */
export const findByTokenHash = (tokenHash: string, tx: Tx = prisma) =>
  tx.organizationInvite.findUnique({
    where: { tokenHash },
    include: {
      organization: { select: { id: true, name: true, slug: true } },
      inviter: { select: { name: true, email: true } },
    },
  });

/**
 * One page of the pending, unexpired invites addressed to the address
 * (stored normalised, so an exact match that `organization_invites_pending_email_idx` serves).
 */
export const listPendingForEmail = (
  email: string,
  page: PageArgs<Prisma.OrganizationInviteWhereInput>
) =>
  findPage(page, {
    scope: {
      email: normalizeEmail(email),
      status: "pending",
      expiresAt: { gt: new Date() },
    },
    findMany: (q) =>
      prisma.organizationInvite.findMany({
        ...q,
        include: {
          organization: { select: { id: true, name: true, slug: true } },
        },
      }),
    count: (q) => prisma.organizationInvite.count(q),
  });

/**
 * Moves a pending invite to `to`, stamping `respondedAt` unless `extra` sets
 * it. Null when it was no longer pending: another request answered, revoked
 * or replaced it first.
 */
export const setStatus = async (
  id: string,
  from: "pending",
  to: Exclude<OrganizationInviteStatus, "pending">,
  extra: { respondedAt?: Date; acceptedUserId?: string } = {},
  tx: Tx = prisma
) => {
  const rows = await tx.organizationInvite.updateManyAndReturn({
    where: { id, status: from },
    data: { status: to, respondedAt: new Date(), ...extra },
  });
  return rows[0] ?? null;
};

/**
 * Marks up to `limit` pending invites past their `expires_at` as expired and
 * returns them. Rows another sweep holds are skipped.
 */
export const expireOverdue = async (limit: number, tx: Tx) =>
  tx.$queryRaw<
    Array<{
      id: string;
      organizationId: string;
      email: string;
      role: string;
      invitedBy: string;
    }>
  >`
    UPDATE "auth"."organization_invites" AS i
    SET "status" = 'expired', "responded_at" = NOW()
    WHERE i."id" IN (
      SELECT "id" FROM "auth"."organization_invites"
      WHERE "status" = 'pending' AND "expires_at" < NOW()
      ORDER BY "expires_at"
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING i."id", i."organization_id" AS "organizationId", i."email",
      i."role"::text AS "role", i."invited_by" AS "invitedBy"`;
