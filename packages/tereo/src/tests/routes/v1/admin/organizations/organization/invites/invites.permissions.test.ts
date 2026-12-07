// @module-tag int
// @module-tag auth

import { getAccessTokenForUser } from "../../../../../../support/auth/login.js";
import { createTestClient } from "../../../../../../support/auth/clients.js";
import { BASE_URL } from "../../../../../../support/auth/constants.js";
import { fetchJson } from "../../../../../../support/http.js";
import { describe, it, expect, beforeAll } from "vitest";
import {
  addTestOrgMember,
  createTestOrganization,
} from "../../../../../../support/auth/organizations.js";
import {
  createAdminUser,
  createTestUser,
} from "../../../../../../support/auth/users.js";

let platformToken: string;
let orgA: { id: string };
let orgB: { id: string };
let adminOfA: string;
let memberOfA: string;
let outsider: string;
let inviteInB: string;

const url = (orgId: string, rest = "") =>
  `${BASE_URL}/v1/admin/organizations/${orgId}/invites${rest}`;

beforeAll(async () => {
  const client = await createTestClient();
  platformToken = await getAccessTokenForUser(await createAdminUser(), client);
  orgA = await createTestOrganization(platformToken);
  orgB = await createTestOrganization(platformToken);
  const admin = await createTestUser();
  await addTestOrgMember(platformToken, orgA.id, admin.id, "admin");
  adminOfA = await getAccessTokenForUser(admin, client);
  const member = await createTestUser();
  await addTestOrgMember(platformToken, orgA.id, member.id, "member");
  memberOfA = await getAccessTokenForUser(member, client);
  outsider = await getAccessTokenForUser(await createTestUser(), client);
  const created = await fetchJson("POST", url(orgB.id), platformToken, {
    email: `b-${Date.now()}@test.local`,
    role: "member",
  });
  expect(created.status).toBe(201);
  inviteInB = created.body.id;
});

describe("organization invites: who may call", () => {
  it("an admin of one organization has no access to another's invites", async () => {
    const calls = [
      fetchJson("GET", url(orgB.id), adminOfA),
      fetchJson("GET", url(orgB.id, `/${inviteInB}`), adminOfA),
      fetchJson("POST", url(orgB.id, `/${inviteInB}/revoke`), adminOfA),
      fetchJson("POST", url(orgB.id), adminOfA, {
        email: "x@test.local",
        role: "member",
      }),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(403);
  });

  it("a plain member and a non-member are refused everywhere", async () => {
    for (const token of [memberOfA, outsider]) {
      const calls = [
        fetchJson("GET", url(orgA.id), token),
        fetchJson("POST", url(orgA.id), token, {
          email: "x@test.local",
          role: "member",
        }),
      ];
      for (const res of await Promise.all(calls)) expect(res.status).toBe(403);
    }
  });

  it("no token is 401", async () => {
    expect((await fetchJson("GET", url(orgA.id), null)).status).toBe(401);
  });
});
