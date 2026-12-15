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
