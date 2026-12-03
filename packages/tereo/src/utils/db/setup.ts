import type { Prisma } from "../../../prisma/generated/client/index.js";
import { prisma, withTransaction } from "./prisma.js";

type Tx = Prisma.TransactionClient;

// core.instance (its one row) and core.setup_tokens.

export const isSetupComplete = async (): Promise<boolean> => {
  const instance = await prisma.instance.findUnique({ where: { id: 1 } });
  return instance?.setupCompletedAt != null;
};

/**
 * The instance's row, locked for update: concurrent setups wait here, then
 * see setup done. Null without a row.
 */
export const lockInstance = async (tx: Tx) => {
  const [instance] = await tx.$queryRaw<
    { setup_completed_at: Date | null }[]
  >`SELECT "setup_completed_at" FROM "core"."instance" WHERE "id" = 1 FOR UPDATE`;
  return instance ?? null;
};

export const markSetupComplete = async (userId: string, tx: Tx) => {
  await tx.instance.update({
    where: { id: 1 },
    data: { setupCompletedAt: new Date(), setupCompletedBy: userId },
  });
};

export const findToken = (hash: string, tx?: Tx) =>
  (tx ?? prisma).setupToken.findUnique({ where: { hash } });

export const createToken = async (hash: string, expiresAt: Date) => {
  await prisma.setupToken.create({ data: { hash, expiresAt } });
};

/** Removes the tokens expiring at or before `at`. */
export const removeTokensExpiringBy = async (at: Date) => {
  await prisma.setupToken.deleteMany({ where: { expiresAt: { lte: at } } });
};

/** Removes the tokens expiring at or after `at`. */
export const removeTokensExpiringFrom = async (at: Date) => {
  await prisma.setupToken.deleteMany({ where: { expiresAt: { gte: at } } });
};

/** Leaves `hash` the only token, expiring at `expiresAt`, in one transaction. */
export const replaceTokens = async (hash: string, expiresAt: Date) => {
  await withTransaction(async (tx) => {
    await tx.setupToken.deleteMany({ where: { hash: { not: hash } } });
    await tx.setupToken.upsert({
      where: { hash },
      create: { hash, expiresAt },
      update: { expiresAt },
    });
  });
};

export const removeAllTokens = async (tx: Tx) => {
  await tx.setupToken.deleteMany({});
};
