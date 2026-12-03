// @module-tag int
// @module-tag auth

import { getAccessTokenForUser } from "../../../../../../support/auth/login.js";
import { createTestClient } from "../../../../../../support/auth/clients.js";
import { prisma } from "../../../../../../../utils/db/prisma.js";
import { describe, it, expect, beforeAll } from "vitest";
import { randomUUID } from "node:crypto";
import {
  createTestOrganization,
  addTestOrgMember,
  type OrganizationMembersResponse,
  type OrganizationMemberResponse,
} from "../../../../../../support/auth/organizations.js";
import {
  BASE_URL,
  HTTP_STATUS,
  NON_EXISTENT_UUID,
} from "../../../../../../support/auth/constants.js";
import {
  createTestUser,
  createAdminUser,
} from "../../../../../../support/auth/users.js";
import {
  getPage,
  readTotals,
  walkPages,
} from "../../../../../../support/pages.js";

let adminUser: Awaited<ReturnType<typeof createAdminUser>>;
let adminToken: string;

beforeAll(async () => {
  const testClient = await createTestClient();
  adminUser = await createAdminUser();
  adminToken = await getAccessTokenForUser(adminUser, testClient);
});

describe("POST /v1/admin/organizations/:id/members", () => {
  it("should add a member with default role", async () => {
    const org = await createTestOrganization(adminToken);
    const user = await createTestUser();

    const response = await fetch(
      `${BASE_URL}/v1/admin/organizations/${org.id}/members`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ userId: user.id }),
      }
    );

    const data = (await response.json()) as OrganizationMemberResponse;
    expect(response.status).toBe(HTTP_STATUS.CREATED);
    expect(data.memberRole).toBe("member");
    expect(data.user.id).toBe(user.id);

    const entry = await prisma.auditLogEntry.findFirst({
      where: { entityType: "OrganizationMember", entityId: data.id },
    });
    expect(entry).toMatchObject({
      action: "CREATE",
      organizationId: org.id,
      userId: adminUser.id,
      entityName: user.email,
      metadata: { userId: user.id, memberRole: "member" },
    });
  });

  it("should return 400 unknown_user for a userId that names no user", async () => {
    const org = await createTestOrganization(adminToken);

    const response = await fetch(
      `${BASE_URL}/v1/admin/organizations/${org.id}/members`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ userId: randomUUID() }),
      }
    );

    expect(response.status).toBe(HTTP_STATUS.BAD_REQUEST);
    const data = (await response.json()) as { error: string };
    expect(data.error).toBe("unknown_user");
  });

  it("should add a member with owner role", async () => {
    const org = await createTestOrganization(adminToken);
    const user = await createTestUser();

    const response = await fetch(
      `${BASE_URL}/v1/admin/organizations/${org.id}/members`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ userId: user.id, memberRole: "owner" }),
      }
    );

    const data = (await response.json()) as OrganizationMemberResponse;
    expect(response.status).toBe(HTTP_STATUS.CREATED);
    expect(data.memberRole).toBe("owner");
  });

  it("should return 409 when user is already a member", async () => {
    const org = await createTestOrganization(adminToken);
    const user = await createTestUser();
    await addTestOrgMember(adminToken, org.id, user.id);

    const response = await fetch(
      `${BASE_URL}/v1/admin/organizations/${org.id}/members`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ userId: user.id }),
      }
    );

    expect(response.status).toBe(HTTP_STATUS.CONFLICT);
  });

  it("should return 404 for non-existent organization", async () => {
    const user = await createTestUser();

    const response = await fetch(
      `${BASE_URL}/v1/admin/organizations/${NON_EXISTENT_UUID}/members`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ userId: user.id }),
      }
    );

    expect(response.status).toBe(HTTP_STATUS.NOT_FOUND);
  });

  it("should return 400 for invalid memberRole", async () => {
    const org = await createTestOrganization(adminToken);
    const user = await createTestUser();

    const response = await fetch(
      `${BASE_URL}/v1/admin/organizations/${org.id}/members`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ userId: user.id, memberRole: "superadmin" }),
      }
    );

    expect(response.status).toBe(HTTP_STATUS.BAD_REQUEST);
    const error = (await response.json()) as {
      error?: string;
      error_description?: string;
    };
    expect(error.error).toBe("invalid_request");
    expect(error.error_description).toMatch(
      /^Invalid request body\. memberRole: /
    );
  });
});

describe("GET /v1/admin/organizations/:id/members", () => {
  it("should list members of an organization", async () => {
    const org = await createTestOrganization(adminToken);
    const user = await createTestUser();
    await addTestOrgMember(adminToken, org.id, user.id);

    const response = await fetch(
      `${BASE_URL}/v1/admin/organizations/${org.id}/members`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );

    const data = (await response.json()) as OrganizationMembersResponse;
    expect(response.status).toBe(HTTP_STATUS.OK);
    expect(data.data.map((m) => m.user.id)).toContain(user.id);
  });

  it("pages the members by email or join date, both ways, and counts them", async () => {
    const org = await createTestOrganization(adminToken);
    const users = [];
    for (let i = 0; i < 4; i++) {
      const user = await createTestUser();
      await addTestOrgMember(adminToken, org.id, user.id);
      users.push(user);
    }
    const path = `/v1/admin/organizations/${org.id}/members`;
    const members = await prisma.organizationMember.findMany({
      where: { organizationId: org.id },
      include: { user: { select: { email: true } } },
    });
    const byEmail = [...members]
      .sort((a, b) => (a.user.email < b.user.email ? -1 : 1))
      .map((m) => m.id);

    const { pages, forward, backward } = await walkPages(path, adminToken, {
      limit: "2",
    });
    expect(pages[0].body).toMatchObject({ limit: 2, prevCursor: null });
    expect(forward).toEqual(byEmail);
    expect(backward).toEqual(byEmail);
    const joined = await walkPages(path, adminToken, {
      limit: "2",
      sort: "createdAt",
    });
    expect(joined.backward).toEqual(joined.forward);
    expect(await readTotals(path, adminToken, { limit: "2" })).toEqual({
      total: members.length,
      nextTotal: members.length,
      omittedWithoutFlag: true,
    });

    const other = await createTestOrganization(adminToken);
    await addTestOrgMember(adminToken, other.id, users[0].id);
    const cursor = pages[0].body.nextCursor!;
    for (const [p, query] of [
      [`/v1/admin/organizations/${other.id}/members`, { limit: "2", cursor }],
      [path, { limit: "2", cursor, sort: "createdAt" }],
    ] as const) {
      const res = await getPage(p, adminToken, query);
      expect(res.status).toBe(HTTP_STATUS.BAD_REQUEST);
      expect(res.body.error).toBe("invalid_cursor");
    }
    expect((await getPage(path, adminToken)).body.limit).toBe(50);
    expect((await getPage(path, adminToken, { limit: "201" })).status).toBe(
      HTTP_STATUS.BAD_REQUEST
    );
  });

  it("should return 404 for non-existent organization", async () => {
    const response = await fetch(
      `${BASE_URL}/v1/admin/organizations/${NON_EXISTENT_UUID}/members`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    expect(response.status).toBe(HTTP_STATUS.NOT_FOUND);
  });
});
