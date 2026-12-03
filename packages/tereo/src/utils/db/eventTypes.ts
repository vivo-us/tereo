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
