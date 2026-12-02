import { buildRedisConnection, type RedisEnv } from "./redisEnv.js";
import { ServiceUnavailableError } from "./errors.js";
import { redisRetryStrategy } from "./redisRetry.js";
import { Redis, type RedisOptions } from "ioredis";
import { logger } from "./logger.js";
import env from "../env.js";

const LOCK_TTL = 30; // seconds
let LOCK_PREFIX: string | null = null;
let redisClient: Redis | null = null;

/** A service's env, narrowed to what Redis init needs: connection, key prefix and SERVICE_NAME. */
export type RedisInitEnv = RedisEnv & {
  SERVICE_NAME: string;
  REDIS_KEY_PREFIX: string;
};

/**
 * Every key and channel core uses goes through here, so `REDIS_KEY_PREFIX`
 * lets several deployments share one Redis database.
 */
export const redisKey = (...parts: string[]): string =>
  `${env.REDIS_KEY_PREFIX}${parts.join(":")}`;

/**
 * A Redis client whose every command fails with "Command timed out" after
 * `REDIS_COMMAND_TIMEOUT_MS`, whether sent or still queued while Redis is
 * unreachable. `noCommandTimeout` is only for a client that blocks by design
 * (a subscriber); BullMQ's connections come from `blockingConnection()`.
 */
export const createRedis = (
  {
    noCommandTimeout,
    ...options
  }: RedisOptions & { noCommandTimeout?: true } = {},
  redisEnv: RedisEnv = env
): Redis => {
  const { url, options: connection } = buildRedisConnection(redisEnv);
  const merged: RedisOptions = {
    ...connection,
    commandTimeout: noCommandTimeout ? undefined : env.REDIS_COMMAND_TIMEOUT_MS,
    ...options,
  };
  return url ? new Redis(url, merged) : new Redis(merged);
};

/**
 * A copy of the shared client without a command timeout, for connections
 * whose commands block by design: a BullMQ worker waits in BZPOPMIN / XREAD
 * for its next job, and a subscriber's SUBSCRIBE is not retried if it times
 * out. Every other client keeps the timeout.
 */
export const blockingConnection = (): Redis =>
  getRedisClient().duplicate({ commandTimeout: undefined });

/** A connection of its own, with the shared client's options and timeout. */
export const separateConnection = (): Redis => getRedisClient().duplicate();

/**
 * The distributed-lock prefix defaults to `<REDIS_KEY_PREFIX><SERVICE_NAME>:lock:`,
 * both from `initEnv`, the env the connection comes from.
 */
export const initializeRedis = async (
  initEnv: RedisInitEnv,
  lockPrefix?: string
): Promise<void> => {
  if (redisClient) {
    logger.warn("Redis client already initialized");
    return;
  }
  LOCK_PREFIX =
    lockPrefix ?? `${initEnv.REDIS_KEY_PREFIX}${initEnv.SERVICE_NAME}:lock:`;

  redisClient = createRedis(
    {
      maxRetriesPerRequest: null,
      retryStrategy: (times: number) => redisRetryStrategy(times),
    },
    initEnv
  );

  redisClient.on("error", (err) => {
    logger.error({ err }, "Redis client error");
  });

  redisClient.on("connect", () => {
    logger.info("Redis client connected");
  });

  await redisClient.ping();
  logger.info("Redis client initialized and verified");
};

export const getRedisClient = (): Redis => {
  if (!redisClient) {
    throw new Error(
      "Redis client not initialized. Call initializeRedis() first."
    );
  }
  return redisClient;
};

const QUIT_TIMEOUT_MS = 2_000;

/**
 * Every client here retries forever, so while Redis is unreachable QUIT waits
 * in the offline queue behind any command already there and never returns.
 * Dropping the connection instead also ends the reconnect loop. A QUIT that
 * outlasts the timeout (Redis lost after it was sent) is dropped the same way.
 */
export const closeRedisClient = async (client: Redis): Promise<void> => {
  if (client.status !== "ready") {
    client.disconnect();
    return;
  }
  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), QUIT_TIMEOUT_MS);
  });
  const quit = client.quit().then(
    () => true,
    () => false
  );
  try {
    if (!(await Promise.race([quit, timedOut]))) client.disconnect();
  } finally {
    clearTimeout(timer);
  }
};

export const closeRedisConnection = async (): Promise<void> => {
  if (!redisClient) return;
  await closeRedisClient(redisClient);
  redisClient = null;
  LOCK_PREFIX = null;
};

const UNAVAILABLE_RETRY_AFTER_SECONDS = 5;

const redisUnavailable = (reason: string): ServiceUnavailableError => {
  const err = new ServiceUnavailableError(
    "The service is temporarily unavailable. Please try again later.",
    UNAVAILABLE_RETRY_AFTER_SECONDS
  );
  err.cause = new Error(reason);
  return err;
};

/**
 * Runs a command on the shared client on behalf of a request, answering
 * `503 temporarily_unavailable` when Redis can't: at once while the client is
 * not ready, and when a command times out (`REDIS_COMMAND_TIMEOUT_MS`). A
 * command that timed out may still have run.
 */
export const redisCommand = async <T>(
  run: (redis: Redis) => Promise<T>
): Promise<T> => {
  const redis = getRedisClient();
  if (redis.status !== "ready") {
    throw redisUnavailable("Redis connection is not ready");
  }
  try {
    return await run(redis);
  } catch (err) {
    if (isCommandTimeout(err)) {
      throw redisUnavailable("Redis did not answer in time");
    }
    throw err;
  }
};

/** ioredis's rejection for a command past its `commandTimeout`. */
export const isCommandTimeout = (err: unknown): boolean =>
  err instanceof Error && err.message === "Command timed out";

export const acquireLock = async (key: string): Promise<string | null> => {
  const lockKey = `${LOCK_PREFIX || ""}${key}`;
  const lockToken = crypto.randomUUID();
  const result = await redisCommand((redis) =>
    redis.set(lockKey, lockToken, "EX", LOCK_TTL, "NX")
  );
  return result === "OK" ? lockToken : null;
};

/**
 * False when the lock was no longer this holder's, and when Redis could not
 * be reached: the lock then lapses with its TTL, and the work done under it
 * is not failed for it.
 */
export const releaseLock = async (key: string, token: string) => {
  const lockKey = `${LOCK_PREFIX || ""}${key}`;

  const script = `
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    else
      return 0
    end
  `;

  try {
    const result = await redisCommand((redis) =>
      redis.eval(script, 1, lockKey, token)
    );
    return result === 1;
  } catch (err) {
    logger.warn({ key, err }, "Lock not released; left to expire");
    return false;
  }
};
