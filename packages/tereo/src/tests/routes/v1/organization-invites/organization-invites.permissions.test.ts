// @module-tag int
// @module-tag auth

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
  addTestOrgMember,
  createTestOrganization,
} from "../../../support/auth/organizations.js";
import {
  createAdminUser,
  createTestUser,
} from "../../../support/auth/users.js";

const URL = `${BASE_URL}/v1/organization-invites`;
const PASSWORD = "NewPersonPass123!";

let platformToken: string;
let inviter: { id: string };
let client: Awaited<ReturnType<typeof createTestClient>>;

const newEmail = () => `invitee-${randomBytes(5).toString("hex")}@test.local`;
const newOrg = () => createTestOrganization(platformToken);
const accept = (bearer: string | null, body: unknown) =>
  fetchJson("POST", `${URL}/accept`, bearer, body);
const signUp = (token: string) => ({
  token,
  name: "New Person",
  password: PASSWORD,
});
const bearerFor = (user: Parameters<typeof getAccessTokenForUser>[0]) =>
  getAccessTokenForUser(user, client);

beforeAll(async () => {
  client = await createTestClient();
  const admin = await createAdminUser();
  inviter = admin;
  platformToken = await getAccessTokenForUser(admin, client);
});

describe("an inviter who has lost authority since inviting", () => {
  const setup = async (
    role: "admin" | "member",
    inviterRole: "admin" | "owner"
  ) => {
    const org = await newOrg();
    const staff = await createTestUser();
    await addTestOrgMember(platformToken, org.id, staff.id, inviterRole);
    const email = newEmail();
    const { invite, token } = await insertInvite({
      organizationId: org.id,
      email,
      invitedBy: staff.id,
      role,
      emailed: true,
    });
    return { org, staff, email, invite, token };
  };

  const expectRevoked = async (
    inviteId: string,
    orgId: string,
    email: string,
    failed: "deactivated" | "removed" | "demoted"
  ) => {
    const row = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: inviteId },
    });
    expect(row.status).toBe("revoked");
    expect(await prisma.user.count({ where: { email } })).toBe(0);
    expect(
      await prisma.organizationMember.count({
        where: { organizationId: orgId },
      })
    ).toBe(1);
    const events = await emittedEvents(
      inviteId,
      "tereo.auth.organization.invite-revoked"
    );
    expect(events).toHaveLength(1);
    expect(events[0].data).toMatchObject({
      status: "revoked",
      reason: "inviter_authority_lost",
    });
    // The audit entry says which condition failed.
    const entries = await prisma.auditLogEntry.findMany({
      where: { entityType: "organizationInvite", entityId: inviteId },
    });
    expect(entries).toHaveLength(1);
    expect(entries[0].userId).toBe(SYSTEM_USER_ID);
    expect(entries[0].metadata).toEqual({
      reason: "inviter_authority_lost",
      failed,
    });
  };

  it("an admin invite from an inviter demoted to member is 409 invite_not_pending and revoked, for a new person", async () => {
    const { org, staff, email, invite, token } = await setup("admin", "admin");
    await prisma.organizationMember.updateMany({
      where: { organizationId: org.id, userId: staff.id },
      data: { memberRole: "member" },
    });

    const res = await accept(null, signUp(token));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("invite_not_pending");
    await expectRevoked(invite.id, org.id, email, "demoted");
  });

  it("a member invite from an inviter demoted to member is 409 invite_not_pending and revoked", async () => {
    const { org, staff, email, invite, token } = await setup("member", "admin");
    await prisma.organizationMember.updateMany({
      where: { organizationId: org.id, userId: staff.id },
      data: { memberRole: "member" },
    });

    const res = await accept(null, signUp(token));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("invite_not_pending");
    await expectRevoked(invite.id, org.id, email, "demoted");
  });

  it("an inviter deactivated since is revoked, and the audit entry says so", async () => {
    const { org, staff, email, invite, token } = await setup("member", "admin");
    await prisma.user.update({
      where: { id: staff.id },
      data: { isActive: false },
    });

    const res = await accept(null, signUp(token));

    expect(res.status).toBe(409);
    await expectRevoked(invite.id, org.id, email, "deactivated");
  });

  it("is refused for an existing user too, and an inviter removed from the organization loses every role", async () => {
    const { org, staff, invite, token } = await setup("member", "admin");
    const user = await createTestUser();
    await prisma.organizationInvite.update({
      where: { id: invite.id },
      data: { email: user.email },
    });
    await prisma.organizationMember.deleteMany({
      where: { organizationId: org.id, userId: staff.id },
    });

    const res = await accept(await bearerFor(user), { token });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("invite_not_pending");
    const row = await prisma.organizationInvite.findUniqueOrThrow({
      where: { id: invite.id },
    });
    expect(row.status).toBe("revoked");
    expect(
      (
        await prisma.auditLogEntry.findFirstOrThrow({
          where: { entityType: "organizationInvite", entityId: invite.id },
        })
      ).metadata
    ).toEqual({ reason: "inviter_authority_lost", failed: "removed" });
    expect(
      await prisma.organizationMember.count({
        where: { organizationId: org.id, userId: user.id },
      })
    ).toBe(0);
  });

  it("an inviter who still holds the role, and a platform inviter who is no member, are unaffected", async () => {
    const { token } = await setup("admin", "admin");
    const platform = await acceptAsNew(inviter.id);

    expect((await accept(null, signUp(token))).status).toBe(200);
    expect(platform.status).toBe(200);
  });
});

/** An emailed invite from `invitedBy` to a new address, accepted anonymously. */
const acceptAsNew = async (invitedBy: string) => {
  const org = await newOrg();
  const { token } = await insertInvite({
    organizationId: org.id,
    email: newEmail(),
    invitedBy,
    role: "owner",
    emailed: true,
  });
  return accept(null, signUp(token));
};
