// @module-tag int
// @module-tag auth

import { BASE_URL, HTTP_STATUS } from "../../../../support/auth/constants.js";
import { getAccessTokenForUser } from "../../../../support/auth/login.js";
import { createTestClient } from "../../../../support/auth/clients.js";
import { generateUniqueId } from "../../../../support/auth/crypto.js";
import { prisma } from "../../../../../utils/db/prisma.js";
import { readTotals } from "../../../../support/pages.js";
import { describe, it, expect, beforeAll } from "vitest";
import {
  CORE_SERVICE,
  CORE_SERVICE_ID,
} from "../../../../../definitions/index.js";
import {
  createAdminUser,
  createTestPermission,
} from "../../../../support/auth/users.js";

interface PermissionResponse {
  id: string;
  name: string;
  displayName: string;
  serviceId: string;
  serviceName: string;
  retiredAt: string | null;
}

interface PermissionsListResponse {
  data: PermissionResponse[];
}

// Permissions are declared in code and registered at boot; the admin API
// only reads them. Retirement is covered with the registry (tests/registry).

let testPermission: Awaited<ReturnType<typeof createTestPermission>>;
let adminToken: string;

beforeAll(async () => {
  const testClient = await createTestClient();
  const adminUser = await createAdminUser();
  testPermission = await createTestPermission();
  adminToken = await getAccessTokenForUser(adminUser, testClient);
});

const get = (path: string, token?: string) =>
  fetch(`${BASE_URL}/v1/admin/permissions${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

describe("GET /v1/admin/permissions", () => {
  it("lists permissions, core's among them, with their owner", async () => {
    const response = await get(
      "?filter[name]=tereo.users.read&filter[name_op]=equals",
      adminToken
    );
    const data = (await response.json()) as PermissionsListResponse;

    expect(response.status).toBe(HTTP_STATUS.OK);
    expect(data.data).toHaveLength(1);
    expect(data.data[0].serviceId).toBe(CORE_SERVICE_ID);
    expect(data.data[0].serviceName).toBe(CORE_SERVICE.name);
  });

  it("hides retired permissions unless includeRetired=true", async () => {
    const retired = await createTestPermission();
    await prisma.permission.update({
      where: { id: retired.id },
      data: { retiredAt: new Date() },
    });
    const filter = `filter[name]=${retired.name}&filter[name_op]=equals`;

    const hidden = (await (
      await get(`?${filter}`, adminToken)
    ).json()) as PermissionsListResponse;
    expect(hidden.data).toHaveLength(0);

    const shown = (await (
      await get(`?${filter}&includeRetired=true`, adminToken)
    ).json()) as PermissionsListResponse;
    expect(shown.data).toHaveLength(1);
    expect(shown.data[0].retiredAt).not.toBeNull();
  });

  it("counts the filtered permissions, retired only when included, with includeTotal", async () => {
    const marker = `Total ${generateUniqueId()}`;
    const made = [];
    for (let i = 0; i < 3; i++) {
      made.push(await createTestPermission({ displayName: `${marker} ${i}` }));
    }
    await prisma.permission.update({
      where: { id: made[2].id },
      data: { retiredAt: new Date() },
    });
    const query = {
      limit: "1",
      "filter[displayName]": marker,
      "filter[displayName_op]": "contains",
    };

    expect(
      await readTotals("/v1/admin/permissions", adminToken, query)
    ).toEqual({ total: 2, nextTotal: 2, omittedWithoutFlag: true });
    expect(
      await readTotals("/v1/admin/permissions", adminToken, {
        ...query,
        includeRetired: "true",
      })
    ).toEqual({ total: 3, nextTotal: 3, omittedWithoutFlag: true });
  });
});

describe("POST /v1/admin/permissions, PATCH and DELETE /v1/admin/permissions/:id, POST /v1/admin/permissions/:id/archive and /restore: writes are gone", () => {
  it.each([
    ["POST", ""],
    ["PATCH", "/:id"],
    ["DELETE", "/:id"],
    ["POST", "/:id/archive"],
    ["POST", "/:id/restore"],
  ])("%s %s is 404", async (method, path) => {
    const response = await fetch(
      `${BASE_URL}/v1/admin/permissions${path.replace(":id", testPermission.id)}`,
      {
        method,
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: "x.read", displayName: "X" }),
      }
    );
    expect(response.status).toBe(HTTP_STATUS.NOT_FOUND);
  });
});
