import type { Prisma } from "../../../prisma/generated/client/index.js";
import type { GetPaginatedOptions } from "./types.js";
import { findPage, type PageArgs } from "./page.js";
import { NotFoundError } from "../errors.js";
import { prisma } from "./prisma.js";

// Event types are written only by the registry (utils/registry.ts).

const withService = {
  service: { select: { name: true } },
} satisfies Prisma.EventTypeInclude;

type EventTypeWithService = Prisma.EventTypeGetPayload<{
  include: typeof withService;
}>;

const withServiceName = ({ service, ...et }: EventTypeWithService) => ({
  ...et,
  serviceName: service.name,
});

export const getByEventType = async (eventType: string) => {
  const et = await prisma.eventType.findUnique({
    where: { eventType },
    include: withService,
  });
  if (!et) throw new NotFoundError("Event type not found");
  return withServiceName(et);
};

export const getPaginated = async (options: GetPaginatedOptions) => {
  const page = await findPage(options as PageArgs<Prisma.EventTypeWhereInput>, {
    findMany: (q) => prisma.eventType.findMany({ ...q, include: withService }),
    count: (q) => prisma.eventType.count(q),
  });
  return { ...page, data: page.data.map(withServiceName) };
};

/** Those of `eventTypes` that exist and are not retired — subscribable. */
export const findMany = async (eventTypes: string[]) => {
  return await prisma.eventType.findMany({
    where: { eventType: { in: eventTypes }, retiredAt: null },
    select: { eventType: true, readPermission: true },
  });
};

/** Each of `eventTypes`' read permission, retired ones included. */
export const readPermissions = async (
  eventTypes: string[]
): Promise<Map<string, string | null>> => {
  const rows = await prisma.eventType.findMany({
    where: { eventType: { in: [...new Set(eventTypes)] } },
    select: { eventType: true, readPermission: true },
  });
  return new Map(rows.map((r) => [r.eventType, r.readPermission]));
};

/** Each of `eventTypes` that exists, retired or not, with its state. */
export const listStates = (eventTypes: string[]) =>
  prisma.eventType.findMany({
    where: { eventType: { in: eventTypes } },
    select: { eventType: true, retiredAt: true, readPermission: true },
  });

/** Each of `eventTypes` that exists, with the service declaring it. */
export const listOwners = (eventTypes: string[]) =>
  prisma.eventType.findMany({
    where: { eventType: { in: eventTypes } },
    select: { eventType: true, serviceId: true },
  });

// ============================================
// DECLARATIONS
// ============================================

/** The event types with these names, whoever owns them. */
export const listByNames = (names: string[], tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).eventType.findMany({ where: { eventType: { in: names } } });

/** Writes a declared event type, clearing its missing and retired marks. */
export const upsertDeclared = async (
  service: { id: string; slug: string },
  e: {
    eventType: string;
    description?: string | null;
    readPermission?: string;
  },
  tx: Prisma.TransactionClient
) => {
  await tx.eventType.upsert({
    where: { eventType: e.eventType },
    update: {
      description: e.description,
      source: service.slug,
      readPermission: e.readPermission ?? null,
      missingSince: null,
      retiredAt: null,
    },
    create: {
      eventType: e.eventType,
      description: e.description,
      source: service.slug,
      serviceId: service.id,
      readPermission: e.readPermission ?? null,
    },
  });
};

/**
 * Marks missing since `now` the service's event types not among `names` and
 * not already missing or retired; returns how many.
 */
export const markMissing = async (
  serviceId: string,
  names: string[],
  now: Date,
  tx: Prisma.TransactionClient
): Promise<number> =>
  (
    await tx.eventType.updateMany({
      where: {
        serviceId,
        eventType: { notIn: names },
        missingSince: null,
        retiredAt: null,
      },
      data: { missingSince: now },
    })
  ).count;

/** Retires, as of `now`, the event types missing since `cutoff` or before. */
export const retireMissingSince = (
  cutoff: Date,
  now: Date,
  tx: Prisma.TransactionClient
) =>
  tx.eventType.updateManyAndReturn({
    where: { missingSince: { lte: cutoff }, retiredAt: null },
    data: { retiredAt: now },
    select: { eventType: true, serviceId: true, missingSince: true },
  });

/** A service's event types, retired ones included. */
export const listForService = (
  serviceId: string,
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).eventType.findMany({
    where: { serviceId },
    select: {
      eventType: true,
      description: true,
      missingSince: true,
      retiredAt: true,
    },
    orderBy: { eventType: "asc" },
  });
