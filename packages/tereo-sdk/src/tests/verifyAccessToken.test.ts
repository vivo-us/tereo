import { beforeEach, describe, expect, it } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  AccessTokenError,
  createAccessTokenVerifier,
} from "../utils/verifyAccessToken.js";

const ISSUER = "https://core.test";
const b64 = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

function makeKey(kid: string) {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  return {
    kid,
    privateKey,
    jwk: { ...publicKey.export({ format: "jwk" }), kid },
  };
}

function mint(
  key: ReturnType<typeof makeKey>,
  claims: Record<string, unknown>,
  header: Record<string, unknown> = {}
) {
  const input = `${b64({ alg: "RS256", typ: "at+jwt", kid: key.kid, ...header })}.${b64(claims)}`;
  return `${input}.${sign("sha256", Buffer.from(input), key.privateKey).toString("base64url")}`;
}

describe("createAccessTokenVerifier", () => {
  let clock: number;
  let key: ReturnType<typeof makeKey>;
  let keys: ReturnType<typeof makeKey>[];
  let published: Record<string, unknown>[] | undefined;
  let fetches: number;
  let urls: string[];
  let down: boolean;
  let jwksDelay: Promise<void> | undefined;

  const fetchStub = (async (url: string) => {
    urls.push(url);
    const discovery =
      url === `${ISSUER}/.well-known/oauth-authorization-server`;
    if (!discovery) fetches++;
    if (down) throw new Error("connection refused");
    if (discovery) {
      return Response.json({
        issuer: ISSUER,
        jwks_uri: `${ISSUER}/keys/jwks.json`,
      });
    }
    await jwksDelay;
    return Response.json({
      keys: published ?? keys.map((k) => k.jwk),
    });
  }) as unknown as typeof fetch;

  const verifier = (extra = {}) =>
    createAccessTokenVerifier({
      issuer: ISSUER,
      audience: "svc",
      fetch: fetchStub,
      now: () => clock,
      ...extra,
    });
  const claims = (extra: Record<string, unknown> = {}) => ({
    iss: ISSUER,
    sub: "dev-1",
    aud: ["svc"],
    exp: Math.floor(clock / 1000) + 300,
    tereo_device: {
      id: "d1",
      service: "svc",
      owner: { type: "user", id: "u1" },
    },
    ...extra,
  });

  beforeEach(() => {
    clock = Date.now();
    key = makeKey("k1");
    keys = [key];
    published = undefined;
    fetches = 0;
    urls = [];
    down = false;
    jwksDelay = undefined;
  });

  it("returns the claims, including tereo_device, with the JWKS from discovery", async () => {
    const result = await verifier()(mint(key, claims()));
    expect(result.tereo_device?.owner).toEqual({ type: "user", id: "u1" });
    expect(result.sub).toBe("dev-1");
    expect(urls).toEqual([
      `${ISSUER}/.well-known/oauth-authorization-server`,
      `${ISSUER}/keys/jwks.json`,
    ]);
  });

  it("needs an audience", () => {
    expect(() =>
      createAccessTokenVerifier({ issuer: ISSUER, audience: [] })
    ).toThrow(TypeError);
  });

  it("accepts a token without tereo_device and refuses a malformed one", async () => {
    const v = verifier();
    const { tereo_device: _omitted, ...plain } = claims();
    expect((await v(mint(key, plain))).tereo_device).toBeUndefined();
    for (const tereo_device of [
      "d1",
      { id: "d1", service: "svc" },
      { id: "d1", service: "svc", owner: { type: "robot", id: "u1" } },
      { id: 7, service: "svc", owner: { type: "user", id: "u1" } },
    ]) {
      await expect(
        v(mint(key, claims({ tereo_device })))
      ).rejects.toMatchObject({ reason: "invalid_claims" });
    }
  });

  it("refuses a token without a kid", async () => {
    await expect(
      verifier()(mint(key, claims(), { kid: undefined }))
    ).rejects.toMatchObject({ reason: "malformed" });
  });

  it("refuses a kid whose key is published for another algorithm", async () => {
    published = [{ ...key.jwk, alg: "PS256" }];
    const error = await verifier()(mint(key, claims())).catch((e) => e);
    expect(error).toBeInstanceOf(AccessTokenError);
    expect(error.reason).toBe("unknown_key");
  });

  it("skips an unusable key and keeps the others", async () => {
    published = [{ kty: "RSA", kid: "broken", n: "!!", e: "AQAB" }, key.jwk];
    await expect(verifier()(mint(key, claims()))).resolves.toBeDefined();
  });

  it("drops a key core stopped publishing once the cache refreshes", async () => {
    const v = verifier({ jwksTtlSeconds: 60 });
    await v(mint(key, claims()));
    const next = makeKey("k2");
    keys = [next];
    clock += 61_000;
    await expect(v(mint(key, claims()))).rejects.toMatchObject({
      reason: "unknown_key",
    });
    await expect(v(mint(next, claims()))).resolves.toBeDefined();
    expect(fetches).toBe(2);
  });

  it("fetches once for a burst of tokens with unknown kids", async () => {
    const v = verifier();
    await v(mint(key, claims()));
    clock += 31_000;
    let release!: () => void;
    jwksDelay = new Promise((resolve) => (release = resolve));
    const unknown = [makeKey("x1"), makeKey("x2")];
    const strangers = Array.from({ length: 20 }, (_, i) =>
      v(mint(unknown[i % 2], claims()))
    );
    release();
    const results = await Promise.allSettled(strangers);
    expect(results.every((r) => r.status === "rejected")).toBe(true);
    expect(fetches).toBe(2);
  });

  it("refuses a wrong signature, issuer, audience, expiry, alg and typ", async () => {
    const other = makeKey("k1");
    const v = verifier({ audience: "svc" });
    await expect(v(mint(other, claims()))).rejects.toMatchObject({
      reason: "bad_signature",
    });
    await expect(
      v(mint(key, claims({ iss: "https://evil" })))
    ).rejects.toMatchObject({
      reason: "bad_issuer",
    });
    await expect(v(mint(key, claims({ aud: "other" })))).rejects.toMatchObject({
      reason: "bad_audience",
    });
    await expect(
      v(mint(key, claims({ exp: Math.floor(clock / 1000) - 120 })))
    ).rejects.toMatchObject({ reason: "expired" });
    await expect(
      v(mint(key, claims({ nbf: Math.floor(clock / 1000) + 120 })))
    ).rejects.toMatchObject({ reason: "not_yet_valid" });
    await expect(v(mint(key, claims(), { alg: "none" }))).rejects.toMatchObject(
      {
        reason: "unsupported",
      }
    );
    await expect(v(mint(key, claims(), { typ: "JWT" }))).rejects.toMatchObject({
      reason: "unsupported",
    });
    await expect(v("not-a-jwt")).rejects.toMatchObject({ reason: "malformed" });
  });

  it("allows a little leeway on exp", async () => {
    const token = mint(key, claims({ exp: Math.floor(clock / 1000) - 10 }));
    await expect(verifier()(token)).resolves.toBeDefined();
  });

  it("caches keys, and refetches an unknown kid at a limited rate", async () => {
    const v = verifier();
    await v(mint(key, claims()));
    await v(mint(key, claims()));
    expect(fetches).toBe(1);

    clock += 31_000;
    const rotated = makeKey("k2");
    keys = [key, rotated];
    await expect(v(mint(rotated, claims()))).resolves.toBeDefined();
    expect(fetches).toBe(2);

    const stranger = makeKey("k3");
    await expect(v(mint(stranger, claims()))).rejects.toMatchObject({
      reason: "unknown_key",
    });
    expect(fetches).toBe(2);
    clock += 31_000;
    await expect(
      v(mint(stranger, claims({ exp: Math.floor(clock / 1000) + 60 })))
    ).rejects.toMatchObject({
      reason: "unknown_key",
    });
    expect(fetches).toBe(3);
  });

  it("keeps verifying from cached keys while core is down", async () => {
    const v = verifier({ jwksTtlSeconds: 10, minRefetchSeconds: 1 });
    await v(mint(key, claims()));
    down = true;
    clock += 60_000;
    const token = mint(key, claims());
    await expect(v(token)).resolves.toBeDefined();
    expect(fetches).toBe(2);
  });

  it("reports jwks_unavailable when nothing was ever cached", async () => {
    down = true;
    await expect(verifier()(mint(key, claims()))).rejects.toMatchObject({
      reason: "jwks_unavailable",
    });
  });
});
