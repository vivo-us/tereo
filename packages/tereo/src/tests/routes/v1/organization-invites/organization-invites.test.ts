// @module-tag int
// @module-tag auth

import { createTestOrganization } from "../../../support/auth/organizations.js";
import { getAccessTokenForUser } from "../../../support/auth/login.js";
import { insertInvite } from "../../../support/organizationInvites.js";
import { createTestClient } from "../../../support/auth/clients.js";
import { SYSTEM_USER_ID } from "../../../../definitions/index.js";
import { emittedEvents } from "../../../support/outboxLog.js";
import { BASE_URL } from "../../../support/auth/constants.js";
import { describe, it, expect, beforeAll } from "vitest";
import { prisma } from "../../../../utils/db/prisma.js";
import { fetchJson } from "../../../support/http.js";
import { randomBytes } from "node:crypto";
import {
  createAdminUser,
  createTestUser,
} from "../../../support/auth/users.js";

const URL = `${BASE_URL}/v1/organization-invites`;
const PASSWORD = "NewPersonPass123!";

let platformToken: string;
let inviter: { id: string; name: string | null };
let client: Awaited<ReturnType<typeof createTestClient>>;

const rand = () => randomBytes(5).toString("hex");
const newEmail = () => `invitee-${rand()}@test.local`;
const newOrg = () => createTestOrganization(platformToken);
const xff = (ip?: string): Record<string, string> =>
  ip ? { "X-Forwarded-For": ip } : {};
const randomIp = () =>
  `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const inspect = (token: string, ip?: string) =>
  fetchJson("POST", `${URL}/inspect`, null, { token }, xff(ip));
const accept = (bearer: string | null, body: unknown, ip?: string) =>
  fetchJson("POST", `${URL}/accept`, bearer, body, xff(ip));
const decline = (bearer: string | null, body: unknown) =>
  fetchJson("POST", `${URL}/decline`, bearer, body);
const signUp = (token: string, over: Record<string, unknown> = {}) => ({
  token,
  name: "New Person",
  password: PASSWORD,
  ...over,
});
const bearerFor = (user: Parameters<typeof getAccessTokenForUser>[0]) =>
  getAccessTokenForUser(user, client);

/** Puts the address's domain under an SSO-only provider. */
const makeSsoOnly = async (domain: string) => {
  const provider = await prisma.identityProvider.create({
    data: {
      slug: `p-${rand()}`,
      displayName: "P",
      kind: "oidc",
      issuer: "https://idp.test",
      clientId: "c",
      clientSecret: "s",
      createdBy: SYSTEM_USER_ID,
    },
  });
  await prisma.identityProviderDomain.create({
    data: {
      providerId: provider.id,
      domain,
      organizationId: (await prisma.organization.findFirstOrThrow()).id,
      ssoOnly: true,
      createdBy: SYSTEM_USER_ID,
    },
  });
};

beforeAll(async () => {
  client = await createTestClient();
  const admin = await createAdminUser();
  inviter = admin;
  platformToken = await getAccessTokenForUser(admin, client);
});

describe("POST /v1/organization-invites/inspect", () => {
  it("shows the organization, role, inviter and address, and never whether an account exists", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    const { invite, token } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviter.id,
      role: "admin",
    });

    const res = await inspect(token);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      organization: { id: org.id, name: org.name, slug: org.slug },
      role: "admin",
      inviter: { name: inviter.name },
      email: user.email,
      expiresAt: invite.expiresAt.toISOString(),
      ssoOnly: false,
      emailed: false,
    });
  });

  it("answers with the same fields for an address with no account", async () => {
    const org = await newOrg();
    const { token } = await insertInvite({
      organizationId: org.id,
      email: newEmail(),
      invitedBy: inviter.id,
    });

    const res = await inspect(token);

    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual([
      "email",
      "emailed",
      "expiresAt",
      "inviter",
      "organization",
      "role",
      "ssoOnly",
    ]);
  });

  it("never shows the inviter's address: an inviter with no name appears as Someone", async () => {
    const org = await newOrg();
    const nameless = await createTestUser();
    await prisma.user.update({
      where: { id: nameless.id },
      data: { name: null },
    });
    const { token } = await insertInvite({
      organizationId: org.id,
      email: newEmail(),
      invitedBy: nameless.id,
    });

    const res = await inspect(token);

    expect(res.body.inviter).toEqual({ name: "Someone" });
    expect(JSON.stringify(res.body)).not.toContain(nameless.email);
  });

  it("shows Someone for an inviter whose name is blank", async () => {
    const org = await newOrg();
    const blank = await createTestUser();
    await prisma.user.update({ where: { id: blank.id }, data: { name: "  " } });
    const { token } = await insertInvite({
      organizationId: org.id,
      email: newEmail(),
      invitedBy: blank.id,
    });

    const res = await inspect(token);

    expect(res.body.inviter).toEqual({ name: "Someone" });
  });

  it("reports ssoOnly for an address on an SSO-only domain", async () => {
    const org = await newOrg();
    const domain = `sso-${rand()}.test`;
    await makeSsoOnly(domain);
    const { token } = await insertInvite({
      organizationId: org.id,
      email: `p@${domain}`,
      invitedBy: inviter.id,
    });

    expect((await inspect(token)).body.ssoOnly).toBe(true);
  });

  it("is 404 invite_not_found for an unknown, revoked, answered or expired token", async () => {
    const org = await newOrg();
    const make = async (over: Record<string, unknown>) =>
      (
        await insertInvite({
          organizationId: org.id,
          email: newEmail(),
          invitedBy: inviter.id,
          ...over,
        })
      ).token;
    const tokens = [
      "not-a-real-token",
      await make({ status: "revoked" }),
      await make({ status: "declined" }),
      await make({ expiresAt: new Date(Date.now() - 1000) }),
    ];

    for (const token of tokens) {
      const res = await inspect(token);
      expect(res.status).toBe(404);
      expect(res.body.error).toBe("invite_not_found");
    }
  });

  it("refuses a missing token and unknown fields with 400", async () => {
    expect((await fetchJson("POST", `${URL}/inspect`, null, {})).status).toBe(
      400
    );
    expect(
      (await fetchJson("POST", `${URL}/inspect`, null, { token: "x", a: 1 }))
        .status
    ).toBe(400);
  });

  it("is limited to 60 a hour per IP", async () => {
    const ip = randomIp();
    for (let i = 0; i < 60; i++) {
      expect((await inspect("unknown", ip)).status).toBe(404);
    }
    expect((await inspect("unknown", ip)).status).toBe(429);
  });
});

describe("POST /v1/organization-invites/accept, signed in", () => {
  it("makes the matching user a member and verifies the address when the invite was emailed", async () => {
    const org = await newOrg();
    const user = await createTestUser({ emailVerified: false });
    const { invite, token } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviter.id,
      role: "admin",
      emailed: true,
    });

    const res = await accept(await bearerFor(user), { token });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      organization: { id: org.id, name: org.name },
      role: "admin",
    });
    const member = await prisma.organizationMember.findFirstOrThrow({
      where: { organizationId: org.id, userId: user.id },
    });
    expect(member.memberRole).toBe("admin");
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.emailVerifiedAt).not.toBeNull();
    expect(
      await emittedEvents(invite.id, "tereo.auth.organization.invite-accepted")
    ).toHaveLength(1);
    expect(
      await emittedEvents(member.id, "tereo.auth.organization.member-added")
    ).toHaveLength(1);
  });

  it("leaves the address unverified when no email carried the link", async () => {
    const org = await newOrg();
    const user = await createTestUser({ emailVerified: false });
    const { token } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviter.id,
      emailed: false,
    });

    const res = await accept(await bearerFor(user), { token });

    expect(res.status).toBe(200);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.emailVerifiedAt).toBeNull();
  });

  it("is 403 invite_for_other_account for a different address, and leaves the invite pending", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    const { invite, token } = await insertInvite({
      organizationId: org.id,
      email: newEmail(),
      invitedBy: inviter.id,
    });

    const res = await accept(await bearerFor(user), { token });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("invite_for_other_account");
    const row = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: invite.id },
    });
    expect(row.status).toBe("pending");
  });

  it("is 409 invite_not_pending for a revoked, answered or expired invite, 404 for an unknown token", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    const bearer = await bearerFor(user);
    for (const over of [
      { status: "revoked" as const },
      { status: "declined" as const },
      { expiresAt: new Date(Date.now() - 1000) },
    ]) {
      const { token } = await insertInvite({
        organizationId: org.id,
        email: user.email,
        invitedBy: inviter.id,
        ...over,
      });
      const res = await accept(bearer, { token });
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("invite_not_pending");
    }
    const unknown = await accept(bearer, { token: "nope" });
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toBe("invite_not_found");
  });
});

describe("POST /v1/organization-invites/accept, anonymous", () => {
  const acceptAs = async (emailed: boolean) => {
    const org = await newOrg();
    const email = newEmail();
    const { invite, token } = await insertInvite({
      organizationId: org.id,
      email,
      invitedBy: inviter.id,
      role: "admin",
      emailed,
    });
    const res = await accept(null, signUp(token));
    return { org, email, invite, token, res };
  };

  it("creates the account and the membership in one step, verified when emailed", async () => {
    const { org, email, invite, res } = await acceptAs(true);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      organization: { id: org.id, name: org.name },
      role: "admin",
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user).toMatchObject({
      name: "New Person",
      isActive: true,
      userType: "human",
      passwordSetByUser: true,
      passwordChangeRequired: false,
    });
    expect(user.emailVerifiedAt).not.toBeNull();
    expect(user.passwordHash).toBeTruthy();
    const member = await prisma.organizationMember.findFirstOrThrow({
      where: { organizationId: org.id, userId: user.id },
    });
    expect(member.memberRole).toBe("admin");
    const row = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: invite.id },
    });
    expect(row).toMatchObject({ status: "accepted", acceptedUserId: user.id });
    expect(
      await emittedEvents(user.id, "tereo.auth.user.created")
    ).toHaveLength(1);
    expect(
      await emittedEvents(member.id, "tereo.auth.organization.member-added")
    ).toHaveLength(1);
    expect(
      await emittedEvents(invite.id, "tereo.auth.organization.invite-accepted")
    ).toHaveLength(1);
    expect(
      await prisma.auditLogEntry.count({
        where: { entityType: "User", entityId: user.id, action: "CREATE" },
      })
    ).toBe(1);
    const accepted = await prisma.auditLogEntry.findFirstOrThrow({
      where: { entityType: "organizationInvite", entityId: invite.id },
    });
    expect(accepted.userId).toBe(user.id);
  });

  it("the new person can sign in with the password they chose", async () => {
    const { email } = await acceptAs(true);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });

    const token = await getAccessTokenForUser(
      { id: user.id, email, plainPassword: PASSWORD },
      client
    );

    expect(token).toBeTruthy();
  });

  it("is 409 invite_requires_account for an invite no email carried, creating no account", async () => {
    const { email, invite, res } = await acceptAs(false);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("invite_requires_account");
    expect(await prisma.user.count({ where: { email } })).toBe(0);
    const row = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: invite.id },
    });
    expect(row.status).toBe("pending");
  });

  it("answers a non-emailed invite the same whether or not the address has an account", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    const withAccount = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviter.id,
      emailed: false,
    });
    const without = await insertInvite({
      organizationId: org.id,
      email: newEmail(),
      invitedBy: inviter.id,
      emailed: false,
    });

    const a = await accept(null, signUp(withAccount.token));
    const b = await accept(null, signUp(without.token));

    expect(a.status).toBe(409);
    expect(a.body.error).toBe("invite_requires_account");
    expect(b.status).toBe(a.status);
    expect(b.body.error).toBe(a.body.error);
    expect(b.body.message).toBe(a.body.message);
  });

  it("is 409 user_exists for an address that has an account, and changes nothing", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    const { invite, token } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviter.id,
      emailed: true,
    });

    const res = await accept(null, signUp(token));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("user_exists");
    const row = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: invite.id },
    });
    expect(row.status).toBe("pending");
    expect(
      await prisma.organizationMember.count({
        where: { organizationId: org.id },
      })
    ).toBe(0);
  });

  it("is 409 user_exists, never user_inactive or guest_not_allowed, for a deactivated account or a guest", async () => {
    const org = await newOrg();
    const inactive = await createTestUser({ isActive: false });
    const guest = await createTestUser();
    await prisma.user.update({
      where: { id: guest.id },
      data: {
        userType: "guest",
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const a = await insertInvite({
      organizationId: org.id,
      email: inactive.email,
      invitedBy: inviter.id,
      emailed: true,
    });
    const b = await insertInvite({
      organizationId: org.id,
      email: guest.email,
      invitedBy: inviter.id,
      emailed: true,
    });

    const first = await accept(null, signUp(a.token));
    const second = await accept(null, signUp(b.token));

    expect(first.status).toBe(409);
    expect(first.body.error).toBe("user_exists");
    expect(second.status).toBe(409);
    expect(second.body.error).toBe("user_exists");
  });

  it("is 409 sso_only_domain on an SSO-only domain, creating no account", async () => {
    const org = await newOrg();
    const domain = `sso-${rand()}.test`;
    await makeSsoOnly(domain);
    const email = `p@${domain}`;
    const { token } = await insertInvite({
      organizationId: org.id,
      email,
      invitedBy: inviter.id,
      emailed: true,
    });

    const res = await accept(null, signUp(token));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("sso_only_domain");
    expect(await prisma.user.count({ where: { email } })).toBe(0);
  });

  it("is 409 organization_not_active, creating no account", async () => {
    const org = await newOrg();
    const email = newEmail();
    const { token } = await insertInvite({
      organizationId: org.id,
      email,
      invitedBy: inviter.id,
      emailed: true,
    });
    await prisma.organization.update({
      where: { id: org.id },
      data: { isActive: false },
    });

    const res = await accept(null, signUp(token));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("organization_not_active");
    expect(await prisma.user.count({ where: { email } })).toBe(0);
  });

  it("is 409 invite_not_pending the second time, and 404 for an unknown token", async () => {
    const { token } = await acceptAs(true);

    const again = await accept(null, signUp(token));
    const unknown = await accept(null, signUp("nope"));

    expect(again.status).toBe(409);
    expect(again.body.error).toBe("invite_not_pending");
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toBe("invite_not_found");
  });

  it("applies the password rules, needs a name and refuses unknown fields, creating no account", async () => {
    const org = await newOrg();
    const email = newEmail();
    const { token } = await insertInvite({
      organizationId: org.id,
      email,
      invitedBy: inviter.id,
    });

    const weak = await accept(null, signUp(token, { password: "short" }));
    const nameless = await accept(null, { token, password: PASSWORD });
    const extra = await accept(null, signUp(token, { role: "owner" }));

    expect(weak.status).toBe(400);
    expect(weak.body.error).toBe("invalid_request");
    expect(nameless.status).toBe(400);
    expect(extra.status).toBe(400);
    expect(await prisma.user.count({ where: { email } })).toBe(0);
  });

  it("is limited to 20 a hour per IP", async () => {
    const ip = randomIp();
    for (let i = 0; i < 20; i++) {
      expect((await accept(null, signUp("unknown"), ip)).status).toBe(404);
    }
    expect((await accept(null, signUp("unknown"), ip)).status).toBe(429);
  });
});

describe("simultaneous accepts", () => {
  it("two anonymous accepts of one token: one 200, one 409 invite_not_pending, one user and one membership", async () => {
    const org = await newOrg();
    const email = newEmail();
    const { token } = await insertInvite({
      organizationId: org.id,
      email,
      invitedBy: inviter.id,
      emailed: true,
    });

    const results = await Promise.all([
      accept(null, signUp(token)),
      accept(null, signUp(token)),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)?.body.error).toBe(
      "invite_not_pending"
    );
    expect(await prisma.user.count({ where: { email } })).toBe(1);
    expect(
      await prisma.organizationMember.count({
        where: { organizationId: org.id },
      })
    ).toBe(1);
  });

  it("two signed-in accepts of one token: one 200, one 409 invite_not_pending, one membership", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    const { token } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviter.id,
    });
    const bearer = await bearerFor(user);

    const results = await Promise.all([
      accept(bearer, { token }),
      accept(bearer, { token }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)?.body.error).toBe(
      "invite_not_pending"
    );
    expect(
      await prisma.organizationMember.count({
        where: { organizationId: org.id, userId: user.id },
      })
    ).toBe(1);
  });

  it("invites to one new address from two organizations, accepted at once: one account, the other answers 409 user_exists, never 500", async () => {
    const email = newEmail();
    const orgA = await newOrg();
    const orgB = await newOrg();
    const a = await insertInvite({
      organizationId: orgA.id,
      email,
      invitedBy: inviter.id,
      emailed: true,
    });
    const b = await insertInvite({
      organizationId: orgB.id,
      email,
      invitedBy: inviter.id,
      emailed: true,
    });

    const results = await Promise.all([
      accept(null, signUp(a.token)),
      accept(null, signUp(b.token)),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)?.body.error).toBe(
      "user_exists"
    );
    expect(await prisma.user.count({ where: { email } })).toBe(1);
  });
});

describe("POST /v1/organization-invites/decline", () => {
  it("declines without signing in", async () => {
    const org = await newOrg();
    const email = newEmail();
    const { invite, token } = await insertInvite({
      organizationId: org.id,
      email,
      invitedBy: inviter.id,
    });

    const res = await decline(null, { token });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: invite.id, status: "declined" });
    expect(await prisma.user.count({ where: { email } })).toBe(0);
    expect(
      await emittedEvents(invite.id, "tereo.auth.organization.invite-declined")
    ).toHaveLength(1);
  });

  it("declines signed in as the matching user; another account gets 403 invite_for_other_account", async () => {
    const org = await newOrg();
    const user = await createTestUser();
    const stranger = await createTestUser();
    const { token } = await insertInvite({
      organizationId: org.id,
      email: user.email,
      invitedBy: inviter.id,
    });

    const refused = await decline(await bearerFor(stranger), { token });
    const ok = await decline(await bearerFor(user), { token });

    expect(refused.status).toBe(403);
    expect(refused.body.error).toBe("invite_for_other_account");
    expect(ok.status).toBe(200);
  });

  it("is 409 invite_not_pending when answered, 404 invite_not_found when unknown", async () => {
    const org = await newOrg();
    const { token } = await insertInvite({
      organizationId: org.id,
      email: newEmail(),
      invitedBy: inviter.id,
      status: "revoked",
    });

    const answered = await decline(null, { token });
    const unknown = await decline(null, { token: "nope" });

    expect(answered.status).toBe(409);
    expect(answered.body.error).toBe("invite_not_pending");
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toBe("invite_not_found");
  });
});
