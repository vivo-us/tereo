// @module-tag int
// @module-tag auth
// @module-tag redis-outage
import { registerHandler } from "../../../routes/oauth/register/controllers.js";
import { closeRedisConnection, initializeRedis } from "../../../utils/redis.js";
import { privateKeyJwtGrant } from "../../../routes/oauth/token/devices.js";
import { startRedisProxy, withinMs } from "../../support/redisOutage.js";
import { ensureTestOrganization } from "../../support/principals.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Request, Response } from "express";
import { randomUUID } from "crypto";
import env from "../../../env.js";
import {
  JWT_BEARER,
  clientAssertion,
  deviceFlow,
  dpopProof,
  newDeviceKey,
  newMember,
  provisionDeviceService,
  registeredJwk,
  removeDeviceServices,
  type DeviceService,
} from "../../support/devices.js";

let service: DeviceService;
let flow: ReturnType<typeof deviceFlow>;
let orgId: string;
const orgLabel = `devices-outage-${randomUUID()}`;
const unavailable = { statusCode: 503, code: "temporarily_unavailable" };

/** Runs `fn` in this process while its Redis connection is cut. */
const withRedisDown = async (fn: () => Promise<void>) => {
  const proxy = await startRedisProxy();
  await closeRedisConnection();
  try {
    await initializeRedis({ ...env, REDIS_URL: proxy.url });
    proxy.cut();
    await new Promise((r) => setTimeout(r, 50));
    await fn();
  } finally {
    await withinMs(closeRedisConnection(), 3_000, "cleanup").catch(
      () => undefined
    );
    await proxy.close();
    await initializeRedis(env);
  }
};

beforeAll(async () => {
  service = await provisionDeviceService();
  flow = deviceFlow(service);
  orgId = await ensureTestOrganization(orgLabel);
});

afterAll(async () => {
  await removeDeviceServices([service]);
});

describe("device credentials while Redis is unavailable", () => {
  it("refuses a device's token request with 503, not an unchecked assertion", async () => {
    const owner = await newMember(orgLabel);
    const key = await newDeviceKey();
    const { client_id: clientId } = await flow.enrol(key, owner.token, orgId, {
      type: "user",
      userId: owner.userId,
    });
    const assertion = await clientAssertion(key, clientId);
    await withRedisDown(async () => {
      await expect(
        withinMs(
          privateKeyJwtGrant({
            grant_type: "client_credentials",
            client_assertion_type: JWT_BEARER,
            client_assertion: assertion,
          } as Parameters<typeof privateKeyJwtGrant>[0]),
          3_000,
          "privateKeyJwtGrant"
        )
      ).rejects.toMatchObject(unavailable);
    });
  }, 15_000);

  it("refuses a registration with 503, leaving the initial access token unspent", async () => {
    const owner = await newMember(orgLabel);
    const key = await newDeviceKey();
    const started = await flow.approved(key, owner.token, orgId, {
      type: "user",
      userId: owner.userId,
    });
    const issued = await flow.poll(key, started.device_code);
    const token = issued.body.access_token as string;
    const req = {
      method: "POST",
      originalUrl: "/oauth/register",
      headers: {
        authorization: `DPoP ${token}`,
        dpop: await dpopProof(key, "POST", "/oauth/register", token),
      },
      body: {
        client_name: "build-box",
        jwks: { keys: [registeredJwk(key)] },
        token_endpoint_auth_method: "private_key_jwt",
        grant_types: ["client_credentials"],
      },
    } as unknown as Request;
    const res = {
      status: () => res,
      json: () => res,
    } as unknown as Response;
    await withRedisDown(async () => {
      await expect(
        withinMs(registerHandler(req, res), 3_000, "registerHandler")
      ).rejects.toMatchObject(unavailable);
    });
    expect((await flow.register(key, token)).status).toBe(201);
  }, 15_000);
});
