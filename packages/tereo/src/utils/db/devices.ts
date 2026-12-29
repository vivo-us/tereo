import type { Prisma } from "../../../prisma/generated/client/index.js";
import { findPage, type PageArgs } from "./page.js";
import { NotFoundError } from "../errors.js";
import { prisma } from "./prisma.js";

type Tx = Prisma.TransactionClient;

/** What a device's API shape, its checks and its events read. */
export const deviceInclude = {
  service: {
    select: {
      id: true,
      slug: true,
      name: true,
      isActive: true,
      devicePolicy: true,
    },
  },
  organization: {
    select: {
      id: true,
      name: true,
      slug: true,
      isActive: true,
      archivedAt: true,
    },
  },
  ownerUser: {
    select: { id: true, email: true, name: true, isActive: true },
  },
  enrolledBy: { select: { id: true, email: true, name: true } },
  client: { select: { id: true, clientId: true } },
  user: { select: { id: true, isActive: true } },
} satisfies Prisma.DeviceInclude;

export type DeviceRow = Prisma.DeviceGetPayload<{
  include: typeof deviceInclude;
}>;

export const insert = (data: Prisma.DeviceUncheckedCreateInput, tx: Tx) =>
  tx.device.create({ data, include: deviceInclude });

export const updateById = (
  id: string,
  data: Prisma.DeviceUncheckedUpdateInput,
  tx: Tx
) => tx.device.update({ where: { id }, data, include: deviceInclude });

export const findById = (id: string, tx: Tx = prisma) =>
  tx.device.findUnique({ where: { id }, include: deviceInclude });

export const getById = async (id: string, tx: Tx = prisma) => {
  const device = await findById(id, tx);
  if (!device) throw new NotFoundError("Device not found");
  return device;
};

/** Holds the device's row until the transaction ends. */
export const lockById = async (id: string, tx: Tx): Promise<void> => {
  await tx.$queryRaw`SELECT 1 FROM "auth"."devices" WHERE id = ${id}::uuid FOR UPDATE`;
};

/** The device whose OAuth client row is `clientRowId`. */
export const findByClientRowId = (clientRowId: string, tx: Tx = prisma) =>
  tx.device.findUnique({
    where: { clientId: clientRowId },
    include: deviceInclude,
  });

/** The device whose OAuth `client_id` is `clientId`. */
export const findByOAuthClientId = (clientId: string, tx: Tx = prisma) =>
  tx.device.findFirst({
    where: { client: { clientId } },
    include: deviceInclude,
  });

/** The device holding a registration access token that hashes to `hash`. */
export const findByRegistrationTokenHash = (hash: string, tx: Tx = prisma) =>
  tx.device.findFirst({
    where: {
      OR: [
        { registrationTokenHash: hash },
        { previousTokenHash: hash },
        { supersededTokenHash: hash },
      ],
    },
    include: deviceInclude,
  });

/** A page of devices within `scope`. */
export const listPage = (
  scope: Prisma.DeviceWhereInput,
  args: PageArgs<Prisma.DeviceWhereInput>
) =>
  findPage(args, {
    scope,
    findMany: (q) => prisma.device.findMany({ ...q, include: deviceInclude }),
    count: (q) => prisma.device.count(q),
  });

/** Devices not revoked that the owner holds for the service in the organization. */
export const countLiveForOwner = (
  where: {
    serviceId: string;
    organizationId: string;
    ownerType: "user" | "organization";
    ownerUserId: string | null;
  },
  tx: Tx = prisma
) =>
  tx.device.count({
    where: {
      serviceId: where.serviceId,
      organizationId: where.organizationId,
      ownerType: where.ownerType,
      ownerUserId: where.ownerUserId,
      status: { not: "revoked" },
    },
  });

/**
 * Records a token issue, at most once a minute per device: `last_seen_at`
 * drives idle expiry, which counts in days.
 */
export const touchLastSeen = async (id: string): Promise<void> => {
  const cutoff = new Date(Date.now() - 60_000);
  await prisma.$executeRaw`
    UPDATE "auth"."devices" SET "last_seen_at" = ${new Date()}
    WHERE "id" = ${id}::uuid
      AND ("last_seen_at" IS NULL OR "last_seen_at" < ${cutoff})`;
};

/**
 * Up to `take` active devices of the service unseen since `cutoff` (never
 * seen: enrolled before it), locked and skipped by any other sweep.
 */
export const claimIdle = async (
  serviceId: string,
  cutoff: Date,
  take: number,
  tx: Tx
): Promise<string[]> => {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "auth"."devices"
    WHERE "service_id" = ${serviceId}::uuid
      AND "status" = 'active'
      AND COALESCE("last_seen_at", "created_at") < ${cutoff}
    ORDER BY "id"
    LIMIT ${take}
    FOR UPDATE SKIP LOCKED`;
  return rows.map((r) => r.id);
};

/**
 * The OAuth client row ids of the devices `ownerUserId` owns, in
 * `organizationId` when given: their tokens end with the owner's access.
 */
export const listClientIdsOwnedBy = async (
  ownerUserId: string,
  organizationId: string | null,
  tx: Tx
): Promise<string[]> => {
  const rows = await tx.device.findMany({
    where: {
      ownerUserId,
      ...(organizationId && { organizationId }),
      status: { not: "revoked" },
    },
    select: { clientId: true },
  });
  return rows.map((r) => r.clientId);
};

/** The OAuth client row ids of the service's devices that are not revoked. */
export const listClientIdsOfService = async (
  serviceId: string,
  tx: Tx
): Promise<string[]> => {
  const rows = await tx.device.findMany({
    where: { serviceId, status: { not: "revoked" } },
    select: { clientId: true },
  });
  return rows.map((r) => r.clientId);
};

/** Whether the user is a device's own user. */
export const isDeviceUser = async (userId: string, tx: Tx = prisma) =>
  (await tx.device.count({ where: { userId } })) > 0;

/** The organization a device user belongs to, or null for any other user. */
export const organizationOfDeviceUser = async (
  userId: string,
  tx: Tx = prisma
): Promise<string | null> =>
  (
    await tx.device.findUnique({
      where: { userId },
      select: { organizationId: true },
    })
  )?.organizationId ?? null;

/**
 * Serializes every change that adds a device to an owner's count for a
 * service in an organization (approval, registration, a move), until the
 * transaction ends: two of them cannot each count the slot the other takes.
 */
export const lockOwnerSlot = async (
  slot: {
    serviceId: string;
    organizationId: string;
    ownerUserId: string | null;
  },
  tx: Tx
): Promise<void> => {
  const key = `core:device-owner:${slot.serviceId}:${slot.organizationId}:${slot.ownerUserId ?? "organization"}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
};
