import type { Prisma } from "../../../prisma/generated/client/index.js";
import { prisma } from "./prisma.js";

/** Deletes up to `limit` expired idempotency records and returns the count. */
export const sweepExpired = async (limit: number): Promise<number> => {
  const deleted = await prisma.$executeRaw`
    DELETE FROM "core"."idempotency_records"
    WHERE "id" IN (
      SELECT "id"
      FROM "core"."idempotency_records"
      WHERE "expires_at" < NOW()
      ORDER BY "id" ASC
      LIMIT ${limit}
    )
    -- A DELETE that waited on a row lock re-checks only its own WHERE, not the
    -- subquery's: without this, a record refreshed by a request meanwhile
    -- would be deleted.
    AND "expires_at" < NOW()
  `;
  return Number(deleted);
};

/** The unexpired record under (scope, key), or null. */
export const findLive = (scope: string, key: string) =>
  prisma.idempotencyRecord.findFirst({
    where: { scope, key, expiresAt: { gt: new Date() } },
  });

/** The oldest unexpired record under any of `scopes` with this request hash. */
export const findLiveByRequestHash = (scopes: string[], requestHash: string) =>
  prisma.idempotencyRecord.findFirst({
    where: {
      scope: { in: scopes },
      requestHash,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "asc" },
  });

/**
 * Stores the response under (scope, key): an upsert, so a not-yet-swept
 * expired row with the same (scope, key) is refreshed rather than colliding
 * on the unique index.
 */
export const store = async (
  record: {
    scope: string;
    key: string;
    requestHash: string;
    responseStatus: number;
    responseBody: Prisma.InputJsonValue | typeof Prisma.DbNull;
    createdBy: string;
    expiresAt: Date;
  },
  tx?: Prisma.TransactionClient
) => {
  const { scope, key, ...rest } = record;
  await (tx ?? prisma).idempotencyRecord.upsert({
    where: { scope_key: { scope, key } },
    create: { scope, key, ...rest },
    update: { ...rest, createdAt: new Date() },
  });
};
