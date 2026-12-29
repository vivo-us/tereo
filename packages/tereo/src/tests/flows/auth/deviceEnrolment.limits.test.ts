// @module-tag int
// @module-tag auth
import { ensureTestOrganization } from "../../support/principals.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "crypto";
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
const orgLabel = `devices-limits-${randomUUID()}`;

beforeAll(async () => {
  service = await provisionDeviceService({ maxPerOwner: 2 });
  flow = deviceFlow(service);
  orgId = await ensureTestOrganization(orgLabel);
});

afterAll(async () => {
  await removeDeviceServices([service]);
});

const startAndApprove = async (
  approver: string,
  owner: { type: "user"; userId: string } | { type: "organization" }
) => {
  const key = await newDeviceKey();
  const started = (await flow.authorize(key)).body;
  const res = await flow.approve(
    started.user_code,
    { organizationId: orgId, owner },
    approver
  );
  return { key, started, res };
};

describe("maxPerOwner", () => {
  it("counts approvals not yet registered", async () => {
    const owner = await newMember(orgLabel);
    const self = { type: "user" as const, userId: owner.userId };
    const first = await startAndApprove(owner.token, self);
    const second = await startAndApprove(owner.token, self);
    expect(first.res.status).toBe(200);
    expect(second.res.status).toBe(200);
    const third = await startAndApprove(owner.token, self);
    expect(third.res.status).toBe(409);
    expect(third.res.body.error).toBe("device_limit_reached");

    // Both approved devices register: each counted the other, not itself.
    for (const { key, started } of [first, second]) {
      const issued = await flow.poll(key, started.device_code);
      expect((await flow.register(key, issued.body.access_token)).status).toBe(
        201
      );
    }
  });

  it("frees a slot when a device is revoked", async () => {
    const owner = await newMember(orgLabel);
    const self = { type: "user" as const, userId: owner.userId };
    const a = await flow.enrol(await newDeviceKey(), owner.token, orgId, self);
    await flow.enrol(await newDeviceKey(), owner.token, orgId, self);
    expect((await startAndApprove(owner.token, self)).res.status).toBe(409);

    await coreCall(
      "POST",
      `/v1/account/devices/${a.tereo_device_id}/revoke`,
      owner.token
    );
    expect((await startAndApprove(owner.token, self)).res.status).toBe(200);
  });

  it("refuses a move to an owner at the limit", async () => {
    const full = await newMember(orgLabel);
    const other = await newMember(orgLabel);
    const orgAdmin = await newMember(orgLabel, "admin");
    for (let i = 0; i < 2; i++) {
      await flow.enrol(await newDeviceKey(), full.token, orgId, {
        type: "user",
        userId: full.userId,
      });
    }
    const moving = await flow.enrol(await newDeviceKey(), other.token, orgId, {
      type: "user",
      userId: other.userId,
    });
    const moved = await coreCall(
      "POST",
      `/v1/admin/devices/${moving.tereo_device_id}/move`,
      orgAdmin.token,
      { owner: { type: "user", userId: full.userId }, history: "keep" }
    );
    expect(moved.status).toBe(409);
    expect(moved.body.error).toBe("device_limit_reached");
  });
});

describe("wrong user codes", () => {
  it("refuses a caller past ten wrong codes, never counting a right one", async () => {
    const approver = await newMember(orgLabel);
    const right = (await flow.authorize(await newDeviceKey())).body.user_code;
    for (let i = 0; i < 9; i++) {
      expect((await flow.view("BCDF-GHJK", approver.token)).status).toBe(404);
    }
    for (let i = 0; i < 3; i++) {
      expect((await flow.view(right, approver.token)).status).toBe(200);
    }
    expect((await flow.view("BCDF-GHJK", approver.token)).status).toBe(404);
    const limited = await flow.view("BCDF-GHJK", approver.token);
    expect(limited.status).toBe(429);
    expect(limited.body.error).toBe("too_many_requests");
    // Past the limit, even a right code waits.
    expect((await flow.view(right, approver.token)).status).toBe(429);
  });
});
