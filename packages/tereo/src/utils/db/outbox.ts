import { Prisma } from "../../../prisma/generated/client/index.js";
import type { OutboxRow } from "../outbox.js";
import { prisma } from "./prisma.js";

/**
 * `core.outbox`: rows written in a change's transaction, claimed and written
 * by the reaper (`createOutboxReaper` in `utils/outbox.ts`), and dead letters.
 */

/** Writes a row in the caller's transaction. */
export const insert = async (
  data: Prisma.OutboxUncheckedCreateInput,
  tx: Prisma.TransactionClient
): Promise<{ id: string }> => tx.outbox.create({ data, select: { id: true } });

/** Replaces the payload of a row written in the caller's transaction. */
export const setPayload = async (
  id: string,
  payload: Prisma.InputJsonValue,
  tx: Prisma.TransactionClient
): Promise<void> => {
  await tx.outbox.update({
    where: { id },
    data: { payload },
    select: { id: true },
  });
};

/** Deletes `id` unless a reaper has claimed it. */
export const deleteUnclaimed = async (id: string): Promise<void> => {
  await prisma.outbox.deleteMany({ where: { id, claimedAt: null } });
};

// ============================================
// REAPER
// ============================================

/**
 * Claims up to `batchSize` due rows for `workerId`, in `only` (null: every
 * destination) and not in `except`. Staleness is judged by the database's
 * clock, which wrote `claimed_at`.
 */
export const claimBatch = async ({
  workerId,
  claimTtlMs,
  only,
  except,
  batchSize,
}: {
  workerId: string;
  claimTtlMs: number;
  only: string[] | null;
  except: string[];
  batchSize: number;
}): Promise<OutboxRow[]> => {
  return prisma.$queryRaw<OutboxRow[]>`
      UPDATE "core"."outbox" o
      SET claimed_at = NOW(), claimed_by = ${workerId}
      WHERE o.id IN (
        SELECT id FROM "core"."outbox"
        WHERE next_attempt_at <= NOW()
          AND dead_lettered_at IS NULL
          AND (
            claimed_at IS NULL
            OR claimed_at < NOW() - ${claimTtlMs}::int * INTERVAL '1 millisecond'
          )
          AND (${only}::text[] IS NULL OR destination = ANY(${only}::text[]))
          AND NOT (destination = ANY(${except}::text[]))
        ORDER BY next_attempt_at ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING o.*;
    `;
};

// The writes below touch the row only while `workerId` still holds its
// claim: a dispatch that outlived the claim TTL leaves the row to whichever
// worker re-claimed it. Each returns whether it wrote.
export const deleteRow = async (
  id: string,
  workerId: string
): Promise<boolean> =>
  (await prisma.$executeRaw`
      DELETE FROM "core"."outbox"
      WHERE id = ${id}::uuid AND claimed_by = ${workerId};
    `) > 0;

export const markDeadLettered = async (
  id: string,
  workerId: string,
  attempts: number,
  error: string
): Promise<boolean> =>
  (await prisma.$executeRaw`
      UPDATE "core"."outbox"
      SET attempts = ${attempts},
          last_error = ${error.slice(0, 1000)},
          dead_lettered_at = NOW(),
          claimed_at = NULL
      WHERE id = ${id}::uuid AND claimed_by = ${workerId};
    `) > 0;

export const markFailed = async (
  id: string,
  workerId: string,
  attempts: number,
  error: string,
  nextAttemptAt: Date
): Promise<boolean> =>
  (await prisma.$executeRaw`
      UPDATE "core"."outbox"
      SET attempts = ${attempts},
          last_error = ${error.slice(0, 1000)},
          next_attempt_at = ${nextAttemptAt},
          claimed_at = NULL
      WHERE id = ${id}::uuid AND claimed_by = ${workerId};
    `) > 0;

/**
 * Renews the claim on `id` just before it is dispatched. The batch is
 * claimed at once but dispatched a few rows at a time, so a row near the
 * end of a slow batch could outlive the claim TTL and be claimed (and
 * dispatched) by another worker as well; false when that already happened.
 */
export const renewClaim = async (
  id: string,
  workerId: string
): Promise<boolean> =>
  (await prisma.$executeRaw`
      UPDATE "core"."outbox"
      SET claimed_at = NOW()
      WHERE id = ${id}::uuid AND claimed_by = ${workerId};
    `) > 0;

// ============================================
// DEAD LETTERS
// ============================================

/**
 * Re-queues `destination`'s rows dead-lettered in the last hour because the
 * worker that claimed them had no dispatcher for it. Returns their ids.
 */
export const redriveUndispatched = async (
  destination: string
): Promise<string[]> => {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    UPDATE "core"."outbox"
    SET dead_lettered_at = NULL, last_error = NULL, attempts = 0,
        next_attempt_at = NOW(), claimed_at = NULL, claimed_by = NULL
    WHERE destination = ${destination}
      AND dead_lettered_at >= NOW() - INTERVAL '1 hour'
      AND last_error LIKE 'No dispatcher registered%'
    RETURNING id::text;
  `;
  return rows.map((r) => r.id);
};

/** Narrows which dead letters a replay touches. Empty matches every one. */
export interface DeadLetterFilter {
  ids?: string[];
  destination?: string;
  /** Dead-lettered at or after this. */
  since?: Date;
}

const deadLetterWhere = (filter: DeadLetterFilter): Prisma.Sql => {
  const conditions = [Prisma.sql`dead_lettered_at IS NOT NULL`];
  if (filter.ids && filter.ids.length > 0) {
    conditions.push(Prisma.sql`id = ANY(${filter.ids}::uuid[])`);
  }
  if (filter.destination !== undefined) {
    conditions.push(Prisma.sql`destination = ${filter.destination}`);
  }
  if (filter.since !== undefined) {
    conditions.push(Prisma.sql`dead_lettered_at >= ${filter.since}`);
  }
  return Prisma.join(conditions, " AND ");
};

export const countDeadLetters = async (
  filter: DeadLetterFilter
): Promise<number> => {
  const [row] = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*) AS count FROM "core"."outbox"
    WHERE ${deadLetterWhere(filter)}
  `;
  return Number(row.count);
};

/**
 * Returns matching dead letters to the reaper: due now by the database's
 * clock, which the reaper's claim compares against, with a fresh attempt
 * budget. `last_error` stays until the next attempt replaces it.
 */
export const replayDeadLetters = async (
  filter: DeadLetterFilter
): Promise<number> =>
  prisma.$executeRaw`
    UPDATE "core"."outbox"
    SET dead_lettered_at = NULL,
        attempts = 0,
        next_attempt_at = NOW(),
        claimed_at = NULL,
        claimed_by = NULL
    WHERE ${deadLetterWhere(filter)}
  `;

/** Deletes up to `limit` rows dead-lettered before `cutoff`. */
export const deleteDeadLettersBefore = async (
  cutoff: Date,
  limit: number
): Promise<number> =>
  prisma.$executeRaw`
    DELETE FROM "core"."outbox"
    WHERE id IN (
      SELECT id FROM "core"."outbox"
      WHERE dead_lettered_at < ${cutoff}
      LIMIT ${limit}
    )
    -- Re-checked after a row lock wait, unlike the subquery: a row replayed
    -- meanwhile is no longer a dead letter and must survive.
    AND dead_lettered_at < ${cutoff}
  `;
