import { NotFoundError } from "../errors.js";
import { userRefSelect } from "../refs.js";
import type { Prisma } from "./prisma.js";
import { prisma } from "./prisma.js";

const withClient = {
  client: {
    select: {
      id: true,
      clientId: true,
      audience: true,
      previousSecretExpiresAt: true,
      serviceAccountUser: {
        select: {
          id: true,
          email: true,
          name: true,
          isActive: true,
          rateLimitPerSecond: true,
        },
      },
    },
  },
  creator: userRefSelect,
} satisfies Prisma.ServiceInclude;

export const get = async (
  id: string,
  tx: Prisma.TransactionClient = prisma
) => {
  const service = await tx.service.findUnique({
    where: { id },
    include: withClient,
  });
  if (!service) throw new NotFoundError("Service not found");
  return service;
};

/** The ones of these slugs that name a service (not an integration). */
export const findSlugs = async (
  slugs: string[],
  tx: Prisma.TransactionClient = prisma
): Promise<Set<string>> => {
  const found = await tx.service.findMany({
    where: { slug: { in: slugs }, kind: "service" },
    select: { slug: true },
  });
  return new Set(found.map((s) => s.slug));
};

/** The service an OAuth client (by row id) belongs to, if any. */
export const getByClientId = (clientId: string) =>
  prisma.service.findUnique({ where: { clientId } });

interface PageOptions {
  take: number;
  orderBy?: Record<string, "asc" | "desc">[];
  where?: Record<string, unknown>;
  /** The filters without the cursor's clause: given, `total` counts them. */
  countWhere?: Record<string, unknown>;
}

/** Services (kind `service`). */
export const getPaginated = async (options: PageOptions) => {
  const kind = { kind: "service" as const };
  const [rows, total] = await Promise.all([
    prisma.service.findMany({
      take: options.take + 1,
      orderBy: options.orderBy,
      where: { ...options.where, ...kind },
      include: withClient,
    }),
    options.countWhere
      ? prisma.service.count({ where: { ...options.countWhere, ...kind } })
      : undefined,
  ]);
  const hasMore = rows.length > options.take;
  return {
    data: hasMore ? rows.slice(0, options.take) : rows,
    hasMore,
    total,
  };
};

/** Access rows across every service, each with the service it belongs to. */
export const getAccessPaginated = async (options: PageOptions) => {
  const [rows, total] = await Promise.all([
    prisma.serviceAccess.findMany({
      take: options.take + 1,
      orderBy: options.orderBy,
      where: options.where,
      include: { service: { select: { id: true, slug: true, name: true } } },
    }),
    options.countWhere
      ? prisma.serviceAccess.count({ where: options.countWhere })
      : undefined,
  ]);
  const hasMore = rows.length > options.take;
  return {
    data: hasMore ? rows.slice(0, options.take) : rows,
    hasMore,
    total,
  };
};

export type ServiceWithClient = Awaited<ReturnType<typeof get>>;

const integrationInclude = {
  client: {
    select: {
      id: true,
      clientId: true,
      audience: true,
      previousSecretExpiresAt: true,
      serviceAccountUser: {
        select: {
          id: true,
          email: true,
          name: true,
          isActive: true,
          rateLimitPerSecond: true,
          userRoles: {
            select: {
              organizationId: true,
              role: {
                select: {
                  id: true,
                  name: true,
                  displayName: true,
                  serviceId: true,
                },
              },
            },
            orderBy: { role: { name: "asc" } },
          },
        },
      },
    },
  },
  organization: { select: { id: true, name: true, slug: true } },
  creator: userRefSelect,
} satisfies Prisma.ServiceInclude;

export const getIntegration = async (
  id: string,
  tx: Prisma.TransactionClient = prisma
) => {
  const integration = await tx.service.findUnique({
    where: { id, kind: "integration" },
    include: integrationInclude,
  });
  if (!integration) throw new NotFoundError("Integration not found");
  return integration;
};

export const getIntegrationsPaginated = async (options: PageOptions) => {
  const kind = { kind: "integration" as const };
  const [rows, total] = await Promise.all([
    prisma.service.findMany({
      take: options.take + 1,
      orderBy: options.orderBy,
      where: { ...options.where, ...kind },
      include: integrationInclude,
    }),
    options.countWhere
      ? prisma.service.count({ where: { ...options.countWhere, ...kind } })
      : undefined,
  ]);
  const hasMore = rows.length > options.take;
  return {
    data: hasMore ? rows.slice(0, options.take) : rows,
    hasMore,
    total,
  };
};

export type IntegrationRow = Awaited<ReturnType<typeof getIntegration>>;

/** The services and integrations these slugs name, by id and slug. */
export const listBySlugs = (slugs: string[]) =>
  prisma.service.findMany({
    where: { slug: { in: slugs } },
    select: { id: true, slug: true },
  });
