// @module-tag int
// @module-tag auth
import { ensureTestOrganization } from "../../support/principals.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "crypto";
import {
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
