// @module-tag int
// @module-tag platform
// @module-tag redis-outage
import { startRedisProxy, withinMs } from "../support/redisOutage.js";
import { describe, expect, it } from "vitest";
import { randomUUID } from "crypto";
import env from "../../env.js";
import {
  broadcastBucketInvalidate,
  closeCacheBroadcast,
  startCacheSubscriber,
} from "../../utils/cacheBroadcast.js";
import {
  acquireLock,
  blockingConnection,
  closeRedisClient,
  closeRedisConnection,
  getRedisClient,
  initializeRedis,
  redisCommand,
  redisKey,
  releaseLock,
} from "../../utils/redis.js";

describe("closeRedisConnection", () => {
  it("does not wait for Redis to come back", async () => {
    const proxy = await startRedisProxy();

    await closeRedisConnection();
    try {
      await initializeRedis({ ...env, REDIS_URL: proxy.url });
      await startCacheSubscriber();
      await broadcastBucketInvalidate("redis-shutdown-test");
      const client = getRedisClient();

      proxy.cut();
      while (client.status === "ready") {
        await new Promise((r) => setTimeout(r, 10));
      }

      // Commands still waiting for Redis when shutdown begins: QUIT queues
      // behind them.
      void client.get("redis-shutdown-test").catch(() => undefined);
      void broadcastBucketInvalidate("redis-shutdown-test");

      await withinMs(closeCacheBroadcast(), 3_000, "closeCacheBroadcast");
      await withinMs(closeRedisConnection(), 3_000, "closeRedisConnection");

      const attempts = proxy.state.attempts;
      await new Promise((r) => setTimeout(r, 1_500));
      expect(proxy.state.attempts).toBe(attempts);
    } finally {
      await withinMs(closeRedisConnection(), 3_000, "cleanup").catch(
        () => undefined
      );
      await proxy.close();
      await initializeRedis(env);
    }
  }, 15_000);
});

describe("commands for a request during a Redis outage", () => {
  const unavailable = { statusCode: 503, code: "temporarily_unavailable" };

  it("fail at once instead of waiting for Redis to come back", async () => {
    const proxy = await startRedisProxy();

    await closeRedisConnection();
    try {
      await initializeRedis({ ...env, REDIS_URL: proxy.url });
      const token = await acquireLock("redis-outage-held");
      const client = getRedisClient();

      proxy.cut();
      while (client.status === "ready") {
        await new Promise((r) => setTimeout(r, 10));
      }

      await expect(
        withinMs(acquireLock("redis-outage-test"), 1_000, "acquireLock")
      ).rejects.toMatchObject(unavailable);
      await expect(
        withinMs(
          redisCommand((redis) => redis.get("redis-outage-test")),
          1_000,
          "redisCommand"
        )
      ).rejects.toMatchObject(unavailable);
      // The lock is left to its TTL: failing here would discard the work
      // done under it.
      expect(
        await withinMs(
          releaseLock("redis-outage-held", token as string),
          1_000,
          "releaseLock"
        )
      ).toBe(false);
    } finally {
      await withinMs(closeRedisConnection(), 3_000, "cleanup").catch(
        () => undefined
      );
      await proxy.close();
      await initializeRedis(env);
    }
  }, 15_000);

  it("time out on a connection that stopped answering", async () => {
    const proxy = await startRedisProxy();

    await closeRedisConnection();
    try {
      await initializeRedis({ ...env, REDIS_URL: proxy.url });
      proxy.stall();

      const started = Date.now();
      await expect(
        withinMs(
          redisCommand((redis) => redis.get("redis-stalled-test")),
          env.REDIS_COMMAND_TIMEOUT_MS + 1_000,
          "redisCommand"
        )
      ).rejects.toMatchObject(unavailable);
      expect(Date.now() - started).toBeGreaterThanOrEqual(
        env.REDIS_COMMAND_TIMEOUT_MS - 50
      );
      // Not only requests: any command on the shared client gives up.
      await expect(
        withinMs(
          getRedisClient().get("redis-stalled-test"),
          env.REDIS_COMMAND_TIMEOUT_MS + 1_000,
          "get"
        )
      ).rejects.toThrow("Command timed out");
    } finally {
      await withinMs(closeRedisConnection(), 3_000, "cleanup").catch(
        () => undefined
      );
      await proxy.close();
      await initializeRedis(env);
    }
  }, 15_000);
});

describe("blocking connections", () => {
  it("have no command timeout, so a blocking read waits past it", async () => {
    const connection = blockingConnection();
    try {
      expect(connection.options.commandTimeout).toBeUndefined();
      const waitSeconds = env.REDIS_COMMAND_TIMEOUT_MS / 1000 + 1;
      await expect(
        connection.bzpopmin(
          redisKey("blocking-test", randomUUID()),
          waitSeconds
        )
      ).resolves.toBeNull();
    } finally {
      await closeRedisClient(connection);
    }
  }, 15_000);

  it("are the only copies of the shared client without one", () => {
    expect(getRedisClient().options.commandTimeout).toBe(
      env.REDIS_COMMAND_TIMEOUT_MS
    );
  });
});
