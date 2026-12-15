import { createAccessTokenVerifier } from "../utils/verifyAccessToken.js";
import { beforeEach, describe, expect, it } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";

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
  let published: ReturnType<typeof makeKey>[];
  let fetches: number;
  let down: boolean;

  const fetchStub = (async () => {
    fetches++;
    if (down) throw new Error("connection refused");
    return new Response(JSON.stringify({ keys: published.map((k) => k.jwk) }), {
      status: 200,
    });
  }) as unknown as typeof fetch;

  const verifier = (extra = {}) =>
    createAccessTokenVerifier({
      issuer: ISSUER,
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
    published = [key];
    fetches = 0;
    down = false;
  });

  it("returns the claims, including tereo_device", async () => {
    const result = await verifier()(mint(key, claims()));
    expect(result.tereo_device?.owner).toEqual({ type: "user", id: "u1" });
    expect(result.sub).toBe("dev-1");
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
    published = [key, rotated];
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
