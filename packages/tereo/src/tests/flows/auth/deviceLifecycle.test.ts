// @module-tag int
// @module-tag auth
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTransaction } from "../../../utils/transaction.js";
import { SYSTEM_USER_ID } from "../../../definitions/index.js";
import { updateServiceTx } from "../../../utils/services.js";
import { emittedEvents } from "../../support/outboxLog.js";
import { BASE_URL } from "../../support/auth/constants.js";
import { prisma } from "../../../utils/db/prisma.js";
import { fetchJson } from "../../support/http.js";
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
const orgLabel = `devices-life-${randomUUID()}`;

const call = coreCall;

/** A device of a fresh owner in `label`'s organization, with its token. */
const enrolledDevice = async (label = orgLabel, id = orgId) => {
  const owner = await newMember(label);
  const enrolled = await flow.enrolWithToken(owner.token, id, {
    type: "user",
    userId: owner.userId,
  });
  return { owner, ...enrolled };
};

const expectRefused = async (
  res: { status: number; body: { error: string; error_description: string } },
  description: RegExp
) => {
  expect(res.status).toBe(400);
  expect(res.body.error).toBe("unauthorized_client");
  expect(res.body.error_description).toMatch(description);
};

/** Whether core still accepts the access token. */
const stillAccepted = async (accessToken: string) =>
  (await fetchJson("GET", `${BASE_URL}/v1/account/me`, accessToken)).status ===
  200;

beforeAll(async () => {
  service = await provisionDeviceService();
  flow = deviceFlow(service);
  orgId = await ensureTestOrganization(orgLabel);
});

afterAll(async () => {
  await removeDeviceServices([service]);
});

describe("token issue for a device that is not active", () => {
  it("refuses a revoked device", async () => {
    const { owner, key, registered } = await enrolledDevice();
    await call(
      "POST",
      `/v1/account/devices/${registered.tereo_device_id}/revoke`,
      owner.token
    );
    const refused = await flow.deviceToken(key, registered.client_id);
    await expectRefused(refused, /revoked/);
    expect(refused.body.tereo_device_status).toBe("revoked");
  });

  it("refuses a device sent back to enrolment, and ends its token", async () => {
    const { key, registered, accessToken } = await enrolledDevice();
    const admin = await getTestPrincipalToken({
      permissions: ["tereo.devices.write"],
    });
    const sent = await call(
      "POST",
      `/v1/admin/devices/${registered.tereo_device_id}/require-reenrolment`,
      admin
    );
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({
      status: "reenrolment_required",
      statusReason: "admin",
    });
    const refused = await flow.deviceToken(key, registered.client_id);
    await expectRefused(refused, /re-enrol/);
    expect(refused.body.tereo_device_status).toBe("reenrolment_required");
    expect(await stillAccepted(accessToken)).toBe(false);
  });
});

describe("token issue when what the device depends on ends", () => {
  it("refuses once the owner is deactivated, and ends the device's token", async () => {
    const { owner, key, registered, accessToken } = await enrolledDevice();
    const admin = await getTestPrincipalToken({
      permissions: ["tereo.users.write", "tereo.users.read"],
    });
    const deactivated = await call(
      "PATCH",
      `/v1/admin/users/${owner.userId}`,
      admin,
      { isActive: false }
    );
    expect(deactivated.status).toBe(200);
    expect(await stillAccepted(accessToken)).toBe(false);
    await expectRefused(
      await flow.deviceToken(key, registered.client_id),
      /owner/
    );
  });

  it("refuses once the organization is deactivated and archived", async () => {
    const label = `devices-life-archived-${randomUUID()}`;
    const id = await ensureTestOrganization(label);
    const { key, registered } = await enrolledDevice(label, id);
    const admin = await getTestPrincipalToken({
      permissions: ["tereo.organizations.write", "tereo.organizations.archive"],
    });
    const deactivated = await call(
      "PATCH",
      `/v1/admin/organizations/${id}`,
      admin,
      { isActive: false }
    );
    expect(deactivated.status).toBe(200);
    await expectRefused(
      await flow.deviceToken(key, registered.client_id),
      /organization/
    );
    const archived = await call(
      "POST",
      `/v1/admin/organizations/${id}/archive`,
      admin
    );
    expect(archived.status).toBe(204);
    await expectRefused(
      await flow.deviceToken(key, registered.client_id),
      /organization|owner/
    );
  });

  it("refuses once the service is deactivated, and ends its devices' tokens", async () => {
    const own = await provisionDeviceService();
    const ownFlow = deviceFlow(own);
    try {
      const owner = await newMember(orgLabel);
      const { key, registered, accessToken } = await ownFlow.enrolWithToken(
        owner.token,
        orgId,
        { type: "user", userId: owner.userId }
      );
      const row = await prisma.service.findUniqueOrThrow({
        where: { id: own.id },
      });
      await withTransaction((tx) =>
        updateServiceTx(
          tx,
          {
            id: own.id,
            name: row.name,
            isActive: true,
            client: { id: row.clientId! },
            accountUserId: own.accountUserId,
          },
          { isActive: false },
          { userId: SYSTEM_USER_ID, email: null }
        )
      );
      expect(await stillAccepted(accessToken)).toBe(false);
      await expectRefused(
        await ownFlow.deviceToken(key, registered.client_id),
        /service/
      );
    } finally {
      await removeDeviceServices([own]);
    }
  });
});

describe("moves", () => {
  it("moves a device to the organization, which then re-enrols into the same identity", async () => {
    const { owner, key, registered } = await enrolledDevice();
    const deviceId = registered.tereo_device_id;
    const orgAdmin = await newMember(orgLabel, "admin");

    const moved = await call(
      "POST",
      `/v1/admin/devices/${deviceId}/move`,
      orgAdmin.token,
      { owner: { type: "organization" }, history: "purge" }
    );
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({
      status: "reenrolment_required",
      statusReason: "moved",
      owner: { type: "organization", id: orgId },
      keys: [],
    });
    const [event] = await emittedEvents(deviceId, "tereo.auth.device.moved");
    expect(event.data).toMatchObject({
      from: { type: "user", id: owner.userId },
      to: { type: "organization", id: orgId },
      history: "purge",
      reenrolmentRequired: true,
      status: "reenrolment_required",
    });
    const refused = await flow.deviceToken(key, registered.client_id);
    expect(refused.status).toBe(400);
    expect(refused.body.tereo_device_status).toBe("reenrolment_required");

    // Its owner is now the organization: only its admin may re-enrol it.
    const newKey = await newDeviceKey();
    const started = (await flow.authorize(newKey, { device_id: deviceId }))
      .body;
    const byFormerOwner = await flow.approve(
      started.user_code,
      {},
      owner.token
    );
    expect(byFormerOwner.status).toBe(403);
    expect(
      (await flow.approve(started.user_code, {}, orgAdmin.token)).status
    ).toBe(200);
    const issued = await flow.poll(newKey, started.device_code);
    const again = await flow.register(newKey, issued.body.access_token);
    expect(again.status).toBe(201);
    expect(again.body.client_id).toBe(registered.client_id);
    expect(again.body.tereo_device_id).toBe(deviceId);
    expect(
      await emittedEvents(deviceId, "tereo.auth.device.reenrolled")
    ).toHaveLength(1);
  });

  it("keeps the key on a move to the organization with keepKey", async () => {
    const { key, registered } = await enrolledDevice();
    const orgAdmin = await newMember(orgLabel, "admin");
    const moved = await call(
      "POST",
      `/v1/admin/devices/${registered.tereo_device_id}/move`,
      orgAdmin.token,
      { owner: { type: "organization" }, history: "keep", keepKey: true }
    );
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ status: "active" });
    expect(moved.body.keys).toHaveLength(1);
    const [event] = await emittedEvents(
      registered.tereo_device_id,
      "tereo.auth.device.moved"
    );
    expect(event.data).toMatchObject({
      history: "keep",
      reenrolmentRequired: false,
      status: "active",
    });
    expect((await flow.deviceToken(key, registered.client_id)).status).toBe(
      200
    );
  });

  it("reports a device awaiting re-enrolment as still awaiting it after a keepKey move", async () => {
    const { registered } = await enrolledDevice();
    const orgAdmin = await newMember(orgLabel, "admin");
    const path = `/v1/admin/devices/${registered.tereo_device_id}`;
    await call("POST", `${path}/require-reenrolment`, orgAdmin.token);
    const moved = await call("POST", `${path}/move`, orgAdmin.token, {
      owner: { type: "organization" },
      history: "keep",
      keepKey: true,
    });
    expect(moved.status).toBe(200);
    expect(moved.body.status).toBe("reenrolment_required");
    const [event] = await emittedEvents(
      registered.tereo_device_id,
      "tereo.auth.device.moved"
    );
    expect(event.data).toMatchObject({
      reenrolmentRequired: true,
      status: "reenrolment_required",
    });
  });

  it("moves a device to another member, who must re-enrol it", async () => {
    const { registered } = await enrolledDevice();
    const orgAdmin = await newMember(orgLabel, "admin");
    const next = await newMember(orgLabel);
    const moved = await call(
      "POST",
      `/v1/admin/devices/${registered.tereo_device_id}/move`,
      orgAdmin.token,
      { owner: { type: "user", userId: next.userId }, history: "keep" }
    );
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({
      status: "reenrolment_required",
      owner: { type: "user", id: next.userId },
    });
  });
});

describe("re-enrolment", () => {
  /** A device moved to the organization, awaiting re-enrolment. */
  const awaitingReenrolment = async () => {
    const { registered } = await enrolledDevice();
    const orgAdmin = await newMember(orgLabel, "admin");
    await call(
      "POST",
      `/v1/admin/devices/${registered.tereo_device_id}/move`,
      orgAdmin.token,
      { owner: { type: "organization" }, history: "keep" }
    );
    return { deviceId: registered.tereo_device_id, orgAdmin };
  };

  it("tells the approver of other requests, and ends them on approval", async () => {
    const { deviceId, orgAdmin } = await awaitingReenrolment();
    const mine = await newDeviceKey();
    const theirs = await newDeviceKey();
    const a = (await flow.authorize(mine, { device_id: deviceId })).body;
    const b = (await flow.authorize(theirs, { device_id: deviceId })).body;

    const view = await flow.view(a.user_code, orgAdmin.token);
    expect(view.body.otherPendingRequests).toBe(1);
    expect(view.body.reenrolment).toMatchObject({ id: deviceId });

    expect((await flow.approve(a.user_code, {}, orgAdmin.token)).status).toBe(
      200
    );
    const other = await flow.poll(theirs, b.device_code);
    expect(other.body.error).toBe("access_denied");
  });

  it("refuses an initial access token a later approval replaced", async () => {
    const { deviceId, orgAdmin } = await awaitingReenrolment();
    const first = await newDeviceKey();
    const second = await newDeviceKey();
    const a = (await flow.authorize(first, { device_id: deviceId })).body;
    await flow.approve(a.user_code, {}, orgAdmin.token);
    const issuedA = await flow.poll(first, a.device_code);
    expect(issuedA.status).toBe(200);

    const b = (await flow.authorize(second, { device_id: deviceId })).body;
    await flow.approve(b.user_code, {}, orgAdmin.token);
    const issuedB = await flow.poll(second, b.device_code);

    const late = await flow.register(first, issuedA.body.access_token);
    expect(late.status).toBe(401);
    expect(late.body.error).toBe("invalid_token");
    expect(
      (await flow.register(second, issuedB.body.access_token)).status
    ).toBe(201);
  });

  it("refuses to register into a device that is active again", async () => {
    const { deviceId, orgAdmin } = await awaitingReenrolment();
    const key = await newDeviceKey();
    const a = (await flow.authorize(key, { device_id: deviceId })).body;
    await flow.approve(a.user_code, {}, orgAdmin.token);
    const issued = await flow.poll(key, a.device_code);
    await prisma.device.update({
      where: { id: deviceId },
      data: { status: "active", statusReason: null },
    });
    const res = await flow.register(key, issued.body.access_token);
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("invalid_token");
    expect(res.body.error_description).toMatch(/no longer awaits/);
  });
});
