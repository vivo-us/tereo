// @module-tag int
// @module-tag auth
// @module-tag race
import { ensureTestOrganization } from "../../support/principals.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "crypto";
import {
  deviceFlow,
  dpopCall,
  newDeviceKey,
  newMember,
  provisionDeviceService,
  removeDeviceServices,
  type DeviceService,
} from "../../support/devices.js";

let service: DeviceService;
let flow: ReturnType<typeof deviceFlow>;
let orgId: string;
const orgLabel = `devices-races-${randomUUID()}`;

beforeAll(async () => {
  service = await provisionDeviceService({ maxPerOwner: 1 });
  flow = deviceFlow(service);
  orgId = await ensureTestOrganization(orgLabel);
});

afterAll(async () => {
  await removeDeviceServices([service]);
});

describe("concurrent user-code guesses", () => {
  it("let through no more wrong codes than the limit", async () => {
    const guesser = await newMember(orgLabel);
    const codes = Array.from(
      { length: 20 },
      (_, i) => `BCDF-GHJ${"BCDFGHJKLMNPQRSTVWXZ"[i]}`
    );
    const results = await Promise.all(
      codes.map((code) => flow.view(code, guesser.token))
    );
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 404)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(10);
  });
});

describe("concurrent approvals for one owner", () => {
  it("approve no more devices than maxPerOwner", async () => {
    const owner = await newMember(orgLabel);
    const started = await Promise.all(
      [0, 1, 2].map(
        async () => (await flow.authorize(await newDeviceKey())).body
      )
    );
    const results = await Promise.all(
      started.map((s) =>
        flow.approve(
          s.user_code,
          {
            organizationId: orgId,
            owner: { type: "user", userId: owner.userId },
          },
          owner.token
        )
      )
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409, 409]);
  });
});

describe("concurrent use of one registration access token", () => {
  it("answers both; the first new token used ends the other", async () => {
    const owner = await newMember(orgLabel);
    const key = await newDeviceKey();
    const registered = await flow.enrol(key, owner.token, orgId, {
      type: "user",
      userId: owner.userId,
    });
    const path = `/oauth/register/${registered.client_id}`;
    const [a, b] = await Promise.all([
      dpopCall("GET", path, key, registered.registration_access_token),
      dpopCall("GET", path, key, registered.registration_access_token),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const tokens = [
      a.body.registration_access_token,
      b.body.registration_access_token,
    ];
    // The first new token used wins; the other is then refused.
    const first = await dpopCall("GET", path, key, tokens[0]);
    expect(first.status).toBe(200);
    expect((await dpopCall("GET", path, key, tokens[1])).status).toBe(401);
  });
});
