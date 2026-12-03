import type { Prisma } from "../../../prisma/generated/client/index.js";

/**
 * Locks the rows of `table` (schema-qualified, quoted: `"files"."buckets"`)
 * whose `column` is `value` against other writers, for the rest of `tx`.
 * `NO KEY UPDATE`, the lock an `UPDATE` of non-key columns takes: a plain
 * `FOR UPDATE` would also block inserts whose foreign key references the row
 * (a refresh token of an organization being deactivated), which deadlocks
 * when the update then waits on a lock that insert's transaction holds.
 */
export const lockRow = (
  tx: Prisma.TransactionClient,
  table: `"${string}"."${string}"`,
  value: string,
  column = "id"
): Promise<unknown> =>
  tx.$queryRawUnsafe(
    `SELECT 1 FROM ${table} WHERE "${column}" = $1 FOR NO KEY UPDATE`,
    value
  );
