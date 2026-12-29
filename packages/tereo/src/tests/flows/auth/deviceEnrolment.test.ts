// @module-tag int
// @module-tag auth
import { ensureTestOrganization } from "../../support/principals.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASE_URL } from "../../support/auth/constants.js";
import { prisma } from "../../../utils/db/prisma.js";
import { fetchJson } from "../../support/http.js";
import { createHash, randomUUID } from "crypto";
import {
  deviceFlow,
  dpopProof,
  newDeviceKey,
  newMember,
  postForm,
  provisionDeviceService,
  removeDeviceServices,
  rewindPoll,
  type DeviceService,
} from "../../support/devices.js";

let service: DeviceService;
let flow: ReturnType<typeof deviceFlow>;
let orgId: string;
const orgLabel = `devices-${randomUUID()}`;

beforeAll(async () => {
  service = await provisionDeviceService();
  flow = deviceFlow(service);
  orgId = await ensureTestOrganization(orgLabel);
});

afterAll(async () => {
  await removeDeviceServices([service]);
});

describe("device authorization and polling", () => {
  it("answers a user code and the polling parameters", async () => {
    const started = await flow.authorize(await newDeviceKey());
    expect(started.status).toBe(200);
    expect(started.body).toMatchObject({
      user_code: expect.stringMatching(
        /^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/
      ),
      verification_uri: expect.stringMatching(/\/device$/),
      expires_in: 600,
      interval: 5,
    });
  });

  it("answers authorization_pending, then slow_down when polled too soon", async () => {
    const key = await newDeviceKey();
    const { device_code: deviceCode } = (await flow.authorize(key)).body;
    const pending = await flow.poll(key, deviceCode);
    expect(pending.status).toBe(400);
    expect(pending.body.error).toBe("authorization_pending");
    const tooSoon = await flow.poll(key, deviceCode);
    expect(tooSoon.body.error).toBe("slow_down");
  });

  it("answers access_denied once the request is denied", async () => {
    const owner = await newMember(orgLabel);
    const key = await newDeviceKey();
    const started = (await flow.authorize(key)).body;
    const denied = await flow.deny(started.user_code, owner.token);
    expect(denied.status).toBe(200);
    expect(denied.body).toEqual({ status: "denied" });
    const polled = await flow.poll(key, started.device_code);
    expect(polled.status).toBe(400);
    expect(polled.body.error).toBe("access_denied");
    // A decided code says so; an unknown one is only not found.
    const again = await flow.view(started.user_code, owner.token);
    expect(again.status).toBe(409);
    expect(again.body.error).toBe("already_decided");
    const unknown = await flow.view("BCDF-BCDF", owner.token);
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toBe("not_found");
  });

  it("answers expired_token once the device code expired", async () => {
    const owner = await newMember(orgLabel);
    const key = await newDeviceKey();
    const { device_code: deviceCode, user_code: userCode } = (
      await flow.authorize(key)
    ).body;
    await prisma.deviceAuthorization.updateMany({
      where: {
        deviceCodeHash: createHash("sha256").update(deviceCode).digest("hex"),
      },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const polled = await flow.poll(key, deviceCode);
    expect(polled.status).toBe(400);
    expect(polled.body.error).toBe("expired_token");
    const viewed = await flow.view(userCode, owner.token);
    expect(viewed.status).toBe(410);
    expect(viewed.body.error).toBe("expired_token");
  });

  it("refuses a request without a DPoP proof or for an unknown client", async () => {
    const missing = await postForm("/oauth/device-authorization", {
      client_id: service.enrolmentClientId,
    });
    expect(missing.status).toBe(400);
    expect(missing.body.error).toBe("invalid_dpop_proof");
    const key = await newDeviceKey();
    const unknown = await postForm(
      "/oauth/device-authorization",
      { client_id: "no-such-client" },
      { DPoP: await dpopProof(key, "POST", "/oauth/device-authorization") }
    );
    expect(unknown.status).toBe(401);
    expect(unknown.body.error).toBe("invalid_client");
  });
});

describe("approval", () => {
  it("shows the request as the device reported it, with where the caller may enrol", async () => {
    const owner = await newMember(orgLabel);
    const started = (
      await flow.authorize(await newDeviceKey(), {
        software_id: "code-hq-agent",
        software_version: "2.0.0",
      })
    ).body;
    const view = await flow.view(started.user_code.toLowerCase(), owner.token);
    expect(view.status).toBe(200);
    expect(view.body).toMatchObject({
      deviceName: "build-box",
      deviceDescription: "Ubuntu 24.04",
      softwareId: "code-hq-agent",
      softwareVersion: "2.0.0",
      roles: [
        {
          name: service.roleName,
          displayName: "Agent",
          permissions: [expect.objectContaining({ name: service.permission })],
        },
      ],
      reenrolment: null,
      otherPendingRequests: 0,
      organizationsHasMore: false,
      organizations: [{ id: orgId, maySelfEnrol: true, mayEnrolOthers: false }],
    });
  });

  it("refuses an owner the caller may not enrol for", async () => {
    const owner = await newMember(orgLabel);
    const started = (await flow.authorize(await newDeviceKey())).body;
    const refused = await flow.approve(
      started.user_code,
      { organizationId: orgId, owner: { type: "organization" } },
      owner.token
    );
    expect(refused.status).toBe(403);
    expect(refused.body.error).toBe("forbidden");
  });

  it("lets only the key that started the request collect the approval", async () => {
    const owner = await newMember(orgLabel);
    const key = await newDeviceKey();
    const started = await flow.approved(key, owner.token, orgId, {
      type: "user",
      userId: owner.userId,
    });
    const other = await flow.poll(await newDeviceKey(), started.device_code);
    expect(other.status).toBe(400);
    expect(other.body.error).toBe("invalid_grant");
  });

  it("issues a single-use initial access token, which core's API refuses", async () => {
    const owner = await newMember(orgLabel);
    const key = await newDeviceKey();
    const started = await flow.approved(key, owner.token, orgId, {
      type: "user",
      userId: owner.userId,
    });
    await rewindPoll(started.device_code);
    const issued = await flow.poll(key, started.device_code);
    expect(issued.status).toBe(200);
    expect(issued.body).toMatchObject({
      token_type: "DPoP",
      scope: "tereo:device-registration",
      expires_in: 300,
    });
    const twice = await flow.poll(key, started.device_code);
    expect(twice.body.error).toBe("invalid_grant");

    const asBearer = await fetchJson(
      "GET",
      `${BASE_URL}/v1/account/me`,
      issued.body.access_token
    );
    expect(asBearer.status).toBe(401);
    expect(asBearer.body.error).toBe("invalid_token");
  });
});
