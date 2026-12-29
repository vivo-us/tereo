// @module-tag int
// @module-tag auth
import { ensureTestOrganization } from "../../support/principals.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emittedEvents } from "../../support/outboxLog.js";
import { BASE_URL } from "../../support/auth/constants.js";
import { prisma } from "../../../utils/db/prisma.js";
import { randomUUID } from "crypto";
import {
  deviceFlow,
  dpopCall,
  dpopProof,
  newDeviceKey,
  newMember,
  provisionDeviceService,
  registeredJwk,
  removeDeviceServices,
  type DeviceKey,
  type DeviceService,
} from "../../support/devices.js";

let service: DeviceService;
let flow: ReturnType<typeof deviceFlow>;
let orgId: string;
const orgLabel = `devices-reg-${randomUUID()}`;

const metadata = (keys: DeviceKey[]) => ({
  client_name: "build-box",
  jwks: { keys: keys.map(registeredJwk) },
  token_endpoint_auth_method: "private_key_jwt",
  grant_types: ["client_credentials"],
});

/** A device enrolled for a fresh owner; returns its key and registration. */
const enrolled = async () => {
  const owner = await newMember(orgLabel);
  const key = await newDeviceKey();
  const registered = await flow.enrol(key, owner.token, orgId, {
    type: "user",
    userId: owner.userId,
  });
  return {
    key,
    registered,
    path: `/oauth/register/${registered.client_id}`,
  };
};

beforeAll(async () => {
  service = await provisionDeviceService();
  flow = deviceFlow(service);
  orgId = await ensureTestOrganization(orgLabel);
});

afterAll(async () => {
  await removeDeviceServices([service]);
});

describe("POST /oauth/register", () => {
  it("refuses a proof from another key than the one approved", async () => {
    const owner = await newMember(orgLabel);
    const key = await newDeviceKey();
    const started = await flow.approved(key, owner.token, orgId, {
      type: "user",
      userId: owner.userId,
    });
    const issued = await flow.poll(key, started.device_code);
    const other = await newDeviceKey();
    const res = await flow.register(other, issued.body.access_token, [
      key,
      other,
    ]);
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("invalid_token");
    expect(res.headers.get("www-authenticate")).toMatch(/^DPoP /);
  });
});

describe("RFC 7592 client management", () => {
  it("refuses the registration token as a Bearer token", async () => {
    const { registered, path } = await enrolled();
    const res = await fetch(`${BASE_URL}${path}`, {
      headers: {
        Authorization: `Bearer ${registered.registration_access_token}`,
      },
    });
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("invalid_token");
  });

  it("refuses a proof signed by a key the device has not registered", async () => {
    const { registered, path } = await enrolled();
    const res = await dpopCall(
      "GET",
      path,
      await newDeviceKey(),
      registered.registration_access_token
    );
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("invalid_token");
  });

  it("refuses a token at another client's URL", async () => {
    const mine = await enrolled();
    const theirs = await enrolled();
    const res = await dpopCall(
      "GET",
      theirs.path,
      mine.key,
      mine.registered.registration_access_token
    );
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("invalid_token");
  });

  it("keeps the token last used valid until a newer one is used", async () => {
    const { key, registered, path } = await enrolled();
    const first = registered.registration_access_token;

    const read = await dpopCall("GET", path, key, first);
    expect(read.status).toBe(200);
    const second = read.body.registration_access_token;
    // The response could have been lost: the first token still works, and
    // the second, never used, stays valid beside the third.
    const retry = await dpopCall("GET", path, key, first);
    expect(retry.status).toBe(200);
    const third = retry.body.registration_access_token;
    expect(third).not.toBe(second);

    const viaSecond = await dpopCall("GET", path, key, second);
    expect(viaSecond.status).toBe(200);
    // Once a newer token is used, every older one is dead.
    for (const dead of [first, third]) {
      const res = await dpopCall("GET", path, key, dead);
      expect(res.status).toBe(401);
      expect(res.body.error).toBe("invalid_token");
    }
    const latest = viaSecond.body.registration_access_token;
    expect((await dpopCall("GET", path, key, latest)).status).toBe(200);
  });

  it("takes back on PUT what GET answered, with the changes", async () => {
    const { key, registered, path } = await enrolled();
    const read = await dpopCall(
      "GET",
      path,
      key,
      registered.registration_access_token
    );
    const updated = await dpopCall(
      "PUT",
      path,
      key,
      read.body.registration_access_token,
      { ...read.body, client_name: "renamed-box" }
    );
    expect(updated.status).toBe(200);
    expect(updated.body.client_name).toBe("renamed-box");

    const mismatched = await dpopCall(
      "PUT",
      path,
      key,
      updated.body.registration_access_token,
      { ...updated.body, client_id: "device-someone-else" }
    );
    expect(mismatched.status).toBe(401);
  });

  it("rotates keys, then revokes the device on DELETE", async () => {
    const { key, registered, path } = await enrolled();
    const next = await newDeviceKey("ES384");
    const rotated = await dpopCall(
      "PUT",
      path,
      key,
      registered.registration_access_token,
      { client_id: registered.client_id, ...metadata([key, next]) }
    );
    expect(rotated.status).toBe(200);
    expect(rotated.body.jwks.keys).toHaveLength(2);

    const dropped = await dpopCall(
      "PUT",
      path,
      next,
      rotated.body.registration_access_token,
      metadata([next])
    );
    expect(dropped.status).toBe(200);
    const oldKey = await flow.deviceToken(key, registered.client_id);
    expect(oldKey.status).toBe(401);
    expect(oldKey.body.error).toBe("invalid_client");
    expect((await flow.deviceToken(next, registered.client_id)).status).toBe(
      200
    );
    expect(
      await emittedEvents(
        registered.tereo_device_id,
        "tereo.auth.device.keys-rotated"
      )
    ).toHaveLength(2);

    const removed = await dpopCall(
      "DELETE",
      path,
      next,
      dropped.body.registration_access_token
    );
    expect(removed.status).toBe(204);
    const refused = await flow.deviceToken(next, registered.client_id);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe("unauthorized_client");
    const [revoked] = await emittedEvents(
      registered.tereo_device_id,
      "tereo.auth.device.revoked"
    );
    expect(revoked.data).toMatchObject({ status: "revoked", reason: "self" });
  });
});

describe("a narrowed allowedKeyAlgorithms", () => {
  it("stops a registered key of an algorithm no longer allowed", async () => {
    const { key, registered, path } = await enrolled();
    const row = await prisma.service.findUniqueOrThrow({
      where: { id: service.id },
    });
    const policy = row.devicePolicy as Record<string, unknown>;
    await prisma.service.update({
      where: { id: service.id },
      data: { devicePolicy: { ...policy, allowedKeyAlgorithms: ["ES384"] } },
    });
    try {
      const token = await flow.deviceToken(key, registered.client_id);
      expect(token.status).toBe(401);
      expect(token.body.error).toBe("invalid_client");
      const managed = await fetch(`${BASE_URL}${path}`, {
        headers: {
          Authorization: `DPoP ${registered.registration_access_token}`,
          DPoP: await dpopProof(
            key,
            "GET",
            path,
            registered.registration_access_token
          ),
        },
      });
      expect(managed.status).toBe(401);
    } finally {
      await prisma.service.update({
        where: { id: service.id },
        data: { devicePolicy: policy as object },
      });
    }
  });
});
