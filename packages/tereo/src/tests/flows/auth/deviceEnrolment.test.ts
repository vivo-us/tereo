// @module-tag int
// @module-tag auth
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emittedEvents } from "../../support/outboxLog.js";
import { BASE_URL } from "../../support/auth/constants.js";
import { prisma } from "../../../utils/db/prisma.js";
import { fetchJson } from "../../support/http.js";
import { createHash, randomUUID } from "crypto";
import { decodeJwt } from "jose";
import {
  ensureTestOrganization,
  getTestPrincipalToken,
} from "../../support/principals.js";
import {
  coreCall,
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

const call = coreCall;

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

  it("issues a single-use initial access token that only registration takes", async () => {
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

    expect((await flow.register(key, issued.body.access_token)).status).toBe(
      201
    );
    const reused = await flow.register(key, issued.body.access_token);
    expect(reused.status).toBe(401);
    expect(reused.body.error).toBe("invalid_token");
  });
});

describe("registration and tokens", () => {
  it("registers the device, and issues it tokens naming it", async () => {
    const owner = await newMember(orgLabel);
    const key = await newDeviceKey();
    const registered = await flow.enrol(key, owner.token, orgId, {
      type: "user",
      userId: owner.userId,
    });
    const { client_id: clientId, tereo_device_id: deviceId } = registered;
    expect(registered).toMatchObject({
      token_endpoint_auth_method: "private_key_jwt",
      grant_types: ["client_credentials"],
      registration_client_uri: `${BASE_URL}/oauth/register/${clientId}`,
      software_id: "code-hq-agent",
    });

    const token = await flow.deviceToken(key, clientId);
    expect(token.status).toBe(200);
    expect(token.body.expires_in).toBe(600);
    expect(decodeJwt(token.body.access_token)).toMatchObject({
      sub: clientId,
      client_id: clientId,
      org_id: orgId,
      aud: service.slug,
      tereo_device: {
        id: deviceId,
        service: service.slug,
        owner: { type: "user", id: owner.userId },
      },
    });

    const device = await prisma.device.findUniqueOrThrow({
      where: { id: deviceId },
      include: { user: true },
    });
    expect(device.user.userType).toBe("device");
    expect(device.lastSeenAt).not.toBeNull();
  });

  it("emits enrolled with the device and its owner", async () => {
    const owner = await newMember(orgLabel);
    const { registered } = await flow.enrolWithToken(owner.token, orgId, {
      type: "user",
      userId: owner.userId,
    });
    const enrolled = await emittedEvents(
      registered.tereo_device_id,
      "tereo.auth.device.enrolled"
    );
    expect(enrolled).toHaveLength(1);
    expect(enrolled[0]).toMatchObject({
      organizationId: orgId,
      data: {
        deviceId: registered.tereo_device_id,
        clientId: registered.client_id,
        serviceId: service.id,
        owner: { type: "user", id: owner.userId },
        status: "active",
      },
    });
  });

  it("refuses a replayed client assertion", async () => {
    const owner = await newMember(orgLabel);
    const key = await newDeviceKey();
    const { client_id: clientId } = await flow.enrol(key, owner.token, orgId, {
      type: "user",
      userId: owner.userId,
    });
    const jti = randomUUID();
    expect((await flow.deviceToken(key, clientId, jti)).status).toBe(200);
    const replayed = await flow.deviceToken(key, clientId, jti);
    expect(replayed.status).toBe(401);
    expect(replayed.body.error).toBe("invalid_client");
  });

  it("refuses a device's DPoP-scheme credentials on core's API", async () => {
    const owner = await newMember(orgLabel);
    const { accessToken, key } = await flow.enrolWithToken(owner.token, orgId, {
      type: "user",
      userId: owner.userId,
    });
    const res = await fetch(`${BASE_URL}/v1/account/me`, {
      headers: {
        Authorization: `DPoP ${accessToken}`,
        DPoP: await dpopProof(key, "GET", "/v1/account/me", accessToken),
      },
    });
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("invalid_token");
  });

  it("advertises device enrolment in discovery", async () => {
    const meta = await fetchJson(
      "GET",
      `${BASE_URL}/.well-known/oauth-authorization-server`,
      null
    );
    expect(meta.body).toMatchObject({
      device_authorization_endpoint: `${BASE_URL}/oauth/device-authorization`,
      registration_endpoint: `${BASE_URL}/oauth/register`,
      dpop_signing_alg_values_supported: ["ES256", "ES384", "ES512"],
    });
    expect(meta.body.grant_types_supported).toContain(
      "urn:ietf:params:oauth:grant-type:device_code"
    );
    expect(meta.body.token_endpoint_auth_methods_supported).toContain(
      "private_key_jwt"
    );
  });
});

describe("the device's user and client", () => {
  it("holds the device to its own organization's roles", async () => {
    const owner = await newMember(orgLabel);
    const { device } = await flow.enrolWithToken(owner.token, orgId, {
      type: "user",
      userId: owner.userId,
    });
    const roles = await prisma.userRole.findMany({
      where: { userId: device.userId },
    });
    expect(roles.map((r) => r.organizationId)).toEqual([orgId]);

    const admin = await getTestPrincipalToken({
      permissions: ["tereo.users.write", "tereo.users.read"],
    });
    const global = await call(
      "PUT",
      `/v1/admin/users/${device.userId}/roles`,
      admin,
      { roleIds: [roles[0].roleId] }
    );
    expect(global.status).toBe(400);
    expect(global.body.error).toBe("device_role_scope");
  });

  it("leaves devices out of the users, members and clients lists unless asked or named by id", async () => {
    const owner = await newMember(orgLabel);
    const { device } = await flow.enrolWithToken(owner.token, orgId, {
      type: "user",
      userId: owner.userId,
    });
    const admin = await getTestPrincipalToken({
      permissions: ["tereo.users.read", "tereo.organizations.read"],
    });
    const clientAdmin = await getTestPrincipalToken({
      permissions: ["tereo.clients.admin"],
    });
    const ids = (body: { data: { id: string }[] }) =>
      body.data.map((u) => u.id);

    const users = await call("GET", "/v1/admin/users?limit=100", admin);
    expect(ids(users.body)).not.toContain(device.userId);
    // An id filter finds the user whatever it is.
    const byId = await call(
      "GET",
      `/v1/admin/users?filter[id]=${device.userId}`,
      admin
    );
    expect(ids(byId.body)).toEqual([device.userId]);

    const members = await call(
      "GET",
      `/v1/admin/organizations/${orgId}/members?limit=100`,
      admin
    );
    const memberIds = members.body.data.map(
      (m: { user: { id: string } }) => m.user.id
    );
    expect(memberIds).toContain(owner.userId);
    expect(memberIds).not.toContain(device.userId);
    const withDevices = await call(
      "GET",
      `/v1/admin/organizations/${orgId}/members?limit=100&includeDevices=true`,
      admin
    );
    expect(
      withDevices.body.data.map((m: { user: { id: string } }) => m.user.id)
    ).toContain(device.userId);

    const clientIds = async (query: string) =>
      (
        await call(
          "GET",
          `/v1/admin/clients?limit=20&sort=createdAt&sortDir=desc${query}`,
          clientAdmin
        )
      ).body.data.map((c: { id: string }) => c.id);
    expect(await clientIds("")).not.toContain(device.clientId);
    expect(await clientIds("&includeDevices=true")).toContain(device.clientId);
  });

  it("keeps redirect URIs and wildcards off a device's client", async () => {
    const owner = await newMember(orgLabel);
    const { device } = await flow.enrolWithToken(owner.token, orgId, {
      type: "user",
      userId: owner.userId,
    });
    const admin = await getTestPrincipalToken({
      permissions: ["tereo.clients.admin"],
    });
    const patched = await call(
      "PATCH",
      `/v1/admin/clients/${device.clientId}`,
      admin,
      { wildcardRedirectUris: true }
    );
    expect(patched.status).toBe(409);
    const client = await prisma.oAuthClient.findUniqueOrThrow({
      where: { id: device.clientId },
    });
    expect(client.wildcardRedirectUris).toBe(false);
    expect(client.redirectUris).toEqual([]);
  });
});

describe("the owner's own devices", () => {
  it("lists, renames and revokes them", async () => {
    const owner = await newMember(orgLabel);
    const { key, registered } = await flow.enrolWithToken(owner.token, orgId, {
      type: "user",
      userId: owner.userId,
    });
    const deviceId = registered.tereo_device_id;
    const list = await call(
      "GET",
      "/v1/account/devices?includeTotal=true",
      owner.token
    );
    expect(list.status).toBe(200);
    expect(list.body.data.map((d: { id: string }) => d.id)).toEqual([deviceId]);

    const res = await fetch(`${BASE_URL}/v1/account/devices/${deviceId}`, {
      headers: { Authorization: `Bearer ${owner.token}` },
    });
    const renamed = await fetchJson(
      "PATCH",
      `${BASE_URL}/v1/account/devices/${deviceId}`,
      owner.token,
      { name: "renamed" },
      { "If-Match": res.headers.get("etag")! }
    );
    expect(renamed.status).toBe(200);
    expect(renamed.body.name).toBe("renamed");

    const revoked = await call(
      "POST",
      `/v1/account/devices/${deviceId}/revoke`,
      owner.token
    );
    expect(revoked.status).toBe(200);
    expect(revoked.body).toMatchObject({
      status: "revoked",
      statusReason: "owner",
    });
    const refused = await flow.deviceToken(key, registered.client_id);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe("unauthorized_client");
  });

  it("stops issuing tokens once the owner is removed from the organization", async () => {
    const owner = await newMember(orgLabel);
    const orgAdmin = await newMember(orgLabel, "admin");
    const { key, registered, accessToken } = await flow.enrolWithToken(
      owner.token,
      orgId,
      { type: "user", userId: owner.userId }
    );

    const removed = await call(
      "DELETE",
      `/v1/admin/organizations/${orgId}/members/${owner.userId}`,
      orgAdmin.token
    );
    expect(removed.status).toBe(204);

    const refused = await flow.deviceToken(key, registered.client_id);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe("unauthorized_client");
    // The token it held ended with the owner's membership.
    const me = await fetchJson("GET", `${BASE_URL}/v1/account/me`, accessToken);
    expect(me.status).toBe(401);
  });
});
