import { createHash, createPublicKey, verify } from "node:crypto";
import { jwkThumbprint } from "../../utils/device/jwk.js";
import type { JsonWebKey } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createServer } from "node:http";
import type { Server } from "node:http";

export const decodePart = (part: string) =>
  JSON.parse(Buffer.from(part, "base64url").toString()) as Record<
    string,
    unknown
  >;

const HASHES = { ES256: "sha256", ES384: "sha384", ES512: "sha512" } as const;

export function checkJwt(jwt: string, jwk: JsonWebKey) {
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

type Jwk = JsonWebKey & { kid?: string };

interface Registered {
  clientId: string;
  name: string;
  jwks: Jwk[];
  tokens: string[];
  status: "active" | "revoked" | "reenrolment_required";
}

/**
 * Drops the connection for the next matching request (`"POST /o/register"`),
 * `before` core acts on it or `after`.
 */
export interface LoseRule {
  request: string;
  when: "before" | "after";
  /** Matching requests to let through first. */
  skip?: number;
}

/**
 * A stand-in for core's device endpoints that checks every proof and
 * assertion with node:crypto, the way core does. Its endpoints sit at paths
 * core does not use, so a client that skips discovery fails.
 */
export function startFakeDeviceCore() {
  const NONCE = "nonce-1";
  const seenJti = new Set<string>();
  const log: string[] = [];
  const bound = new Map<string, { thumb: string; polls: number }>();
  const initialTokens = new Map<string, string>();
  const lose: LoseRule[] = [];
  const failures = new Map<
    string,
    ({ status: number; error: string } | null)[]
  >();
  let registered: Registered | undefined;
  let decision: "approve" | "deny" | "never" = "approve";
  let ratCounter = 0;
  let tokenCounter = 0;
  let server: Server;
  let base = "";
  const lastDevice: {
    deviceId?: string;
    reenrol?: boolean;
    clientName?: string;
    softwareId?: string;
    softwareVersion?: string;
  } = {};

  const checkProof = (
    req: {
      headers: Record<string, string | string[] | undefined>;
      method?: string;
      url?: string;
    },
    token: string | undefined,
    allowed: Jwk[] | undefined
  ): { jwk?: JsonWebKey; error?: string } => {
    const proof = req.headers.dpop as string | undefined;
    if (!proof) return { error: "invalid_dpop_proof" };
    const header = decodePart(proof.split(".")[0]);
    const jwk = header.jwk as JsonWebKey;
    const { ok, claims } = checkJwt(proof, jwk);
    if (!ok || header.typ !== "dpop+jwt") {
      return { error: "invalid_dpop_proof" };
    }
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

  const readBody = async (req: AsyncIterable<Buffer>) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c);
    return Buffer.concat(chunks).toString();
  };

  const ready = new Promise<void>((resolve) => {
    server = createServer(async (req, res) => {
      const url = new URL(req.url!, base);
      const raw = await readBody(req);
      const name = `${req.method} ${url.pathname.replace(/\/o\/register\/.+$/, "/o/register/:id")}`;
      log.push(name);

      const rule = lose.find((r) => r.request === name);
      let lost: LoseRule | undefined;
      if (rule && (rule.skip ?? 0) > 0) {
        rule.skip!--;
      } else if (rule) {
        lost = lose.splice(lose.indexOf(rule), 1)[0];
      }
      if (lost?.when === "before") {
        req.socket.destroy();
        return;
      }
      const send = (
        status: number,
        body?: unknown,
        headers: Record<string, string> = {}
      ) => {
        if (lost) {
          req.socket.destroy();
          return;
        }
        res.writeHead(status, {
          "Content-Type": "application/json",
          ...headers,
        });
        res.end(body === undefined ? undefined : JSON.stringify(body));
      };
      const queued = failures.get(name)?.shift();
      if (queued) return send(queued.status, { error: queued.error });

      const proofFailure = (error: string) =>
        send(
          error === "use_dpop_nonce" ? 400 : 401,
          { error },
          { "DPoP-Nonce": NONCE }
        );

      if (url.pathname.endsWith("/.well-known/oauth-authorization-server")) {
        return send(200, {
          issuer: base,
          token_endpoint: `${base}/o/token`,
          device_authorization_endpoint: `${base}/o/device`,
          registration_endpoint: `${base}/o/register`,
        });
      }

      if (url.pathname === "/o/device") {
        const p = checkProof(req, undefined, undefined);
        if (p.error) return proofFailure(p.error);
        const form = new URLSearchParams(raw);
        lastDevice.deviceId = form.get("device_id") ?? undefined;
        lastDevice.reenrol = form.has("device_id");
        lastDevice.softwareId = form.get("software_id") ?? undefined;
        lastDevice.softwareVersion = form.get("software_version") ?? undefined;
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

      if (url.pathname === "/o/token") {
        const form = new URLSearchParams(raw);
        if (form.get("grant_type") === "client_credentials") {
          const assertion = form.get("client_assertion")!;
          const header = decodePart(assertion.split(".")[0]);
          const key = registered?.jwks.find((k) => k.kid === header.kid);
          if (!key || !registered) {
            return send(401, { error: "invalid_client" });
          }
          const { ok, claims } = checkJwt(assertion, key);
          if (
            !ok ||
            claims.iss !== registered.clientId ||
            claims.sub !== registered.clientId ||
            claims.aud !== `${base}/o/token` ||
            (claims.exp as number) - (claims.iat as number) > 300 ||
            seenJti.has(claims.jti as string) ||
            form.get("client_assertion_type") !==
              "urn:ietf:params:oauth:client-assertion-type:jwt-bearer"
          ) {
            return send(401, { error: "invalid_client" });
          }
          seenJti.add(claims.jti as string);
          if (registered.status !== "active") {
            return send(400, {
              error: "unauthorized_client",
              error_description: "The device is not active",
              tereo_device_status: registered.status,
            });
          }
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
        if (grant.polls === 1 || decision === "never") {
          return send(400, { error: "authorization_pending" });
        }
        if (decision === "deny") return send(400, { error: "access_denied" });
        if (grant.polls === 2) return send(400, { error: "slow_down" });
        if (grant.polls === 3) {
          return send(400, { error: "authorization_pending" });
        }
        initialTokens.set("init-1", grant.thumb);
        return send(200, {
          access_token: "init-1",
          token_type: "DPoP",
          expires_in: 300,
          scope: "tereo:device-registration",
        });
      }

      if (url.pathname === "/o/register" && req.method === "POST") {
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
        lastDevice.clientName = meta.client_name;
        if (
          meta.token_endpoint_auth_method !== "private_key_jwt" ||
          meta.grant_types?.[0] !== "client_credentials" ||
          typeof meta.client_name !== "string" ||
          !meta.client_name
        ) {
          return send(400, { error: "invalid_client_metadata" });
        }
        registered = {
          clientId: lastDevice.reenrol ? "dev-existing" : "dev-1",
          name: meta.client_name,
          jwks: meta.jwks.keys,
          tokens: [`rat-${++ratCounter}`],
          status: "active",
        };
        return send(201, {
          ...meta,
          client_id: registered.clientId,
          client_id_issued_at: 1,
          registration_access_token: registered.tokens[0],
          registration_client_uri: `${base}/o/register/${registered.clientId}`,
          tereo_device_id: lastDevice.deviceId ?? "device-1",
        });
      }

      if (url.pathname.startsWith("/o/register/") && registered) {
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
          client_name: registered.name,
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
    lastDevice,
    get base() {
      return base;
    },
    get registered() {
      return registered;
    },
    decide(value: typeof decision) {
      decision = value;
    },
    /** Answers the next requests named `"POST /o/token"` with these errors in order; null lets one through. */
    fail(
      request: string,
      ...answers: ({ status: number; error: string } | null)[]
    ) {
      failures.set(request, [...(failures.get(request) ?? []), ...answers]);
    },
    lose(rule: LoseRule) {
      lose.push(rule);
    },
    revoke() {
      registered!.status = "revoked";
    },
    keepOnlyKey(kid: string) {
      registered!.jwks = registered!.jwks.filter((k) => k.kid === kid);
    },
    /** `dropKeys` answers `invalid_client`, as a core that no longer holds the keys would. */
    requireReenrolment(dropKeys = false) {
      registered!.status = "reenrolment_required";
      if (dropKeys) registered!.jwks = [];
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export type FakeDeviceCore = ReturnType<typeof startFakeDeviceCore>;
