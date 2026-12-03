import type { Prisma } from "../../../prisma/generated/client/index.js";
import { NotFoundError } from "../errors.js";
import { prisma } from "./prisma.js";

// Permissions are written only by the registry (utils/registry.ts). These
// are the reads the admin API and role editing need.

const withService = { service: { select: { name: true } } } as const;

const flattenService = <T extends { service: { name: string } }>({
  service,
  ...permission
}: T) => ({ ...permission, serviceName: service.name });

/** Any permission, retired included — retired ones stay on custom roles. */
export const get = async (id: string) => {
  const res = await prisma.permission.findUnique({
    where: { id },
    include: withService,
  });
  if (!res) throw new NotFoundError("Permission not found");
  return flattenService(res);
};

interface GetPaginatedOptions {
  /** Over-fetch happens inside the helper — pass the user's requested page size. */
  take: number;
  orderBy?: Record<string, "asc" | "desc">[];
  where?: Record<string, unknown>;
  /** The filters without the cursor's clause: given, `total` counts them. */
  countWhere?: Record<string, unknown>;
  /** Include retired rows (default false). */
  includeRetired?: boolean;
}

export const getPaginated = async (options: GetPaginatedOptions) => {
  const { take, orderBy, where, countWhere, includeRetired } = options;

  // The retirement guard spreads LAST so no caller-supplied filter can
  // override it.
  const guard = includeRetired ? {} : { retiredAt: null };

  const [rows, total] = await Promise.all([
    prisma.permission.findMany({
      take: take + 1,
      orderBy: orderBy as Record<string, "asc" | "desc">[],
      where: { ...where, ...guard },
      include: withService,
    }),
    countWhere
      ? prisma.permission.count({ where: { ...countWhere, ...guard } })
      : undefined,
  ]);

  const hasMore = rows.length > take;
  const data = (hasMore ? rows.slice(0, take) : rows).map(flattenService);

  return { data, hasMore, total };
};

/** Active (not retired) permissions among `ids`. */
export const getByIds = async (ids: string[]) => {
  return await prisma.permission.findMany({
    where: { id: { in: ids }, retiredAt: null },
  });
};

// ============================================
// DECLARATIONS
// ============================================

/** The permissions with these names, whoever owns them. */
export const listByNames = (names: string[], tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).permission.findMany({ where: { name: { in: names } } });

/** The ids of the service's permissions with these names. */
export const listIdsInService = (
  serviceId: string,
  names: string[],
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).permission.findMany({
    where: { name: { in: names }, serviceId },
    select: { id: true },
  });

/** The live permissions with these names, by id and name. */
export const listLiveByNames = (
  names: string[],
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).permission.findMany({
    where: { name: { in: names }, retiredAt: null },
    select: { id: true, name: true },
  });

/** The id and name of each permission with these ids. */
export const listNamesByIds = (ids: string[], tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).permission.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
  });

/** Writes a declared permission, clearing its missing and retired marks. */
export const upsertDeclared = async (
  serviceId: string,
  p: Pick<
    Prisma.PermissionUncheckedCreateInput,
    "name" | "displayName" | "description" | "orgAssignable"
  >,
  tx: Prisma.TransactionClient
) => {
  await tx.permission.upsert({
    where: { name: p.name },
    update: {
      displayName: p.displayName,
      description: p.description,
      orgAssignable: p.orgAssignable,
      missingSince: null,
      retiredAt: null,
    },
    create: {
      name: p.name,
      displayName: p.displayName,
      description: p.description,
      orgAssignable: p.orgAssignable,
      serviceId,
    },
  });
};

/**
 * Marks missing since `now` the service's permissions not among `names` and
 * not already missing or retired; returns how many.
 */
export const markMissing = async (
  serviceId: string,
  names: string[],
  now: Date,
  tx: Prisma.TransactionClient
): Promise<number> =>
  (
    await tx.permission.updateMany({
      where: {
        serviceId,
        name: { notIn: names },
        missingSince: null,
        retiredAt: null,
      },
      data: { missingSince: now },
    })
  ).count;

/** Retires, as of `now`, the permissions missing since `cutoff` or before. */
export const retireMissingSince = (
  cutoff: Date,
  now: Date,
  tx: Prisma.TransactionClient
) =>
  tx.permission.updateManyAndReturn({
    where: { missingSince: { lte: cutoff }, retiredAt: null },
    data: { retiredAt: now },
    select: { id: true, name: true, serviceId: true, missingSince: true },
  });

/** A service's permissions, retired ones included, by name. */
export const listForService = (
  serviceId: string,
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).permission.findMany({
    where: { serviceId },
    select: {
      id: true,
      name: true,
      displayName: true,
      missingSince: true,
      retiredAt: true,
    },
    orderBy: { name: "asc" },
  });

/** How many of these ids are the live permission with this name (0 or 1). */
export const countLiveNamed = (
  ids: string[],
  name: string,
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).permission.count({
    where: { id: { in: ids }, name, retiredAt: null },
  });

/** These permissions' names, org-assignability and retirement. */
export const listGuestChecks = (ids: string[], tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).permission.findMany({
    where: { id: { in: ids } },
    select: { name: true, orgAssignable: true, retiredAt: true },
  });

/** The names of the live permissions among these that are not org-assignable, by name. */
export const listLiveNotOrgAssignable = (
  ids: string[],
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).permission.findMany({
    where: { id: { in: ids }, orgAssignable: false, retiredAt: null },
    select: { name: true },
    orderBy: { name: "asc" },
  });
