import type { UpdateUserInput } from "../../routes/v1/admin/users/user/schemas.js";
import type { CreateUserInput } from "../../routes/v1/admin/users/schemas.js";
import type { Prisma } from "../../../prisma/generated/client/index.js";
import { BadRequestError, NotFoundError } from "../errors.js";
import { hashPassword, needsRehash } from "../crypto.js";
import { normalizeEmail } from "../email.js";
import { prisma } from "./prisma.js";

/**
 * Issuing tokens holds the user's row shared and ending sessions holds it
 * exclusively, each for its whole transaction: an end waits for an issue in
 * flight and then sees (and revokes) what it created, and an issue that
 * waited finds its refresh token or code already spent.
 */
export const lockForTokenIssue = async (
  userId: string,
  tx: Prisma.TransactionClient
): Promise<void> => {
  await tx.$queryRaw`SELECT 1 FROM "auth"."users" WHERE id = ${userId}::uuid FOR SHARE`;
};

/**
 * The users named, those owning these SSO sessions or token families, and
 * the members of these organizations with everyone holding a live refresh
 * token or SSO session there.
 */
export const lockForSessionEnd = async (
  tx: Prisma.TransactionClient,
  {
    userIds = [],
    userSessionIds = [],
    authCodeIds = [],
    organizationIds = [],
  }: {
    userIds?: string[];
    userSessionIds?: string[];
    authCodeIds?: string[];
    organizationIds?: string[];
  }
): Promise<void> => {
  await tx.$queryRaw`
    SELECT 1 FROM "auth"."users"
    WHERE id = ANY(${userIds}::uuid[])
      OR id IN (SELECT user_id FROM "auth"."user_sessions" WHERE id = ANY(${userSessionIds}::uuid[]))
      OR id IN (SELECT user_id FROM "auth"."authorization_codes" WHERE id = ANY(${authCodeIds}::uuid[]))
      OR id IN (SELECT user_id FROM "auth"."organization_members" WHERE organization_id = ANY(${organizationIds}::uuid[]))
      OR id IN (SELECT user_id FROM "auth"."refresh_tokens" WHERE organization_id = ANY(${organizationIds}::uuid[]) AND revoked_at IS NULL)
      OR id IN (SELECT user_id FROM "auth"."user_sessions" WHERE organization_id = ANY(${organizationIds}::uuid[]))
    ORDER BY id
    FOR UPDATE`;
};

/** Serializes changes to the user's ways of signing in. */
export const lockForSignInChange = async (
  userId: string,
  tx: Prisma.TransactionClient
): Promise<void> => {
  await tx.$queryRaw`SELECT 1 FROM "auth"."users" WHERE id = ${userId}::uuid FOR UPDATE`;
};

/**
 * Serializes admin changes to the user's roles (global or in an organization)
 * with admin resets of their credentials, so a check that the caller holds
 * what the target holds sees the target as of the write. Taken first in the
 * transaction: before lockOrgOwners, assertAdminRemains and any user row lock.
 */
export const lockAuthority = async (
  userId: string,
  tx: Prisma.TransactionClient
): Promise<void> => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`core:user-authority:${userId}`}, 0))`;
};

export const get = async (id: string, tx?: Prisma.TransactionClient) => {
  const db = tx ?? prisma;
  const res = await db.user.findUnique({ where: { id } });
  if (!res) throw new NotFoundError("User not found");
  return res;
};

/** A user named in a request body: one that is missing is a 400, not a 404. */
export const getFromBody = async (
  id: string,
  tx?: Prisma.TransactionClient
) => {
  const res = await (tx ?? prisma).user.findUnique({ where: { id } });
  if (!res) throw new BadRequestError("unknown_user", `Unknown user: ${id}`);
  return res;
};

export const getAll = async () => {
  return await prisma.user.findMany({ orderBy: { createdAt: "desc" } });
};

interface GetPaginatedOptions {
  /** Over-fetch happens inside the helper — pass the user's requested page size. */
  take: number;
  orderBy?: Record<string, "asc" | "desc">[];
  where?: Record<string, unknown>;
  /** The filters without the cursor's clause: given, `total` counts them. */
  countWhere?: Record<string, unknown>;
}

export const getPaginated = async (options: GetPaginatedOptions) => {
  const { take, orderBy, where, countWhere } = options;

  const [rows, total] = await Promise.all([
    prisma.user.findMany({
      take: take + 1,
      orderBy: orderBy as Record<string, "asc" | "desc">[],
      where: where as Record<string, unknown>,
    }),
    countWhere ? prisma.user.count({ where: countWhere }) : undefined,
  ]);

  const hasMore = rows.length > take;
  const data = hasMore ? rows.slice(0, take) : rows;

  return { data, hasMore, total };
};

export const create = async (
  data: CreateUserInput & { id?: string },
  tx?: Prisma.TransactionClient
) => {
  const db = tx ?? prisma;
  const passwordHash =
    data.password === undefined ? null : await hashPassword(data.password);
  return await db.user.create({
    data: {
      // Explicit id for deterministic service-account users (so file-seed et al.
      // can grant to a recomputable id without reading it back from auth).
      ...(data.id ? { id: data.id } : {}),
      email: data.email,
      passwordHash,
      // A password given here is the admin's choice, not the user's.
      passwordSetByUser: passwordHash === null,
      name: data.name,
      userType: data.userType,
    },
  });
};

/** A person who signs in only through an identity provider, or with the password hash given. */
export const createWithoutPassword = async (
  data: {
    email: string;
    name: string | null;
    firstName: string | null;
    lastName: string | null;
    isActive?: boolean;
    /** Already hashed: a person who chose their own password at sign-up. */
    passwordHash?: string;
  },
  tx?: Prisma.TransactionClient
) => {
  return await (tx ?? prisma).user.create({
    data: {
      passwordHash: null,
      ...data,
      email: normalizeEmail(data.email),
    },
  });
};

export const update = async (
  id: string,
  data: Omit<UpdateUserInput, "name"> & {
    name?: string | null;
    firstName?: string | null;
    lastName?: string | null;
  },
  tx?: Prisma.TransactionClient,
  options: { unverify?: boolean } = {}
) => {
  const db = tx ?? prisma;
  const updateData: {
    email?: string;
    passwordHash?: string;
    passwordSetByUser?: boolean;
    name?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    isActive?: boolean;
    emailVerifiedAt?: null;
  } = {};

  if (data.email) updateData.email = data.email;
  if (options.unverify) updateData.emailVerifiedAt = null;
  if (data.name !== undefined) updateData.name = data.name;
  if (data.firstName !== undefined) updateData.firstName = data.firstName;
  if (data.lastName !== undefined) updateData.lastName = data.lastName;
  if (data.isActive !== undefined) updateData.isActive = data.isActive;
  if (data.password) {
    updateData.passwordHash = await hashPassword(data.password);
    updateData.passwordSetByUser = false;
  }

  return await db.user.update({ where: { id }, data: updateData });
};

/**
 * Stores `password`, just verified against `currentHash`, at the current
 * scrypt parameters when that hash is on older ones. Returns the hash the
 * user now has: the new one, or `currentHash` when nothing was due or the
 * password changed since it was read (the update is conditional on it, so a
 * concurrent change is never overwritten).
 */
export const upgradePasswordHash = async (
  id: string,
  currentHash: string,
  password: string
): Promise<string> => {
  if (!needsRehash(currentHash)) return currentHash;
  const passwordHash = await hashPassword(password);
  const { count } = await prisma.user.updateMany({
    where: { id, passwordHash: currentHash },
    data: { passwordHash },
  });
  return count === 1 ? passwordHash : currentHash;
};

export const clearPassword = async (
  id: string,
  tx: Prisma.TransactionClient
): Promise<void> => {
  await tx.user.update({ where: { id }, data: { passwordHash: null } });
};

export const getByEmail = async (
  email: string,
  tx?: Prisma.TransactionClient
) => {
  const db = tx ?? prisma;
  return await db.user.findUnique({ where: { email: normalizeEmail(email) } });
};

export const getByOAuthClientId = async (oauthClientId: string) => {
  return await prisma.user.findUnique({ where: { oauthClientId } });
};

export const getProfilePhotoId = async (id: string): Promise<string | null> => {
  const user = await prisma.user.findUnique({
    where: { id },
    select: { photoObjectId: true },
  });
  return user?.photoObjectId ?? null;
};

/** Which of `ids` name a user, deactivated or archived included. */
export const listExistingIds = async (
  ids: string[],
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).user.findMany({
    where: { id: { in: ids } },
    select: { id: true },
  });

/** The users with these ids, whatever their state. */
export const listByIds = (ids: string[], tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).user.findMany({ where: { id: { in: ids } } });

/** What says whether the user's account is usable, or null with no user. */
export const findAccountState = (id: string, tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).user.findUnique({
    where: { id },
    select: { isActive: true, expiresAt: true },
  });

/** Whether the user exists and is active. */
export const isActive = async (
  id: string,
  tx?: Prisma.TransactionClient
): Promise<boolean> => {
  const user = await (tx ?? prisma).user.findUnique({
    where: { id },
    select: { isActive: true },
  });
  return user?.isActive === true;
};

/** Locks the user's row for update and reads the photo it points at. */
export const lockPhotoOwner = (userId: string, tx: Prisma.TransactionClient) =>
  tx.$queryRaw<{ photo_object_id: string | null }[]>`
    SELECT "photo_object_id" FROM "auth"."users"
    WHERE "id" = ${userId}::uuid
    FOR UPDATE
  `;

/** The user with exactly this email, or null. */
export const findByExactEmail = (
  email: string,
  tx?: Prisma.TransactionClient
) => (tx ?? prisma).user.findUnique({ where: { email } });

/** Inserts a user row as given. */
export const insert = (
  data: Prisma.UserUncheckedCreateInput,
  tx: Prisma.TransactionClient
) => tx.user.create({ data });

/** Activates or deactivates the user. */
export const setActive = async (
  id: string,
  isActive: boolean,
  tx: Prisma.TransactionClient
) => {
  await tx.user.update({ where: { id }, data: { isActive } });
};

/** Creates the user under `create.id` unless it exists; returns it either way. */
export const ensure = (
  create: Prisma.UserUncheckedCreateInput & { id: string }
) => prisma.user.upsert({ where: { id: create.id }, update: {}, create });

/** Writes these columns of the user's row; returns it. */
export const updateById = (
  id: string,
  data: Prisma.UserUpdateArgs["data"],
  tx: Prisma.TransactionClient
) => tx.user.update({ where: { id }, data });

/** The user's id, email and password hash, or null. */
export const findPasswordHash = (id: string, tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).user.findUnique({
    where: { id },
    select: { id: true, email: true, passwordHash: true },
  });

/** The user's email and rate limit override, its row locked for update. */
export const lockRateLimit = async (
  userId: string,
  tx: Prisma.TransactionClient
) => {
  const [row] = await tx.$queryRaw<
    { email: string; rate_limit_per_second: number | null }[]
  >`SELECT "email", "rate_limit_per_second" FROM "auth"."users" WHERE "id" = ${userId}::uuid FOR UPDATE`;
  return row;
};

/** The user, or null. */
export const findById = (id: string, tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).user.findUnique({ where: { id } });

/**
 * The user's id if they are a member of the organization or the
 * service-account user of a client bound to it; null otherwise.
 */
export const findActingInOrganization = (
  userId: string,
  organizationId: string,
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).user.findFirst({
    where: {
      id: userId,
      OR: [
        { organizationMembers: { some: { organizationId } } },
        { oauthClient: { organizationId } },
      ],
    },
    select: { id: true },
  });

/**
 * The user's memberships of organizations that are not archived, and their
 * client's organization; null with no user.
 */
export const findActingOrganizations = (
  userId: string,
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).user.findUnique({
    where: { id: userId },
    select: {
      organizationMembers: {
        where: { organization: { archivedAt: null } },
        select: { organizationId: true },
      },
      oauthClient: { select: { organizationId: true } },
    },
  });

/** Locks the user's row for update, to commit. */
export const lockForLinkIssue = (
  userId: string,
  tx: Prisma.TransactionClient
) =>
  tx.$executeRaw`
    SELECT 1 FROM "auth"."users" WHERE "id" = ${userId}::uuid FOR UPDATE`;

/**
 * Marks the user's email verified now unless it already is, and only while
 * it is still `email` when given. Returns how many rows changed (0 or 1).
 */
export const markEmailVerified = (
  userId: string,
  email: string | undefined,
  tx: Prisma.TransactionClient
) =>
  tx.user.updateMany({
    where: { id: userId, emailVerifiedAt: null, ...(email && { email }) },
    data: { emailVerifiedAt: new Date() },
  });

/** Serializes guest invites of one email address, to commit. */
export const lockGuestInvite = async (
  email: string,
  tx: Prisma.TransactionClient
) => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`core:guest-invite:${email}`}, 0))`;
};
