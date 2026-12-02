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
