// @module-tag unit
// @module-tag platform
import { describe, expect, it } from "vitest";
import { EnvSchema } from "../env.js";

const base = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://core:core@localhost:5432/core",
  REDIS_URL: "redis://localhost:6379",
};

const parse = (overrides: Record<string, string>) =>
  EnvSchema.safeParse({ ...base, ...overrides });

describe("EnvSchema", () => {
  it("accepts the defaults", () => {
    expect(parse({}).success).toBe(true);
  });

  it.each([
    ["PORT", "65536"],
    ["JWT_ACCESS_TOKEN_TTL_SECONDS", String(24 * 3600 + 1)],
    ["JWT_REFRESH_TOKEN_TTL_SECONDS", String(366 * 86400)],
    ["USER_SESSION_TTL_SECONDS", String(366 * 86400)],
    ["AUTHORIZATION_CODE_TTL_SECONDS", "601"],
    ["LOGIN_FLOW_TTL_SECONDS", "3601"],
    ["TOTP_VERIFICATION_TTL_SECONDS", "3601"],
    ["TOTP_SETUP_TTL_SECONDS", "3601"],
    ["AUDIT_RETENTION_DAYS", "3651"],
    ["OUTBOX_DEAD_LETTER_RETENTION_DAYS", "3651"],
    ["WEBHOOK_STALE_DELIVERY_SECONDS", "86401"],
    ["DB_POOL_MAX", "1001"],
    ["DB_POOL_CONNECTION_TIMEOUT_MS", "600001"],
    ["ORGANIZATION_INVITE_TTL_SECONDS", String(30 * 86400 + 1)],
  ])("rejects %s above its maximum (%s)", (name, value) => {
    expect(parse({ [name]: value }).success).toBe(false);
  });

  it.each([
    "PORT",
    "JWT_ACCESS_TOKEN_TTL_SECONDS",
    "JWT_REFRESH_TOKEN_TTL_SECONDS",
    "USER_SESSION_TTL_SECONDS",
    "AUTHORIZATION_CODE_TTL_SECONDS",
    "LOGIN_FLOW_TTL_SECONDS",
    "TOTP_VERIFICATION_TTL_SECONDS",
    "TOTP_SETUP_TTL_SECONDS",
    "PROFILE_PHOTO_MAX_SIZE_MB",
    "FILE_SERVICE_MAX_UPLOAD_SIZE_MB",
    "OUTBOX_DEAD_LETTER_RETENTION_DAYS",
    "DB_POOL_MAX",
    "ORGANIZATION_INVITE_TTL_SECONDS",
  ])("rejects %s of 0, negative or fractional", (name) => {
    for (const value of ["0", "-1"]) {
      expect(parse({ [name]: value }).success).toBe(false);
    }
    if (name.endsWith("_MB")) return;
    expect(parse({ [name]: "1.5" }).success).toBe(false);
  });

  it("defaults ORGANIZATION_INVITE_TTL_SECONDS to 7 days and accepts 1 and 30 days", () => {
    const result = parse({});
    expect(result.success && result.data.ORGANIZATION_INVITE_TTL_SECONDS).toBe(
      604800
    );
    for (const value of ["86400", "2592000"]) {
      expect(parse({ ORGANIZATION_INVITE_TTL_SECONDS: value }).success).toBe(
        true
      );
    }
    expect(parse({ ORGANIZATION_INVITE_TTL_SECONDS: "86399" }).success).toBe(
      false
    );
  });

  it("rejects a SETUP_TOKEN shorter than 24 characters", () => {
    expect(parse({ SETUP_TOKEN: "x".repeat(23) }).success).toBe(false);
    expect(parse({ SETUP_TOKEN: "x".repeat(24) }).success).toBe(true);
  });

  it("rejects a DB_POOL_MIN above DB_POOL_MAX", () => {
    expect(parse({ DB_POOL_MAX: "10", DB_POOL_MIN: "11" }).success).toBe(false);
  });

  it("accepts values at the limits", () => {
    expect(
      parse({
        PORT: "65535",
        JWT_ACCESS_TOKEN_TTL_SECONDS: "86400",
        JWT_REFRESH_TOKEN_TTL_SECONDS: String(365 * 86400),
        USER_SESSION_TTL_SECONDS: String(365 * 86400),
        AUTHORIZATION_CODE_TTL_SECONDS: "600",
        LOGIN_FLOW_TTL_SECONDS: "3600",
        DB_POOL_MAX: "1000",
        DB_POOL_MIN: "1000",
      }).success
    ).toBe(true);
  });

  describe("rate limits", () => {
    const messages = (overrides: Record<string, string>) => {
      const result = parse(overrides);
      return result.success ? [] : result.error.issues.map((i) => i.message);
    };

    it("defaults to 100 / 1000 / 300 / 1000", () => {
      const result = parse({});
      if (!result.success) throw new Error("defaults must parse");
      expect(result.data).toMatchObject({
        RATE_LIMIT_PER_SECOND: 100,
        RATE_LIMIT_INTERNAL_PER_SECOND: 1000,
        RATE_LIMIT_PRE_AUTH_PER_SECOND: 300,
        RATE_LIMIT_PRE_AUTH_INTERNAL_PER_SECOND: 1000,
      });
    });

    it.each([
      "RATE_LIMIT_PER_SECOND",
      "RATE_LIMIT_INTERNAL_PER_SECOND",
      "RATE_LIMIT_PRE_AUTH_PER_SECOND",
      "RATE_LIMIT_PRE_AUTH_INTERNAL_PER_SECOND",
    ])("rejects %s of 0 or 100001", (name) => {
      expect(parse({ [name]: "0" }).success).toBe(false);
      expect(parse({ [name]: "100001" }).success).toBe(false);
    });

    it("rejects a pre-auth limit below the general one, naming both", () => {
      const [message] = messages({
        RATE_LIMIT_PER_SECOND: "100",
        RATE_LIMIT_PRE_AUTH_PER_SECOND: "50",
      });
      expect(message).toContain("RATE_LIMIT_PRE_AUTH_PER_SECOND");
      expect(message).toContain("RATE_LIMIT_PER_SECOND");
    });

    it("rejects a pre-auth internal limit below the internal one, naming both", () => {
      const [message] = messages({
        RATE_LIMIT_INTERNAL_PER_SECOND: "1000",
        RATE_LIMIT_PRE_AUTH_INTERNAL_PER_SECOND: "50",
      });
      expect(message).toContain("RATE_LIMIT_PRE_AUTH_INTERNAL_PER_SECOND");
      expect(message).toContain("RATE_LIMIT_INTERNAL_PER_SECOND");
    });

    it("accepts equal pre-auth and general limits", () => {
      expect(
        parse({
          RATE_LIMIT_PER_SECOND: "300",
          RATE_LIMIT_PRE_AUTH_PER_SECOND: "300",
        }).success
      ).toBe(true);
    });
  });
});
