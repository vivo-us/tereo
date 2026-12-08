// @module-tag int
// @module-tag platform

import { BASE_URL, NON_EXISTENT_UUID } from "../../support/auth/constants.js";
import { createAdminUser, createTestUser } from "../../support/auth/users.js";
import { createTestOrganization } from "../../support/auth/organizations.js";
import { getAccessTokenForUser } from "../../support/auth/login.js";
import { createTestClient } from "../../support/auth/clients.js";
import { generateUniqueId } from "../../support/auth/crypto.js";
import { describe, it, expect, beforeAll } from "vitest";
import { prisma } from "../../../utils/db/prisma.js";
import { fetchJson } from "../../support/http.js";

let adminToken: string;

beforeAll(async () => {
  const client = await createTestClient();
  adminToken = await getAccessTokenForUser(await createAdminUser(), client);
});

describe("unknown input on /v1 routes that read none", () => {
  it("GET /v1/admin/users/:id?include=roles is 400 with one issue", async () => {
    const user = await createTestUser();

    const res = await fetchJson(
      "GET",
      `${BASE_URL}/v1/admin/users/${user.id}?include=roles`,
      adminToken
    );

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_request");
    expect(res.body.issues).toEqual([
      { path: "include", message: "Unknown query parameter" },
    ]);
  });

  it("POST /v1/admin/users?dryRun=true with a valid body is 400 and creates nothing", async () => {
    const email = `strict-${generateUniqueId()}@test.local`;

    const res = await fetchJson(
      "POST",
      `${BASE_URL}/v1/admin/users?dryRun=true`,
      adminToken,
      { email, password: "NewPassword123!", name: "Strict" }
    );

    expect(res.status).toBe(400);
    expect(res.body.issues).toEqual([
      { path: "dryRun", message: "Unknown query parameter" },
    ]);
    expect(await prisma.user.count({ where: { email } })).toBe(0);
  });

  it("POST .../invites/:inviteId/revoke with a body is 400, one issue per field", async () => {
    const org = await createTestOrganization(adminToken);

    const res = await fetchJson(
      "POST",
      `${BASE_URL}/v1/admin/organizations/${org.id}/invites/${NON_EXISTENT_UUID}/revoke`,
      adminToken,
      { reason: "dup", note: "x" }
    );

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_request");
    expect(res.body.issues).toEqual([
      { path: "reason", message: "Unknown field" },
      { path: "note", message: "Unknown field" },
    ]);
  });

  it("a bodyless POST still succeeds with no body and with {}", async () => {
    const first = await createTestOrganization(adminToken);
    const second = await createTestOrganization(adminToken);

    for (const o of [first, second]) {
      const off = await fetchJson(
        "PATCH",
        `${BASE_URL}/v1/admin/organizations/${o.id}`,
        adminToken,
        { isActive: false }
      );
      expect(off.status).toBe(200);
    }

    const none = await fetchJson(
      "POST",
      `${BASE_URL}/v1/admin/organizations/${first.id}/archive`,
      adminToken
    );
    const empty = await fetchJson(
      "POST",
      `${BASE_URL}/v1/admin/organizations/${second.id}/archive`,
      adminToken,
      {}
    );

    expect(none.status).toBe(204);
    expect(empty.status).toBe(204);
  });
});
