// @module-tag int
// @module-tag auth

import { getAccessTokenForUser } from "../../../../../../support/auth/login.js";
import { LOGIN_CLIENT } from "../../../../../../../definitions/index.js";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "../../../../../../../utils/db/prisma.js";
import { randomUUID } from "node:crypto";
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

const groupIds: string[] = [];
let adminToken: string;
let actor: string;

beforeAll(async () => {
  const adminUser = await createAdminUser();
  actor = (await createTestUser()).id;
  adminToken = await getAccessTokenForUser(
    adminUser,
    await prisma.oAuthClient.findUniqueOrThrow({
      where: { clientId: LOGIN_CLIENT.clientId },
    }),
    "openid profile email"
  );
});

afterAll(async () => {
  await prisma.groupMember.deleteMany({ where: { groupId: { in: groupIds } } });
  await prisma.groupRole.deleteMany({ where: { groupId: { in: groupIds } } });
  await prisma.group.deleteMany({ where: { id: { in: groupIds } } });
});

/** A global group holding `roleId`, with `members` in it. */
const groupHolding = async (roleId: string, members: string[] = []) => {
  const group = await prisma.group.create({
    data: {
      organizationId: null,
      slug: `role-groups-${randomUUID().slice(0, 8)}`,
      name: `Role group ${randomUUID().slice(0, 8)}`,
      definitionSource: "local",
      createdBy: actor,
    },
  });
  groupIds.push(group.id);
  for (const userId of members) {
    await prisma.groupMember.create({
      data: { groupId: group.id, userId, addedBy: actor },
    });
  }
  await prisma.groupRole.create({
    data: { groupId: group.id, roleId, addedBy: actor },
  });
  return group;
};

describe("GET /v1/admin/roles/:id/groups", () => {
  it("lists the live groups holding the role, with member counts", async () => {
    const role = await createTestRole();
    const member = await createTestUser();
    const group = await groupHolding(role.id, [member.id]);
    const archived = await groupHolding(role.id);
    await prisma.group.update({
      where: { id: archived.id },
      data: { archivedAt: new Date() },
    });

    const res = await getPage(`/v1/admin/roles/${role.id}/groups`, adminToken);

    expect(res.status).toBe(HTTP_STATUS.OK);
    expect(res.body).toMatchObject({
      hasMore: false,
      limit: 50,
      prevCursor: null,
    });
    expect(res.body.data).toEqual([
      {
        id: group.id,
        slug: group.slug,
        name: group.name,
        createdAt: group.createdAt.toISOString(),
        organizationId: null,
        organization: null,
        memberCount: 1,
      },
    ]);
  });

  it("pages the groups by name, both ways, and counts them", async () => {
    const role = await createTestRole();
    const groups = [];
    for (let i = 0; i < 5; i++) groups.push(await groupHolding(role.id));
    const path = `/v1/admin/roles/${role.id}/groups`;
    const byName = [...groups]
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .map((g) => g.id);

    const { pages, forward, backward } = await walkPages(path, adminToken, {
      limit: "2",
    });
    expect(pages.map((p) => p.body.data.length)).toEqual([2, 2, 1]);
    expect(forward).toEqual(byName);
    expect(backward).toEqual(byName);
    expect(await readTotals(path, adminToken, { limit: "2" })).toEqual({
      total: 5,
      nextTotal: 5,
      omittedWithoutFlag: true,
    });
  });

  it("refuses another role's cursor, a changed sort and a limit over 200", async () => {
    const a = await createTestRole();
    const b = await createTestRole();
    for (const role of [a, b]) {
      await groupHolding(role.id);
      await groupHolding(role.id);
    }
    const first = await getPage(`/v1/admin/roles/${a.id}/groups`, adminToken, {
      limit: "1",
    });
    const cursor = first.body.nextCursor!;

    for (const [path, query] of [
      [`/v1/admin/roles/${b.id}/groups`, { limit: "1", cursor }],
      [`/v1/admin/roles/${a.id}/users`, { limit: "1", cursor }],
      [
        `/v1/admin/roles/${a.id}/groups`,
        { limit: "1", cursor, sort: "createdAt" },
      ],
    ] as const) {
      const res = await getPage(path, adminToken, query);
      expect(res.status, path).toBe(HTTP_STATUS.BAD_REQUEST);
      expect(res.body.error).toBe("invalid_cursor");
    }

    const over = await getPage(`/v1/admin/roles/${a.id}/groups`, adminToken, {
      limit: "201",
    });
    expect(over.status).toBe(HTTP_STATUS.BAD_REQUEST);
  });

  it("returns 404 for a non-existent role", async () => {
    const res = await getPage(
      `/v1/admin/roles/${NON_EXISTENT_UUID}/groups`,
      adminToken
    );
    expect(res.status).toBe(HTTP_STATUS.NOT_FOUND);
  });
});
