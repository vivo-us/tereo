// @module-tag int
// @module-tag platform
/**
 * Standard 5.15's list shape, checked over the running routes: every list
 * the bundled OpenAPI names (`support/pure/openapiLists.ts`, as
 * `listShape.unit` finds them) is read as a caller who may see it, with
 * `limit=1&includeTotal=true`, and must answer the envelope.
 */
import { getTestAccessToken as webhooksToken } from "../support/webhooks.js";
import { globalConnection, pushedGroup } from "../support/scimGroups.js";
import { createTestWebhookEndpoint } from "../support/webhooks.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestPrincipalToken } from "../support/principals.js";
import { lists } from "../support/pure/openapiLists.js";
import { CORE_URL } from "../support/coreUrl.js";
import { fetchJson } from "../support/http.js";
import { randomUUID } from "node:crypto";
import {
  createBrandingClient,
  deleteBrandingClients,
} from "../support/branding.js";
import {
  cleanupTestEntities,
  getTestAccessToken as filesToken,
  versionedObject,
} from "../support/files.js";

type Fixtures = {
  admin: string;
  files: string;
  webhooks: string;
  userId: string;
  groupId: string;
  roleId: string;
  organizationId: string;
  providerId: string;
  clientId: string;
  bucket: string;
  objectId: string;
  webhookId: string;
};

let f: Fixtures;

const firstId = async (token: string, path: string): Promise<string> => {
  const res = await fetchJson("GET", `${CORE_URL}${path}?limit=1`, token);
  const id = (res.body as { data?: { id?: string }[] })?.data?.[0]?.id;
  if (!id) throw new Error(`${path} listed nothing to take an id from`);
  return id;
};

beforeAll(async () => {
  const userId = randomUUID();
  const admin = await getTestPrincipalToken({
    userId,
    permissions: ["tereo.admin"],
  });
  const files = await filesToken();
  const webhooks = await webhooksToken();
  // A SCIM connection gives a provider with a domain and tokens, an
  // organization, and a pushed group (with members, roles and a skipped list).
  const scim = await globalConnection();
  const group = await pushedGroup(scim, []);
  const object = await versionedObject(files);
  const endpoint = await createTestWebhookEndpoint(webhooks);
  // Its own client: the first one listed may be the console's, whose
  // branding takes no grants.
  const client = await createBrandingClient(userId);
  f = {
    admin,
    files,
    webhooks,
    userId,
    groupId: group.id,
    roleId: await firstId(admin, "/v1/admin/roles"),
    organizationId: scim.organizationId,
    providerId: scim.providerId,
    clientId: client.id,
    bucket: object.bucket.name,
    objectId: object.objectId,
    webhookId: endpoint.id,
  };
}, 60_000);

afterAll(async () => {
  if (f) await deleteBrandingClients([f.clientId]);
  await cleanupTestEntities();
});

/** The path's parameters, by the resource its prefix names. */
const PARAMS: [RegExp, (f: Fixtures) => Record<string, string>][] = [
  [/^\/v1\/admin\/users\/\{id\}/, (f) => ({ id: f.userId })],
  [/^\/v1\/admin\/groups\/\{id\}/, (f) => ({ id: f.groupId })],
  [/^\/v1\/admin\/roles\/\{id\}/, (f) => ({ id: f.roleId })],
  [/^\/v1\/admin\/organizations\/\{id\}/, (f) => ({ id: f.organizationId })],
  [/^\/v1\/admin\/identity-providers\/\{id\}/, (f) => ({ id: f.providerId })],
  [/^\/v1\/admin\/branding\/clients\/\{id\}/, (f) => ({ id: f.clientId })],
  [
    /^\/v1\/files\/buckets\/\{name\}/,
    (f) => ({ name: f.bucket, id: f.objectId }),
  ],
  [/^\/v1\/webhooks\/webhooks\/\{id\}/, (f) => ({ id: f.webhookId })],
  [
    /^\/v1\/audit\/entries\/entity\//,
    (f) => ({ entityType: "User", entityId: f.userId }),
  ],
];

/** The caller: the area's own test client where the area scopes by owner. */
const callerFor = (path: string, f: Fixtures) =>
  path.startsWith("/v1/files/")
    ? f.files
    : path.startsWith("/v1/webhooks/")
      ? f.webhooks
      : f.admin;

const urlFor = (path: string, f: Fixtures): string => {
  const names = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  if (names.length === 0) return path;
  const params = PARAMS.find(([re]) => re.test(path))?.[1](f) ?? {};
  return path.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined) {
      throw new Error(`No fixture for {${name}} in ${path}: add one to PARAMS`);
    }
    return encodeURIComponent(value);
  });
};

describe("collection GETs", () => {
  it("are found", () => {
    expect(lists.length).toBeGreaterThan(40);
  });

  it.each(lists.map(({ path }) => [path]))(
    "%s answers a 5.15 page",
    async (path) => {
      const res = await fetchJson(
        "GET",
        `${CORE_URL}${urlFor(path, f)}?limit=1&includeTotal=true`,
        callerFor(path, f)
      );
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const page = res.body as Record<string, unknown>;
      expect(Array.isArray(page.data)).toBe(true);
      expect((page.data as unknown[]).length).toBeLessThanOrEqual(1);
      expect(typeof page.hasMore).toBe("boolean");
      expect(page.limit).toBe(1);
      expect(
        page.nextCursor === null || typeof page.nextCursor === "string"
      ).toBe(true);
      expect(page.hasMore).toBe(page.nextCursor !== null);
      // The first page.
      expect(page.prevCursor).toBeNull();
      expect(Number.isInteger(page.total)).toBe(true);
      expect(page.total as number).toBeGreaterThanOrEqual(
        (page.data as unknown[]).length
      );
    }
  );
});
