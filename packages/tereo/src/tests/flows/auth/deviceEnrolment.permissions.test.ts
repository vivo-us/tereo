// @module-tag int
// @module-tag auth
// @module-tag security
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../../utils/db/prisma.js";
import { randomUUID } from "crypto";
import {
  ensureTestOrganization,
  getTestPrincipalToken,
} from "../../support/principals.js";
import {
  coreCall,
  deviceFlow,
  newDeviceKey,
  newMember,
  provisionDeviceService,
  removeDeviceServices,
  type DeviceService,
} from "../../support/devices.js";

let service: DeviceService;
let flow: ReturnType<typeof deviceFlow>;
let orgId: string;
let otherOrgId: string;
const orgLabel = `devices-sec-${randomUUID()}`;
const otherOrgLabel = `devices-sec-other-${randomUUID()}`;

const call = coreCall;

beforeAll(async () => {
  service = await provisionDeviceService();
  flow = deviceFlow(service);
  orgId = await ensureTestOrganization(orgLabel);
  otherOrgId = await ensureTestOrganization(otherOrgLabel);
});

afterAll(async () => {
  // The service's account made a webhook endpoint and held a token.
  await prisma.webhookEndpoint.deleteMany({
    where: { createdBy: service.accountUserId },
  });
  await prisma.accessToken.deleteMany({
    where: { userId: service.accountUserId },
  });
  await prisma.idempotencyRecord.deleteMany({
    where: { createdBy: service.accountUserId },
  });
  await removeDeviceServices([service]);
});

describe("approving", () => {
  it("refuses a member approving a device for another member", async () => {
    const owner = await newMember(orgLabel);
    const other = await newMember(orgLabel);
    const started = (await flow.authorize(await newDeviceKey())).body;
    const res = await flow.approve(
      started.user_code,
      { organizationId: orgId, owner: { type: "user", userId: owner.userId } },
      other.token
    );
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("forbidden");
  });

  it("refuses a global admin owning a device where they are no member", async () => {
    const adminId = randomUUID();
    const admin = await getTestPrincipalToken({
      userId: adminId,
      permissions: ["tereo.devices.write"],
    });
    const started = (await flow.authorize(await newDeviceKey())).body;
    const res = await flow.approve(
      started.user_code,
      { organizationId: orgId, owner: { type: "user", userId: adminId } },
      admin
    );
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("device_owner_not_member");
  });

  it("lists every active organization to a global admin, narrowed by search", async () => {
    const admin = await getTestPrincipalToken({
      permissions: ["tereo.devices.write"],
    });
    const started = (await flow.authorize(await newDeviceKey())).body;
    const view = await flow.view(
      started.user_code,
      admin,
      `?search=${encodeURIComponent(otherOrgLabel)}`
    );
    expect(view.status).toBe(200);
    expect(view.body.organizations).toEqual([
      expect.objectContaining({
        id: otherOrgId,
        maySelfEnrol: false,
        mayEnrolOthers: true,
      }),
    ]);
    const approved = await flow.approve(
      started.user_code,
      { organizationId: otherOrgId, owner: { type: "organization" } },
      admin
    );
    expect(approved.status).toBe(200);
  });
});

describe("a device escalating to administration", () => {
  it("refuses a provisioned default role that grants a global-only permission", async () => {
    await expect(
      provisionDeviceService({ defaultRoles: ["admin"] })
    ).rejects.toThrow(/defaultRoles/);
  });
});

describe("the device's own service subscribing to device events", () => {
  it("subscribes through the API without tereo.devices.read", async () => {
    const token = await getTestPrincipalToken({
      userId: service.accountUserId,
      organizationId: orgLabel,
      permissions: ["tereo.webhooks.write"],
    });
    const created = await call("POST", "/v1/webhooks/webhooks", token, {
      url: "https://example.com/hooks/devices",
      eventTypes: ["tereo.auth.device.enrolled", "tereo.auth.device.revoked"],
    });
    expect(created.status).toBe(201);

    const stranger = await getTestPrincipalToken({
      organizationId: orgLabel,
      permissions: ["tereo.webhooks.write"],
    });
    const refused = await call("POST", "/v1/webhooks/webhooks", stranger, {
      url: "https://example.com/hooks/devices",
      eventTypes: ["tereo.auth.device.enrolled"],
    });
    expect(refused.status).toBe(403);
  });
});
