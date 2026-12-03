import { Prisma } from "../../../prisma/generated/client/index.js";
import { ConflictError } from "../errors.js";
import { prisma } from "./prisma.js";
import { findPage } from "./page.js";

export interface CreatePermissionInput {
  bucketId: number;
  userId: string;
  canRead: boolean;
  canWrite: boolean;
  canDelete: boolean;
  grantedBy: string;
}

export interface UpdatePermissionInput {
  canRead?: boolean;
  canWrite?: boolean;
  canDelete?: boolean;
}

export interface GetPaginatedOptions {
  bucketId: number;
  take: number;
  orderBy?: Record<string, "asc" | "desc">[];
  where?: Record<string, unknown>;
  /** The window's `countWhere`: count the grants it matches, as `total`. */
  countWhere?: Record<string, unknown>;
}

export const getByBucketAndUser = async (
  bucketId: number,
  userId: string,
  tx?: Prisma.TransactionClient
) => {
  return await (tx ?? prisma).bucketPermission.findUnique({
    where: { bucketId_userId: { bucketId, userId } },
  });
};

/** The user's active grants on the organization's live buckets. */
export const getActiveInOrganization = async (
  organizationId: string,
  userId: string,
  tx?: Prisma.TransactionClient
) => {
  return await (tx ?? prisma).bucketPermission.findMany({
    where: {
      userId,
      revokedAt: null,
      bucket: { organizationId, deletedAt: null },
    },
    include: {
      bucket: {
        select: { id: true, name: true, organizationId: true, serviceId: true },
      },
    },
  });
};

export const create = async (
  data: CreatePermissionInput,
  tx?: Prisma.TransactionClient
) => {
  const client = tx ?? prisma;
  try {
    return await client.bucketPermission.create({ data });
  } catch (err) {
    // A concurrent grant to the same user, past the caller's existence check.
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      throw new ConflictError("Permission already exists for this user");
    }
    throw err;
  }
};

/** False when the grant was already revoked (by a concurrent revoke). */
export const revoke = async (
  id: number,
  revokedBy: string,
  tx?: Prisma.TransactionClient
): Promise<boolean> => {
  const client = tx ?? prisma;
  const { count } = await client.bucketPermission.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: new Date(), revokedBy },
  });
  return count > 0;
};

/**
 * Re-activate a revoked permission row with fresh flags and grant metadata.
 * Used by the grant flow when the target user had a tombstoned row (we
 * un-revoke rather than creating a duplicate). Null when the row was no
 * longer revoked — a concurrent grant got there first.
 */
export const unrevoke = async (
  id: number,
  data: UpdatePermissionInput & { grantedBy: string },
  tx?: Prisma.TransactionClient
) => {
  const client = tx ?? prisma;
  const { count } = await client.bucketPermission.updateMany({
    where: { id, revokedAt: { not: null } },
    data: {
      ...data,
      revokedAt: null,
      revokedBy: null,
      grantedAt: new Date(),
    },
  });
  if (count === 0) return null;
  return await client.bucketPermission.findUniqueOrThrow({ where: { id } });
};

export const getPaginated = async (options: GetPaginatedOptions) => {
  const { bucketId, take, orderBy, where, countWhere } = options;
  return await findPage(
    {
      take,
      orderBy: orderBy ?? [{ grantedAt: "desc" }],
      where: where as Prisma.BucketPermissionWhereInput | undefined,
      countWhere: countWhere as Prisma.BucketPermissionWhereInput | undefined,
    },
    {
      scope: {
        bucketId,
        revokedAt: null,
      } satisfies Prisma.BucketPermissionWhereInput,
      findMany: (q) => prisma.bucketPermission.findMany(q),
      count: (q) => prisma.bucketPermission.count(q),
    }
  );
};

/**
 * Gives a service's account read, write and delete on a bucket it declares,
 * lifting any revocation.
 */
export const upsertServiceGrant = async (
  bucketId: number,
  userId: string,
  grantedBy: string,
  tx: Prisma.TransactionClient
) => {
  const grant = {
    canRead: true,
    canWrite: true,
    canDelete: true,
    revokedAt: null,
    revokedBy: null,
  };
  await tx.bucketPermission.upsert({
    where: { bucketId_userId: { bucketId, userId } },
    update: grant,
    create: { bucketId, userId, grantedBy, ...grant },
  });
};
