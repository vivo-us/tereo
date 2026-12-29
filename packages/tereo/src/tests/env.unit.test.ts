// @module-tag unit
// @module-tag platform
// @module-tag notifications
import { afterEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "crypto";
import { fileURLToPath } from "url";
import { readFileSync } from "fs";
import {
  resolveCookieSecure,
  checkOidcAllowPrivateIssuers,
  EnvSchema,
  EnvShape,
  checkPublicUrl,
  checkTrustProxy,
} from "../env.js";

const production = {
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://core:core@db:5432/core",
  REDIS_URL: "redis://redis:6379",
  PUBLIC_URL: "https://core.example.com",
  CORS_ALLOWED_ORIGINS: "https://core.example.com",
  TRUST_PROXY: "1",
  CORE_KEK: Buffer.alloc(32, 1).toString("base64"),
};

const issuesFor = (overrides: Record<string, string>) => {
  const result = EnvSchema.safeParse({ ...production, ...overrides });
  return result.success
    ? []
    : result.error.issues.map((issue) => issue.path.join("."));
};

const base = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://core:core@localhost:5432/core",
  REDIS_URL: "redis://localhost:6379",
};

const parse = (overrides: Record<string, string>) =>
  EnvSchema.parse({ ...base, ...overrides });

const key = () => randomBytes(32).toString("base64");

describe("resolveCookieSecure", () => {
  it("defaults to true in production", () => {
    expect(resolveCookieSecure(undefined, "production")).toBe(true);
    expect(resolveCookieSecure("", "production")).toBe(true);
  });

  it("defaults to false outside production", () => {
    expect(resolveCookieSecure(undefined, "development")).toBe(false);
    expect(resolveCookieSecure(undefined, "test")).toBe(false);
    expect(resolveCookieSecure(undefined, undefined)).toBe(false);
  });

  it("lets an explicit value win", () => {
    expect(resolveCookieSecure("false", "production")).toBe(false);
    expect(resolveCookieSecure("true", "development")).toBe(true);
  });
});

describe("boolean variables", () => {
  it.each(["1", "yes", "TRUE", "0"])(
    "refuses OIDC_ALLOW_PRIVATE_ISSUERS=%j, naming the variable",
    (value) => {
      expect(issuesFor({ OIDC_ALLOW_PRIVATE_ISSUERS: value })).toContain(
        "OIDC_ALLOW_PRIVATE_ISSUERS"
      );
    }
  );

  it.each([
    "FILE_SERVICE_EMIT_SHARE_ACCESS_EVENTS",
    "NOTIFICATIONS_ALLOW_PRIVATE_HOSTS",
    "ALLOW_PLAINTEXT_SMTP",
  ])("refuses %s=1", (name) => {
    expect(issuesFor({ [name]: "1" })).toContain(name);
  });

  it("reads true and false", () => {
    expect(parse({ OIDC_ALLOW_PRIVATE_ISSUERS: "true" })).toMatchObject({
      OIDC_ALLOW_PRIVATE_ISSUERS: true,
    });
    expect(parse({ OIDC_ALLOW_PRIVATE_ISSUERS: "false" })).toMatchObject({
      OIDC_ALLOW_PRIVATE_ISSUERS: false,
    });
  });

  it("refuses COOKIE_SECURE=1 and reads true and false", () => {
    expect(issuesFor({ COOKIE_SECURE: "1" })).toContain("COOKIE_SECURE");
    expect(issuesFor({ COOKIE_SECURE: "yes" })).toContain("COOKIE_SECURE");
    expect(parse({ COOKIE_SECURE: "false" }).COOKIE_SECURE).toBe(false);
    expect(parse({ COOKIE_SECURE: "true" }).COOKIE_SECURE).toBe(true);
    expect(parse({ COOKIE_SECURE: "" }).COOKIE_SECURE).toBe(false);
  });
});

describe("checkOidcAllowPrivateIssuers", () => {
  it("refuses it in production", () => {
    expect(checkOidcAllowPrivateIssuers(true, "production")).toBe(
      "OIDC_ALLOW_PRIVATE_ISSUERS cannot be set in production"
    );
  });

  it("allows it outside production", () => {
    expect(checkOidcAllowPrivateIssuers(true, "development")).toBeUndefined();
    expect(checkOidcAllowPrivateIssuers(true, "test")).toBeUndefined();
  });

  it("allows it off in production", () => {
    expect(checkOidcAllowPrivateIssuers(false, "production")).toBeUndefined();
  });
});

describe("EnvSchema", () => {
  it("accepts a safe production configuration", () => {
    expect(issuesFor({})).toEqual([]);
    expect(
      issuesFor({
        COOKIE_SECURE: "true",
        UI_BASE_URL: "https://admin.example.com",
        TRUST_PROXY: "10.0.0.0/8,192.168.0.0/16",
      })
    ).toEqual([]);
  });

  it.each(["true", "TRUE"])("refuses TRUST_PROXY=%s", (value) => {
    expect(issuesFor({ TRUST_PROXY: value })).toContain("TRUST_PROXY");
  });

  it.each(["1", "loopback", "false", "10.0.0.0/8"])(
    "accepts TRUST_PROXY=%s",
    (value) => {
      expect(issuesFor({ TRUST_PROXY: value })).toEqual([]);
    }
  );

  it.each(["false", "0"])("refuses COOKIE_SECURE=%s", (value) => {
    expect(issuesFor({ COOKIE_SECURE: value })).toContain("COOKIE_SECURE");
  });

  it("refuses an http PUBLIC_URL", () => {
    expect(
      issuesFor({
        PUBLIC_URL: "http://core.example.com",
        CORS_ALLOWED_ORIGINS: "http://core.example.com",
      })
    ).toContain("PUBLIC_URL");
  });

  it("refuses an http UI_BASE_URL", () => {
    expect(issuesFor({ UI_BASE_URL: "http://admin.example.com" })).toContain(
      "UI_BASE_URL"
    );
  });

  it.each([
    ["not a url", "ISSUER must be a URL"],
    ["http://core.example.com", "https:// URL in production"],
    ["https://core.example.com?x=1", "query or fragment"],
    ["https://core.example.com#x", "query or fragment"],
  ])("refuses ISSUER=%s", (value, message) => {
    const result = EnvSchema.safeParse({ ...production, ISSUER: value });
    expect(result.success).toBe(false);
    expect(
      result.error?.issues.find((i) => i.path.join(".") === "ISSUER")?.message
    ).toContain(message);
  });

  it("drops a trailing slash from ISSUER", () => {
    const parsed = EnvSchema.parse({
      ...production,
      ISSUER: "https://id.example.com/",
    });
    expect(parsed.ISSUER).toBe("https://id.example.com");
    expect(
      EnvSchema.parse({
        ...production,
        PUBLIC_URL: "https://core.example.com/",
      }).ISSUER
    ).toBe("https://core.example.com");
  });

  it.each([
    ["*", "CORS_ALLOWED_ORIGINS"],
    [
      "https://app.example.com,http://admin.example.com",
      "CORS_ALLOWED_ORIGINS",
    ],
  ])("refuses CORS_ALLOWED_ORIGINS=%s", (value, path) => {
    expect(issuesFor({ CORS_ALLOWED_ORIGINS: value })).toContain(path);
  });

  it("requires CORS_ALLOWED_ORIGINS", () => {
    const { CORS_ALLOWED_ORIGINS: _unset, ...rest } = production;
    const result = EnvSchema.safeParse(rest);
    expect(result.error?.issues.map((i) => i.path.join("."))).toContain(
      "CORS_ALLOWED_ORIGINS"
    );
  });

  it("accepts https and loopback CORS origins", () => {
    expect(
      issuesFor({
        CORS_ALLOWED_ORIGINS:
          "https://app.example.com, http://localhost:3000,http://127.0.0.1:5173",
      })
    ).toEqual([]);
  });

  it.each(["development", "test"])(
    "leaves all three alone in %s",
    (nodeEnv) => {
      expect(
        issuesFor({
          NODE_ENV: nodeEnv,
          TRUST_PROXY: "true",
          COOKIE_SECURE: "false",
          PUBLIC_URL: "http://localhost:4001",
          UI_BASE_URL: "http://localhost:4000",
          ISSUER: "http://localhost:4001",
          CORS_ALLOWED_ORIGINS: "*",
        })
      ).toEqual([]);
    }
  );

  describe("origin patterns", () => {
    it("accepts one-label patterns in CORS_ALLOWED_ORIGINS", () => {
      expect(
        issuesFor({
          CORS_ALLOWED_ORIGINS:
            "https://core.example.com,https://*.preview.example.com",
        })
      ).toEqual([]);
      expect(
        parse({ CORS_ALLOWED_ORIGINS: "http://*.localhost:5173" })
          .CORS_ALLOWED_ORIGINS
      ).toEqual(["http://*.localhost:5173"]);
    });

    it.each([
      "https://*.com",
      "https://*.co.uk",
      "http://*.example.com",
      "https://a.*.example.com",
      "https://*.example.com/path",
      "https://*.com.",
      "https://*.co.uk.",
      "https://*.github.io.",
    ])("refuses the CORS pattern %s", (pattern) => {
      expect([
        ...new Set(issuesFor({ CORS_ALLOWED_ORIGINS: pattern })),
      ]).toEqual(["CORS_ALLOWED_ORIGINS"]);
    });

    it("reads ALTERNATE_PUBLIC_ORIGINS as exact origins and patterns", () => {
      expect(parse({}).ALTERNATE_PUBLIC_ORIGINS).toEqual([]);
      expect(
        parse({
          ALTERNATE_PUBLIC_ORIGINS:
            "https://*.preview.example.com, http://127.0.0.1:4012",
        }).ALTERNATE_PUBLIC_ORIGINS
      ).toEqual(["https://*.preview.example.com", "http://127.0.0.1:4012"]);
    });

    it.each([
      "https://core.example.com/",
      "https://*.com",
      "not a url",
      "https://*.example.com/x",
      "https://*.com.",
    ])("refuses the alternate origin %s", (value) => {
      expect(() => parse({ ALTERNATE_PUBLIC_ORIGINS: value })).toThrow(
        /ALTERNATE_PUBLIC_ORIGINS/
      );
    });

    it("refuses ALTERNATE_PUBLIC_ORIGINS in production", () => {
      expect(
        issuesFor({ ALTERNATE_PUBLIC_ORIGINS: "https://*.preview.example.com" })
      ).toEqual(["ALTERNATE_PUBLIC_ORIGINS"]);
      expect(
        issuesFor({ ALTERNATE_PUBLIC_ORIGINS: "https://core-2.example.com" })
      ).toEqual(["ALTERNATE_PUBLIC_ORIGINS"]);
      expect(issuesFor({ ALTERNATE_PUBLIC_ORIGINS: "" })).toEqual([]);
    });
  });

  describe("INTERNAL_NETWORK_CIDRS", () => {
    it("is unset by default and parses a list", () => {
      expect(parse({}).INTERNAL_NETWORK_CIDRS).toBeUndefined();
      expect(
        parse({ INTERNAL_NETWORK_CIDRS: "10.0.0.0/8, fc00::/7" })
          .INTERNAL_NETWORK_CIDRS
      ).toEqual([
        ["10.0.0.0", 8, "ipv4"],
        ["fc00::", 7, "ipv6"],
      ]);
    });

    it.each(["10.0.0.0", "10.0.0.0/33", "nope/8", "10.0.0.0/8/1", "::1/129"])(
      "refuses %s",
      (value) => {
        expect(issuesFor({ INTERNAL_NETWORK_CIDRS: value })).toEqual([
          "INTERNAL_NETWORK_CIDRS",
        ]);
      }
    );
  });

  describe("retention periods", () => {
    it("default to 90 days of webhook deliveries and 30 of notifications", () => {
      expect(parse({}).WEBHOOK_DELIVERY_RETENTION_DAYS).toBe(90);
      expect(parse({}).NOTIFICATION_RETENTION_DAYS).toBe(30);
    });
  });

  describe("env values set to an empty string", () => {
    it.each([
      "REGISTRY_RETIREMENT_GRACE_HOURS",
      "SERVICE_SECRET_OVERLAP_HOURS",
      "WEBHOOK_SECRET_OVERLAP_HOURS",
      "FILE_SERVICE_ORPHAN_BLOB_GRACE_SECONDS",
      "FILE_SERVICE_SHARE_RETENTION_DAYS",
      "WORKER_HEALTH_PORT",
      "FILE_SERVICE_ACTIVE_SIGNING_KEY_VERSION",
    ] as const)("leave %s at its default", (name) => {
      expect(parse({ [name]: "" })[name]).toBe(parse({})[name]);
    });

    it("leave ISSUER at PUBLIC_URL", () => {
      expect(
        parse({ ISSUER: "", PUBLIC_URL: "http://localhost:4001" }).ISSUER
      ).toBe("http://localhost:4001");
    });
  });

  describe("signing keys in env", () => {
    it("keeps every version, not only the first two", () => {
      const cursor = key();
      const files = key();
      const env = parse({
        CURSOR_SIGNING_KEY_V3: cursor,
        FILE_SERVICE_SIGNING_KEY_V12: files,
      });
      expect(env.CURSOR_SIGNING_KEY_V3).toBe(cursor);
      expect(env.FILE_SERVICE_SIGNING_KEY_V12).toBe(files);
    });

    it("refuses a key of any version that is not 32 bytes of base64", () => {
      const result = EnvSchema.safeParse({
        ...base,
        FILE_SERVICE_SIGNING_KEY_V3: "short",
      });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0].path).toEqual([
        "FILE_SERVICE_SIGNING_KEY_V3",
      ]);
    });

    it("treats an empty key as unset", () => {
      expect(parse({ CURSOR_SIGNING_KEY_V3: "" }).CURSOR_SIGNING_KEY_V3).toBe(
        undefined
      );
    });
  });
});

describe("checkPublicUrl", () => {
  it("requires PUBLIC_URL in production", () => {
    expect(checkPublicUrl(undefined, "production")).toMatch(/required/);
  });

  it.each([
    "http://localhost:4001",
    "http://127.0.0.1:4001",
    "http://[::1]:4001",
  ])("refuses %s in production", (url) => {
    expect(checkPublicUrl(url, "production")).toMatch(/not localhost/);
  });

  it("refuses plain http in production", () => {
    expect(checkPublicUrl("http://core.example.com", "production")).toMatch(
      /https/
    );
  });

  it("accepts a public URL in production", () => {
    expect(
      checkPublicUrl("https://core.example.com", "production")
    ).toBeUndefined();
  });

  it("allows it unset or local outside production", () => {
    expect(checkPublicUrl(undefined, "development")).toBeUndefined();
    expect(checkPublicUrl("http://localhost:4001", "test")).toBeUndefined();
  });
});

describe("checkTrustProxy", () => {
  it.each([undefined, ""])("refuses %j in production", (value) => {
    expect(checkTrustProxy(value, "production")).toMatch(/must be set/);
  });

  it.each(["1", "10.0.0.0/8", "loopback", "false"])(
    "accepts an explicit %s in production",
    (value) => {
      expect(checkTrustProxy(value, "production")).toBeUndefined();
    }
  );

  it("refuses true in production", () => {
    expect(checkTrustProxy("true", "production")).toMatch(/cannot be 'true'/);
  });

  it("allows it unset or true outside production", () => {
    expect(checkTrustProxy("true", "development")).toBeUndefined();
    expect(checkTrustProxy(undefined, "development")).toBeUndefined();
    expect(checkTrustProxy(undefined, "test")).toBeUndefined();
  });
});

describe("env", () => {
  describe("NOTIFICATIONS_ALLOW_PRIVATE_HOSTS", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.resetModules();
    });

    const load = async () => {
      vi.resetModules();
      return (await import("../env.js")).default;
    };

    it("defaults to false and parses true outside production", async () => {
      expect((await load()).NOTIFICATIONS_ALLOW_PRIVATE_HOSTS).toBe(false);
      vi.stubEnv("NOTIFICATIONS_ALLOW_PRIVATE_HOSTS", "true");
      expect((await load()).NOTIFICATIONS_ALLOW_PRIVATE_HOSTS).toBe(true);
    });

    it("is refused in production", async () => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("NOTIFICATIONS_ALLOW_PRIVATE_HOSTS", "true");
      await expect(load()).rejects.toThrow(/NOTIFICATIONS_ALLOW_PRIVATE_HOSTS/);
    });
  });

  describe("ALLOW_PLAINTEXT_SMTP", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.resetModules();
    });

    const load = async () => {
      vi.resetModules();
      return (await import("../env.js")).default;
    };

    it("defaults to false and parses true", async () => {
      vi.stubEnv("ALLOW_PLAINTEXT_SMTP", undefined);
      expect((await load()).ALLOW_PLAINTEXT_SMTP).toBe(false);
      vi.stubEnv("ALLOW_PLAINTEXT_SMTP", "true");
      expect((await load()).ALLOW_PLAINTEXT_SMTP).toBe(true);
    });
  });
});

const EXAMPLE = fileURLToPath(new URL("../../.env.example", import.meta.url));

// `CURSOR_SIGNING_KEY_V1` stands for every `CURSOR_SIGNING_KEY_V{n}`.
const SIGNING_KEY = /^(CURSOR|FILE_SERVICE)_SIGNING_KEY_V[1-9][0-9]*$/;

// Read outside the schema; each is documented in docs/configuration.md.
const OUTSIDE_SCHEMA = new Set([
  "FILE_SERVICE_MASTER_KEY_V1",
  "DEPLOY_ENV",
  "OTEL_SERVICE_NAME",
  "OTEL_EXPORTER_OTLP_ENDPOINT",
  "OTEL_SDK_DISABLED",
]);

// Not variables: `SIGNING_KEYS` gathers the `*_SIGNING_KEY_V{n}` keys by name.
const NOT_VARIABLES = new Set(["SIGNING_KEYS"]);

const listed = (): Set<string> => {
  const names = new Set<string>();
  for (const line of readFileSync(EXAMPLE, "utf8").split("\n")) {
    const match = line.match(/^#?\s*([A-Z][A-Z0-9_]*)=/);
    if (match) names.add(match[1]);
  }
  return names;
};

describe(".env.example", () => {
  it("lists every env variable", () => {
    const names = listed();
    const missing = Object.keys(EnvShape.shape).filter(
      (name) => !NOT_VARIABLES.has(name) && !names.has(name)
    );
    expect(missing).toEqual([]);
    expect(names.has("CURSOR_SIGNING_KEY_V1")).toBe(true);
    expect(names.has("FILE_SERVICE_SIGNING_KEY_V1")).toBe(true);
  });

  it("lists nothing core doesn't read", () => {
    const schema = new Set(Object.keys(EnvShape.shape));
    const unknown = [...listed()].filter(
      (name) =>
        !schema.has(name) &&
        !SIGNING_KEY.test(name) &&
        !OUTSIDE_SCHEMA.has(name)
    );
    expect(unknown).toEqual([]);
  });
});

describe("duration variables name their unit", () => {
  const renamed = {
    JWT_ACCESS_TOKEN_TTL_SECONDS: 111,
    JWT_REFRESH_TOKEN_TTL_SECONDS: 222,
    USER_SESSION_TTL_SECONDS: 5000,
    USER_SESSION_IDLE_TTL_SECONDS: 333,
    AUTHORIZATION_CODE_TTL_SECONDS: 44,
    LOGIN_FLOW_TTL_SECONDS: 55,
    TOTP_VERIFICATION_TTL_SECONDS: 66,
    TOTP_SETUP_TTL_SECONDS: 77,
    FILE_SERVICE_ACCESS_LOG_RETENTION_DAYS: 12,
  } as const;

  it("reads each duration under its unit-suffixed name", () => {
    const env = parse(
      Object.fromEntries(
        Object.entries(renamed).map(([name, value]) => [name, String(value)])
      )
    ) as Record<string, unknown>;
    for (const [name, value] of Object.entries(renamed)) {
      expect(env[name], name).toBe(value);
    }
  });

  it.each([
    ["JWT_ACCESS_TOKEN_TTL", "JWT_ACCESS_TOKEN_TTL_SECONDS"],
    ["JWT_REFRESH_TOKEN_TTL", "JWT_REFRESH_TOKEN_TTL_SECONDS"],
    ["USER_SESSION_TTL", "USER_SESSION_TTL_SECONDS"],
    ["USER_SESSION_IDLE_TTL", "USER_SESSION_IDLE_TTL_SECONDS"],
    ["AUTHORIZATION_CODE_TTL", "AUTHORIZATION_CODE_TTL_SECONDS"],
    ["LOGIN_FLOW_TTL", "LOGIN_FLOW_TTL_SECONDS"],
    ["TOTP_VERIFICATION_TTL", "TOTP_VERIFICATION_TTL_SECONDS"],
    ["TOTP_SETUP_TTL", "TOTP_SETUP_TTL_SECONDS"],
    ["ACCESS_LOG_RETENTION_DAYS", "FILE_SERVICE_ACCESS_LOG_RETENTION_DAYS"],
    ["PROVISIONING_FILE", "PROVISIONING_PATH"],
  ])("refuses to start with the old name %s, naming %s", (oldName, newName) => {
    const res = EnvSchema.safeParse({
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://core:core@localhost:5432/core",
      REDIS_URL: "redis://localhost:6379",
      [oldName]: "5",
    });
    expect(res.success).toBe(false);
    const message = res.error?.issues.map((i) => i.message).join("\n");
    expect(message).toContain(oldName);
    expect(message).toContain(newName);
  });

  it("treats an empty old name as unset, as the rest of env does", () => {
    const res = EnvSchema.safeParse({
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://core:core@localhost:5432/core",
      REDIS_URL: "redis://localhost:6379",
      USER_SESSION_TTL: "",
      PROVISIONING_FILE: "",
    });
    expect(res.error?.issues ?? []).toEqual([]);
  });
});
