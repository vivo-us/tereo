// @module-tag int
// @module-tag auth
// @module-tag job
import { processDeviceExpiryTick } from "../../jobs/deviceExpiry.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ensureTestOrganization } from "../support/principals.js";
import { emittedEvents } from "../support/outboxLog.js";
import { prisma } from "../../utils/db/prisma.js";
import { randomUUID } from "crypto";
import {
  coreCall,
  deviceFlow,
  newDeviceKey,
  newMember,
  provisionDeviceService,
  removeDeviceServices,
  type DeviceService,
} from "../support/devices.js";

const DAY_MS = 24 * 60 * 60 * 1000;
let service: DeviceService;
let flow: ReturnType<typeof deviceFlow>;
let orgId: string;
const orgLabel = `devices-expiry-${randomUUID()}`;

const enrolled = async () => {
  const owner = await newMember(orgLabel);
  const orgAdmin = await newMember(orgLabel, "admin");
  const result = await flow.enrolWithToken(owner.token, orgId, {
    type: "user",
    userId: owner.userId,
  });
  return { owner, orgAdmin, ...result };
};

const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);

beforeAll(async () => {
  service = await provisionDeviceService({ idleExpiryDays: 30 });
  flow = deviceFlow(service);
  orgId = await ensureTestOrganization(orgLabel);
});

afterAll(async () => {
  await removeDeviceServices([service]);
});

describe("processDeviceExpiryTick", () => {
  it("sends a device unseen past idleExpiryDays back to enrolment, and leaves a recent one", async () => {
    const idle = await enrolled();
    const recent = await enrolled();
    await prisma.device.update({
      where: { id: idle.device.id },
      data: { lastSeenAt: daysAgo(31) },
    });

    await processDeviceExpiryTick();

    const [idleRow, recentRow] = await Promise.all([
      prisma.device.findUniqueOrThrow({ where: { id: idle.device.id } }),
      prisma.device.findUniqueOrThrow({ where: { id: recent.device.id } }),
    ]);
    expect(idleRow).toMatchObject({
      status: "reenrolment_required",
      statusReason: "idle",
      keys: [],
    });
    expect(recentRow.status).toBe("active");
    const [expired] = await emittedEvents(
      idle.device.id,
      "tereo.auth.device.expired"
    );
    expect(expired.data).toMatchObject({
      status: "reenrolment_required",
      reason: "idle",
    });
    const refused = await flow.deviceToken(idle.key, idle.registered.client_id);
    expect(refused.status).toBe(400);
    expect(refused.body.tereo_device_status).toBe("reenrolment_required");
  });

  it("counts a re-enrolled device's idle time from its re-enrolment", async () => {
    const { device, orgAdmin } = await enrolled();
    await prisma.device.update({
      where: { id: device.id },
      data: { createdAt: daysAgo(60), lastSeenAt: daysAgo(40) },
    });
    await processDeviceExpiryTick();

    const key = await newDeviceKey();
    const started = (await flow.authorize(key, { device_id: device.id })).body;
    expect(
      (await flow.approve(started.user_code, {}, orgAdmin.token)).status
    ).toBe(200);
    const issued = await flow.poll(key, started.device_code);
    expect((await flow.register(key, issued.body.access_token)).status).toBe(
      201
    );

    await processDeviceExpiryTick();
    const row = await prisma.device.findUniqueOrThrow({
      where: { id: device.id },
    });
    expect(row.status).toBe("active");
    expect(row.lastSeenAt!.getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it("leaves a revoked device alone", async () => {
    const { owner, device } = await enrolled();
    await coreCall(
      "POST",
      `/v1/account/devices/${device.id}/revoke`,
      owner.token
    );
    await prisma.device.update({
      where: { id: device.id },
      data: { lastSeenAt: daysAgo(90) },
    });
    await processDeviceExpiryTick();
    const row = await prisma.device.findUniqueOrThrow({
      where: { id: device.id },
    });
    expect(row.status).toBe("revoked");
  });
});
