// @module-tag int
// @module-tag auth
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emittedEvents } from "../../support/outboxLog.js";
import { BASE_URL } from "../../support/auth/constants.js";
import { prisma } from "../../../utils/db/prisma.js";
import { fetchJson } from "../../support/http.js";
import { randomUUID } from "crypto";
import { decodeJwt } from "jose";
import {
  ensureTestMembership,
  ensureTestOrganization,
  getTestPrincipalToken,
} from "../../support/principals.js";
import {
  DEVICE_CODE_GRANT,
  JWT_BEARER,
  clientAssertion,
  dpopCall,
  dpopProof,
  newDeviceKey,
  postForm,
  provisionDeviceService,
  registeredJwk,
  removeDeviceServices,
  rewindPoll,
  type DeviceKey,
  type DeviceService,
} from "../../support/devices.js";

let service: DeviceService;
let orgId: string;
const orgLabel = `devices-${randomUUID()}`;
const ownerId = randomUUID();
let ownerToken: string;

const authorize = async (key: DeviceKey, extra: Record<string, string> = {}) =>
  postForm(
    "/oauth/device-authorization",
    {
      client_id: service.enrolmentClientId,
      device_name: "build-box",
      device_description: "Ubuntu 24.04",
      ...extra,
    },
    { DPoP: await dpopProof(key, "POST", "/oauth/device-authorization") }
  );

const poll = async (key: DeviceKey, deviceCode: string) =>
  postForm(
    "/oauth/token",
    {
      grant_type: DEVICE_CODE_GRANT,
      device_code: deviceCode,
      client_id: service.enrolmentClientId,
    },
    { DPoP: await dpopProof(key, "POST", "/oauth/token") }
  );

const approve = (userCode: string, body: unknown, token = ownerToken) =>
  fetchJson(
    "POST",
    `${BASE_URL}/v1/account/device-approvals/${userCode}/approve`,
    token,
    body,
    { "Idempotency-Key": randomUUID() }
  );

const register = async (key: DeviceKey, initialToken: string, keys = [key]) =>
  dpopCall("POST", "/oauth/register", key, initialToken, {
    client_name: "build-box",
    jwks: { keys: keys.map(registeredJwk) },
    token_endpoint_auth_method: "private_key_jwt",
    grant_types: ["client_credentials"],
    software_id: "code-hq-agent",
    software_version: "1.2.3",
  });

const deviceToken = async (
  key: DeviceKey,
  clientId: string,
  jti: string = randomUUID()
) =>
  postForm("/oauth/token", {
    grant_type: "client_credentials",
    client_assertion_type: JWT_BEARER,
    client_assertion: await clientAssertion(key, clientId, { jti }),
  });

/** Enrols a device for the owner through the whole flow. */
const enrol = async (key: DeviceKey) => {
  const started = await authorize(key);
  expect(started.status).toBe(200);
  const approved = await approve(started.body.user_code, {
    organizationId: orgId,
    owner: { type: "user", userId: ownerId },
  });
  expect(approved.status).toBe(200);
  const issued = await poll(key, started.body.device_code);
  expect(issued.status).toBe(200);
  const registered = await register(key, issued.body.access_token);
  expect(registered.status).toBe(201);
  return registered.body;
};

beforeAll(async () => {
  service = await provisionDeviceService();
  orgId = await ensureTestOrganization(orgLabel);
  await ensureTestMembership(ownerId, orgLabel);
  ownerToken = await getTestPrincipalToken({
    userId: ownerId,
    permissions: [],
  });
});

afterAll(async () => {
  await removeDeviceServices([service]);
});

describe("device enrolment", () => {
  it("enrols a device a person approves, and issues it tokens", async () => {
    const key = await newDeviceKey();
    const started = await authorize(key);
    expect(started.status).toBe(200);
    expect(started.body).toMatchObject({
      user_code: expect.stringMatching(
        /^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/
      ),
      verification_uri: expect.stringMatching(/\/device$/),
      expires_in: 600,
      interval: 5,
    });
    const { device_code: deviceCode, user_code: userCode } = started.body;

    const pending = await poll(key, deviceCode);
    expect(pending.body.error).toBe("authorization_pending");
    const tooSoon = await poll(key, deviceCode);
    expect(tooSoon.body.error).toBe("slow_down");

    const view = await fetchJson(
      "GET",
      `${BASE_URL}/v1/account/device-approvals/${userCode.toLowerCase()}`,
      ownerToken
    );
    expect(view.status).toBe(200);
    expect(view.body).toMatchObject({
      deviceName: "build-box",
      deviceDescription: "Ubuntu 24.04",
      reenrolment: null,
      organizations: [{ id: orgId, maySelfEnrol: true, mayEnrolOthers: false }],
    });

    expect(
      (
        await approve(userCode, {
          organizationId: orgId,
          owner: { type: "organization" },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await approve(userCode, {
          organizationId: orgId,
          owner: { type: "user", userId: ownerId },
        })
      ).status
    ).toBe(200);

    // Another key cannot collect the approval.
    const other = await newDeviceKey();
    await rewindPoll(deviceCode);
    expect((await poll(other, deviceCode)).body.error).toBe("invalid_grant");

    await rewindPoll(deviceCode);
    const issued = await poll(key, deviceCode);
    expect(issued.status).toBe(200);
    expect(issued.body).toMatchObject({
      token_type: "DPoP",
      scope: "tereo:device-registration",
      expires_in: 300,
    });
    expect((await poll(key, deviceCode)).body.error).toBe("invalid_grant");

    // The initial access token is good only at /oauth/register.
    const asBearer = await fetchJson(
      "GET",
      `${BASE_URL}/v1/account/me`,
      issued.body.access_token
    );
    expect(asBearer.status).toBe(401);

    const registered = await register(key, issued.body.access_token);
    expect(registered.status).toBe(201);
    const { client_id: clientId, tereo_device_id: deviceId } = registered.body;
    expect(registered.body).toMatchObject({
      token_endpoint_auth_method: "private_key_jwt",
      grant_types: ["client_credentials"],
      registration_client_uri: `${BASE_URL}/oauth/register/${clientId}`,
      software_id: "code-hq-agent",
    });
    expect((await register(key, issued.body.access_token)).status).toBe(401);

    const jti = randomUUID();
    const token = await deviceToken(key, clientId, jti);
    expect(token.status).toBe(200);
    const claims = decodeJwt(token.body.access_token);
    expect(claims).toMatchObject({
      sub: clientId,
      client_id: clientId,
      org_id: orgId,
      aud: service.slug,
      tereo_device: {
        id: deviceId,
        service: service.slug,
        owner: { type: "user", id: ownerId },
      },
    });
    expect(token.body.expires_in).toBe(600);
    // A replayed assertion is refused.
    expect((await deviceToken(key, clientId, jti)).status).toBe(401);

    const me = await fetchJson(
      "GET",
      `${BASE_URL}/v1/account/me`,
      token.body.access_token
    );
    expect(me.status).toBe(200);

    const enrolled = await emittedEvents(
      deviceId,
      "tereo.auth.device.enrolled"
    );
    expect(enrolled).toHaveLength(1);
    expect(enrolled[0]).toMatchObject({
      organizationId: orgId,
      data: {
        deviceId,
        clientId,
        serviceId: service.id,
        owner: { type: "user", id: ownerId },
        status: "active",
      },
    });

    const device = await prisma.device.findUniqueOrThrow({
      where: { id: deviceId },
      include: { user: true },
    });
    expect(device.user.userType).toBe("device");
    expect(device.lastSeenAt).not.toBeNull();
  });

  it("holds the device to its own organization's roles", async () => {
    const key = await newDeviceKey();
    const { tereo_device_id: deviceId } = await enrol(key);
    const device = await prisma.device.findUniqueOrThrow({
      where: { id: deviceId },
    });
    const roles = await prisma.userRole.findMany({
      where: { userId: device.userId },
    });
    expect(roles.map((r) => r.organizationId)).toEqual([orgId]);

    const admin = await getTestPrincipalToken({
      permissions: ["tereo.users.write", "tereo.users.read"],
    });
    const global = await fetchJson(
      "PUT",
      `${BASE_URL}/v1/admin/users/${device.userId}/roles`,
      admin,
      { roleIds: [roles[0].roleId] },
      { "If-Match": "*" }
    );
    expect(global.status).toBe(400);
    expect(global.body.error).toBe("device_role_scope");

    const listed = await fetchJson(
      "GET",
      `${BASE_URL}/v1/admin/users?filter[id]=${device.userId}`,
      admin
    );
    expect(listed.body.data).toEqual([]);
    const withDevices = await fetchJson(
      "GET",
      `${BASE_URL}/v1/admin/users?filter[id]=${device.userId}&includeDevices=true`,
      admin
    );
    expect(withDevices.body.data).toHaveLength(1);
  });

  it("keeps redirect URIs and wildcards off a device's client", async () => {
    const key = await newDeviceKey();
    const { tereo_device_id: deviceId } = await enrol(key);
    const device = await prisma.device.findUniqueOrThrow({
      where: { id: deviceId },
    });
    const admin = await getTestPrincipalToken({
      permissions: ["tereo.clients.admin"],
    });
    const patched = await fetchJson(
      "PATCH",
      `${BASE_URL}/v1/admin/clients/${device.clientId}`,
      admin,
      { wildcardRedirectUris: true },
      { "If-Match": "*" }
    );
    expect(patched.status).toBe(409);
    const client = await prisma.oAuthClient.findUniqueOrThrow({
      where: { id: device.clientId },
    });
    expect(client.wildcardRedirectUris).toBe(false);
    expect(client.redirectUris).toEqual([]);
  });

  it("rotates keys and keeps the previous registration token until the new one is used", async () => {
    const key = await newDeviceKey();
    const registered = await enrol(key);
    const path = `/oauth/register/${registered.client_id}`;
    const first = registered.registration_access_token;

    const read = await dpopCall("GET", path, key, first);
    expect(read.status).toBe(200);
    const second = read.body.registration_access_token;
    // The response could have been lost: the first token still works.
    const retry = await dpopCall("GET", path, key, first);
    expect(retry.status).toBe(200);
    const third = retry.body.registration_access_token;
    expect(third).not.toBe(second);

    const next = await newDeviceKey("ES384");
    const rotated = await dpopCall("PUT", path, key, third, {
      client_id: registered.client_id,
      client_name: "build-box",
      jwks: { keys: [registeredJwk(key), registeredJwk(next)] },
      token_endpoint_auth_method: "private_key_jwt",
      grant_types: ["client_credentials"],
    });
    expect(rotated.status).toBe(200);
    expect(rotated.body.jwks.keys).toHaveLength(2);
    // The token used before the one just used is now dead.
    expect((await dpopCall("GET", path, key, first)).status).toBe(401);

    const dropped = await dpopCall(
      "PUT",
      path,
      next,
      rotated.body.registration_access_token,
      {
        client_name: "build-box",
        jwks: { keys: [registeredJwk(next)] },
        token_endpoint_auth_method: "private_key_jwt",
        grant_types: ["client_credentials"],
      }
    );
    expect(dropped.status).toBe(200);
    expect((await deviceToken(key, registered.client_id)).status).toBe(401);
    expect((await deviceToken(next, registered.client_id)).status).toBe(200);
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
    expect((await deviceToken(next, registered.client_id)).status).toBe(400);
    const [revoked] = await emittedEvents(
      registered.tereo_device_id,
      "tereo.auth.device.revoked"
    );
    expect(revoked.data).toMatchObject({ status: "revoked", reason: "self" });
  });

  it("moves a device, which then re-enrols into the same identity", async () => {
    const key = await newDeviceKey();
    const registered = await enrol(key);
    const deviceId = registered.tereo_device_id;
    const orgAdminId = randomUUID();
    await ensureTestMembership(orgAdminId, orgLabel);
    await prisma.organizationMember.update({
      where: {
        organizationId_userId: { organizationId: orgId, userId: orgAdminId },
      },
      data: { memberRole: "admin" },
    });
    const orgAdmin = await getTestPrincipalToken({
      userId: orgAdminId,
      permissions: [],
    });

    const moved = await fetchJson(
      "POST",
      `${BASE_URL}/v1/admin/devices/${deviceId}/move`,
      orgAdmin,
      { owner: { type: "organization" }, history: "purge" },
      { "Idempotency-Key": randomUUID() }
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
      from: { type: "user", id: ownerId },
      to: { type: "organization", id: orgId },
      history: "purge",
      reenrolmentRequired: true,
    });
    expect((await deviceToken(key, registered.client_id)).status).toBe(401);

    // Its owner is now the organization: only its admin may re-enrol it.
    const newKey = await newDeviceKey();
    const started = await authorize(newKey, { device_id: deviceId });
    expect(started.status).toBe(200);
    expect((await approve(started.body.user_code, {})).status).toBe(403);
    const view = await fetchJson(
      "GET",
      `${BASE_URL}/v1/account/device-approvals/${started.body.user_code}`,
      orgAdmin
    );
    expect(view.body.reenrolment).toMatchObject({ id: deviceId });
    expect((await approve(started.body.user_code, {}, orgAdmin)).status).toBe(
      200
    );
    const issued = await poll(newKey, started.body.device_code);
    const again = await register(newKey, issued.body.access_token);
    expect(again.status).toBe(201);
    expect(again.body.client_id).toBe(registered.client_id);
    expect(again.body.tereo_device_id).toBe(deviceId);
    const token = await deviceToken(newKey, registered.client_id);
    expect(token.status).toBe(200);
    expect(decodeJwt(token.body.access_token).tereo_device).toMatchObject({
      owner: { type: "organization", id: orgId },
    });
    expect(
      await emittedEvents(deviceId, "tereo.auth.device.reenrolled")
    ).toHaveLength(1);
  });

  it("stops issuing tokens once the owner leaves the organization", async () => {
    const memberId = randomUUID();
    await ensureTestMembership(memberId, orgLabel);
    const memberToken = await getTestPrincipalToken({
      userId: memberId,
      permissions: [],
    });
    const key = await newDeviceKey();
    const started = await authorize(key);
    await approve(
      started.body.user_code,
      { organizationId: orgId, owner: { type: "user", userId: memberId } },
      memberToken
    );
    const issued = await poll(key, started.body.device_code);
    const registered = (await register(key, issued.body.access_token)).body;
    const token = await deviceToken(key, registered.client_id);
    expect(token.status).toBe(200);

    await prisma.organizationMember.delete({
      where: {
        organizationId_userId: { organizationId: orgId, userId: memberId },
      },
    });
    const refused = await deviceToken(key, registered.client_id);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe("unauthorized_client");
  });

  it("lists, renames and revokes the owner's own devices", async () => {
    const key = await newDeviceKey();
    const { tereo_device_id: deviceId, client_id: clientId } = await enrol(key);
    const list = await fetchJson(
      "GET",
      `${BASE_URL}/v1/account/devices?includeTotal=true`,
      ownerToken
    );
    expect(list.status).toBe(200);
    expect(list.body.data.map((d: { id: string }) => d.id)).toContain(deviceId);

    const res = await fetch(`${BASE_URL}/v1/account/devices/${deviceId}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const etag = res.headers.get("etag")!;
    const renamed = await fetchJson(
      "PATCH",
      `${BASE_URL}/v1/account/devices/${deviceId}`,
      ownerToken,
      { name: "renamed" },
      { "If-Match": etag }
    );
    expect(renamed.status).toBe(200);
    expect(renamed.body.name).toBe("renamed");

    const revoked = await fetchJson(
      "POST",
      `${BASE_URL}/v1/account/devices/${deviceId}/revoke`,
      ownerToken,
      undefined,
      { "Idempotency-Key": randomUUID() }
    );
    expect(revoked.status).toBe(200);
    expect(revoked.body).toMatchObject({
      status: "revoked",
      statusReason: "owner",
    });
    expect((await deviceToken(key, clientId)).status).toBe(400);

    const stranger = await getTestPrincipalToken({ permissions: [] });
    expect(
      (
        await fetchJson(
          "GET",
          `${BASE_URL}/v1/account/devices/${deviceId}`,
          stranger
        )
      ).status
    ).toBe(404);
  });

  it("refuses device authorization without a DPoP proof or for an unknown client", async () => {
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
    expect(meta.body.grant_types_supported).toContain(DEVICE_CODE_GRANT);
    expect(meta.body.token_endpoint_auth_methods_supported).toContain(
      "private_key_jwt"
    );
  });
});
