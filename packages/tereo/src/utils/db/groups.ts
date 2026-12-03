import { ConflictError, NotFoundError } from "../errors.js";
import { uniqueViolationFields } from "../prismaErrors.js";
import { findPage, type PageArgs } from "./page.js";
import { prisma } from "./prisma.js";
import type {
  GroupDefinitionSource,
  GroupMembershipSource,
  Prisma,
} from "../../../prisma/generated/client/index.js";

export interface CreateGroupInput {
  organizationId: string | null;
  slug: string;
  name: string;
  description: string | null;
  definitionSource: GroupDefinitionSource;
  createdBy: string;
}

export interface UpdateGroupInput {
  slug?: string;
  name?: string;
  description?: string | null;
  unprovisionedAt?: Date | null;
}

export interface ListGroupsOptions {
  /** A group's organization, or `"global"` for groups with none. */
  organizationId?: string | "global";
  definitionSource?: GroupDefinitionSource;
  /** Archived groups too; without it they are left out. */
  includeArchived?: boolean;
  /** Case-insensitive match on slug or name. */
  q?: string;
  /** Count the groups the filters match, as `total`. */
  includeTotal?: boolean;
}

/** One page of a keyset-paged list (`pageWindow`). */
export type PageOptions<Where> = PageArgs<Where>;

const SLUG_TAKEN = "A group with this slug already exists here";

/** The partial unique indexes are the only unique constraints on slugs. */
const slugTaken = (err: unknown): boolean => {
  const fields = uniqueViolationFields(err);
  return fields !== null && fields.some((f) => f.endsWith("slug"));
};

const mapSlugConflict = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (slugTaken(err)) throw new ConflictError(SLUG_TAKEN, "group_slug_taken");
    throw err;
  }
};

/** Operational lookup; archived groups are invisible here. */
export const get = async (id: string, tx?: Prisma.TransactionClient) => {
  const db = tx ?? prisma;
  const group = await db.group.findUnique({
    where: { id, archivedAt: null },
  });
  if (!group) throw new NotFoundError("Group not found");
  return group;
};

/** Admin lookup that also returns archived groups. */
export const getAny = async (id: string, tx?: Prisma.TransactionClient) => {
  const db = tx ?? prisma;
  const group = await db.group.findUnique({ where: { id } });
  if (!group) throw new NotFoundError("Group not found");
  return group;
};

export const list = async (
  opts: ListGroupsOptions & PageOptions<Prisma.GroupWhereInput>,
  tx?: Prisma.TransactionClient
) => {
  const db = tx ?? prisma;
  const filters: Prisma.GroupWhereInput = {
    ...(opts.organizationId === "global"
      ? { organizationId: null }
      : opts.organizationId
        ? { organizationId: opts.organizationId }
        : {}),
    ...(opts.definitionSource
      ? { definitionSource: opts.definitionSource }
      : {}),
    ...(opts.includeArchived ? {} : { archivedAt: null }),
    ...(opts.q
      ? {
          OR: [
            { slug: { contains: opts.q, mode: "insensitive" } },
            { name: { contains: opts.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    db.group.findMany({
      // Both may hold an `OR`, so they are ANDed rather than spread together.
      where: opts.where ? { AND: [filters, opts.where] } : filters,
      orderBy: opts.orderBy,
      take: opts.take + 1,
    }),
    opts.includeTotal ? db.group.count({ where: filters }) : undefined,
  ]);
  const hasMore = rows.length > opts.take;
  return { data: hasMore ? rows.slice(0, opts.take) : rows, hasMore, total };
};

export const create = (
  data: CreateGroupInput & { membershipSource?: "local" | "scim" },
  tx?: Prisma.TransactionClient
) => mapSlugConflict(() => (tx ?? prisma).group.create({ data }));

export const setSources = (
  groupId: string,
  sources: {
    definitionSource: GroupDefinitionSource;
    membershipSource: GroupMembershipSource;
  },
  tx: Prisma.TransactionClient
) => tx.group.update({ where: { id: groupId }, data: sources });

export const update = (
  id: string,
  data: UpdateGroupInput,
  tx?: Prisma.TransactionClient
) =>
  mapSlugConflict(() => (tx ?? prisma).group.update({ where: { id }, data }));

export const setArchived = (
  id: string,
  archivedAt: Date | null,
  tx?: Prisma.TransactionClient
) => (tx ?? prisma).group.update({ where: { id }, data: { archivedAt } });

/** Serializes writers to one group's members and roles until `tx` ends. */
export const lockGroup = async (id: string, tx: Prisma.TransactionClient) => {
  await tx.$queryRaw`SELECT 1 FROM "auth"."groups" WHERE id = ${id}::uuid FOR UPDATE`;
};

/**
 * The slugs in one scope (an organization, or none for global) that start
 * with `prefix`, archived groups included: they keep their slug. The prefix
 * is always `[a-z0-9-]`, so it carries no wildcard.
 */
export const slugsStartingWith = async (
  organizationId: string | null,
  prefix: string,
  tx: Prisma.TransactionClient
): Promise<Set<string>> => {
  const rows = await tx.group.findMany({
    where: { organizationId, slug: { startsWith: prefix } },
    select: { slug: true },
  });
  return new Set(rows.map((r) => r.slug));
};

/** Locks several groups' rows, ascending id: the order every such caller takes. */
export const lockGroups = async (
  ids: string[],
  tx: Prisma.TransactionClient
) => {
  if (ids.length === 0) return;
  await tx.$queryRaw`SELECT 1 FROM "auth"."groups" WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
};

export const getMemberIds = async (
  groupId: string,
  tx?: Prisma.TransactionClient
): Promise<string[]> => {
  const rows = await (tx ?? prisma).groupMember.findMany({
    where: { groupId },
    select: { userId: true },
  });
  return rows.map((r) => r.userId);
};

/** Of `userIds`, those who are members of the group. */
export const getMemberIdsAmong = async (
  groupId: string,
  userIds: string[],
  tx?: Prisma.TransactionClient
): Promise<string[]> => {
  const rows = await (tx ?? prisma).groupMember.findMany({
    where: { groupId, userId: { in: userIds } },
    select: { userId: true },
  });
  return rows.map((r) => r.userId);
};

export const listMembers = async (
  groupId: string,
  opts: PageOptions<Prisma.GroupMemberWhereInput>,
  tx?: Prisma.TransactionClient
) => {
  const db = tx ?? prisma;
  return await findPage(opts, {
    scope: { groupId },
    findMany: (q) =>
      db.groupMember.findMany({
        ...q,
        include: {
          user: {
            select: { id: true, email: true, name: true, isActive: true },
          },
        },
      }),
    count: (q) => db.groupMember.count(q),
  });
};

/** Adds those not yet members; returns the ids actually added. */
export const addMembers = async (
  groupId: string,
  userIds: string[],
  addedBy: string,
  tx: Prisma.TransactionClient
): Promise<string[]> => {
  const existing = new Set(
    (
      await tx.groupMember.findMany({
        where: { groupId, userId: { in: userIds } },
        select: { userId: true },
      })
    ).map((r) => r.userId)
  );
  const toAdd = [...new Set(userIds)].filter((id) => !existing.has(id));
  if (toAdd.length === 0) return [];
  await tx.groupMember.createMany({
    data: toAdd.map((userId) => ({ groupId, userId, addedBy })),
  });
  return toAdd;
};

/** Removes those who are members; returns the ids actually removed. */
export const removeMembers = async (
  groupId: string,
  userIds: string[],
  tx: Prisma.TransactionClient
): Promise<string[]> => {
  const present = (
    await tx.groupMember.findMany({
      where: { groupId, userId: { in: userIds } },
      select: { userId: true },
    })
  ).map((r) => r.userId);
  if (present.length === 0) return [];
  await tx.groupMember.deleteMany({
    where: { groupId, userId: { in: present } },
  });
  return present;
};

export const getRoleIds = async (
  groupId: string,
  tx?: Prisma.TransactionClient
): Promise<string[]> => {
  const rows = await (tx ?? prisma).groupRole.findMany({
    where: { groupId },
    select: { roleId: true },
  });
  return rows.map((r) => r.roleId);
};

/** The groups holding the role, archived ones included. */
export const getIdsHoldingRole = async (
  roleId: string,
  tx?: Prisma.TransactionClient
): Promise<string[]> => {
  const rows = await (tx ?? prisma).groupRole.findMany({
    where: { roleId },
    select: { groupId: true },
  });
  return rows.map((r) => r.groupId);
};

/** Makes the group's roles exactly `roleIds`; returns what changed. */
export const replaceRoles = async (
  groupId: string,
  roleIds: string[],
  addedBy: string,
  tx: Prisma.TransactionClient
): Promise<{ added: string[]; removed: string[] }> => {
  const current = new Set(await getRoleIds(groupId, tx));
  const wanted = new Set(roleIds);
  const added = [...wanted].filter((id) => !current.has(id)).sort();
  const removed = [...current].filter((id) => !wanted.has(id)).sort();
  if (removed.length > 0) {
    await tx.groupRole.deleteMany({
      where: { groupId, roleId: { in: removed } },
    });
  }
  if (added.length > 0) {
    await tx.groupRole.createMany({
      data: added.map((roleId) => ({ groupId, roleId, addedBy })),
    });
  }
  return { added, removed };
};

/**
 * The groups a user belongs to. `organizationId`: undefined for all of them,
 * null for global groups only, an id for global groups plus that
 * organization's. Archived groups only with `includeArchived`.
 */
export const getUserGroups = (
  userId: string,
  opts: { organizationId?: string | null; includeArchived?: boolean } = {},
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).group.findMany({
    where: {
      members: { some: { userId } },
      ...(opts.includeArchived ? {} : { archivedAt: null }),
      ...(opts.organizationId === undefined
        ? {}
        : opts.organizationId === null
          ? { organizationId: null }
          : {
              OR: [
                { organizationId: null },
                { organizationId: opts.organizationId },
              ],
            }),
    },
    orderBy: { id: "asc" },
  });

/** A page of the groups the user belongs to, global and in any organization. */
export const listUserGroupsPage = async (
  userId: string,
  opts: { includeArchived: boolean } & PageOptions<Prisma.GroupWhereInput>
) => {
  return await findPage(opts, {
    scope: {
      members: { some: { userId } },
      ...(opts.includeArchived ? {} : { archivedAt: null }),
    },
    findMany: (q) => prisma.group.findMany(q),
    count: (q) => prisma.group.count(q),
  });
};

/** Ids of the organization's groups the user belongs to, archived included. */
export const getOrgGroupIdsForUser = async (
  orgId: string,
  userId: string,
  tx: Prisma.TransactionClient
): Promise<string[]> => {
  const rows = await tx.group.findMany({
    where: { organizationId: orgId, members: { some: { userId } } },
    select: { id: true },
  });
  return rows.map((r) => r.id);
};

/** Member counts by group id; a group with no members is absent. */
export const countMembers = async (
  groupIds: string[],
  tx?: Prisma.TransactionClient
): Promise<Map<string, number>> => {
  if (groupIds.length === 0) return new Map();
  const rows = await (tx ?? prisma).groupMember.groupBy({
    by: ["groupId"],
    where: { groupId: { in: groupIds } },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.groupId, r._count._all]));
};

/** Every role the group holds, whatever its state, by name. */
export const listRoles = (groupId: string, tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).role.findMany({
    where: { groupRoles: { some: { groupId } } },
    select: { id: true, name: true, displayName: true, serviceId: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });

/** A page of the roles the group holds, whatever their state. */
export const listRolesPage = async (
  groupId: string,
  opts: PageOptions<Prisma.RoleWhereInput>
) => {
  return await findPage(opts, {
    scope: { groupRoles: { some: { groupId } } },
    findMany: (q) =>
      prisma.role.findMany({
        ...q,
        select: { id: true, name: true, displayName: true, serviceId: true },
      }),
    count: (q) => prisma.role.count(q),
  });
};

// ============================================
// PROVISIONING
// ============================================

/** The members of any of these groups, each once. */
export const listMemberUserIdsOf = (
  groupIds: string[],
  tx: Prisma.TransactionClient
) =>
  tx.groupMember.findMany({
    where: { groupId: { in: groupIds } },
    select: { userId: true },
    distinct: ["userId"],
  });

/** The groups, in any scope, with these slugs: how each was defined and its state. */
export const listSlugStates = (
  slugs: string[],
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).group.findMany({
    where: { slug: { in: slugs } },
    select: {
      slug: true,
      organizationId: true,
      definitionSource: true,
      unprovisionedAt: true,
      archivedAt: true,
    },
  });

/** The provisioned group with this slug in this scope, or null. */
export const findProvisioned = (
  slug: string,
  organizationId: string | null,
  tx: Prisma.TransactionClient
) =>
  tx.group.findFirst({
    where: { slug, organizationId, definitionSource: "provisioned" },
  });

/** The live provisioned groups not yet unprovisioned. */
export const listLiveProvisioned = (tx: Prisma.TransactionClient) =>
  tx.group.findMany({
    where: {
      definitionSource: "provisioned",
      unprovisionedAt: null,
      archivedAt: null,
    },
  });

const dueWhere = (cutoff: Date) => ({
  definitionSource: "provisioned" as const,
  unprovisionedAt: { lte: cutoff },
  archivedAt: null,
});

/** The unarchived provisioned groups unprovisioned at or before `cutoff`. */
export const listDueForArchive = (cutoff: Date, tx: Prisma.TransactionClient) =>
  tx.group.findMany({ where: dueWhere(cutoff), select: { id: true } });

/** Whether the group is still due for archiving as of `cutoff`. */
export const isDueForArchive = async (
  id: string,
  cutoff: Date,
  tx: Prisma.TransactionClient
): Promise<boolean> =>
  (await tx.group.findFirst({ where: { id, ...dueWhere(cutoff) } })) !== null;
