// @module-tag int
// @module-tag auth

import { ensureDefaultOrganization } from "../../../../../../../utils/defaultOrganization.js";
import { hashInviteToken } from "../../../../../../../utils/organizationInvites.js";
import { insertInvite } from "../../../../../../support/organizationInvites.js";
import { getAccessTokenForUser } from "../../../../../../support/auth/login.js";
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { createTestClient } from "../../../../../../support/auth/clients.js";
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
  await ensureDefaultOrganization();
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

const tokenIn = (mail: { parsed: { text?: string | null } }) =>
  /\/invite\?token=([\w-]+)/.exec(mail.parsed.text ?? "")?.[1] ?? "";

const resendUrl = (inviteId: string, orgId = org.id) =>
  `${invitesUrl(orgId)}/${inviteId}/resend`;

const inspect = (token: string) =>
  fetchJson("POST", `${BASE_URL}/v1/organization-invites/inspect`, null, {
    token,
  });

/** Creates an emailed invite and waits for its mail; returns the invite and its first token. */
const emailedInvite = async (email = newEmail()) => {
  const res = await invite(adminToken, { email, role: "member" });
  expect(res.status).toBe(201);
  await waitFor(async () => mailsTo(email).length >= 1, 10_000, 50);
  return {
    id: res.body.id as string,
    email,
    token: tokenIn(mailsTo(email)[0]),
  };
};

describe("emailStatus on /v1/admin/organizations/:id/invites", () => {
  it("is pending at creation, sent once delivered, null when not emailed", async () => {
    const created = await invite(adminToken, {
      email: newEmail(),
      role: "member",
    });
    expect(created.body.emailStatus).toBe("pending");

    await waitFor(
      async () =>
        (
          await fetchJson(
            "GET",
            `${invitesUrl()}/${created.body.id}`,
            adminToken
          )
        ).body.emailStatus === "sent",
      10_000,
      50
    );
    const list = await fetchJson("GET", invitesUrl(), adminToken);
    expect(
      list.body.data.find((i: { id: string }) => i.id === created.body.id)
        .emailStatus
    ).toBe("sent");

    await prisma.notificationConnection.updateMany({
      where: { channel: "email", isDefault: true },
      data: { isEnabled: false },
    });
    const plain = await invite(adminToken, {
      email: newEmail(),
      role: "member",
    });
    expect(plain.body.emailed).toBe(false);
    expect(plain.body.emailStatus).toBeNull();
    const got = await fetchJson(
      "GET",
      `${invitesUrl()}/${plain.body.id}`,
      adminToken
    );
    expect(got.body.emailStatus).toBeNull();
  });

  it("is failed when the notification's delivery failed", async () => {
    const mail = await emailedInvite();
    const row = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: mail.id },
    });
    expect(row.emailNotificationId).toBeTruthy();
    await prisma.notification.updateMany({
      where: { id: row.emailNotificationId! },
      data: { status: "failed" },
    });

    const got = await fetchJson(
      "GET",
      `${invitesUrl()}/${mail.id}`,
      adminToken
    );
    expect(got.body.emailStatus).toBe("failed");
    const list = await fetchJson("GET", invitesUrl(), adminToken);
    expect(
      list.body.data.find((i: { id: string }) => i.id === mail.id).emailStatus
    ).toBe("failed");
  });
});

describe("POST /v1/admin/organizations/:id/invites/:inviteId/resend", () => {
  it("rotates the token, emails the new link, keeps expiresAt, links the new notification", async () => {
    const first = await emailedInvite();
    const before = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: first.id },
    });

    const res = await fetchJson("POST", resendUrl(first.id), ownerToken);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: first.id,
      status: "pending",
      emailed: true,
    });
    expect(res.body).not.toHaveProperty("link");
    expect(res.body.expiresAt).toBe(before.expiresAt.toISOString());
    await waitFor(async () => mailsTo(first.email).length >= 2, 10_000, 50);
    const second = tokenIn(mailsTo(first.email)[1]);
    expect(second).toBeTruthy();
    expect(second).not.toBe(first.token);
    expect((await inspect(first.token)).status).toBe(404);
    expect((await inspect(second)).status).toBe(200);
    const after = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: first.id },
    });
    expect(after.tokenHash).toBe(hashInviteToken(second));
    expect(after.emailNotificationId).toBeTruthy();
    expect(after.emailNotificationId).not.toBe(before.emailNotificationId);
  });

  it("writes an audit entry and emits no event", async () => {
    const first = await emailedInvite();

    await fetchJson("POST", resendUrl(first.id), adminToken);

    const entry = await prisma.auditLogEntry.findFirstOrThrow({
      where: {
        entityType: "organizationInvite",
        entityId: first.id,
        action: "UPDATE",
      },
    });
    expect(entry.metadata).toMatchObject({ resend: true });
    const events = await prisma.$queryRaw<Array<{ n: bigint }>>`
      SELECT count(*) AS n FROM "core"."outbox"
      WHERE "payload"->>'entityId' = ${first.id}
        AND "payload"->>'eventType' <> 'tereo.auth.organization.invite-created'`;
    expect(Number(events[0].n)).toBe(0);
  });

  it("recovers a failed email: the status goes back to pending, then sent", async () => {
    const first = await emailedInvite();
    const row = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: first.id },
    });
    await prisma.notification.updateMany({
      where: { id: row.emailNotificationId! },
      data: { status: "failed" },
    });

    const res = await fetchJson("POST", resendUrl(first.id), adminToken);

    expect(res.body.emailStatus).toBe("pending");
    await waitFor(
      async () =>
        (await fetchJson("GET", `${invitesUrl()}/${first.id}`, adminToken)).body
          .emailStatus === "sent",
      10_000,
      50
    );
  });

  it.each(["revoked", "declined", "expired", "replaced"] as const)(
    "a %s invite is 409 invite_not_pending",
    async (status) => {
      const { invite: row } = await insertInvite({
        organizationId: org.id,
        email: newEmail(),
        invitedBy: member.id,
        emailed: true,
        status,
      });

      const res = await fetchJson("POST", resendUrl(row.id), adminToken);

      expect(res.status).toBe(409);
      expect(res.body.error).toBe("invite_not_pending");
    }
  );

  it("a pending invite past expiresAt is 409 invite_not_pending", async () => {
    const { invite: row } = await insertInvite({
      organizationId: org.id,
      email: newEmail(),
      invitedBy: member.id,
      emailed: true,
      expiresAt: new Date(Date.now() - 1000),
    });

    const res = await fetchJson("POST", resendUrl(row.id), adminToken);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("invite_not_pending");
  });

  it("an invite that was not emailed is 409 invite_not_emailed", async () => {
    const { invite: row, token } = await insertInvite({
      organizationId: org.id,
      email: newEmail(),
      invitedBy: member.id,
      emailed: false,
    });

    const res = await fetchJson("POST", resendUrl(row.id), adminToken);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("invite_not_emailed");
    expect((await inspect(token)).status).toBe(200);
  });

  it("404 for another organization's or an unknown invite, 403 for a member", async () => {
    const first = await emailedInvite();
    const other = await createTestOrganization(platformToken);

    const foreign = await fetchJson(
      "POST",
      resendUrl(first.id, other.id),
      platformToken
    );
    expect(foreign.status).toBe(404);
    expect(foreign.body.error).toBe("invite_not_found");
    const unknown = await fetchJson(
      "POST",
      resendUrl(NON_EXISTENT_UUID),
      adminToken
    );
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toBe("invite_not_found");
    const forbidden = await fetchJson("POST", resendUrl(first.id), memberToken);
    expect(forbidden.status).toBe(403);
  });

  it("refuses a query and a body", async () => {
    const first = await emailedInvite();

    const query = await fetchJson(
      "POST",
      `${resendUrl(first.id)}?x=1`,
      adminToken
    );
    expect(query.status).toBe(400);
    const body = await fetchJson("POST", resendUrl(first.id), adminToken, {
      a: 1,
    });
    expect(body.status).toBe(400);
  });

  it("shares create's per-address limit: the 4th send for one address is 429", async () => {
    const first = await emailedInvite();

    expect(
      (await fetchJson("POST", resendUrl(first.id), adminToken)).status
    ).toBe(200);
    expect(
      (await fetchJson("POST", resendUrl(first.id), adminToken)).status
    ).toBe(200);
    const res = await fetchJson("POST", resendUrl(first.id), adminToken);

    expect(res.status).toBe(429);
  });

  it("shares create's per-inviter limit", async () => {
    const inviter = await staff("admin");
    const { invite: row } = await insertInvite({
      organizationId: org.id,
      email: newEmail(),
      invitedBy: inviter.id,
      emailed: true,
    });
    for (let i = 0; i < 20; i++) {
      await invite(inviter.token, { email: newEmail(), role: "member" });
    }

    const res = await fetchJson("POST", resendUrl(row.id), inviter.token);

    expect(res.status).toBe(429);
  });
});

describe("the per-address limit and the inviter's quota", () => {
  it("an invite the address limit refuses does not spend the inviter's quota", async () => {
    const inviter = await staff("admin");
    const crowded = newEmail();
    for (let i = 0; i < 3; i++) {
      expect(
        (await invite(inviter.token, { email: crowded, role: "member" })).status
      ).toBe(201);
    }
    // 17 of the inviter's 20 are left; refused attempts must not eat them.
    for (let i = 0; i < 5; i++) {
      expect(
        (await invite(inviter.token, { email: crowded, role: "member" })).status
      ).toBe(429);
    }

    for (let i = 0; i < 17; i++) {
      const res = await invite(inviter.token, {
        email: newEmail(),
        role: "member",
      });
      expect(res.status).toBe(201);
    }
    const over = await invite(inviter.token, {
      email: newEmail(),
      role: "member",
    });
    expect(over.status).toBe(429);
  });

  it("a resend the address limit refuses does not spend it either", async () => {
    const inviter = await staff("admin");
    const email = newEmail();
    const first = await invite(inviter.token, { email, role: "member" });
    expect(first.status).toBe(201);
    const resend = () =>
      fetchJson("POST", resendUrl(first.body.id), inviter.token);
    expect((await resend()).status).toBe(200);
    expect((await resend()).status).toBe(200);
    for (let i = 0; i < 5; i++) expect((await resend()).status).toBe(429);

    // 3 spent on that address; 17 remain.
    for (let i = 0; i < 17; i++) {
      expect(
        (await invite(inviter.token, { email: newEmail(), role: "member" }))
          .status
      ).toBe(201);
    }
    expect(
      (await invite(inviter.token, { email: newEmail(), role: "member" }))
        .status
    ).toBe(429);
  });
});
