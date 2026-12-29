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
  JWT_BEARER,
  clientAssertion,
  coreCall,
  deviceFlow,
  newDeviceKey,
  postForm,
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

/** A device of a fresh owner in the organization, with its access token. */
const enrolledDevice = async () => {
  const owner = await newMember(orgLabel);
  const enrolled = await flow.enrolWithToken(owner.token, orgId, {
    type: "user",
    userId: owner.userId,
  });
  return { owner, ...enrolled };
};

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

describe("a device joining another organization", () => {
  it("refuses an invite addressed to a device's user", async () => {
    const { device } = await enrolledDevice();
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: device.userId },
    });
    const otherAdmin = await newMember(otherOrgLabel, "owner");
    const invited = await call(
      "POST",
      `/v1/admin/organizations/${otherOrgId}/invites`,
      otherAdmin.token,
      { email: user.email, role: "member" }
    );
    expect(invited.status).toBe(409);
    expect(invited.body.error).toBe("device_not_allowed");
  });

  it("refuses a device's token on the invitation routes", async () => {
    const { accessToken } = await enrolledDevice();
    const listed = await call(
      "GET",
      "/v1/account/organization-invites",
      accessToken
    );
    expect(listed.status).toBe(403);
    expect(listed.body.error).toBe("device_not_allowed");
  });
});

describe("a device's token on the account routes", () => {
  it("reads its own profile", async () => {
    const { accessToken, device } = await enrolledDevice();
    const me = await call("GET", "/v1/account/me", accessToken);
    expect(me.status).toBe(200);
    expect(me.body.id).toBe(device.userId);
  });

  it.each([
    ["GET", "/v1/account/sessions"],
    ["GET", "/v1/account/organizations"],
    ["GET", "/v1/account/devices"],
    ["GET", "/v1/account/identities"],
    ["GET", "/v1/account/service"],
    ["POST", "/v1/account/password"],
    ["GET", "/v1/account/device-approvals/BCDF-GHJK"],
  ])("refuses %s %s with 403 device_not_allowed", async (method, path) => {
    const { accessToken } = await enrolledDevice();
    const res = await call(
      method,
      path,
      accessToken,
      method === "POST" ? {} : undefined
    );
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("device_not_allowed");
  });
});

describe("a device reading its organization", () => {
  it("is refused the organization and its members", async () => {
    const { accessToken } = await enrolledDevice();
    const org = await call(
      "GET",
      `/v1/admin/organizations/${orgId}`,
      accessToken
    );
    expect(org.status).toBe(403);
    expect(org.body.error).toBe("forbidden");
    const members = await call(
      "GET",
      `/v1/admin/organizations/${orgId}/members`,
      accessToken
    );
    expect(members.status).toBe(403);
    expect(members.body.error).toBe("forbidden");
  });
});

describe("a device escalating to administration", () => {
  it.each([
    ["/v1/admin/users"],
    ["/v1/admin/devices"],
    ["/v1/admin/roles"],
    ["/v1/admin/clients"],
  ])("is refused GET %s", async (path) => {
    const { accessToken } = await enrolledDevice();
    const res = await call("GET", path, accessToken);
    expect(res.status).toBe(403);
  });

  it("gets no administrative permission from an org role that grants one", async () => {
    const { device, key, registered } = await enrolledDevice();
    const adminRole = await prisma.role.findFirstOrThrow({
      where: { name: "admin", serviceId: { not: null } },
    });
    const orgAdmin = await newMember(orgLabel, "admin", [
      "tereo.roles.read",
      "tereo.users.admin",
    ]);
    // Granted in the organization, a role's global-only permissions count
    // for no one; for a device they are refused outright or ignored.
    await call(
      "PUT",
      `/v1/admin/organizations/${orgId}/members/${device.userId}/roles`,
      orgAdmin.token,
      { roleIds: [adminRole.id] }
    );
    const token = await flow.deviceToken(key, registered.client_id);
    const users = await call("GET", "/v1/admin/users", token.body.access_token);
    expect(users.status).toBe(403);
  });

  it("gets no permission from scopes it asks for", async () => {
    const { key, registered } = await enrolledDevice();
    const token = (
      await postForm("/oauth/token", {
        grant_type: "client_credentials",
        scope: "core:admin core:account",
        client_assertion_type: JWT_BEARER,
        client_assertion: await clientAssertion(key, registered.client_id),
      })
    ).body;
    expect(token.scope).toBe("");
    const users = await call("GET", "/v1/admin/users", token.access_token);
    expect(users.status).toBe(403);
  });

  it("refuses a provisioned default role that grants a global-only permission", async () => {
    await expect(
      provisionDeviceService({ defaultRoles: ["admin"] })
    ).rejects.toThrow(/defaultRoles/);
  });

  it("refuses a change to a device's member tier", async () => {
    const { device } = await enrolledDevice();
    const orgOwner = await newMember(orgLabel, "owner");
    const promoted = await call(
      "PATCH",
      `/v1/admin/organizations/${orgId}/members/${device.userId}`,
      orgOwner.token,
      { memberRole: "admin" }
    );
    expect(promoted.status).toBe(400);
    expect(promoted.body.error).toBe("device_member");
  });

  it("refuses a device as a group member", async () => {
    const { device } = await enrolledDevice();
    const admin = await getTestPrincipalToken({
      permissions: ["tereo.groups.write", "tereo.groups.read"],
    });
    const suffix = randomUUID().slice(0, 8);
    const group = await call("POST", "/v1/admin/groups", admin, {
      name: `devices ${suffix}`,
      slug: `devices-${suffix}`,
      organizationId: orgId,
    });
    expect(group.status).toBe(201);
    const added = await call(
      "POST",
      `/v1/admin/groups/${group.body.id}/members`,
      admin,
      { userIds: [device.userId] }
    );
    expect(added.status).toBe(409);
    expect(added.body.error).toBe("service_account_not_allowed");
  });
});

describe("devices of another owner or organization", () => {
  it("answers 404 for another person's device on the account routes", async () => {
    const { registered } = await enrolledDevice();
    const stranger = await newMember(orgLabel);
    const path = `/v1/account/devices/${registered.tereo_device_id}`;
    expect((await call("GET", path, stranger.token)).status).toBe(404);
    expect(
      (await call("PATCH", path, stranger.token, { name: "mine" })).status
    ).toBe(404);
    expect((await call("POST", `${path}/revoke`, stranger.token)).status).toBe(
      404
    );
  });

  it("answers 404 for another organization's device to an org admin", async () => {
    const { registered } = await enrolledDevice();
    const otherAdmin = await newMember(otherOrgLabel, "admin");
    const path = `/v1/admin/devices/${registered.tereo_device_id}`;
    const read = await call("GET", path, otherAdmin.token);
    expect(read.status).toBe(404);
    const revoked = await call("POST", `${path}/revoke`, otherAdmin.token);
    expect(revoked.status).toBe(404);
    const listed = await call(
      "GET",
      `/v1/admin/devices?filter[organizationId]=${orgId}`,
      otherAdmin.token
    );
    expect(listed.status).toBe(403);
  });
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

  it("refuses a device approving devices", async () => {
    const { accessToken } = await enrolledDevice();
    const started = (await flow.authorize(await newDeviceKey())).body;
    const res = await flow.approve(
      started.user_code,
      { organizationId: orgId, owner: { type: "organization" } },
      accessToken
    );
    expect(res.status).toBe(403);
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
