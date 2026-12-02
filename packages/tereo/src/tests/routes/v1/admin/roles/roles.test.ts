// @module-tag int
// @module-tag auth

import { BASE_URL, HTTP_STATUS } from "../../../../support/auth/constants.js";
import { getAccessTokenForUser } from "../../../../support/auth/login.js";
import { generateUniqueId } from "../../../../support/auth/crypto.js";
import { pageGetter, walkPages } from "../../../../support/paging.js";
import { LOGIN_CLIENT } from "../../../../../definitions/index.js";
import { prisma } from "../../../../../utils/db/prisma.js";
import { describe, it, expect, beforeAll } from "vitest";
import {
  createAdminUser,
  createTestRole,
} from "../../../../support/auth/users.js";

interface RoleResponse {
  id?: string;
  name?: string;
  displayName?: string;
  description?: string;
  isSystem?: boolean;
  [key: string]: unknown;
}

interface RolesListResponse {
  data?: RoleResponse[];
  roles?: RoleResponse[];
  [key: string]: unknown;
}

interface ErrorResponse {
  error?: string;
  error_description?: string;
  message?: string;
  [key: string]: unknown;
}

let testRole: Awaited<ReturnType<typeof createTestRole>>;
let adminToken: string;

beforeAll(async () => {
  const adminUser = await createAdminUser();
  testRole = await createTestRole();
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

describe("GET /v1/admin/roles", () => {
  it("should list roles with admin token", async () => {
    const response = await fetch(`${BASE_URL}/v1/admin/roles`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    const data = (await response.json()) as RolesListResponse;

    expect(response.status).toBe(HTTP_STATUS.OK);
    // Response uses "data" key for the array
    expect(Array.isArray(data.data || data.roles)).toBe(true);
  });

  it("filters by isActive", async () => {
    const inactive = await createTestRole();
    await prisma.role.update({
      where: { id: inactive.id },
      data: { isActive: false },
    });

    const list = async (name: string, isActive: string) => {
      const response = await fetch(
        `${BASE_URL}/v1/admin/roles?filter[isActive]=${isActive}` +
          `&filter[name]=${name}&filter[name_op]=equals`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      expect(response.status).toBe(HTTP_STATUS.OK);
      const data = (await response.json()) as RolesListResponse;
      return (data.data ?? []).map((r) => r.id);
    };

    expect(await list(testRole.name, "true")).toEqual([testRole.id]);
    expect(await list(testRole.name, "false")).toEqual([]);
    expect(await list(inactive.name, "false")).toEqual([inactive.id]);
    expect(await list(inactive.name, "true")).toEqual([]);
  });

  describe("paging", () => {
    const prefix = `paging-${generateUniqueId()}-`;
    const query = {
      "filter[name]": prefix,
      "filter[name_op]": "contains",
      limit: "3",
    };
    const url = `${BASE_URL}/v1/admin/roles`;

    beforeAll(async () => {
      // Seven roles with one createdAt: every page boundary is a tie.
      const createdAt = new Date("2026-06-01T00:00:00Z");
      for (let i = 0; i < 7; i++) {
        const role = await createTestRole({ name: `${prefix}${i}` });
        await prisma.role.update({
          where: { id: role.id },
          data: { createdAt },
        });
      }
    });

    it("reads the same pages backward by prevCursor as forward", async () => {
      const { forward, backward, first } = await walkPages(
        pageGetter(url, adminToken),
        query
      );
      expect(first.prevCursor).toBeNull();
      expect(forward.map((p) => p.length)).toEqual([3, 3, 1]);
      expect(new Set(forward.flat()).size).toBe(7);
      expect(backward).toEqual([...forward].reverse());
    });

    it("counts the filtered roles on every page with includeTotal", async () => {
      const get = pageGetter(url, adminToken);
      const first = (await get({ ...query, includeTotal: "true" })) as {
        total?: number;
        nextCursor: string | null;
      };
      expect(first.total).toBe(7);
      const second = (await get({
        ...query,
        includeTotal: "true",
        cursor: first.nextCursor!,
      })) as { total?: number };
      expect(second.total).toBe(7);
      expect("total" in (await get(query))).toBe(false);
    });

    it("refuses a cursor read with other filters, not with another limit", async () => {
      const first = await pageGetter(url, adminToken)(query);
      const page2 = (extra: Record<string, string>) =>
        fetch(
          `${url}?${new URLSearchParams({ ...query, ...extra, cursor: first.nextCursor! })}`,
          { headers: { Authorization: `Bearer ${adminToken}` } }
        );

      const refiltered = await page2({ includeArchived: "true" });
      expect(refiltered.status).toBe(400);
      expect(((await refiltered.json()) as ErrorResponse).error).toBe(
        "invalid_cursor"
      );
      expect((await page2({ limit: "2" })).status).toBe(200);
    });
  });
});

describe("POST /v1/admin/roles", () => {
  it("should create a new role", async () => {
    const uniqueId = generateUniqueId();
    const newRoleData = {
      name: `new-role-${uniqueId}`,
      displayName: `New Role ${uniqueId}`,
      description: "A newly created test role",
    };

    const response = await fetch(`${BASE_URL}/v1/admin/roles`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(newRoleData),
    });

    const data = (await response.json()) as RoleResponse;

    expect(response.status).toBe(HTTP_STATUS.CREATED);
    expect(data.name).toBe(newRoleData.name);
    expect(data.displayName).toBe(newRoleData.displayName);
  });

  it("names the field a validation error is about", async () => {
    const response = await fetch(`${BASE_URL}/v1/admin/roles`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "isaac admin", displayName: "Isaac" }),
    });

    expect(response.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(await response.json()).toMatchObject({
      error: "invalid_request",
      issues: [{ path: "name", message: expect.stringMatching(/^Role name/) }],
    });
  });

  it("should reject duplicate role name", async () => {
    const response = await fetch(`${BASE_URL}/v1/admin/roles`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: testRole.name,
        displayName: "Duplicate Role",
      }),
    });

    expect(response.status).toBe(HTTP_STATUS.CONFLICT);
    expect(((await response.json()) as ErrorResponse).error).toBe("name_taken");
  });
});
