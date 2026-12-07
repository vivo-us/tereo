// @module-tag int
// @module-tag auth

import { getAccessTokenForUser } from "../../../../support/auth/login.js";
import { insertInvite } from "../../../../support/organizationInvites.js";
import { createTestClient } from "../../../../support/auth/clients.js";
import { emittedEvents } from "../../../../support/outboxLog.js";
import { prisma } from "../../../../../utils/db/prisma.js";
import { describe, it, expect, beforeAll } from "vitest";
import { fetchJson } from "../../../../support/http.js";
import {
  addTestOrgMember,
  createTestOrganization,
} from "../../../../support/auth/organizations.js";
import {
  BASE_URL,
  NON_EXISTENT_UUID,
} from "../../../../support/auth/constants.js";
import {
  createAdminUser,
  createTestUser,
} from "../../../../support/auth/users.js";

const URL = `${BASE_URL}/v1/account/organization-invites`;

let platformToken: string;
let inviterId: string;
let client: Awaited<ReturnType<typeof createTestClient>>;

const tokenFor = (user: Parameters<typeof getAccessTokenForUser>[0]) =>
  getAccessTokenForUser(user, client);

const newOrg = () => createTestOrganization(platformToken);

beforeAll(async () => {
  client = await createTestClient();
  const admin = await createAdminUser();
  inviterId = admin.id;
  platformToken = await getAccessTokenForUser(admin, client);
});

describe("GET /v1/account/organization-invites", () => {
  it("lists only the caller's address's pending, unexpired invites, verified or not", async () => {
    const user = await createTestUser({ emailVerified: false });
    const other = await createTestUser();
    const a = await newOrg();
    const b = await newOrg();
    const c = await newOrg();
    const d = await newOrg();
    const mine = await insertInvite({
      organizationId: a.id,
      email: user.email.toUpperCase(),
      invitedBy: inviterId,
      role: "admin",
    });
    await insertInvite({
      organizationId: b.id,
      email: other.email,
      invitedBy: inviterId,
    });
    await insertInvite({
      organizationId: c.id,
      email: user.email,
      invitedBy: inviterId,
      status: "revoked",
    });
    await insertInvite({
      organizationId: d.id,
      email: user.email,
      invitedBy: inviterId,
      expiresAt: new Date(Date.now() - 1000),
    });

    const res = await fetchJson(
      "GET",
      `${URL}?includeTotal=true`,
      await tokenFor(user)
    );

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      id: mine.invite.id,
      organization: { id: a.id, name: a.name, slug: a.slug },
      role: "admin",
      email: user.email,
    });
    expect(res.body.data[0]).not.toHaveProperty("token");
    expect(res.body.data[0]).not.toHaveProperty("tokenHash");
  });

  it("is 401 without a token", async () => {
    expect((await fetchJson("GET", URL, null)).status).toBe(401);
  });
});

describe("POST /v1/account/organization-invites/:id/accept", () => {
  it("makes the caller a member with the invite's role, with the invite-accepted and member-added events", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    const { invite } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviterId,
      role: "admin",
    });

    const res = await fetchJson(
      "POST",
      `${URL}/${invite.id}/accept`,
      await tokenFor(user)
    );

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      organization: { id: org.id, name: org.name, slug: org.slug },
      role: "admin",
    });
    const member = await prisma.organizationMember.findFirstOrThrow({
      where: { organizationId: org.id, userId: user.id },
    });
    expect(member.memberRole).toBe("admin");
    const row = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: invite.id },
    });
    expect(row).toMatchObject({ status: "accepted", acceptedUserId: user.id });
    expect(row.respondedAt).not.toBeNull();
    const accepted = await emittedEvents(
      invite.id,
      "tereo.auth.organization.invite-accepted"
    );
    expect(accepted).toHaveLength(1);
    expect(accepted[0].data).toMatchObject({
      inviteId: invite.id,
      organizationId: org.id,
      userId: user.id,
      status: "accepted",
    });
    const added = await emittedEvents(
      member.id,
      "tereo.auth.organization.member-added"
    );
    expect(added).toHaveLength(1);
    const entry = await prisma.auditLogEntry.findFirstOrThrow({
      where: {
        entityType: "organizationInvite",
        entityId: invite.id,
        action: "UPDATE",
      },
    });
    expect(entry.userId).toBe(user.id);
  });

  it("does not verify the address", async () => {
    const org = await newOrg();
    const user = await createTestUser({ emailVerified: false });
    const { invite } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviterId,
      emailed: true,
    });

    await fetchJson("POST", `${URL}/${invite.id}/accept`, await tokenFor(user));

    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.emailVerifiedAt).toBeNull();
  });

  it("another user's invite and an unknown id are both 404", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    const stranger = await createTestUser();
    const { invite } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviterId,
    });
    const token = await tokenFor(stranger);

    const foreign = await fetchJson(
      "POST",
      `${URL}/${invite.id}/accept`,
      token
    );
    const unknown = await fetchJson(
      "POST",
      `${URL}/${NON_EXISTENT_UUID}/accept`,
      token
    );

    expect(foreign.status).toBe(404);
    expect(foreign.body.error).toBe("invite_not_found");
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toBe("invite_not_found");
    const row = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: invite.id },
    });
    expect(row.status).toBe("pending");
  });

  it("is 409 service_account_not_allowed, not user_inactive, for a service account", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    const token = await tokenFor(user);
    await prisma.user.update({
      where: { id: user.id },
      data: { userType: "service_account" },
    });
    const { invite } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviterId,
    });

    const res = await fetchJson("POST", `${URL}/${invite.id}/accept`, token);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("service_account_not_allowed");
  });

  it("a token for an address the admin has since changed cannot answer the old address's invites", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    const oldToken = await tokenFor(user);
    const { invite } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviterId,
    });
    await prisma.user.update({
      where: { id: user.id },
      data: { email: `moved-${user.email}` },
    });

    const list = await fetchJson("GET", URL, oldToken);
    const accepted = await fetchJson(
      "POST",
      `${URL}/${invite.id}/accept`,
      oldToken
    );
    const declined = await fetchJson(
      "POST",
      `${URL}/${invite.id}/decline`,
      oldToken
    );

    expect(list.status).toBe(200);
    expect(list.body.data).toEqual([]);
    expect(accepted.status).toBe(404);
    expect(declined.status).toBe(404);
    expect(
      await prisma.organizationMember.count({
        where: { organizationId: org.id, userId: user.id },
      })
    ).toBe(0);
  });

  it("answers 409 invite_not_pending once answered, revoked or expired", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    const token = await tokenFor(user);
    for (const over of [
      { status: "revoked" as const },
      { status: "declined" as const },
      { expiresAt: new Date(Date.now() - 1000) },
    ]) {
      const { invite } = await insertInvite({
        organizationId: org.id,
        email: user.email,
        invitedBy: inviterId,
        ...over,
      });
      const res = await fetchJson("POST", `${URL}/${invite.id}/accept`, token);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("invite_not_pending");
    }
  });

  it("answers 409 organization_not_active for an inactive organization", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    const { invite } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviterId,
    });
    await prisma.organization.update({
      where: { id: org.id },
      data: { isActive: false },
    });

    const res = await fetchJson(
      "POST",
      `${URL}/${invite.id}/accept`,
      await tokenFor(user)
    );

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("organization_not_active");
  });

  it("a user who became a member meanwhile: invite accepted, no duplicate membership, role unchanged", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    await addTestOrgMember(platformToken, org.id, user.id, "member");
    const { invite } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviterId,
      role: "admin",
    });

    const res = await fetchJson(
      "POST",
      `${URL}/${invite.id}/accept`,
      await tokenFor(user)
    );

    expect(res.status).toBe(200);
    expect(res.body.role).toBe("member");
    expect(
      await prisma.organizationMember.count({
        where: { organizationId: org.id, userId: user.id },
      })
    ).toBe(1);
    const row = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: invite.id },
    });
    expect(row.status).toBe("accepted");
  });

  it("answers 409 guest_not_allowed for a guest", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    await prisma.user.update({
      where: { id: user.id },
      data: {
        userType: "guest",
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const { invite } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviterId,
    });

    const res = await fetchJson(
      "POST",
      `${URL}/${invite.id}/accept`,
      await tokenFor(user)
    );

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("guest_not_allowed");
  });
});

describe("POST /v1/account/organization-invites/:id/decline", () => {
  it("declines with an audit entry and the invite-declined event; no membership", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    const { invite } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviterId,
    });

    const res = await fetchJson(
      "POST",
      `${URL}/${invite.id}/decline`,
      await tokenFor(user)
    );

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: invite.id, status: "declined" });
    expect(
      await prisma.organizationMember.count({
        where: { organizationId: org.id, userId: user.id },
      })
    ).toBe(0);
    const events = await emittedEvents(
      invite.id,
      "tereo.auth.organization.invite-declined"
    );
    expect(events).toHaveLength(1);
    expect(
      await prisma.auditLogEntry.count({
        where: { entityType: "organizationInvite", entityId: invite.id },
      })
    ).toBe(1);
  });

  it("another user's invite is 404; a declined one is 409 invite_not_pending", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    const stranger = await createTestUser();
    const { invite } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviterId,
    });
    const url = `${URL}/${invite.id}/decline`;

    expect(
      (await fetchJson("POST", url, await tokenFor(stranger))).status
    ).toBe(404);
    const mine = await tokenFor(user);
    expect((await fetchJson("POST", url, mine)).status).toBe(200);
    const again = await fetchJson("POST", url, mine);
    expect(again.status).toBe(409);
    expect(again.body.error).toBe("invite_not_pending");
  });
});
