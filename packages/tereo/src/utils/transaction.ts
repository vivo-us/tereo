import { prisma, scopedTransaction, type Prisma } from "./db/prisma.js";
import { AsyncLocalStorage } from "node:async_hooks";

export {
  onAfterCommit,
  onBeforeCommit,
  setStatementTimeout,
  withDbClient,
} from "./db/prisma.js";

type Tx = Prisma.TransactionClient;

const current = new AsyncLocalStorage<Tx>();

/** True inside a `withTransaction` callback. */
export const inTransaction = (): boolean => current.getStore() !== undefined;

/**
 * Runs `fn` in one database transaction: committed when it resolves, rolled
 * back (and its error rethrown) when it throws. Pass `tx` to every `db` call
 * that belongs to it. A transaction never opens inside another: an inner
 * helper takes the caller's `tx` instead. The one exception is a read run on
 * a transaction's client (`withDbClient`, an update's If-Match check), which
 * joins that transaction as Prisma's client does there.
 */
export const withTransaction = <T>(
  fn: (tx: Tx) => Promise<T>,
  options?: {
    maxWait?: number;
    timeout?: number;
    isolationLevel?: Prisma.TransactionIsolationLevel;
  }
): Promise<T> => {
  const scoped = scopedTransaction();
  if (scoped) return fn(scoped);
  if (inTransaction()) {
    return Promise.reject(
      new Error("withTransaction called inside a transaction")
    );
  }
  return prisma.$transaction((tx) => current.run(tx, () => fn(tx)), options);
};
