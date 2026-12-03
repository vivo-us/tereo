// @module-tag int
// @module-tag auth
import { ensureDefaultOrganization } from "../../../../../../../utils/defaultOrganization.js";
import { withTransaction } from "../../../../../../../utils/transaction.js";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createGroup } from "../../../../../../../utils/groups.js";
import db from "../../../../../../../utils/db/index.js";
import { randomUUID } from "node:crypto";
import {
  HTTP_STATUS,
  NON_EXISTENT_UUID,
} from "../../../../../../support/auth/constants.js";
import {
  createTestRole,
  createTestUser,
} from "../../../../../../support/auth/users.js";
import {
  ensureTestOrganization,
  getTestPrincipalToken,
} from "../../../../../../support/principals.js";
import {
  adminApi,
  deleteGroups,
  ensureGroupPermission,
  GROUP_PERMISSION,
  groupSlug,
  postGroup,
  PROVISIONING,
  roleGranting,
  type ApiGroup,
} from "../../../../../../support/groups.js";
import {
  getPage,
  readTotals,
  walkPages,
} from "../../../../../../support/pages.js";

const groupIds: string[] = [];
let admin: string;

const track = (group: ApiGroup) => {
  groupIds.push(group.id);
  return group;
};

beforeAll(async () => {
  await ensureDefaultOrganization();
  await ensureGroupPermission();
  admin = await getTestPrincipalToken({
    permissions: ["tereo.groups.admin", GROUP_PERMISSION],
  });
});

afterAll(async () => {
  await deleteGroups(groupIds);
});

describe("/v1/admin/groups/:id/roles", () => {
  it("replaces the roles, reporting what was added and removed", async () => {
    const [r1, r2] = [await roleGranting(), await roleGranting()];
    const group = track(await postGroup(admin, { roleIds: [r1.id] }));

    const res = await adminApi("PUT", `/groups/${group.id}/roles`, admin, {
      roleIds: [r2.id],
    });
    expect(res.status).toBe(HTTP_STATUS.OK);
    expect(res.body).toEqual({
      roles: [
        {
          id: r2.id,
          name: r2.name,
          displayName: r2.displayName,
          serviceId: null,
        },
      ],
      added: [r2.id],
      removed: [r1.id],
    });

    const list = await adminApi("GET", `/groups/${group.id}/roles`, admin);
    expect(list.status).toBe(HTTP_STATUS.OK);
    expect(list.body.data.map((r: { id: string }) => r.id)).toEqual([r2.id]);
  });

  it("pages the roles by name, every page with the group's ETag", async () => {
    const roles = await Promise.all(
      Array.from({ length: 5 }, () => roleGranting())
    );
    const group = track(
      await postGroup(admin, { roleIds: roles.map((r) => r.id) })
    );
    const path = `/v1/admin/groups/${group.id}/roles`;
    const byName = [...roles]
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      .map((r) => r.id);

    const { pages, forward, backward } = await walkPages(path, admin, {
      limit: "2",
    });
    expect(pages.map((p) => p.body.data.length)).toEqual([2, 2, 1]);
    expect(pages.map((p) => p.body.hasMore)).toEqual([true, true, false]);
    expect(pages[0].body).toMatchObject({ limit: 2, prevCursor: null });
    expect(forward).toEqual(byName);
    expect(backward).toEqual(byName);
    const etag = (await getPage(`/v1/admin/groups/${group.id}`, admin)).etag;
    expect(etag).toBeTruthy();
    expect(pages.map((p) => p.etag)).toEqual([etag, etag, etag]);
  });

  it("counts the group's roles on every page with includeTotal", async () => {
    const roles = await Promise.all(
      Array.from({ length: 3 }, () => roleGranting())
    );
    const group = track(
      await postGroup(admin, { roleIds: roles.map((r) => r.id) })
    );
    expect(
      await readTotals(`/v1/admin/groups/${group.id}/roles`, admin, {
        limit: "2",
      })
    ).toEqual({ total: 3, nextTotal: 3, omittedWithoutFlag: true });
  });

  it("defaults to 50 roles a page and refuses a limit over 200", async () => {
    const group = track(await postGroup(admin));
    const path = `/v1/admin/groups/${group.id}/roles`;
    expect((await getPage(path, admin)).body).toEqual({
      data: [],
      hasMore: false,
      limit: 50,
      nextCursor: null,
      prevCursor: null,
    });
    const over = await getPage(path, admin, { limit: "201" });
    expect(over.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(over.body.error).toBe("invalid_request");
  });

  it("refuses another group's cursor", async () => {
    const roles = [await roleGranting(), await roleGranting()];
    const ids = roles.map((r) => r.id);
    const [a, b] = [
      track(await postGroup(admin, { roleIds: ids })),
      track(await postGroup(admin, { roleIds: ids })),
    ];
    const first = await getPage(`/v1/admin/groups/${a.id}/roles`, admin, {
      limit: "1",
    });
    const other = await getPage(`/v1/admin/groups/${b.id}/roles`, admin, {
      limit: "1",
      cursor: first.body.nextCursor!,
    });
    expect(other.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(other.body.error).toBe("invalid_cursor");
  });

  it("gives current members a role added to the group", async () => {
    const group = track(await postGroup(admin));
    const user = (await createTestUser()).id;
    await adminApi("POST", `/groups/${group.id}/members`, admin, {
      userIds: [user],
    });
    const role = await roleGranting();

    await adminApi("PUT", `/groups/${group.id}/roles`, admin, {
      roleIds: [role.id],
    });
    const perms = await db.roles.getUserPermissions(user);
    expect(perms).toContain(GROUP_PERMISSION);
  });

  it("returns 400 unknown_role for a missing role", async () => {
    const group = track(await postGroup(admin));
    const res = await adminApi("PUT", `/groups/${group.id}/roles`, admin, {
      roleIds: [NON_EXISTENT_UUID],
    });
    expect(res.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(res.body.error).toBe("unknown_role");
  });

  it("returns 403 for a system role on an organization's group", async () => {
    const orgId = await ensureTestOrganization(`roles-${randomUUID()}`);
    const group = track(await postGroup(admin, { organizationId: orgId }));
    const systemRole = await createTestRole({ isSystem: true });
    const res = await adminApi("PUT", `/groups/${group.id}/roles`, admin, {
      roleIds: [systemRole.id],
    });
    expect(res.status).toBe(HTTP_STATUS.FORBIDDEN);
  });

  it("returns 409 managed_by_provisioning for a provisioned group", async () => {
    const { group } = await withTransaction((tx) =>
      createGroup(
        PROVISIONING,
        { organizationId: null, slug: groupSlug("prov"), name: "Provisioned" },
        tx
      )
    );
    groupIds.push(group.id);
    const res = await adminApi("PUT", `/groups/${group.id}/roles`, admin, {
      roleIds: [],
    });
    expect(res.status).toBe(HTTP_STATUS.CONFLICT);
    expect(res.body.error).toBe("managed_by_provisioning");
  });

  it("returns 400 invalid_request for a non-UUID role id", async () => {
    const group = track(await postGroup(admin));
    const res = await adminApi("PUT", `/groups/${group.id}/roles`, admin, {
      roleIds: ["x"],
    });
    expect(res.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(res.body.error).toBe("invalid_request");
  });
});
