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
export const listBySlugs = (slugs: string[], tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).service.findMany({
    where: { slug: { in: slugs } },
    select: { id: true, slug: true },
  });

// ============================================
// REGISTRY AND PROVISIONING
// ============================================

/**
 * Serializes namespace claims against bucket names that fall under one.
 * Inside a transaction.
 */
export const lockNamespaces = (tx: Prisma.TransactionClient) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('registry:namespaces', 0))`;

/** Holds the service's registration until the transaction ends. */
export const lockRegistry = async (
  id: string,
  tx: Prisma.TransactionClient
) => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`registry:${id}`}, 0))`;
};

/** Holds the advisory lock named `key` until the transaction ends. */
export const lockProvisioning = async (
  key: string,
  tx: Prisma.TransactionClient
) => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
};

/** Every service's namespace (integrations have none). */
export const listNamespaces = (tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).service.findMany({
    where: { namespace: { not: null } },
    select: { namespace: true },
  });

/** The service or integration with this slug, or null. */
export const findBySlug = (slug: string, tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).service.findUnique({ where: { slug } });

/** The service whose device enrolment client is `clientId` (its client_id). */
export const findByDeviceClientId = (
  clientId: string,
  tx?: Prisma.TransactionClient
) => (tx ?? prisma).service.findUnique({ where: { deviceClientId: clientId } });

/** Services with a device policy: what the idle sweep walks. */
export const listWithDevicePolicy = () =>
  prisma.service.findMany({
    where: { deviceClientId: { not: null } },
    select: { id: true, slug: true, devicePolicy: true },
  });

/** The service's row, without relations. */
export const getRow = (id: string, tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).service.findUniqueOrThrow({ where: { id } });

/** The service's id, by slug. */
export const getIdBySlug = (slug: string, tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).service.findUniqueOrThrow({
    where: { slug },
    select: { id: true },
  });

/** The service's stored declaration hash and version. */
export const getDeclarationState = (
  id: string,
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).service.findUniqueOrThrow({
    where: { id },
    select: { declarationHash: true, declarationVersion: true },
  });

/** The service's client's service-account user, if any. */
export const getServiceAccountUser = (
  id: string,
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).service.findUniqueOrThrow({
    where: { id },
    select: { client: { select: { serviceAccountUser: true } } },
  });

const withAccountUser = {
  client: { include: { serviceAccountUser: true } },
} satisfies Prisma.ServiceInclude;

/** The services and integrations with these slugs, with their client and account. */
export const listBySlugsWithAccount = (
  slugs: string[],
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).service.findMany({
    where: { slug: { in: slugs } },
    include: withAccountUser,
  });

/** The service with this slug, with its client and account. */
export const getBySlugWithAccount = (
  slug: string,
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).service.findUniqueOrThrow({
    where: { slug },
    include: withAccountUser,
  });

/**
 * The provisioned services (or integrations) still in place whose slug is
 * not among `slugs`.
 */
export const listProvisionedOutside = (
  kind: "service" | "integration",
  slugs: string[],
  tx: Prisma.TransactionClient
) =>
  tx.service.findMany({
    where: {
      kind,
      provisioned: true,
      unprovisionedAt: null,
      slug: { notIn: slugs },
    },
  });

/** The active provisioned services unprovisioned at or before `cutoff`. */
export const listDueServices = (cutoff: Date, tx: Prisma.TransactionClient) =>
  tx.service.findMany({
    where: {
      provisioned: true,
      unprovisionedAt: { lte: cutoff },
      kind: "service",
      isActive: true,
    },
    include: withAccountUser,
  });

/** The active provisioned integrations unprovisioned at or before `cutoff`. */
export const listDueIntegrationIds = (
  cutoff: Date,
  tx: Prisma.TransactionClient
) =>
  tx.service.findMany({
    where: {
      provisioned: true,
      unprovisionedAt: { lte: cutoff },
      kind: "integration",
      isActive: true,
    },
    select: { id: true },
  });

/** Inserts a service row. */
export const insert = (
  data: Prisma.ServiceUncheckedCreateInput,
  tx: Prisma.TransactionClient
) => tx.service.create({ data });

/** Writes these columns of the service's row. */
export const updateById = (
  id: string,
  data: Prisma.ServiceUncheckedUpdateInput,
  tx: Prisma.TransactionClient
) => tx.service.update({ where: { id }, data });

/** The id of the integration whose account is this user, or null. */
export const findIntegrationByAccount = (
  userId: string,
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).service.findFirst({
    where: {
      kind: "integration",
      client: { serviceAccountUser: { id: userId } },
    },
    select: { id: true },
  });
