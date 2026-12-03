import type { Prisma } from "../../../prisma/generated/client/index.js";
import { prisma } from "./prisma.js";

type Tx = Prisma.TransactionClient;

/** Every stored key, or those whose name starts with `prefix`. */
export const list = (prefix?: string, tx?: Tx) =>
  (tx ?? prisma).secret.findMany(
    prefix === undefined
      ? undefined
      : { where: { name: { startsWith: prefix } } }
  );

/** The names of the stored keys starting with `prefix`. */
export const listNames = (prefix: string, tx?: Tx) =>
  (tx ?? prisma).secret.findMany({
    where: { name: { startsWith: prefix } },
    select: { name: true },
  });

/** The stored keys with these names. */
export const listByNames = (names: string[], tx?: Tx) =>
  (tx ?? prisma).secret.findMany({ where: { name: { in: names } } });

/**
 * Inserts the keys, skipping any name already stored; returns how many it
 * inserted.
 */
export const insertIfAbsent = async (
  data: { name: string; value: string; createdAt?: Date }[],
  tx?: Tx
): Promise<number> =>
  (await (tx ?? prisma).secret.createMany({ data, skipDuplicates: true }))
    .count;

/**
 * Replaces a key's value while it still holds `stored`; returns whether it
 * did.
 */
export const replaceValue = async (
  name: string,
  stored: string,
  value: string,
  tx?: Tx
): Promise<boolean> =>
  (
    await (tx ?? prisma).secret.updateMany({
      where: { name, value: stored },
      data: { value },
    })
  ).count > 0;

export const removeByNames = async (names: string[], tx?: Tx) => {
  await (tx ?? prisma).secret.deleteMany({ where: { name: { in: names } } });
};
