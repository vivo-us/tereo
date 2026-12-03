// @module-tag int
// @module-tag auth

import { getAccessTokenForUser } from "../../../../../../support/auth/login.js";
import { LOGIN_CLIENT } from "../../../../../../../definitions/index.js";
import { prisma } from "../../../../../../../utils/db/prisma.js";
import { describe, it, expect, beforeAll } from "vitest";
import {
  HTTP_STATUS,
  NON_EXISTENT_UUID,
} from "../../../../../../support/auth/constants.js";
import {
  createAdminUser,
  createTestRole,
  createTestUser,
} from "../../../../../../support/auth/users.js";
import {
  getPage,
  readTotals,
  walkPages,
} from "../../../../../../support/pages.js";

let adminToken: string;

beforeAll(async () => {
  const adminUser = await createAdminUser();
  // Through core's UI: a delegated token could not grant the test
  // service's permissions, which no core scope's ceiling covers.
  adminToken = await getAccessTokenForUser(
    adminUser,
    await prisma.oAuthClient.findUniqueOrThrow({
      where: { clientId: LOGIN_CLIENT.clientId },
    }),
    "openid profile email"
  );
});

/** A role held directly by `n` fresh users, globally. */
const roleHeldBy = async (n: number) => {
  const role = await createTestRole();
  const users = [];
  for (let i = 0; i < n; i++) {
    const user = await createTestUser();
    const assignment = await prisma.userRole.create({
      data: { userId: user.id, roleId: role.id },
    });
    users.push({ ...user, assignmentId: assignment.id });
  }
  return { role, users };
};

describe("GET /v1/admin/roles/:id/users", () => {
  it("lists each direct assignment under its own id", async () => {
    const { role, users } = await roleHeldBy(1);
    const [user] = users;

    const res = await getPage(`/v1/admin/roles/${role.id}/users`, adminToken);

    expect(res.status).toBe(HTTP_STATUS.OK);
    expect(res.body).toMatchObject({
      hasMore: false,
      limit: 50,
      nextCursor: null,
      prevCursor: null,
    });
    expect(res.body.data).toEqual([
      {
        id: user.assignmentId,
        userId: user.id,
        email: user.email,
        name: user.name,
        isActive: true,
        organizationId: null,
        organization: null,
        expiresAt: null,
        assignedAt: expect.any(String),
        via: { kind: "direct" },
      },
    ]);
  });

  it("pages the assignments by email, both ways, and counts them", async () => {
    const { role, users } = await roleHeldBy(5);
    const path = `/v1/admin/roles/${role.id}/users`;
    const byEmail = [...users]
      .sort((a, b) => (a.email < b.email ? -1 : 1))
      .map((u) => u.assignmentId);

    const { pages, forward, backward } = await walkPages(path, adminToken, {
      limit: "2",
    });
    expect(pages.map((p) => p.body.data.length)).toEqual([2, 2, 1]);
    expect(forward).toEqual(byEmail);
    expect(backward).toEqual(byEmail);

    const assigned = await walkPages(path, adminToken, {
      limit: "2",
      sort: "assignedAt",
    });
    expect(assigned.forward).toEqual(users.map((u) => u.assignmentId));

    expect(await readTotals(path, adminToken, { limit: "2" })).toEqual({
      total: 5,
      nextTotal: 5,
      omittedWithoutFlag: true,
    });
  });

  it("refuses another role's cursor, a changed sort and a limit over 200", async () => {
    const a = await roleHeldBy(2);
    const b = await roleHeldBy(2);
    const first = await getPage(
      `/v1/admin/roles/${a.role.id}/users`,
      adminToken,
      {
        limit: "1",
      }
    );
    const cursor = first.body.nextCursor!;

    const other = await getPage(
      `/v1/admin/roles/${b.role.id}/users`,
      adminToken,
      {
        limit: "1",
        cursor,
      }
    );
    expect(other.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(other.body.error).toBe("invalid_cursor");

    const resorted = await getPage(
      `/v1/admin/roles/${a.role.id}/users`,
      adminToken,
      { limit: "1", cursor, sort: "assignedAt" }
    );
    expect(resorted.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(resorted.body.error).toBe("invalid_cursor");

    const over = await getPage(
      `/v1/admin/roles/${a.role.id}/users`,
      adminToken,
      {
        limit: "201",
      }
    );
    expect(over.status).toBe(HTTP_STATUS.BAD_REQUEST);
  });

  it("should return 404 for non-existent role", async () => {
    const res = await getPage(
      `/v1/admin/roles/${NON_EXISTENT_UUID}/users`,
      adminToken
    );
    expect(res.status).toBe(HTTP_STATUS.NOT_FOUND);
  });
});
