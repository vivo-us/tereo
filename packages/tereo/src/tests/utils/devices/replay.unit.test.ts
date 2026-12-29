// @module-tag unit
// @module-tag auth
import { ServiceUnavailableError } from "../../../utils/errors.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { spendJti } from "../../../utils/devices/replay.js";

// Stubbed by path, never imported: a unit file stays off Redis.
const { redisCommand } = vi.hoisted(() => ({
  redisCommand: vi.fn<(run: (redis: unknown) => unknown) => Promise<unknown>>(),
}));
vi.mock("../../../utils/redis.js", () => ({
  redisCommand,
  redisKey: (...parts: string[]) => `test:${parts.join(":")}`,
}));

const redis = { set: vi.fn() };

beforeEach(() => {
  redis.set.mockReset();
  redisCommand.mockReset().mockImplementation(async (run) => run(redis));
});

describe("spendJti", () => {
  it("is true the first time a jti is seen and sets it with NX and a TTL", async () => {
    redis.set.mockResolvedValue("OK");
    await expect(spendJti("dpop", "jkt", "jti-1", 120)).resolves.toBe(true);
    expect(redis.set).toHaveBeenCalledWith(
      expect.stringMatching(/^test:device-jti:dpop:/),
      "1",
      "EX",
      120,
      "NX"
    );
  });

  it("is false when the jti is already there", async () => {
    redis.set.mockResolvedValue(null);
    await expect(spendJti("assertion", "client", "jti-1", 120)).resolves.toBe(
      false
    );
  });

  it("rounds the TTL up and keeps it at least one second", async () => {
    redis.set.mockResolvedValue("OK");
    await spendJti("dpop", "jkt", "a", 1.2);
    await spendJti("dpop", "jkt", "b", -5);
    expect(redis.set.mock.calls.map((call) => call[3])).toEqual([2, 1]);
  });

  it("keys by kind, issuer and jti, never the raw values", async () => {
    redis.set.mockResolvedValue("OK");
    await spendJti("dpop", "jkt", "jti-1", 60);
    await spendJti("assertion", "jkt", "jti-1", 60);
    await spendJti("dpop", "other", "jti-1", 60);
    await spendJti("dpop", "jkt", "jti-2", 60);
    const keys = redis.set.mock.calls.map((call) => call[0] as string);
    expect(new Set(keys).size).toBe(4);
    for (const key of keys) {
      expect(key).not.toContain("jti-1");
      expect(key).not.toContain("jkt");
    }
  });

  it("fails closed with 503 temporarily_unavailable when Redis is unavailable", async () => {
    vi.mocked(redisCommand).mockRejectedValue(
      new ServiceUnavailableError("The service is temporarily unavailable.", 5)
    );
    const error = await spendJti("dpop", "jkt", "jti-1", 120).catch(
      (err: unknown) => err
    );
    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect(error).toMatchObject({
      statusCode: 503,
      code: "temporarily_unavailable",
      headers: { "Retry-After": 5 },
    });
  });
});
