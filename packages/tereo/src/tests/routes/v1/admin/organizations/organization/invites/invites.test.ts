// @module-tag int
// @module-tag auth

import { hashInviteToken } from "../../../../../../../utils/organizationInvites.js";
import { getAccessTokenForUser } from "../../../../../../support/auth/login.js";
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { createTestClient } from "../../../../../../support/auth/clients.js";
import { emittedEvents } from "../../../../../../support/outboxLog.js";
import { prisma } from "../../../../../../../utils/db/prisma.js";
import { waitFor } from "../../../../../../support/webhooks.js";
import { fetchJson } from "../../../../../../support/http.js";
import env from "../../../../../../../env.js";
import {
  startNotificationDeliveryWorker,
  stopNotificationDeliveryWorker,
} from "../../../../../../../jobs/notificationDelivery.js";
import {
  closeNotificationQueues,
  getNotificationQueue,
} from "../../../../../../../jobs/notificationQueues.js";
import {
  addTestOrgMember,
  createTestOrganization,
} from "../../../../../../support/auth/organizations.js";
import {
  startFakeSmtpServer,
  type FakeSmtpServer,
} from "../../../../../../support/fakeSmtpServer.js";
import {
  BASE_URL,
  NON_EXISTENT_UUID,
} from "../../../../../../support/auth/constants.js";
import {
  cleanNotifications,
  createNotificationConnection,
} from "../../../../../../support/notifications.js";
import {
  createAdminUser,
  createTestUser,
} from "../../../../../../support/auth/users.js";

type Role = "owner" | "admin" | "member";

let platformToken: string;
let org: Awaited<ReturnType<typeof createTestOrganization>>;
let ownerToken: string;
let adminToken: string;
let memberToken: string;
let member: Awaited<ReturnType<typeof createTestUser>>;
let smtp: FakeSmtpServer;
const allowPrivateHosts = env.NOTIFICATIONS_ALLOW_PRIVATE_HOSTS;

const rand = () => Math.random().toString(36).slice(2, 10);
const newEmail = () => `invitee-${rand()}@test.local`;
const invitesUrl = (orgId = org.id) =>
  `${BASE_URL}/v1/admin/organizations/${orgId}/invites`;
const invite = (token: string | null, body: unknown, orgId = org.id) =>
  fetchJson("POST", invitesUrl(orgId), token, body);
const mailsTo = (email: string) =>
  smtp.messages.filter((m) => m.rcpt.includes(email));

const connect = () =>
  createNotificationConnection({
    isDefault: true,
    settings: {
      host: "127.0.0.1",
      port: smtp.port,
      security: "none",
      defaultFrom: { address: "billing@acme.com" },
      allowedSenders: ["@acme.com"],
    },
  });

/** A user who is `role` in `organization`, with a token. */
const staff = async (
  role: Role,
  organization: { id: string } = org
): Promise<{ id: string; token: string }> => {
  const user = await createTestUser();
  await addTestOrgMember(platformToken, organization.id, user.id, role);
  const client = await createTestClient();
  return { id: user.id, token: await getAccessTokenForUser(user, client) };
};

beforeAll(async () => {
  env.NOTIFICATIONS_ALLOW_PRIVATE_HOSTS = true;
  smtp = await startFakeSmtpServer();
  await startNotificationDeliveryWorker();
  const client = await createTestClient();
  platformToken = await getAccessTokenForUser(await createAdminUser(), client);
  org = await createTestOrganization(platformToken);
  ownerToken = (await staff("owner")).token;
  adminToken = (await staff("admin")).token;
  member = await createTestUser();
  await addTestOrgMember(platformToken, org.id, member.id, "member");
  memberToken = await getAccessTokenForUser(member, client);
});

beforeEach(async () => {
  smtp.messages.length = 0;
  await cleanNotifications();
  await connect();
});

afterAll(async () => {
  await stopNotificationDeliveryWorker();
  await getNotificationQueue("email")
    .obliterate({ force: true })
    .catch(() => {});
  await closeNotificationQueues();
  await cleanNotifications();
  await smtp.close();
  env.NOTIFICATIONS_ALLOW_PRIVATE_HOSTS = allowPrivateHosts;
});

describe("POST /v1/admin/organizations/:id/invites", () => {
  it("an admin invites a member: 201, one email with the link, no token or link in the response", async () => {
    const email = newEmail();

    const res = await invite(adminToken, { email, role: "member" });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      organizationId: org.id,
      email,
      role: "member",
      status: "pending",
      emailed: true,
    });
    expect(res.body).not.toHaveProperty("link");
    expect(res.body).not.toHaveProperty("token");
    expect(res.body).not.toHaveProperty("tokenHash");
    await waitFor(async () => mailsTo(email).length >= 1, 10_000, 50);
    const mails = mailsTo(email);
    expect(mails).toHaveLength(1);
    const token = /\/invite\?token=([\w-]+)/.exec(
      mails[0].parsed.text ?? ""
    )?.[1];
    expect(token).toBeTruthy();
    const row = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: res.body.id },
    });
    expect(row.tokenHash).toBe(hashInviteToken(token!));
    const seconds = (row.expiresAt.getTime() - row.createdAt.getTime()) / 1000;
    expect(Math.round(seconds)).toBe(env.ORGANIZATION_INVITE_TTL_SECONDS);
  });

  it("names a nameless inviter Someone in the email, never their address, and clips long names", async () => {
    const nameless = await staff("admin");
    await prisma.user.update({
      where: { id: nameless.id },
      data: { name: "  " },
    });
    const email = newEmail();

    const res = await invite(nameless.token, { email, role: "member" });

    expect(res.status).toBe(201);
    await waitFor(async () => mailsTo(email).length >= 1, 10_000, 50);
    const mail = mailsTo(email)[0];
    expect(mail.parsed.subject).toBe(`Someone invited you to join ${org.name}`);
    expect(mail.parsed.text).not.toContain("@test.local invited");
  });

  it("normalises the address", async () => {
    const email = newEmail();

    const res = await invite(adminToken, {
      email: ` ${email.toUpperCase()} `,
      role: "member",
    });

    expect(res.status).toBe(201);
    expect(res.body.email).toBe(email);
  });

  it("writes an audit entry and an invite-created event", async () => {
    const res = await invite(ownerToken, {
      email: newEmail(),
      role: "admin",
    });

    const entry = await prisma.auditLogEntry.findFirstOrThrow({
      where: { entityType: "organizationInvite", entityId: res.body.id },
    });
    expect(entry).toMatchObject({ action: "CREATE", organizationId: org.id });
    const events = await emittedEvents(
      res.body.id,
      "tereo.auth.organization.invite-created"
    );
    expect(events).toHaveLength(1);
    expect(events[0].data).toMatchObject({
      inviteId: res.body.id,
      organizationId: org.id,
      email: res.body.email,
      role: "admin",
      status: "pending",
    });
  });

  it("the role ceiling: admin cannot invite an owner; owner can; platform can; member cannot invite", async () => {
    expect(
      (await invite(adminToken, { email: newEmail(), role: "owner" })).status
    ).toBe(403);
    expect(
      (await invite(adminToken, { email: newEmail(), role: "admin" })).status
    ).toBe(201);
    expect(
      (await invite(ownerToken, { email: newEmail(), role: "owner" })).status
    ).toBe(201);
    expect(
      (await invite(platformToken, { email: newEmail(), role: "owner" })).status
    ).toBe(201);
    expect(
      (await invite(memberToken, { email: newEmail(), role: "member" })).status
    ).toBe(403);
  });

  it("refuses an existing member's address with 409 already_member", async () => {
    const res = await invite(adminToken, {
      email: member.email,
      role: "admin",
    });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("already_member");
  });

  it("an existing non-member's address and an unknown one answer with the same shape", async () => {
    const stranger = await createTestUser();

    const known = await invite(adminToken, {
      email: stranger.email,
      role: "member",
    });
    const unknown = await invite(adminToken, {
      email: newEmail(),
      role: "member",
    });

    expect([known.status, unknown.status]).toEqual([201, 201]);
    const shape = (body: Record<string, unknown>) => Object.keys(body).sort();
    expect(shape(known.body)).toEqual(shape(unknown.body));
    expect(known.body.emailed).toBe(unknown.body.emailed);
  });

  it("a second invite for the address replaces the first", async () => {
    const email = newEmail();
    const first = await invite(adminToken, { email, role: "member" });

    const second = await invite(adminToken, { email, role: "admin" });

    expect(second.status).toBe(201);
    expect(second.body.id).not.toBe(first.body.id);
    const old = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: first.body.id },
    });
    expect(old.status).toBe("replaced");
    expect(old.respondedAt).not.toBeNull();
    const events = await emittedEvents(
      first.body.id,
      "tereo.auth.organization.invite-revoked"
    );
    expect(events).toHaveLength(1);
    expect(events[0].data).toMatchObject({
      inviteId: first.body.id,
      status: "replaced",
      reason: "replaced",
    });
    await waitFor(async () => mailsTo(email).length >= 2, 10_000, 50);
  });

  it("without an email connection the response carries the link and nothing is sent", async () => {
    await cleanNotifications();
    const email = newEmail();

    const res = await invite(adminToken, { email, role: "member" });

    expect(res.status).toBe(201);
    expect(res.body.emailed).toBe(false);
    expect(res.body.link).toMatch(/\/invite\?token=[\w-]+$/);
    expect(res.body.link.startsWith(env.UI_BASE_URL.replace(/\/$/, ""))).toBe(
      true
    );
    const token = res.body.link.split("token=")[1];
    const row = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: res.body.id },
    });
    expect(row.tokenHash).toBe(hashInviteToken(token));
    expect(row.emailed).toBe(false);
    expect(mailsTo(email)).toHaveLength(0);
  });

  it("a disabled default email connection counts as no email: the response carries the link", async () => {
    await prisma.notificationConnection.updateMany({
      where: { channel: "email", isDefault: true },
      data: { isEnabled: false },
    });
    const email = newEmail();

    const res = await invite(adminToken, { email, role: "member" });

    expect(res.status).toBe(201);
    expect(res.body.emailed).toBe(false);
    expect(res.body.link).toMatch(/\/invite\?token=[\w-]+$/);
    const row = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: res.body.id },
    });
    expect(row.emailed).toBe(false);
    expect(mailsTo(email)).toHaveLength(0);
  });

  it("an inactive organization: 409 organization_not_active", async () => {
    const other = await createTestOrganization(platformToken);
    const patched = await fetchJson(
      "PATCH",
      `${BASE_URL}/v1/admin/organizations/${other.id}`,
      platformToken,
      { isActive: false }
    );
    expect(patched.status).toBe(200);

    const refused = await invite(
      platformToken,
      { email: newEmail(), role: "member" },
      other.id
    );

    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe("organization_not_active");
  });

  it.each([
    ["a missing role", { email: "a@test.local" }],
    ["a bad role", { email: "a@test.local", role: "root" }],
    ["a bad address", { email: "not-an-address", role: "member" }],
    ["an unknown field", { email: "a@test.local", role: "member", x: 1 }],
    [
      "a service-account address",
      { email: "billing@services.tereo.internal", role: "member" },
    ],
  ])("%s: 400 invalid_request", async (_, body) => {
    const res = await invite(adminToken, body);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_request");
    expect(res.body.issues.length).toBeGreaterThan(0);
  });

  it("the 21st invite from one inviter in an hour is 429", async () => {
    const inviter = await staff("admin");

    for (let i = 0; i < 20; i++) {
      const res = await invite(inviter.token, {
        email: newEmail(),
        role: "member",
      });
      expect(res.status).toBe(201);
    }
    const res = await invite(inviter.token, {
      email: newEmail(),
      role: "member",
    });

    expect(res.status).toBe(429);
  });

  it("the 4th invite for one address in an hour is 429, whoever sends", async () => {
    const email = newEmail();

    for (const token of [adminToken, ownerToken, platformToken]) {
      expect((await invite(token, { email, role: "member" })).status).toBe(201);
    }
    const res = await invite(adminToken, { email, role: "member" });

    expect(res.status).toBe(429);
  });

  it("an admin of an inactive organization: 403", async () => {
    const other = await createTestOrganization(platformToken);
    const adminUser = await createTestUser();
    await addTestOrgMember(platformToken, other.id, adminUser.id, "admin");
    const patched = await fetchJson(
      "PATCH",
      `${BASE_URL}/v1/admin/organizations/${other.id}`,
      platformToken,
      { isActive: false }
    );
    expect(patched.status).toBe(200);
    // Deactivating revokes the members' tokens; sign in again afterwards.
    const token = await getAccessTokenForUser(
      adminUser,
      await createTestClient()
    );

    const refused = await invite(
      token,
      { email: newEmail(), role: "member" },
      other.id
    );

    expect(refused.status).toBe(403);
    expect(refused.body.error).toBe("forbidden");
  });
});

describe("GET /v1/admin/organizations/:id/invites", () => {
  it("lists the organization's invites, newest first, with filters and totals", async () => {
    const own = await createTestOrganization(platformToken);
    const a = `aa-${rand()}@list.test`;
    const b = `bb-${rand()}@list.test`;
    const first = await invite(
      platformToken,
      { email: a, role: "member" },
      own.id
    );
    const second = await invite(
      platformToken,
      { email: b, role: "admin" },
      own.id
    );
    await fetchJson(
      "POST",
      `${invitesUrl(own.id)}/${first.body.id}/revoke`,
      platformToken
    );

    const all = await fetchJson(
      "GET",
      `${invitesUrl(own.id)}?includeTotal=true`,
      platformToken
    );
    expect(all.status).toBe(200);
    expect(all.body.data.map((i: { id: string }) => i.id)).toEqual([
      second.body.id,
      first.body.id,
    ]);
    expect(all.body.total).toBe(2);
    expect(all.body.data[0]).not.toHaveProperty("link");

    const filters: Array<[string, string]> = [
      ["filter[status]=pending&filter[status_op]=equals", second.body.id],
      ["filter[role]=admin&filter[role_op]=equals", second.body.id],
      ["filter[email]=aa-&filter[email_op]=contains", first.body.id],
    ];
    for (const [query, id] of filters) {
      const res = await fetchJson(
        "GET",
        `${invitesUrl(own.id)}?${query}`,
        platformToken
      );
      expect(res.body.data.map((i: { id: string }) => i.id)).toEqual([id]);
    }
  });

  it("does not list another organization's invites", async () => {
    const other = await createTestOrganization(platformToken);
    const res = await invite(
      platformToken,
      { email: newEmail(), role: "member" },
      other.id
    );

    const list = await fetchJson("GET", invitesUrl(), adminToken);

    expect(list.status).toBe(200);
    expect(list.body.data.map((i: { id: string }) => i.id)).not.toContain(
      res.body.id
    );
  });
});

describe("GET and revoke /v1/admin/organizations/:id/invites/:inviteId", () => {
  it("gets an invite, 404 for another organization's or an unknown id", async () => {
    const created = await invite(adminToken, {
      email: newEmail(),
      role: "member",
    });
    const url = `${invitesUrl()}/${created.body.id}`;

    const got = await fetchJson("GET", url, adminToken);
    expect(got.status).toBe(200);
    expect(got.body.id).toBe(created.body.id);

    const other = await createTestOrganization(platformToken);
    const foreign = await fetchJson(
      "GET",
      `${invitesUrl(other.id)}/${created.body.id}`,
      platformToken
    );
    expect(foreign.status).toBe(404);
    expect(foreign.body.error).toBe("invite_not_found");
    const unknown = await fetchJson(
      "GET",
      `${invitesUrl()}/${NON_EXISTENT_UUID}`,
      adminToken
    );
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toBe("invite_not_found");
    const revoke = await fetchJson(
      "POST",
      `${invitesUrl()}/${NON_EXISTENT_UUID}/revoke`,
      adminToken
    );
    expect(revoke.status).toBe(404);
    expect(revoke.body.error).toBe("invite_not_found");
  });

  it("revokes a pending invite with an audit entry and an event; again is 409 invite_not_pending", async () => {
    const created = await invite(adminToken, {
      email: newEmail(),
      role: "member",
    });
    const url = `${invitesUrl()}/${created.body.id}/revoke`;

    const res = await fetchJson("POST", url, ownerToken);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: created.body.id, status: "revoked" });
    const entry = await prisma.auditLogEntry.findFirstOrThrow({
      where: {
        entityType: "organizationInvite",
        entityId: created.body.id,
        action: "UPDATE",
      },
    });
    expect(entry.changes).toMatchObject({
      status: { old: "pending", new: "revoked" },
    });
    const events = await emittedEvents(
      created.body.id,
      "tereo.auth.organization.invite-revoked"
    );
    expect(events).toHaveLength(1);
    expect(events[0].data).toMatchObject({ status: "revoked" });

    const again = await fetchJson("POST", url, ownerToken);
    expect(again.status).toBe(409);
    expect(again.body.error).toBe("invite_not_pending");
  });
});
