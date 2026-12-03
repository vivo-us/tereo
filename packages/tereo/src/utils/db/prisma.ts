import { PrismaClient } from "../../../prisma/generated/client/index.js";
import type { Prisma } from "../../../prisma/generated/client/index.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool, type PoolConfig } from "pg";
import env from "../../env.js";

// Columns are `timestamp without time zone` holding UTC, and raw SQL compares
// them with NOW(), which converts in the session's time zone: pinned to UTC
// here, whatever the server's default. The statement timeout bounds every
// query; known-long work raises it with withStatementTimeout.
export const poolConfig: PoolConfig = {
  connectionString: env.DATABASE_URL,
  options: `-c timezone=UTC -c statement_timeout=${env.DB_STATEMENT_TIMEOUT_MS}`,
  max: env.DB_POOL_MAX,
  min: env.DB_POOL_MIN,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: env.DB_POOL_CONNECTION_TIMEOUT_MS,
};

// One pool and one client for every module. Each module's
// `utils/db/prisma.ts` re-exports these.
const pool = new Pool(poolConfig);

// /health's own connection: with every pool slot busy, a probe queued behind
// the requests would report Postgres down while it answers them.
const probePool = new Pool({
  ...poolConfig,
  max: 1,
  min: 0,
  connectionTimeoutMillis: 2000,
});

const adapter = new PrismaPg(pool);
const client = new PrismaClient({ adapter });

const scopedClient = new AsyncLocalStorage<Prisma.TransactionClient>();

/**
 * Runs `fn` with every query made through `prisma` (and so through `db`) on
 * `tx`, a nested `$transaction` included. An update's `If-Match` check reads
 * the resource's representation this way, in the transaction that holds its
 * row lock, rather than waiting on a second pool connection.
 */
export const withDbClient = <T>(
  tx: Prisma.TransactionClient,
  fn: () => Promise<T>
): Promise<T> => scopedClient.run(tx, fn);

/** The transaction `withDbClient` runs the current code on, if any. */
export const scopedTransaction = (): Prisma.TransactionClient | undefined =>
  scopedClient.getStore();

type Hook = () => Promise<void>;
const beforeCommit = new WeakMap<Prisma.TransactionClient, Hook[]>();

/**
 * Runs `hook` on `tx` once its callback has returned, before it commits: what
 * it reads is what the transaction wrote, with nothing committed since. Only
 * for a transaction started with `prisma.$transaction(fn)`; elsewhere it
 * never runs. A hook that throws rolls the transaction back.
 */
export const onBeforeCommit = (tx: Prisma.TransactionClient, hook: Hook) => {
  const hooks = beforeCommit.get(tx);
  if (hooks) hooks.push(hook);
  else beforeCommit.set(tx, [hook]);
};

type AfterCommit = () => void;
const afterCommit = new WeakMap<Prisma.TransactionClient, AfterCommit[]>();

/**
 * Runs `hook` once `tx`'s transaction has committed; never when it rolls
 * back. Same reach as `onBeforeCommit`. The hook runs synchronously right
 * after the commit and must not throw: start async work and handle its
 * errors there.
 */
export const onAfterCommit = (
  tx: Prisma.TransactionClient,
  hook: AfterCommit
) => {
  const hooks = afterCommit.get(tx);
  if (hooks) hooks.push(hook);
  else afterCommit.set(tx, [hook]);
};

type Transaction = (arg: unknown, options?: unknown) => Promise<unknown>;

// Installed on the client itself, over the `$transaction` it was built with,
// so a spy or wrapper put on `prisma.$transaction` wraps this one and calls
// through to it, never back into itself.
const rawTransaction = client.$transaction.bind(client) as Transaction;
const transactionWithHooks: Transaction = async (arg, options) => {
  if (typeof arg !== "function") return rawTransaction(arg, options);
  const fn = arg as (tx: Prisma.TransactionClient) => Promise<unknown>;
  let committed: AfterCommit[] = [];
  const result = await rawTransaction(async (tx: Prisma.TransactionClient) => {
    const result = await fn(tx);
    for (const hook of beforeCommit.get(tx) ?? []) await hook();
    committed = afterCommit.get(tx) ?? [];
    return result;
  }, options);
  for (const hook of committed) hook();
  return result;
};
(client as unknown as { $transaction: Transaction }).$transaction =
  transactionWithHooks;

const prisma: PrismaClient = new Proxy(client, {
  get(target, prop) {
    const tx = scopedClient.getStore();
    if (tx) {
      if (prop === "$transaction") {
        return (arg: unknown) =>
          typeof arg === "function"
            ? (arg as (tx: Prisma.TransactionClient) => unknown)(tx)
            : Promise.all(arg as Promise<unknown>[]);
      }
      if (prop in tx) {
        const value: unknown = Reflect.get(tx, prop);
        return typeof value === "function" ? value.bind(tx) : value;
      }
    }
    const value: unknown = Reflect.get(target, prop);
    return typeof value === "function" ? value.bind(target) : value;
  },
});

// The transaction `withTransaction` opened that the current code runs in.
// Work started inside one and still running after it ends (a timer, a promise
// nobody awaits) inherits this store, so it is marked done rather than
// trusted to be cleared.
type OpenTransaction = { done: boolean };
const openTransaction = new AsyncLocalStorage<OpenTransaction>();

/** True inside a `withTransaction` callback, until its transaction ends. */
export const inTransaction = (): boolean => {
  const open = openTransaction.getStore();
  return open !== undefined && !open.done;
};

/**
 * Runs `fn` in one database transaction: committed when it resolves, rolled
 * back (and its error rethrown) when it throws. Pass `tx` to every `db` call
 * that belongs to it. A transaction never opens inside another: an inner
 * helper takes the caller's `tx` instead. The one exception is a read run on
 * a transaction's client (`withDbClient`, an update's If-Match check), which
 * joins that transaction as Prisma's client does there.
 */
export const withTransaction = async <T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: {
    maxWait?: number;
    timeout?: number;
    isolationLevel?: Prisma.TransactionIsolationLevel;
  }
): Promise<T> => {
  const scoped = scopedTransaction();
  if (scoped) return fn(scoped);
  if (inTransaction()) {
    throw new Error("withTransaction called inside a transaction");
  }
  const open: OpenTransaction = { done: false };
  try {
    return await prisma.$transaction(
      (tx) => openTransaction.run(open, () => fn(tx)),
      options
    );
  } finally {
    open.done = true;
  }
};

export const disconnectDatabase = async (): Promise<void> => {
  await prisma.$disconnect();
  await pool.end();
  await probePool.end();
};

/** Throws unless Postgres answers a query on the probe's own connection. */
export const healthCheck = async (): Promise<void> => {
  await probePool.query("SELECT 1");
};

/**
 * Lets each statement of `tx`'s transaction run up to `timeoutMs`, for work
 * known to wait longer than the default (a lock held by another apply).
 */
export const setStatementTimeout = async (
  tx: Prisma.TransactionClient,
  timeoutMs: number
): Promise<void> => {
  // SET takes no parameters; the value is an integer.
  await tx.$executeRawUnsafe(
    `SET LOCAL statement_timeout = ${Math.trunc(timeoutMs)}`
  );
};

/** Runs `fn` in a transaction whose statements may each take up to `timeoutMs`. */
export const withStatementTimeout = <T>(
  timeoutMs: number,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: { timeout?: number }
): Promise<T> =>
  prisma.$transaction(async (tx) => {
    await setStatementTimeout(tx, timeoutMs);
    return fn(tx);
  }, options);

export type { Prisma };
export { prisma };
