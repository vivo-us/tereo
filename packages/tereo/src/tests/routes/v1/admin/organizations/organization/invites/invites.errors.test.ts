// @module-tag int
// @module-tag auth

import { ensureDefaultOrganization } from "../../../../../../../utils/defaultOrganization.js";
import { insertInvite } from "../../../../../../support/organizationInvites.js";
import { getAccessTokenForUser } from "../../../../../../support/auth/login.js";
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { createTestClient } from "../../../../../../support/auth/clients.js";
import { withTransaction } from "../../../../../../../utils/transaction.js";
import { prisma } from "../../../../../../../utils/db/prisma.js";
import { waitFor } from "../../../../../../support/webhooks.js";
import { fetchJson } from "../../../../../../support/http.js";
import env from "../../../../../../../env.js";
import {
  hashInviteToken,
  lockOpenInviteTx,
} from "../../../../../../../utils/organizationInvites.js";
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

/** Marks the invite's email failed once its send is recorded, which would overwrite it. */
const failEmail = async (inviteId: string) => {
  const { emailNotificationId } =
    await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: inviteId },
    });
  expect(emailNotificationId).toBeTruthy();
  const where = { id: emailNotificationId! };
  await waitFor(
    async () =>
      (await prisma.notification.findFirst({ where }))?.status === "sent",
    10_000,
    50
  );
  await prisma.notification.updateMany({ where, data: { status: "failed" } });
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
    await failEmail(mail.id);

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

describe("emailStatus unknown", () => {
  it("an emailed invite with no notification id reads unknown, not sent", async () => {
    const mail = await emailedInvite();
    await prisma.organizationInvite.update({
      where: { id: mail.id },
      data: { emailNotificationId: null },
    });

    const got = await fetchJson(
      "GET",
      `${invitesUrl()}/${mail.id}`,
      adminToken
    );

    expect(got.body.emailed).toBe(true);
    expect(got.body.emailStatus).toBe("unknown");
  });

  it("an emailed invite whose notification is gone reads unknown, not sent", async () => {
    const mail = await emailedInvite();
    const row = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: mail.id },
    });
    await prisma.notificationDelivery.deleteMany({
      where: { notificationId: row.emailNotificationId! },
    });
    await prisma.notification.deleteMany({
      where: { id: row.emailNotificationId! },
    });

    const got = await fetchJson(
      "GET",
      `${invitesUrl()}/${mail.id}`,
      adminToken
    );
    const list = await fetchJson("GET", invitesUrl(), adminToken);

    expect(got.body.emailStatus).toBe("unknown");
    expect(
      list.body.data.find((i: { id: string }) => i.id === mail.id).emailStatus
    ).toBe("unknown");
  });
});

describe("the invitee's view of an invite", () => {
  it("the account list does not show emailStatus, which is the inviter's", async () => {
    const invitee = await createTestUser();
    await insertInvite({
      organizationId: org.id,
      email: invitee.email,
      invitedBy: member.id,
      emailed: true,
    });
    const client = await createTestClient();
    const token = await getAccessTokenForUser(invitee, client);

    const res = await fetchJson(
      "GET",
      `${BASE_URL}/v1/account/organization-invites`,
      token
    );

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).not.toHaveProperty("emailStatus");
    expect(res.body.data[0].emailed).toBe(true);
  });

  it("declining in the app or by link does not show it either", async () => {
    const invitee = await createTestUser();
    const client = await createTestClient();
    const token = await getAccessTokenForUser(invitee, client);
    const first = await insertInvite({
      organizationId: org.id,
      email: invitee.email,
      invitedBy: member.id,
      emailed: true,
    });

    const inApp = await fetchJson(
      "POST",
      `${BASE_URL}/v1/account/organization-invites/${first.invite.id}/decline`,
      token
    );
    expect(inApp.status).toBe(200);
    expect(inApp.body).not.toHaveProperty("emailStatus");

    const second = await insertInvite({
      organizationId: org.id,
      email: invitee.email,
      invitedBy: member.id,
      emailed: true,
    });
    const byLink = await fetchJson(
      "POST",
      `${BASE_URL}/v1/organization-invites/decline`,
      null,
      { token: second.token }
    );
    expect(byLink.status).toBe(200);
    expect(byLink.body).not.toHaveProperty("emailStatus");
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
    await failEmail(first.id);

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

  it("an inactive organization is 409 organization_not_active and nothing is spent", async () => {
    const other = await createTestOrganization(platformToken);
    const email = newEmail();
    const { invite: row } = await insertInvite({
      organizationId: other.id,
      email,
      invitedBy: member.id,
      emailed: true,
    });
    await fetchJson(
      "PATCH",
      `${BASE_URL}/v1/admin/organizations/${other.id}`,
      platformToken,
      { isActive: false }
    );

    const res = await fetchJson(
      "POST",
      resendUrl(row.id, other.id),
      platformToken
    );

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("organization_not_active");
    expect(mailsTo(email)).toHaveLength(0);
  });

  it("an inviter who lost authority: the invite is revoked and the resend is 409 invite_not_pending", async () => {
    const other = await createTestOrganization(platformToken);
    const inviter = await createTestUser();
    await addTestOrgMember(platformToken, other.id, inviter.id, "admin");
    const email = newEmail();
    const { invite: row } = await insertInvite({
      organizationId: other.id,
      email,
      invitedBy: inviter.id,
      emailed: true,
    });
    await prisma.organizationMember.deleteMany({
      where: { organizationId: other.id, userId: inviter.id },
    });

    const res = await fetchJson(
      "POST",
      resendUrl(row.id, other.id),
      platformToken
    );

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("invite_not_pending");
    expect(
      (
        await prisma.organizationInvite.findUniqueOrThrow({
          where: { id: row.id },
        })
      ).status
    ).toBe("revoked");
    expect(mailsTo(email)).toHaveLength(0);
  });

  it("a caller who cannot grant the invite's role now is 403", async () => {
    const { invite: row, token } = await insertInvite({
      organizationId: org.id,
      email: newEmail(),
      invitedBy: (await staff("owner")).id,
      role: "owner",
      emailed: true,
    });

    const refused = await fetchJson("POST", resendUrl(row.id), adminToken);

    expect(refused.status).toBe(403);
    expect((await inspect(token)).status).toBe(200);
    // The invite's own ceiling is met by an owner, who may send it again.
    expect(
      (await fetchJson("POST", resendUrl(row.id), ownerToken)).status
    ).toBe(200);
  });

  it("an Idempotency-Key replay returns the first answer, sends one email and spends one point", async () => {
    const first = await emailedInvite();
    const headers = { "Idempotency-Key": `resend-${rand()}` };

    const a = await fetchJson(
      "POST",
      resendUrl(first.id),
      adminToken,
      undefined,
      headers
    );
    const b = await fetchJson(
      "POST",
      resendUrl(first.id),
      adminToken,
      undefined,
      headers
    );

    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(b.body).toEqual(a.body);
    await waitFor(async () => mailsTo(first.email).length >= 2, 10_000, 50);
    await new Promise((r) => setTimeout(r, 300));
    expect(mailsTo(first.email)).toHaveLength(2);
    // create + one resend = 2 of the address's 3; one more send is allowed.
    expect(
      (await fetchJson("POST", resendUrl(first.id), adminToken)).status
    ).toBe(200);
    expect(
      (await fetchJson("POST", resendUrl(first.id), adminToken)).status
    ).toBe(429);
  });

  it.each([
    ["revoked", "revoked" as const, undefined],
    ["expired", "pending" as const, new Date(Date.now() - 1000)],
  ])(
    "a resend of a %s invite is refused before it spends the address's allowance",
    async (_, status, expiresAt) => {
      const email = newEmail();
      const { invite: row } = await insertInvite({
        organizationId: org.id,
        email,
        invitedBy: member.id,
        emailed: true,
        status,
        expiresAt,
      });
      for (let i = 0; i < 5; i++) {
        expect(
          (await fetchJson("POST", resendUrl(row.id), adminToken)).status
        ).toBe(409);
      }

      // None of those spent a point: three creates for the address still go.
      for (let i = 0; i < 3; i++) {
        expect(
          (await invite(adminToken, { email, role: "member" })).status
        ).toBe(201);
      }
      expect((await invite(adminToken, { email, role: "member" })).status).toBe(
        429
      );
    }
  );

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

  it("a resend the address limit refuses does not spend the inviter's quota", async () => {
    const inviter = await staff("admin");
    const { invite: row } = await insertInvite({
      organizationId: org.id,
      email: newEmail(),
      invitedBy: inviter.id,
      emailed: true,
    });
    const resend = () => fetchJson("POST", resendUrl(row.id), inviter.token);
    for (let i = 0; i < 3; i++) expect((await resend()).status).toBe(200);
    for (let i = 0; i < 5; i++) expect((await resend()).status).toBe(429);

    // 3 of the inviter's 20 went to sends; refused attempts took nothing.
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

  it("a create followed by resends shares the address's three points", async () => {
    const email = newEmail();
    const first = await invite(adminToken, { email, role: "member" });
    expect(first.status).toBe(201);

    expect(
      (await fetchJson("POST", resendUrl(first.body.id), adminToken)).status
    ).toBe(200);
    expect(
      (await fetchJson("POST", resendUrl(first.body.id), adminToken)).status
    ).toBe(200);
    expect(
      (await fetchJson("POST", resendUrl(first.body.id), adminToken)).status
    ).toBe(429);
    expect((await invite(adminToken, { email, role: "member" })).status).toBe(
      429
    );
  });
});

describe("a token replaced between its lookup and the lock", () => {
  const lookup = (token: string) =>
    prisma.organizationInvite.findFirstOrThrow({
      where: { tokenHash: hashInviteToken(token) },
    });

  it("is refused as an unknown token once a resend replaced it; the current one passes", async () => {
    const first = await emailedInvite();
    const found = await lookup(first.token);
    expect(
      (await fetchJson("POST", resendUrl(first.id), adminToken)).status
    ).toBe(200);
    await waitFor(async () => mailsTo(first.email).length >= 2, 10_000, 50);
    const second = tokenIn(mailsTo(first.email)[1]);

    await expect(
      withTransaction((tx) =>
        lockOpenInviteTx(tx, found, hashInviteToken(first.token))
      )
    ).rejects.toMatchObject({ statusCode: 404, code: "invite_not_found" });
    await expect(
      withTransaction((tx) =>
        lockOpenInviteTx(tx, found, hashInviteToken(second))
      )
    ).resolves.toMatchObject({ invite: { id: first.id } });
  });

  it("an accept by the replaced link answers 404 and creates no account", async () => {
    const first = await emailedInvite();
    expect(
      (await fetchJson("POST", resendUrl(first.id), adminToken)).status
    ).toBe(200);

    const res = await fetchJson(
      "POST",
      `${BASE_URL}/v1/organization-invites/accept`,
      null,
      { token: first.token, name: "Late", password: "Sup3r-secret-pass!" }
    );

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("invite_not_found");
    expect(await prisma.user.count({ where: { email: first.email } })).toBe(0);
  });
});
