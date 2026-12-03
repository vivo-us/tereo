// @module-tag int
// @module-tag auth
import { ensureDefaultOrganization } from "../../../../../../../utils/defaultOrganization.js";
import { withTransaction } from "../../../../../../../utils/transaction.js";
import { createTestUser } from "../../../../../../support/auth/users.js";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import {
  HTTP_STATUS,
  NON_EXISTENT_UUID,
} from "../../../../../../support/auth/constants.js";
import {
  ensureTestOrganization,
  getTestPrincipalToken,
} from "../../../../../../support/principals.js";
import {
  archiveGroup,
  createGroup,
  addMembers,
} from "../../../../../../../utils/groups.js";
import {
  adminApi,
  deleteGroups,
  groupSlug,
  joinOrg,
  PROVISIONING,
  type ApiGroup,
} from "../../../../../../support/groups.js";
import {
  getPage,
  readTotals,
  walkPages,
} from "../../../../../../support/pages.js";

const groupIds: string[] = [];
let reader: string;

/** A group, provisioned, with `userId` as a member; global unless `organizationId`. */
const groupWith = async (
  userId: string,
  organizationId: string | null = null
) => {
  const group = await withTransaction(async (tx) => {
    const { group } = await createGroup(
      PROVISIONING,
      { organizationId, slug: groupSlug("user"), name: "Member of" },
      tx
    );
    await addMembers(PROVISIONING, group.id, [userId], tx);
    return group;
  });
  groupIds.push(group.id);
  return group;
};

beforeAll(async () => {
  await ensureDefaultOrganization();
  reader = await getTestPrincipalToken({ permissions: ["tereo.users.read"] });
});

afterAll(async () => {
  await deleteGroups(groupIds);
});

describe("GET /v1/admin/users/:id/groups", () => {
  it("lists the user's groups with member counts", async () => {
    const user = (await createTestUser()).id;
    const a = await groupWith(user);
    const b = await groupWith(user);

    const res = await adminApi("GET", `/users/${user}/groups`, reader);
    expect(res.status).toBe(HTTP_STATUS.OK);
    expect(res.body.nextCursor).toBeNull();
    expect(res.body.data.map((g: ApiGroup) => g.id).sort()).toEqual(
      [a.id, b.id].sort()
    );
    expect(res.body.data[0]).toMatchObject({
      definitionSource: "provisioned",
      memberCount: 1,
    });
  });

  it("names each group's organization, null for a global group", async () => {
    const user = (await createTestUser()).id;
    const label = `user-groups-${randomUUID()}`;
    const orgId = await ensureTestOrganization(label);
    await joinOrg(orgId, user);
    const global = await groupWith(user);
    const inOrg = await groupWith(user, orgId);

    const res = await adminApi("GET", `/users/${user}/groups`, reader);
    expect(res.status).toBe(HTTP_STATUS.OK);
    const byId = new Map(res.body.data.map((g: ApiGroup) => [g.id, g]));
    expect(byId.get(global.id)).toMatchObject({ organization: null });
    expect(byId.get(inOrg.id)).toMatchObject({
      organizationId: orgId,
      organization: { id: orgId, name: `Test Org ${label}` },
    });
  });

  it("leaves archived groups out unless includeArchived=true", async () => {
    const user = (await createTestUser()).id;
    const group = await groupWith(user);
    await withTransaction((tx) => archiveGroup(PROVISIONING, group.id, tx));

    const live = await adminApi("GET", `/users/${user}/groups`, reader);
    expect(live.body.data).toEqual([]);
    const all = await adminApi(
      "GET",
      `/users/${user}/groups?includeArchived=true`,
      reader
    );
    expect(all.body.data.map((g: ApiGroup) => g.id)).toEqual([group.id]);
  });

  it("pages the groups oldest first, under the same includeArchived", async () => {
    const user = (await createTestUser()).id;
    const groups: Awaited<ReturnType<typeof groupWith>>[] = [];
    for (let i = 0; i < 5; i++) groups.push(await groupWith(user));
    await withTransaction((tx) => archiveGroup(PROVISIONING, groups[4].id, tx));
    const path = `/v1/admin/users/${user}/groups`;

    const all = await walkPages(path, reader, {
      limit: "2",
      includeArchived: "true",
    });
    expect(all.pages.map((p) => p.body.data.length)).toEqual([2, 2, 1]);
    expect(all.forward).toEqual(groups.map((g) => g.id));
    expect(all.backward).toEqual(groups.map((g) => g.id));
    const live = await walkPages(path, reader, { limit: "2" });
    expect(live.forward).toEqual(groups.slice(0, 4).map((g) => g.id));

    const other = await getPage(path, reader, {
      limit: "2",
      cursor: all.pages[0].body.nextCursor!,
    });
    expect(other.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(other.body.error).toBe("invalid_cursor");
  });

  it("counts the user's groups, under the same includeArchived, with includeTotal", async () => {
    const user = (await createTestUser()).id;
    const groups: Awaited<ReturnType<typeof groupWith>>[] = [];
    for (let i = 0; i < 3; i++) groups.push(await groupWith(user));
    await withTransaction((tx) => archiveGroup(PROVISIONING, groups[2].id, tx));
    const path = `/v1/admin/users/${user}/groups`;

    expect(await readTotals(path, reader, { limit: "1" })).toEqual({
      total: 2,
      nextTotal: 2,
      omittedWithoutFlag: true,
    });
    expect(
      await readTotals(path, reader, { limit: "2", includeArchived: "true" })
    ).toEqual({ total: 3, nextTotal: 3, omittedWithoutFlag: true });
  });

  it("defaults to 50 groups a page and refuses a limit over 200", async () => {
    const user = (await createTestUser()).id;
    const path = `/v1/admin/users/${user}/groups`;
    expect((await getPage(path, reader)).body).toMatchObject({
      hasMore: false,
      limit: 50,
      nextCursor: null,
      prevCursor: null,
    });
    const over = await getPage(path, reader, { limit: "201" });
    expect(over.status).toBe(HTTP_STATUS.BAD_REQUEST);
  });

  it("returns 404 for a missing user", async () => {
    const res = await adminApi(
      "GET",
      `/users/${NON_EXISTENT_UUID}/groups`,
      reader
    );
    expect(res.status).toBe(HTTP_STATUS.NOT_FOUND);
  });
});
