import { generateDeviceKey, registrationJwk } from "../utils/device/jwk.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHash, createPublicKey, verify } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import type { DeviceState, KeyStore } from "../device.js";
import type { JsonWebKey } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  FileKeyStore,
  createClientAssertion,
  createDeviceClient,
  createDpopProof,
  jwkThumbprint,
} from "../device.js";

const decodePart = (part: string) =>
  JSON.parse(Buffer.from(part, "base64url").toString()) as Record<
    string,
    unknown
  >;

const HASHES = { ES256: "sha256", ES384: "sha384", ES512: "sha512" } as const;

function checkJwt(jwt: string, jwk: JsonWebKey) {
  const [h, c, s] = jwt.split(".");
  const header = decodePart(h);
  const ok = verify(
    HASHES[header.alg as keyof typeof HASHES],
    Buffer.from(`${h}.${c}`),
    {
      key: createPublicKey({ key: jwk, format: "jwk" }),
      dsaEncoding: "ieee-p1363",
    },
    Buffer.from(s, "base64url")
  );
  return { ok, header, claims: decodePart(c) };
}

describe("jwkThumbprint", () => {
  it("is the SHA-256 of the required members in order (RFC 7638)", () => {
    const key = generateDeviceKey("ES256");
    const { crv, kty, x, y } = key.privateJwk;
    const expected = createHash("sha256")
      .update(JSON.stringify({ crv, kty, x, y }))
      .digest("base64url");
    expect(jwkThumbprint(key.privateJwk)).toBe(expected);
    expect(key.kid).toBe(expected);
  });
});

describe("createDpopProof", () => {
  it("carries typ, the public jwk, htm, htu without the query, iat, jti and ath", () => {
    const key = generateDeviceKey("ES384");
    const proof = createDpopProof({
      key,
      method: "post",
      url: "https://core.test/oauth/register?x=1#f",
      accessToken: "tok",
      nonce: "n",
      now: 1000,
    });
    const { ok, header, claims } = checkJwt(proof, key.privateJwk);
    expect(ok).toBe(true);
    expect(header.typ).toBe("dpop+jwt");
    expect(header.alg).toBe("ES384");
    expect(header.jwk).not.toHaveProperty("d");
    expect(claims).toMatchObject({
      htm: "POST",
      htu: "https://core.test/oauth/register",
      iat: 1000,
      nonce: "n",
      ath: createHash("sha256").update("tok").digest("base64url"),
    });
    expect(typeof claims.jti).toBe("string");
  });

  it("leaves ath out without a token and uses a fresh jti each time", () => {
    const key = generateDeviceKey("ES256");
    const a = createDpopProof({ key, method: "GET", url: "https://c/x" });
    const b = createDpopProof({ key, method: "GET", url: "https://c/x" });
    expect(checkJwt(a, key.privateJwk).claims).not.toHaveProperty("ath");
    expect(checkJwt(a, key.privateJwk).claims.jti).not.toBe(
      checkJwt(b, key.privateJwk).claims.jti
    );
  });

  it("signs ES512 with a signature core can verify", () => {
    const key = generateDeviceKey("ES512");
    const proof = createDpopProof({ key, method: "GET", url: "https://c/x" });
    expect(checkJwt(proof, key.privateJwk).ok).toBe(true);
  });
});

describe("createClientAssertion", () => {
  it("sets iss, sub, aud, a short exp, jti and the thumbprint kid", () => {
    const key = generateDeviceKey("ES256");
    const jwt = createClientAssertion({
      key,
      clientId: "dev-1",
      audience: "https://core.test/oauth/token",
      now: 5000,
      ttlSeconds: 9999,
    });
    const { ok, header, claims } = checkJwt(jwt, key.privateJwk);
    expect(ok).toBe(true);
    expect(header.kid).toBe(key.kid);
    expect(claims).toMatchObject({
      iss: "dev-1",
      sub: "dev-1",
      aud: "https://core.test/oauth/token",
      iat: 5000,
      exp: 5300,
    });
    expect(typeof claims.jti).toBe("string");
  });
});

describe("FileKeyStore", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "device-store-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("round-trips state in a file only its owner can read", async () => {
    const store = new FileKeyStore(path.join(dir, "nested", "device.json"));
    expect(await store.load()).toBeNull();
    const state: DeviceState = {
      clientId: "c",
      deviceId: "d",
      registrationAccessToken: "rat",
      registrationClientUri: "https://core.test/oauth/register/c",
      keys: [generateDeviceKey("ES256")],
    };
    await store.save(state);
    expect(await store.load()).toEqual(state);
    const file = path.join(dir, "nested", "device.json");
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    await store.save({ ...state, registrationAccessToken: "rat2" });
    expect((await store.load())?.registrationAccessToken).toBe("rat2");
    expect(JSON.parse(await readFile(file, "utf8")).deviceId).toBe("d");
    await store.clear();
    expect(await store.load()).toBeNull();
  });
});

interface Registered {
  clientId: string;
  jwks: (JsonWebKey & { kid?: string })[];
  tokens: string[];
}

// A stand-in for core's device endpoints that checks every proof and assertion
// with node:crypto, the way core does.
function startFakeCore() {
  const NONCE = "nonce-1";
  const seenJti = new Set<string>();
  const log: string[] = [];
  const bound = new Map<string, { thumb: string; polls: number }>();
  const initialTokens = new Map<string, string>();
  let registered: Registered | undefined;
  let ratCounter = 0;
  let tokenCounter = 0;
  let fail503 = 0;
  let server: Server;
  let base = "";
  const mark = { slowDownSent: false };
  const lastDevice: { deviceId?: string; reenrol?: boolean } = {};

  const checkProof = (
    req: {
      headers: Record<string, string | string[] | undefined>;
      method?: string;
      url?: string;
    },
    token: string | undefined,
    allowed: (JsonWebKey & { kid?: string })[] | undefined
  ): { jwk?: JsonWebKey; error?: string } => {
    const proof = req.headers.dpop as string | undefined;
    if (!proof) return { error: "invalid_dpop_proof" };
    const header = decodePart(proof.split(".")[0]);
    const jwk = header.jwk as JsonWebKey;
    const { ok, claims } = checkJwt(proof, jwk);
    if (!ok || header.typ !== "dpop+jwt")
      return { error: "invalid_dpop_proof" };
    const path = new URL(req.url!, base).pathname;
    if (claims.htm !== req.method || claims.htu !== `${base}${path}`) {
      return { error: "invalid_dpop_proof" };
    }
    if (Math.abs((claims.iat as number) - Date.now() / 1000) > 60) {
      return { error: "invalid_dpop_proof" };
    }
    if (typeof claims.jti !== "string" || seenJti.has(claims.jti)) {
      return { error: "invalid_dpop_proof" };
    }
    seenJti.add(claims.jti);
    if (claims.nonce !== NONCE) return { error: "use_dpop_nonce" };
    if (token) {
      const ath = createHash("sha256").update(token).digest("base64url");
      if (claims.ath !== ath) return { error: "invalid_dpop_proof" };
    }
    if (allowed && !allowed.some((k) => k.x === jwk.x && k.y === jwk.y)) {
      return { error: "invalid_dpop_proof" };
    }
    return { jwk };
  };

  const readBody = (req: AsyncIterable<Buffer>) =>
    (async () => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c);
      return Buffer.concat(chunks).toString();
    })();

  const ready = new Promise<void>((resolve) => {
    server = createServer(async (req, res) => {
      const url = new URL(req.url!, base);
      const raw = await readBody(req);
      const send = (
        status: number,
        body?: unknown,
        headers: Record<string, string> = {}
      ) => {
        res.writeHead(status, {
          "Content-Type": "application/json",
          ...headers,
        });
        res.end(body === undefined ? undefined : JSON.stringify(body));
      };
      const proofFailure = (error: string) =>
        send(
          error === "use_dpop_nonce" ? 400 : 401,
          { error },
          { "DPoP-Nonce": NONCE }
        );
      log.push(`${req.method} ${url.pathname}`);

      if (url.pathname === "/.well-known/oauth-authorization-server") {
        return send(200, {
          issuer: base,
          token_endpoint: `${base}/oauth/token`,
          device_authorization_endpoint: `${base}/oauth/device-authorization`,
          registration_endpoint: `${base}/oauth/register`,
        });
      }

      if (url.pathname === "/oauth/device-authorization") {
        const p = checkProof(req, undefined, undefined);
        if (p.error) return proofFailure(p.error);
        const form = new URLSearchParams(raw);
        lastDevice.deviceId = form.get("device_id") ?? undefined;
        lastDevice.reenrol = form.has("device_id");
        bound.set("dc-1", { thumb: jwkThumbprint(p.jwk!), polls: 0 });
        return send(200, {
          device_code: "dc-1",
          user_code: "ABCD-EFGH",
          verification_uri: `${base}/device`,
          verification_uri_complete: `${base}/device?user_code=ABCDEFGH`,
          expires_in: 600,
          interval: 5,
        });
      }

      if (url.pathname === "/oauth/token") {
        const form = new URLSearchParams(raw);
        if (form.get("grant_type") === "client_credentials") {
          if (fail503 > 0) {
            fail503--;
            return send(503, { error: "temporarily_unavailable" });
          }
          const assertion = form.get("client_assertion")!;
          const header = decodePart(assertion.split(".")[0]);
          const key = registered?.jwks.find((k) => k.kid === header.kid);
          if (!key || !registered)
            return send(401, { error: "invalid_client" });
          const { ok, claims } = checkJwt(assertion, key);
          if (
            !ok ||
            claims.iss !== registered.clientId ||
            claims.sub !== registered.clientId ||
            claims.aud !== `${base}/oauth/token` ||
            (claims.exp as number) - (claims.iat as number) > 300 ||
            seenJti.has(claims.jti as string) ||
            form.get("client_assertion_type") !==
              "urn:ietf:params:oauth:client-assertion-type:jwt-bearer"
          ) {
            return send(401, { error: "invalid_client" });
          }
          seenJti.add(claims.jti as string);
          return send(200, {
            access_token: `at-${++tokenCounter}`,
            token_type: "Bearer",
            expires_in: 300,
            scope: "",
          });
        }
        const p = checkProof(req, undefined, undefined);
        if (p.error) return proofFailure(p.error);
        const grant = bound.get(form.get("device_code") ?? "");
        if (!grant || grant.thumb !== jwkThumbprint(p.jwk!)) {
          return send(400, { error: "invalid_grant" });
        }
        grant.polls++;
        if (grant.polls === 1)
          return send(400, { error: "authorization_pending" });
        if (grant.polls === 2) {
          mark.slowDownSent = true;
          return send(400, { error: "slow_down" });
        }
        if (grant.polls === 3)
          return send(400, { error: "authorization_pending" });
        initialTokens.set("init-1", grant.thumb);
        return send(200, {
          access_token: "init-1",
          token_type: "DPoP",
          expires_in: 300,
          scope: "tereo:device-registration",
        });
      }

      if (url.pathname === "/oauth/register" && req.method === "POST") {
        const token = /^DPoP (.+)$/.exec(
          String(req.headers.authorization)
        )?.[1];
        const p = checkProof(req, token, undefined);
        if (p.error) return proofFailure(p.error);
        if (
          token !== "init-1" ||
          initialTokens.get(token) !== jwkThumbprint(p.jwk!)
        ) {
          return send(401, { error: "invalid_token" });
        }
        initialTokens.delete(token);
        const meta = JSON.parse(raw);
        if (
          meta.token_endpoint_auth_method !== "private_key_jwt" ||
          meta.grant_types?.[0] !== "client_credentials"
        ) {
          return send(400, { error: "invalid_client_metadata" });
        }
        registered = {
          clientId: lastDevice.reenrol ? "dev-existing" : "dev-1",
          jwks: meta.jwks.keys,
          tokens: [`rat-${++ratCounter}`],
        };
        return send(201, {
          ...meta,
          client_id: registered.clientId,
          client_id_issued_at: 1,
          registration_access_token: registered.tokens[0],
          registration_client_uri: `${base}/oauth/register/${registered.clientId}`,
          tereo_device_id: lastDevice.deviceId ?? "device-1",
        });
      }

      if (url.pathname.startsWith("/oauth/register/") && registered) {
        const token = /^DPoP (.+)$/.exec(
          String(req.headers.authorization)
        )?.[1];
        const p = checkProof(req, token, registered.jwks);
        if (p.error) return proofFailure(p.error);
        if (!registered.tokens.includes(token ?? "")) {
          return send(401, { error: "invalid_token" });
        }
        const fresh = `rat-${++ratCounter}`;
        registered.tokens = [fresh];
        if (req.method === "DELETE") {
          registered = undefined;
          return send(204);
        }
        if (req.method === "PUT") {
          registered.jwks = JSON.parse(raw).jwks.keys;
        }
        return send(200, {
          client_id: registered.clientId,
          client_name: "Robot",
          jwks: { keys: registered.jwks },
          token_endpoint_auth_method: "private_key_jwt",
          grant_types: ["client_credentials"],
          registration_access_token: fresh,
          registration_client_uri: `${base}${url.pathname}`,
          tereo_device_id: "device-1",
          client_id_issued_at: 1,
        });
      }
      send(404, { error: "not_found" });
    });
    server.listen(0, "127.0.0.1", () => {
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      resolve();
    });
  });

  return {
    ready,
    log,
    mark,
    lastDevice,
    get base() {
      return base;
    },
    get registered() {
      return registered;
    },
    failTokenTimes(n: number) {
      fail503 = n;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

class MemoryStore implements KeyStore {
  state: DeviceState | null = null;
  saves: DeviceState[] = [];
  async load() {
    return this.state && structuredClone(this.state);
  }
  async save(state: DeviceState) {
    this.state = structuredClone(state);
    this.saves.push(structuredClone(state));
  }
  async clear() {
    this.state = null;
  }
}

describe("device client against a fake core", () => {
  let core: ReturnType<typeof startFakeCore>;
  let store: MemoryStore;
  let sleeps: number[];
  let clock: number;

  beforeEach(async () => {
    core = startFakeCore();
    await core.ready;
    store = new MemoryStore();
    sleeps = [];
    clock = Date.now();
  });
  afterEach(() => core.close());

  const client = () =>
    createDeviceClient({
      issuer: core.base,
      clientId: "code-hq-devices",
      keyStore: store,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      now: () => clock,
    });

  const prompts: unknown[] = [];
  const enrol = (c: ReturnType<typeof client>) =>
    c.enrol({
      name: "Robot",
      softwareId: "robot",
      softwareVersion: "1.2.3",
      onPrompt: (p) => {
        prompts.push(p);
      },
    });

  it("enrols, polls honouring slow_down, and persists the registration", async () => {
    const state = await enrol(client());
    expect(prompts[0]).toMatchObject({
      userCode: "ABCD-EFGH",
      verificationUri: `${core.base}/device`,
      verificationUriComplete: `${core.base}/device?user_code=ABCDEFGH`,
      qrText: `${core.base}/device?user_code=ABCDEFGH`,
      expiresIn: 600,
    });
    // interval 5, then 10 after slow_down.
    expect(sleeps).toEqual([5000, 5000, 10000, 10000]);
    expect(state).toMatchObject({
      clientId: "dev-1",
      deviceId: "device-1",
      registrationAccessToken: "rat-1",
      registrationClientUri: `${core.base}/oauth/register/dev-1`,
    });
    expect(state.keys).toHaveLength(1);
    expect(store.state).toEqual(state);
    await expect(enrol(client())).rejects.toMatchObject({
      code: "already_enrolled",
    });
  });

  it("gets access tokens with assertions, caches them and de-duplicates calls", async () => {
    const c = client();
    await enrol(c);
    const [a, b] = await Promise.all([c.getAccessToken(), c.getAccessToken()]);
    expect(a).toBe("at-1");
    expect(b).toBe("at-1");
    expect(await c.getAccessToken()).toBe("at-1");
    clock += 280_000;
    expect(await c.getAccessToken()).toBe("at-2");
  });

  it("retries a 503 from the token endpoint with backoff", async () => {
    const c = client();
    await enrol(c);
    sleeps.length = 0;
    core.failTokenTimes(2);
    expect(await c.getAccessToken()).toBe("at-1");
    expect(sleeps).toEqual([500, 1000]);
  });

  it("rotates the key through an overlap and persists each registration token", async () => {
    const c = client();
    const before = await enrol(c);
    const oldKid = before.keys[0].kid;
    const after = await c.rotateKey();
    expect(after.keys).toHaveLength(1);
    expect(after.keys[0].kid).not.toBe(oldKid);
    expect(core.registered?.jwks.map((k) => k.kid)).toEqual([
      after.keys[0].kid,
    ]);
    const tokens = store.saves.map((s) => s.registrationAccessToken);
    expect(new Set(tokens).size).toBeGreaterThanOrEqual(4);
    expect(store.saves.some((s) => s.keys.length === 2)).toBe(true);
    expect(store.state?.registrationAccessToken).toBe(
      after.registrationAccessToken
    );
    // The new key signs assertions.
    expect(await c.getAccessToken()).toMatch(/^at-/);
  });

  it("unenrols with a DELETE and clears the store", async () => {
    const c = client();
    await enrol(c);
    await c.unenrol();
    expect(core.registered).toBeUndefined();
    expect(store.state).toBeNull();
    await expect(c.getAccessToken()).rejects.toMatchObject({
      code: "not_enrolled",
    });
  });

  it("re-enrols into the existing device with a new key", async () => {
    const c = client();
    const first = await enrol(c);
    const again = await c.reenrol({
      onPrompt: () => undefined,
      algorithm: "ES384",
    });
    expect(core.lastDevice.deviceId).toBe(first.deviceId);
    expect(again.keys[0].alg).toBe("ES384");
    expect(again.keys[0].kid).not.toBe(first.keys[0].kid);
  });

  it("stops when the code expires", async () => {
    const c = createDeviceClient({
      issuer: core.base,
      clientId: "code-hq-devices",
      keyStore: store,
      sleep: async () => {
        clock += 700_000;
      },
      now: () => clock,
    });
    await expect(enrol(c)).rejects.toMatchObject({ code: "expired_token" });
    expect(store.state).toBeNull();
  });

  it("registers a public key tagged with its thumbprint", () => {
    const key = generateDeviceKey("ES256");
    expect(registrationJwk(key)).toMatchObject({
      kid: key.kid,
      alg: "ES256",
      use: "sig",
    });
    expect(registrationJwk(key)).not.toHaveProperty("d");
  });
});
