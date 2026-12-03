// @module-tag int
// @module-tag auth

import type { FakeOidcProvider } from "../../../../../../support/fakeOidcProvider.js";
import { startFakeOidcProvider } from "../../../../../../support/fakeOidcProvider.js";
import { ensurePermission } from "../../../../../../support/testService.js";
import { generateUniqueId } from "../../../../../../support/auth/crypto.js";
import { SYSTEM_USER_ID } from "../../../../../../../definitions/index.js";
import { createTestRole } from "../../../../../../support/auth/users.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../../../../../../utils/db/prisma.js";
import { CORE_URL } from "../../../../../../support/coreUrl.js";
import { randomUUID } from "node:crypto";
import {
  ensureTestMembership,
  ensureTestOrganization,
  getTestPrincipalToken,
} from "../../../../../../support/principals.js";
import {
  getPage,
  readTotals,
  walkPages,
} from "../../../../../../support/pages.js";

declare global {
  interface Response {
    // Test bodies are checked field by field.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    json(): Promise<any>;
  }
}

const BASE = `${CORE_URL}/v1/admin/identity-providers`;

let fake: FakeOidcProvider;
let writeToken: string;
let readToken: string;
let orgId: string;

beforeAll(async () => {
  fake = await startFakeOidcProvider();
  writeToken = await getTestPrincipalToken({
    permissions: [
      "tereo.identity-providers.write",
      "tereo.organizations.write",
    ],
  });
  readToken = await getTestPrincipalToken({
    permissions: ["tereo.identity-providers.read"],
  });
  orgId = await ensureTestOrganization(`idp-org-${generateUniqueId()}`);
});

afterAll(async () => {
  await fake.close();
});

const call = (token: string, method: string, path: string, body?: unknown) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const createProvider = async (overrides: Record<string, unknown> = {}) => {
  const response = await call(writeToken, "POST", "", {
    slug: `p-${generateUniqueId().toLowerCase()}`.slice(0, 40),
    displayName: "Fake IdP",
    kind: "oidc",
    issuer: fake.issuer,
    clientId: fake.clientId,
    clientSecret: fake.clientSecret,
    ...overrides,
  });
  return response;
};

const newProvider = async () => {
  const response = await createProvider();
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; slug: string };
};

describe("GET and POST /v1/admin/identity-providers/:id/domains", () => {
  let roleWithOrgPerm: { id: string };
  let ownerToken: string;

  beforeAll(async () => {
    const permName = `idp.test.p${generateUniqueId().toLowerCase()}`;
    roleWithOrgPerm = await makeRole(permName, true);
    ownerToken = await getTestPrincipalToken({
      permissions: ["tereo.identity-providers.write", permName],
    });
  });

  const makeRole = async (permission: string, orgAssignable: boolean) => {
    const perm = await ensurePermission(permission);
    await prisma.permission.update({
      where: { id: perm.id },
      data: { orgAssignable },
    });
    const role = await createTestRole();
    await prisma.rolePermission.create({
      data: { roleId: role.id, permissionId: perm.id },
    });
    return role;
  };

  const postDomain = (token: string, providerId: string, body: object) =>
    call(token, "POST", `/${providerId}/domains`, {
      organizationId: orgId,
      autoAccept: false,
      ssoOnly: false,
      roleIds: [],
      ...body,
    });

  it("binds an auto-accept domain only for tereo.organizations.write or an admin of the organization", async () => {
    const provider = await newProvider();
    const userId = randomUUID();
    const token = await getTestPrincipalToken({
      userId,
      permissions: ["tereo.identity-providers.write"],
    });
    const domain = () => `aa-${generateUniqueId().toLowerCase()}.com`;

    const refused = await postDomain(token, provider.id, {
      domain: domain(),
      autoAccept: true,
    });
    expect(refused.status).toBe(403);
    expect((await refused.json()).error).toBe("organization_not_permitted");

    // Without auto-accept the domain adds nobody to the organization.
    const manual = await postDomain(token, provider.id, { domain: domain() });
    expect(manual.status).toBe(201);

    // Plain membership is not authority over the organization.
    await ensureTestMembership(userId, orgId);
    const asMember = await postDomain(token, provider.id, {
      domain: domain(),
      autoAccept: true,
    });
    expect((await asMember.json()).error).toBe("organization_not_permitted");

    await prisma.organizationMember.update({
      where: { organizationId_userId: { organizationId: orgId, userId } },
      data: { memberRole: "admin" },
    });
    const allowed = await postDomain(token, provider.id, {
      domain: domain(),
      autoAccept: true,
    });
    expect(allowed.status).toBe(201);
  });

  it("normalizes the domain and lists it", async () => {
    const provider = await newProvider();
    const name = `acme-${generateUniqueId().toLowerCase()}.com`;
    const response = await postDomain(writeToken, provider.id, {
      domain: `@${name.toUpperCase()}`,
      autoAccept: true,
    });
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.domain).toBe(name);
    expect(body.organization.id).toBe(orgId);
    expect(body.autoAccept).toBe(true);

    const list = await (
      await call(readToken, "GET", `/${provider.id}/domains`)
    ).json();
    expect(list.data).toHaveLength(1);
    expect(list.data[0].id).toBe(body.id);
  });

  it("pages the domains by name, forward and back, and counts them", async () => {
    const provider = await newProvider();
    const names: string[] = [];
    for (let i = 0; i < 5; i++) {
      const name = `pg${i}-${generateUniqueId().toLowerCase()}.com`;
      expect(
        (await postDomain(writeToken, provider.id, { domain: name })).status
      ).toBe(201);
      names.push(name);
    }
    const path = `/v1/admin/identity-providers/${provider.id}/domains`;
    const ids = (
      await prisma.identityProviderDomain.findMany({
        where: { providerId: provider.id },
        orderBy: [{ domain: "asc" }, { id: "asc" }],
      })
    ).map((d) => d.id);
    const { pages, forward, backward } = await walkPages(path, readToken, {
      limit: "2",
    });
    expect(pages.map((p) => p.body.data.length)).toEqual([2, 2, 1]);
    expect(forward).toEqual(ids);
    expect(backward).toEqual(ids);
    expect(await readTotals(path, readToken, { limit: "2" })).toEqual({
      total: 5,
      nextTotal: 5,
      omittedWithoutFlag: true,
    });

    const newest = await getPage(path, readToken, {
      sort: "createdAt",
      sortDir: "desc",
      limit: "1",
    });
    expect(newest.body.data[0].id).toBe(
      (
        await prisma.identityProviderDomain.findFirstOrThrow({
          where: { domain: names[4] },
        })
      ).id
    );
  });

  it("defaults to 50 domains a page and refuses a foreign or re-sorted cursor", async () => {
    const [a, b] = [await newProvider(), await newProvider()];
    for (const p of [a, b]) {
      for (let i = 0; i < 2; i++) {
        await postDomain(writeToken, p.id, {
          domain: `cur${i}-${generateUniqueId().toLowerCase()}.com`,
        });
      }
    }
    const path = (id: string) => `/v1/admin/identity-providers/${id}/domains`;
    expect((await getPage(path(a.id), readToken)).body.limit).toBe(50);
    expect(
      (await getPage(path(a.id), readToken, { limit: "201" })).status
    ).toBe(400);
    const first = await getPage(path(a.id), readToken, { limit: "1" });
    const cursor = first.body.nextCursor!;
    for (const res of [
      await getPage(path(b.id), readToken, { limit: "1", cursor }),
      await getPage(path(a.id), readToken, {
        limit: "1",
        sort: "createdAt",
        cursor,
      }),
    ]) {
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("invalid_cursor");
    }
  });

  it("rejects a malformed domain", async () => {
    const provider = await newProvider();
    const response = await postDomain(writeToken, provider.id, {
      domain: "not a domain",
    });
    expect(response.status).toBe(400);
    const error = (await response.json()) as {
      error?: string;
      error_description?: string;
    };
    expect(error.error).toBe("invalid_request");
    expect(error.error_description).toMatch(/^Invalid request body\. domain: /);
  });

  it("refuses a domain another provider claims", async () => {
    const first = await newProvider();
    const second = await newProvider();
    const name = `taken-${generateUniqueId().toLowerCase()}.com`;
    expect(
      (await postDomain(writeToken, first.id, { domain: name })).status
    ).toBe(201);
    const response = await postDomain(writeToken, second.id, {
      domain: name,
    });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toBe("domain_taken");
  });

  it("sets default roles the caller may grant", async () => {
    const provider = await newProvider();
    const response = await postDomain(ownerToken, provider.id, {
      domain: `roles-${generateUniqueId().toLowerCase()}.com`,
      roleIds: [roleWithOrgPerm.id],
    });
    expect(response.status).toBe(201);
    expect(
      (await response.json()).roles.map((r: { id: string }) => r.id)
    ).toEqual([roleWithOrgPerm.id]);
  });

  it("refuses a role with a permission that is not org-assignable", async () => {
    const provider = await newProvider();
    const role = await makeRole(
      `idp.test.n${generateUniqueId().toLowerCase()}`,
      false
    );
    const response = await postDomain(writeToken, provider.id, {
      domain: `na-${generateUniqueId().toLowerCase()}.com`,
      roleIds: [role.id],
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("not_org_assignable");
  });

  it("refuses a role granting a permission the caller lacks", async () => {
    const provider = await newProvider();
    const response = await postDomain(writeToken, provider.id, {
      domain: `lack-${generateUniqueId().toLowerCase()}.com`,
      roleIds: [roleWithOrgPerm.id],
    });
    expect(response.status).toBe(403);
  });

  it("refuses an unknown role and a system role", async () => {
    const provider = await newProvider();
    const unknown = await postDomain(writeToken, provider.id, {
      domain: `unk-${generateUniqueId().toLowerCase()}.com`,
      roleIds: [randomUUID()],
    });
    expect(unknown.status).toBe(400);
    expect((await unknown.json()).error).toBe("unknown_role");

    const system = await createTestRole({ isSystem: true });
    const response = await postDomain(writeToken, provider.id, {
      domain: `sys-${generateUniqueId().toLowerCase()}.com`,
      roleIds: [system.id],
    });
    expect(response.status).toBe(403);
  });

  it("needs a global admin to add a domain to a provider with a SCIM connection", async () => {
    const adminToken = await getTestPrincipalToken({
      permissions: ["tereo.admin"],
    });
    const plain = await newProvider();
    const scim = await newProvider();
    await prisma.scimConnection.create({
      data: { providerId: scim.id, createdBy: SYSTEM_USER_ID },
    });
    const name = () => `scimdom-${generateUniqueId().toLowerCase()}.com`;

    const refused = name();
    expect(
      (await postDomain(writeToken, scim.id, { domain: refused })).status
    ).toBe(403);
    expect(
      await prisma.identityProviderDomain.findUnique({
        where: { domain: refused },
      })
    ).toBeNull();
    expect(
      (await postDomain(adminToken, scim.id, { domain: name() })).status
    ).toBe(201);
    expect(
      (await postDomain(writeToken, plain.id, { domain: name() })).status
    ).toBe(201);
  });

  it("lets only a global admin make a domain SSO-only (POST /v1/admin/identity-providers/:id/domains)", async () => {
    const provider = await newProvider();
    const name = `ssoadm-${generateUniqueId().toLowerCase()}.com`;
    const refused = await postDomain(writeToken, provider.id, {
      domain: name,
      ssoOnly: true,
    });
    expect(refused.status).toBe(403);
    expect(
      await prisma.identityProviderDomain.findUnique({
        where: { domain: name },
      })
    ).toBeNull();
  });
});
