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
