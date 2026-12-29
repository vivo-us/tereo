import type { Prisma } from "../../../prisma/generated/client/index.js";
import { prisma } from "./prisma.js";

type Tx = Prisma.TransactionClient;

const include = {
  service: {
    select: {
      id: true,
      slug: true,
      name: true,
      isActive: true,
      devicePolicy: true,
      deviceClientId: true,
    },
  },
} satisfies Prisma.DeviceAuthorizationInclude;

export type DeviceAuthorizationRow = Prisma.DeviceAuthorizationGetPayload<{
  include: typeof include;
}>;

export const insert = (
  data: Prisma.DeviceAuthorizationUncheckedCreateInput,
  tx: Tx = prisma
) => tx.deviceAuthorization.create({ data, include });

export const updateById = (
  id: string,
  data: Prisma.DeviceAuthorizationUncheckedUpdateInput,
  tx: Tx = prisma
) => tx.deviceAuthorization.update({ where: { id }, data, include });

export const findByDeviceCodeHash = (hash: string, tx: Tx = prisma) =>
  tx.deviceAuthorization.findUnique({
    where: { deviceCodeHash: hash },
    include,
  });

export const findByUserCodeHash = (hash: string, tx: Tx = prisma) =>
  tx.deviceAuthorization.findUnique({ where: { userCodeHash: hash }, include });

export const findByInitialTokenHash = (hash: string, tx: Tx = prisma) =>
  tx.deviceAuthorization.findUnique({
    where: { initialTokenHash: hash },
    include,
  });

/** Holds the request's row until the transaction ends. */
export const lockById = async (id: string, tx: Tx): Promise<void> => {
  await tx.$queryRaw`SELECT 1 FROM "auth"."device_authorizations" WHERE id = ${id}::uuid FOR UPDATE`;
};

/**
 * Spends the initial access token: true for the one call that marks it
 * used, false for a second or a late one.
 */
export const spendInitialToken = async (
  id: string,
  now: Date,
  tx: Tx
): Promise<boolean> => {
  const result = await tx.deviceAuthorization.updateMany({
    where: {
      id,
      initialTokenUsedAt: null,
      initialTokenExpiresAt: { gt: now },
    },
    data: { initialTokenUsedAt: now },
  });
  return result.count === 1;
};

/** Deletes up to `take` requests that expired before `cutoff`. */
export const deleteExpiredBefore = async (
  cutoff: Date,
  take: number
): Promise<number> => {
  const result = await prisma.$executeRaw`
    DELETE FROM "auth"."device_authorizations"
    WHERE "id" IN (
      SELECT "id" FROM "auth"."device_authorizations"
      WHERE "expires_at" < ${cutoff}
      ORDER BY "id"
      LIMIT ${take}
    )`;
  return result;
};

export interface OwnerSlot {
  serviceId: string;
  organizationId: string;
  ownerType: "user" | "organization";
  ownerUserId: string | null;
}

/**
 * Approved requests for a new device of `slot` that may still register: an
 * approval not yet collected before its code expires, or an initial access
 * token not yet spent before it expires. `exceptId` leaves one out.
 */
export const countUnregisteredForOwner = (
  slot: OwnerSlot,
  now: Date,
  exceptId: string | null,
  tx: Tx
) =>
  tx.deviceAuthorization.count({
    where: {
      ...slot,
      deviceId: null,
      ...(exceptId && { id: { not: exceptId } }),
      OR: [
        { status: "approved", expiresAt: { gt: now } },
        {
          status: "issued",
          initialTokenUsedAt: null,
          initialTokenExpiresAt: { gt: now },
        },
      ],
    },
  });

/**
 * Denies the device's other re-enrolment requests that are pending or
 * approved, and ends any initial access token they were issued but have not
 * spent: one re-enrolment wins. Returns how many it ended.
 */
export const endOtherReenrolments = async (
  deviceId: string,
  exceptId: string,
  decidedBy: string,
  now: Date,
  tx: Tx
): Promise<number> => {
  const denied = await tx.deviceAuthorization.updateMany({
    where: {
      deviceId,
      id: { not: exceptId },
      status: { in: ["pending", "approved"] },
    },
    data: { status: "denied", decidedBy, decidedAt: now },
  });
  const spent = await tx.deviceAuthorization.updateMany({
    where: {
      deviceId,
      id: { not: exceptId },
      status: "issued",
      initialTokenUsedAt: null,
      initialTokenExpiresAt: { gt: now },
    },
    data: { initialTokenExpiresAt: now },
  });
  return denied.count + spent.count;
};

/** The device's other re-enrolment requests still awaiting a decision. */
export const countOtherPendingForDevice = (
  deviceId: string,
  exceptId: string,
  now: Date,
  tx: Tx = prisma
) =>
  tx.deviceAuthorization.count({
    where: {
      deviceId,
      id: { not: exceptId },
      status: "pending",
      expiresAt: { gt: now },
    },
  });
