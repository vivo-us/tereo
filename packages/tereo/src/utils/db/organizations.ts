import type { Prisma } from "../../../prisma/generated/client/index.js";
import { findPage, type PageArgs } from "./page.js";
import { replaceAssignments } from "./roles.js";
import { prisma } from "./prisma.js";
import {
  OrgMemberRole,
  UserType,
} from "../../../prisma/generated/client/index.js";
import {
  AlreadyArchivedError,
  ArchivedError,
  BadRequestError,
  ConflictError,
  NotArchivedError,
  NotFoundError,
} from "../errors.js";

export interface CreateOrganizationInput {
  id?: string;
  name: string;
  slug: string;
  code: string;
  isDefault?: boolean;
}

export interface UpdateOrganizationInput {
  name?: string;
  slug?: string;
  isActive?: boolean;
}

interface GetPaginatedOptions {
  /** Over-fetch happens inside the helper — pass the user's requested page size. */
  take: number;
  orderBy?: Record<string, "asc" | "desc">[];
  where?: Record<string, unknown>;
  /** The filters without the cursor's clause: given, `total` counts them. */
  countWhere?: Record<string, unknown>;
  /** Include archived rows (default false). Admin listing only. */
  includeArchived?: boolean;
}

/**
 * Operational lookup — archived organizations are invisible here, exactly
 * as soft-deleted ones were before the rename. Admin/restore paths that
 * must see archived rows use `getAny`.
 */
export const get = async (id: string, tx?: Prisma.TransactionClient) => {
  const db = tx ?? prisma;
  const res = await db.organization.findUnique({
    where: { id, archivedAt: null },
    include: { _count: { select: { members: true } } },
  });
  if (!res) throw new NotFoundError("Organization not found");
  return res;
};

/**
 * Held shared while a token naming the organization is issued without a
 * user's row to lock: deactivating it updates the row, so it waits for the
 * issue and then revokes what that created.
 */
export const lockForTokenIssue = async (
  id: string,
  tx: Prisma.TransactionClient
): Promise<void> => {
  await tx.$queryRaw`SELECT 1 FROM "auth"."organizations" WHERE id = ${id}::uuid FOR SHARE`;
};

/** Names of the given organizations, archived included, by id. */
export const getNames = async (ids: string[]): Promise<Map<string, string>> => {
  if (ids.length === 0) return new Map();
  const rows = await prisma.organization.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((o) => [o.id, o.name]));
};

/** The organization's id when it is active and not archived, else null. */
export const findActiveId = (id: string, tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).organization.findFirst({
    where: { id, isActive: true, archivedAt: null },
    select: { id: true },
  });

/** Which of `ids` name an organization, archived included. */
export const listExistingIds = async (
  ids: string[],
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).organization.findMany({
    where: { id: { in: ids } },
    select: { id: true },
  });

/** Admin lookup that also returns archived organizations. */
export const getAny = async (id: string, tx?: Prisma.TransactionClient) => {
  const db = tx ?? prisma;
  const res = await db.organization.findUnique({
    where: { id },
    include: { _count: { select: { members: true } } },
  });
  if (!res) throw new NotFoundError("Organization not found");
  return res;
};

export const getDefault = async () => {
  return await prisma.organization.findFirst({
    where: { isDefault: true, archivedAt: null },
    include: { _count: { select: { members: true } } },
  });
};

/**
 * Any-state slug lookup for duplicate checks — the unique index spans
 * archived rows, so creates/renames must see them or they 500 on P2002.
 */
export const getBySlugAny = async (slug: string) => {
  return await prisma.organization.findFirst({ where: { slug } });
};

/** Any-state code lookup for duplicate checks — `code` is unique too. */
export const getByCodeAny = async (code: string) => {
  return await prisma.organization.findFirst({ where: { code } });
};

export const getPaginated = async (options: GetPaginatedOptions) => {
  const { take, orderBy, where, countWhere, includeArchived } = options;

  // The archive guard spreads LAST so no caller-supplied filter can
  // override it.
  const guard = includeArchived ? {} : { archivedAt: null };

  const [rows, total] = await Promise.all([
    prisma.organization.findMany({
      take: take + 1,
      orderBy: orderBy as Record<string, "asc" | "desc">[],
      where: { ...where, ...guard },
      include: { _count: { select: { members: true } } },
    }),
    countWhere
      ? prisma.organization.count({ where: { ...countWhere, ...guard } })
      : undefined,
  ]);

  const hasMore = rows.length > take;
  const data = hasMore ? rows.slice(0, take) : rows;

  return { data, hasMore, total };
};

export const create = async (
  data: CreateOrganizationInput,
  tx?: Prisma.TransactionClient
) => {
  const db = tx ?? prisma;
  return await db.organization.create({
    data: {
      ...(data.id ? { id: data.id } : {}),
      name: data.name,
      slug: data.slug,
      code: data.code,
      isDefault: data.isDefault ?? false,
    },
    include: { _count: { select: { members: true } } },
  });
};

export const update = async (
  id: string,
  data: UpdateOrganizationInput,
  tx?: Prisma.TransactionClient
) => {
  const db = tx ?? prisma;
  // Callers check the organization is not archived before this; the WHERE repeats
  // it so an archive committing in between leaves no archived organization
  // reactivated. Losing that race answers as guardArchived would have.
  const result = await db.organization.updateMany({
    where: { id, archivedAt: null },
    data,
  });
  if (result.count === 0) {
    if (await db.organization.findUnique({ where: { id } })) {
      throw new ArchivedError();
    }
    throw new NotFoundError("Organization not found");
  }
  return await db.organization.findUniqueOrThrow({
    where: { id },
    include: { _count: { select: { members: true } } },
  });
};

export const archive = async (id: string, tx?: Prisma.TransactionClient) => {
  const db = tx ?? prisma;
  const existing = await db.organization.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Organization not found");
  if (existing.archivedAt) {
    throw new AlreadyArchivedError("Organization is already archived");
  }
  if (existing.isDefault) {
    throw new BadRequestError(
      "default_organization",
      "The default organization cannot be archived"
    );
  }
  if (existing.isActive) {
    throw new ConflictError(
      "Organization must be deactivated before it can be archived"
    );
  }
  // Re-assert the gate in the WHERE so a concurrent reactivate/archive can't
  // slip through between the read above and this write; 0 rows means the race
  // was lost.
  const result = await db.organization.updateMany({
    where: { id, archivedAt: null, isActive: false, isDefault: false },
    data: { archivedAt: new Date() },
  });
  if (result.count === 0) {
    throw new ConflictError(
      "Organization must be deactivated before it can be archived"
    );
  }
  return await db.organization.findUniqueOrThrow({
    where: { id },
    include: { _count: { select: { members: true } } },
  });
};

export const restore = async (id: string, tx?: Prisma.TransactionClient) => {
  const db = tx ?? prisma;
  const existing = await db.organization.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Organization not found");
  if (!existing.archivedAt) {
    throw new NotArchivedError("Organization is not archived");
  }
  // Restored organizations come back deactivated — reactivation is a
  // separate, explicit step (PATCH isActive) so no tokens spring back.
  return await db.organization.update({
    where: { id },
    data: { archivedAt: null },
    include: { _count: { select: { members: true } } },
  });
};

export const getMembers = async (orgId: string) => {
  return await prisma.organizationMember.findMany({
    where: { organizationId: orgId },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          isActive: true,
          expiresAt: true,
        },
      },
    },
    orderBy: { user: { email: "asc" } },
  });
};

/** A page of the organization's members, each with their user. */
export const listMembersPage = (
  orgId: string,
  args: PageArgs<Prisma.OrganizationMemberWhereInput>
) =>
  findPage(args, {
    scope: { organizationId: orgId },
    findMany: (q) =>
      prisma.organizationMember.findMany({
        ...q,
        include: {
          user: {
            select: {
              id: true,
              email: true,
              name: true,
              isActive: true,
              expiresAt: true,
            },
          },
        },
      }),
    count: (q) => prisma.organizationMember.count(q),
  });

export const getMembership = async (
  orgId: string,
  userId: string,
  tx?: Prisma.TransactionClient
) => {
  return await (tx ?? prisma).organizationMember.findUnique({
    where: { organizationId_userId: { organizationId: orgId, userId } },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          isActive: true,
          expiresAt: true,
        },
      },
    },
  });
};

/**
 * Whether the user, or any of several users, is an `owner` or `admin` member
 * of any organization, inactive or archived ones included: they can be
 * brought back.
 */
export const hasManagingMembership = async (
  userId: string | string[],
  tx?: Prisma.TransactionClient
): Promise<boolean> => {
  const row = await (tx ?? prisma).organizationMember.findFirst({
    where: {
      userId: typeof userId === "string" ? userId : { in: userId },
      memberRole: { in: ["owner", "admin"] },
    },
    select: { id: true },
  });
  return row !== null;
};

/**
 * Whether the user is a member of the organization while it is active, and
 * with `roles`, in one of those roles.
 */
export const isActiveMember = async (
  userId: string,
  organizationId: string,
  roles?: ("member" | "admin" | "owner")[],
  tx?: Prisma.TransactionClient
): Promise<boolean> => {
  const member = await (tx ?? prisma).organizationMember.findFirst({
    where: {
      userId,
      organizationId,
      ...(roles && { memberRole: { in: roles } }),
      organization: { isActive: true, archivedAt: null },
    },
    select: { id: true },
  });
  return member !== null;
};

export const getUserOrganizations = async (userId: string) => {
  // Archived ⇒ inactive, so excluding archived orgs changes nothing for
  // current callers (they all filter isActive) — it just guarantees a future
  // caller can never surface an archived org as a live membership.
  const memberships = await prisma.organizationMember.findMany({
    where: { userId, organization: { archivedAt: null } },
    include: {
      organization: {
        select: {
          id: true,
          name: true,
          slug: true,
          code: true,
          isActive: true,
          isDefault: true,
          createdAt: true,
          updatedAt: true,
        },
      },
    },
    orderBy: { organization: { name: "asc" } },
  });

  return memberships.map((m) => ({
    ...m.organization,
    memberRole: m.memberRole,
  }));
};

/**
 * Active, unarchived organizations, a page at a time: those `userId` belongs
 * to when `membersOnly`, otherwise all of them; with `search`, only those
 * whose name or slug contains it (case-insensitive). Each row carries the
 * user's member role there, or null.
 */
export const searchActive = async (options: {
  userId: string;
  membersOnly: boolean;
  search?: string;
  take: number;
  orderBy: Record<string, "asc" | "desc">[];
  /** The page's cursor clause. */
  where?: Record<string, unknown>;
  /** The window without the cursor's clause: given, `total` counts it. */
  countWhere?: Record<string, unknown>;
}) => {
  const { userId, membersOnly, search, take, orderBy, where, countWhere } =
    options;
  const scoped = (
    clause: Record<string, unknown> | undefined
  ): Prisma.OrganizationWhereInput => ({
    AND: [
      (clause ?? {}) as Prisma.OrganizationWhereInput,
      { isActive: true, archivedAt: null },
      membersOnly ? { members: { some: { userId } } } : {},
      search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { slug: { contains: search, mode: "insensitive" } },
            ],
          }
        : {},
    ],
  });
  const [rows, total] = await Promise.all([
    prisma.organization.findMany({
      take: take + 1,
      orderBy,
      where: scoped(where),
      select: {
        id: true,
        name: true,
        slug: true,
        members: { where: { userId }, select: { memberRole: true } },
      },
    }),
    countWhere
      ? prisma.organization.count({ where: scoped(countWhere) })
      : undefined,
  ]);

  const hasMore = rows.length > take;
  const data = (hasMore ? rows.slice(0, take) : rows).map(
    ({ members, ...org }) => ({
      ...org,
      memberRole: members[0]?.memberRole ?? null,
    })
  );
  return { data, hasMore, total };
};

export const addMember = async (
  orgId: string,
  userId: string,
  role: OrgMemberRole = OrgMemberRole.member,
  tx?: Prisma.TransactionClient
) => {
  const existing = await getMembership(orgId, userId, tx);
  if (existing) {
    throw new ConflictError("User is already a member of this organization");
  }

  return await (tx ?? prisma).organizationMember.create({
    data: { organizationId: orgId, userId, memberRole: role },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          isActive: true,
          expiresAt: true,
        },
      },
    },
  });
};

export const removeMember = async (
  orgId: string,
  userId: string,
  tx?: Prisma.TransactionClient
) => {
  const existing = await getMembership(orgId, userId, tx);
  if (!existing) {
    throw new NotFoundError("User is not a member of this organization");
  }

  await (tx ?? prisma).organizationMember.delete({
    where: { organizationId_userId: { organizationId: orgId, userId } },
  });
  return existing;
};

export const updateMemberRole = async (
  orgId: string,
  userId: string,
  role: OrgMemberRole,
  tx?: Prisma.TransactionClient
) => {
  const existing = await getMembership(orgId, userId, tx);
  if (!existing) {
    throw new NotFoundError("User is not a member of this organization");
  }

  const updated = await (tx ?? prisma).organizationMember.update({
    where: { organizationId_userId: { organizationId: orgId, userId } },
    data: { memberRole: role },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          isActive: true,
          expiresAt: true,
        },
      },
    },
  });
  return { previousRole: existing.memberRole, member: updated };
};

export const getMemberRoles = async (
  orgId: string,
  userId: string,
  tx?: Prisma.TransactionClient
) => {
  return await (tx ?? prisma).userRole.findMany({
    where: { userId, organizationId: orgId },
    include: {
      role: { include: { rolePermissions: { include: { permission: true } } } },
    },
  });
};

export const setMemberRoles = async (
  orgId: string,
  userId: string,
  roleIds: string[],
  tx?: Prisma.TransactionClient,
  creatable?: ReadonlySet<string>
) => {
  // Roles that stay keep their rows, and so their expiry.
  await replaceAssignments(tx ?? prisma, userId, orgId, roleIds, creatable);
  return await getMemberRoles(orgId, userId, tx);
};

/** Which of `ids` name an organization that is not archived. */
export const listUnarchivedIds = (
  ids: string[],
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).organization.findMany({
    where: { id: { in: ids }, archivedAt: null },
    select: { id: true },
  });

/** An organization other than `exceptId` holding this slug or code, or null. */
export const findSlugOrCodeHolder = (
  slug: string,
  code: string,
  exceptId: string,
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).organization.findFirst({
    where: { id: { not: exceptId }, OR: [{ slug }, { code }] },
  });

/** The organization's row, or null. */
export const findRow = (id: string, tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).organization.findUnique({ where: { id } });

/** The organization's row. */
export const getRow = (id: string, tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).organization.findUniqueOrThrow({ where: { id } });

/** Writes these columns of the organization's row; returns it. */
export const updateById = (
  id: string,
  data: Prisma.OrganizationUncheckedUpdateInput,
  tx: Prisma.TransactionClient
) => tx.organization.update({ where: { id }, data });

/** Inserts the organizations, skipping any that clash. */
export const insertIfAbsent = async (
  data: Prisma.OrganizationCreateManyInput[],
  tx?: Prisma.TransactionClient
) => {
  await (tx ?? prisma).organization.createMany({ data, skipDuplicates: true });
};

/** Adds the user to the organization with this role; returns the membership row. */
export const insertMember = (
  data: Prisma.OrganizationMemberUncheckedCreateInput,
  tx: Prisma.TransactionClient
) => tx.organizationMember.create({ data });

/** These users' memberships of organizations that are not archived. */
export const listLiveMemberships = (
  userIds: string[],
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).organizationMember.findMany({
    where: {
      userId: { in: userIds },
      organization: { archivedAt: null },
    },
    select: { userId: true, organizationId: true },
  });

/** How many owners the organization has besides this user. */
export const countOwnersExcept = (
  orgId: string,
  userId: string,
  tx: Prisma.TransactionClient
) =>
  tx.organizationMember.count({
    where: { organizationId: orgId, memberRole: "owner", NOT: { userId } },
  });

/** Serializes changes to the organization's owners, to commit. */
export const lockOwners = (orgId: string, tx: Prisma.TransactionClient) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`core:org-owners:${orgId}`}, 0))`;

/** 1 if the organization exists and is not archived, else 0. */
export const countUnarchived = (id: string, tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).organization.count({ where: { id, archivedAt: null } });

/** How many of these users own the organization. */
export const countOwnersAmong = (
  organizationId: string,
  userIds: string[],
  tx: Prisma.TransactionClient
) =>
  tx.organizationMember.count({
    where: { organizationId, userId: { in: userIds }, memberRole: "owner" },
  });

/** The ids of these users who are members of the organization. */
export const listMemberIdsAmong = async (
  organizationId: string,
  userIds: string[],
  tx?: Prisma.TransactionClient
): Promise<string[]> => {
  const rows = await (tx ?? prisma).organizationMember.findMany({
    where: { organizationId, userId: { in: userIds } },
    select: { userId: true },
  });
  return rows.map((m) => m.userId);
};

/**
 * The organization a user belongs to through a membership of one not
 * archived (a guest has at most one), or null.
 */
export const findLiveMembershipOrgId = (
  userId: string,
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).organizationMember.findFirst({
    where: { userId, organization: { archivedAt: null } },
    select: { organizationId: true },
  });

/**
 * The organization's guest members who also belong to another organization
 * that is not archived, with their email.
 */
export const listGuestsMemberElsewhere = (
  organizationId: string,
  tx: Prisma.TransactionClient
) =>
  tx.organizationMember.findMany({
    where: {
      organizationId,
      user: {
        userType: UserType.guest,
        organizationMembers: {
          some: {
            organizationId: { not: organizationId },
            organization: { archivedAt: null },
          },
        },
      },
    },
    include: { user: { select: { email: true } } },
  });

/** Deletes the membership row. */
export const deleteMemberById = async (
  id: string,
  tx: Prisma.TransactionClient
) => {
  await tx.organizationMember.delete({ where: { id } });
};
