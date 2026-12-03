// @module-tag int
// @module-tag platform

import { ensurePermission, TEST_SERVICE } from "../support/testService.js";
import { assertIfMatch, ifMatch, lockRow } from "../../middleware/etag.js";
import { collectRoutes, type RouteEntry } from "../support/routeTable.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type Prisma, prisma } from "../../utils/db/prisma.js";
import { SYSTEM_USER_ID } from "../../definitions/index.js";
import { BASE_URL } from "../support/auth/constants.js";
import { ForbiddenError } from "../../utils/errors.js";
import { postGroup } from "../support/groups.js";
import { withIfMatch } from "../support/etag.js";
import { etagOf } from "../../utils/etag.js";
import type { AddressInfo } from "node:net";
import db from "../../utils/db/index.js";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import {
  ETAG_EXEMPT,
  PROTOCOL,
  PUBLIC,
  type Allowlist,
} from "../support/pure/routeAllowlists.js";
import {
  cleanup as integrationsCleanup,
  createIntegration,
  customRole,
} from "../support/integrations.js";
import {
  ensureTestUser,
  getTestPrincipalToken,
} from "../support/principals.js";
import {
  cleanupTestEntities,
  createTestBucket,
  createTestFile,
  getTestAccessToken,
  uploadTestObject,
  uploadTestObjectAndGetId,
} from "../support/files.js";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";

let routes: RouteEntry[];

beforeAll(async () => {
  routes = await collectRoutes();
});

const listed = (list: Allowlist, route: RouteEntry) =>
  list.some(([method, p]) => method === route.method && p === route.path);

const missing = (
  select: (route: RouteEntry) => boolean,
  handler: string
): string[] =>
  routes
    .filter(
      (r) =>
        select(r) &&
        !listed(PUBLIC, r) &&
        !listed(PROTOCOL, r) &&
        !listed(ETAG_EXEMPT, r) &&
        !r.handlers.includes(handler)
    )
    .map((r) => `${r.method.toUpperCase()} ${r.path}`);

describe("ETags and If-Match", () => {
  it("returns an ETag from every resource GET", () => {
    expect(
      missing((r) => r.method === "get" && /\/:\w+$/.test(r.path), "withEtag")
    ).toEqual([]);
  });

  it("requires If-Match on every update", () => {
    expect(
      missing(
        (r) => r.method === "patch" || r.method === "put",
        "requireCurrentEtag"
      )
    ).toEqual([]);
  });

  it("leaves protocol routes as their RFCs define them", () => {
    const touched = routes
      .filter(
        (r) =>
          listed(PROTOCOL, r) &&
          (r.handlers.includes("withEtag") ||
            r.handlers.includes("requireCurrentEtag"))
      )
      .map((r) => `${r.method.toUpperCase()} ${r.path}`);
    expect(touched).toEqual([]);
  });

  it("names only routes that exist", () => {
    const stale = ETAG_EXEMPT.filter(
      ([method, p]) => !routes.some((r) => r.method === method && r.path === p)
    );
    expect(stale).toEqual([]);
  });

  it("doesn't require If-Match on a SCIM update", () => {
    const scim = routes.filter(
      (r) =>
        r.path.startsWith("/scim/") &&
        (r.method === "put" || r.method === "patch")
    );
    expect(scim.length).toBeGreaterThan(0);
    for (const route of scim) {
      expect(route.handlers).not.toContain("requireCurrentEtag");
    }
  });
});

describe("If-Match and permissions", () => {
  it("answers 403, not 428, to a caller who may not update", async () => {
    // A group checks its permission in its controller, after the route's
    // middleware: the 428 waits for it.
    const token = await getTestPrincipalToken({ permissions: [] });
    const res = await fetch(`${BASE_URL}/v1/admin/groups/${randomUUID()}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "If-Match": "omit",
      },
      body: JSON.stringify({ displayName: "Nope" }),
    });
    expect(res.status).toBe(403);
  });
});

describe("If-Match on a role", () => {
  const PERMISSIONS = ["tereo.roles.read", "tereo.roles.write"];

  const newRole = async (token: string) => {
    const name = `etag-${randomUUID().slice(0, 8)}`;
    const res = await fetch(`${BASE_URL}/v1/admin/roles`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name, displayName: name }),
    });
    return ((await res.json()) as { id: string }).id;
  };

  const patch = (id: string, token: string, ifMatch: string, name: string) =>
    fetch(`${BASE_URL}/v1/admin/roles/${id}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "If-Match": ifMatch,
      },
      body: JSON.stringify({ displayName: name }),
    });

  it("returns an ETag, takes it on update, and refuses it once stale", async () => {
    const token = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const id = await newRole(token);
    const path = `/v1/admin/roles/${id}`;
    const { "If-Match": etag } = await withIfMatch(path, token);

    const updated = await patch(id, token, etag, "First");
    expect(updated.status).toBe(200);
    const next = updated.headers.get("etag");
    expect(next).toBeTruthy();
    expect(next).not.toBe(etag);
    expect(await withIfMatch(path, token)).toEqual({ "If-Match": next });

    const stale = await patch(id, token, etag, "Second");
    expect(stale.status).toBe(412);
    expect((await stale.json()).error).toBe("precondition_failed");
  });

  it("requires If-Match", async () => {
    const token = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const id = await newRole(token);
    const res = await patch(id, token, "omit", "Missing");
    expect(res.status).toBe(428);
    expect((await res.json()).error).toBe("precondition_required");
  });

  it("refuses * like a missing If-Match", async () => {
    const token = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const id = await newRole(token);
    const res = await patch(id, token, "*", "Star");
    expect(res.status).toBe(428);
    expect((await res.json()).error).toBe("precondition_required");
  });

  it("lets one of two updates with the same ETag through", async () => {
    const token = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const id = await newRole(token);
    const { "If-Match": etag } = await withIfMatch(
      `/v1/admin/roles/${id}`,
      token
    );
    const statuses = (
      await Promise.all([
        patch(id, token, etag, "One"),
        patch(id, token, etag, "Two"),
      ])
    )
      .map((r) => r.status)
      .sort();
    expect(statuses).toEqual([200, 412]);
  });

  it("changes the role's ETag when its permissions are set", async () => {
    const token = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const id = await newRole(token);
    const path = `/v1/admin/roles/${id}`;
    const res = await fetch(`${BASE_URL}${path}/permissions`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(await withIfMatch(path, token)),
      },
      body: JSON.stringify({ permissionIds: [] }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("etag")).toBe(
      (await withIfMatch(path, token))["If-Match"]
    );
  });
});

describe("A parent's ETag covers the child sets its sub-routes change", () => {
  let token: string;
  const roleIds: string[] = [];

  beforeAll(async () => {
    token = await getTestPrincipalToken({ permissions: ["tereo.admin"] });
  });

  afterAll(async () => {
    await integrationsCleanup();
  });

  const send = async (
    method: string,
    path: string,
    ifMatch: Record<string, string>,
    body: unknown
  ) =>
    (
      await fetch(`${BASE_URL}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          ...ifMatch,
        },
        body: JSON.stringify(body),
      })
    ).status;

  /**
   * Changes the child set through `child` with the parent's ETag, then sends
   * `again` with that same, now stale, ETag.
   */
  const expectStaleAfter = async (
    parent: string,
    child: [string, string, unknown],
    again: [string, string, unknown]
  ) => {
    const before = await withIfMatch(parent, token);
    expect(await send(child[0], child[1], before, child[2])).toBe(200);
    expect(await send(again[0], again[1], before, again[2])).toBe(412);
  };

  const newUser = () => ensureTestUser(randomUUID());

  const listedEtag = async (path: string) =>
    (
      await fetch(`${BASE_URL}${path}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).headers.get("etag");

  it("is the ETag a user's or a group's roles are listed with", async () => {
    const id = await newUser();
    const role = await customRole([], roleIds);
    const user = `/v1/admin/users/${id}`;
    expect(
      await send("PUT", `${user}/roles`, await withIfMatch(user, token), {
        roleIds: [role],
      })
    ).toBe(200);
    expect(await listedEtag(`${user}/roles`)).toBe(
      (await withIfMatch(user, token))["If-Match"]
    );
    const group = `/v1/admin/groups/${(await postGroup(token)).id}`;
    expect(await listedEtag(`${group}/roles`)).toBe(
      (await withIfMatch(group, token))["If-Match"]
    );
  });

  it("a user's roles", async () => {
    const id = await newUser();
    const role = await customRole([], roleIds);
    await expectStaleAfter(
      `/v1/admin/users/${id}`,
      ["PUT", `/v1/admin/users/${id}/roles`, { roleIds: [role] }],
      ["PUT", `/v1/admin/users/${id}/roles`, { roleIds: [] }]
    );
  });

  it("a user's reporting line", async () => {
    const [id, manager] = [await newUser(), await newUser()];
    await expectStaleAfter(
      `/v1/admin/users/${id}`,
      ["PUT", `/v1/admin/users/${id}/reports-to`, { userId: manager }],
      ["PATCH", `/v1/admin/users/${id}`, { name: "Renamed" }]
    );
  });

  it("a group's roles", async () => {
    const group = await postGroup(token);
    const role = await customRole([], roleIds);
    await expectStaleAfter(
      `/v1/admin/groups/${group.id}`,
      ["PUT", `/v1/admin/groups/${group.id}/roles`, { roleIds: [role] }],
      ["PUT", `/v1/admin/groups/${group.id}/roles`, { roleIds: [] }]
    );
  });

  it("a role's permissions", async () => {
    const role = await customRole([], roleIds);
    const permission = await ensurePermission(
      `${TEST_SERVICE.namespace}.etag-child.read`
    );
    await expectStaleAfter(
      `/v1/admin/roles/${role}`,
      [
        "PUT",
        `/v1/admin/roles/${role}/permissions`,
        { permissionIds: [permission.id] },
      ],
      ["PUT", `/v1/admin/roles/${role}/permissions`, { permissionIds: [] }]
    );
  });

  it("an integration's roles and audiences", async () => {
    const role = await customRole([], roleIds);
    const integration = await createIntegration(token);
    const path = `/v1/admin/integrations/${integration.id}`;
    await expectStaleAfter(
      path,
      ["PUT", `${path}/roles`, { roleIds: [role] }],
      ["PUT", `${path}/roles`, { roleIds: [] }]
    );
    await expectStaleAfter(
      path,
      ["PUT", `${path}/audiences`, { slugs: [TEST_SERVICE.slug] }],
      ["PUT", `${path}/audiences`, { slugs: [] }]
    );
  });
});

describe("If-None-Match: * on a PUT that creates", () => {
  const put = (url: string, token: string, headers: Record<string, string>) =>
    fetch(url, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify({ isActive: true }),
    });

  it("creates only while nothing exists, and an ETag of a deleted one doesn't recreate it", async () => {
    const token = await getTestPrincipalToken({ permissions: ["tereo.admin"] });
    const provider = await prisma.identityProvider.create({
      data: {
        slug: `etag-${randomUUID().slice(0, 8)}`,
        displayName: "ETag IdP",
        kind: "oidc",
        issuer: "https://idp.test",
        clientId: "c",
        clientSecret: "s",
        createdBy: SYSTEM_USER_ID,
      },
    });
    const url = `${BASE_URL}/v1/admin/identity-providers/${provider.id}/scim`;

    expect((await put(url, token, { "If-Match": "omit" })).status).toBe(428);
    const created = await put(url, token, { "If-None-Match": "*" });
    expect(created.status).toBe(201);
    const etag = created.headers.get("etag")!;
    expect((await put(url, token, { "If-None-Match": "*" })).status).toBe(412);

    const removed = await fetch(url, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(removed.status).toBe(204);
    expect((await put(url, token, { "If-Match": etag })).status).toBe(412);
    expect((await put(url, token, { "If-None-Match": "*" })).status).toBe(201);
  });
});

// A query that reached the pool would fail (there is no such table), so an
// update that passes read only on its transaction.
const fakeTx = {
  $queryRawUnsafe: vi.fn(async () => [{ version: 1 }]),
} as unknown as Prisma.TransactionClient;

const read = async (_req: Request, res: Response) => {
  const rows = await prisma.$queryRawUnsafe<{ version: number }[]>(
    "SELECT version FROM resource"
  );
  res.json({ version: rows[0].version });
};

let txServer: Server;
let txUrl: string;

beforeAll(() => {
  const app = express();
  app.patch("/resource", ifMatch(read), async (req, res) => {
    // A controller's own permission check, before its transaction.
    if (req.header("X-Allowed") !== "yes") throw new ForbiddenError();
    await assertIfMatch(req, fakeTx, async () => undefined);
    res.status(204).send();
  });
  const unreadable = () => {
    throw new ForbiddenError();
  };
  const update = async (req: Request, res: Response) => {
    await assertIfMatch(req, fakeTx, async () => undefined);
    res.status(204).send();
  };
  app.patch("/unreadable", ifMatch(unreadable), update);
  app.patch(
    "/unreadable-skips",
    ifMatch(unreadable, undefined, { unreadableSkips: true }),
    update
  );
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status((err as { statusCode?: number }).statusCode ?? 500).json({
      error: err.message,
    });
  });
  txServer = app.listen(0);
  txUrl = `http://127.0.0.1:${(txServer.address() as AddressInfo).port}/resource`;
});

afterAll(() => new Promise((resolve) => txServer.close(resolve)));

const patchTx = (headers: Record<string, string>) =>
  fetch(txUrl, { method: "PATCH", headers });

describe("assertIfMatch on its own route", () => {
  it("reads the resource on the update's transaction, taking no second connection", async () => {
    const res = await patchTx({
      "X-Allowed": "yes",
      "If-Match": etagOf({ version: 1 }),
    });
    expect(res.status).toBe(204);
    expect(fakeTx.$queryRawUnsafe).toHaveBeenCalled();
  });

  it("refuses a stale ETag with 412", async () => {
    const res = await patchTx({ "X-Allowed": "yes", "If-Match": '"stale"' });
    expect(res.status).toBe(412);
  });

  it("answers 403 before 428 to a caller who may not update", async () => {
    expect((await patchTx({})).status).toBe(403);
  });

  it("answers a 403 from the read with 403, unless the route lets it skip the comparison", async () => {
    const base = txUrl.replace(/\/resource$/, "");
    const send = (path: string) =>
      fetch(`${base}${path}`, {
        method: "PATCH",
        headers: { "If-Match": etagOf({ version: 1 }) },
      });
    expect((await send("/unreadable")).status).toBe(403);
    expect((await send("/unreadable-skips")).status).toBe(204);
  });

  it("answers 428 to an allowed caller without If-Match, or with *", async () => {
    expect((await patchTx({ "X-Allowed": "yes" })).status).toBe(428);
    expect(
      (await patchTx({ "X-Allowed": "yes", "If-Match": "*" })).status
    ).toBe(428);
  });
});

describe("An update's ETag", () => {
  let server: Server;
  let url: string;
  let groupId: string;

  const readGroup = async (req: Request, res: Response) => {
    const group = await prisma.group.findUniqueOrThrow({
      where: { id: req.params.id as string },
      select: { name: true },
    });
    res.json(group);
  };

  beforeAll(async () => {
    groupId = (
      await prisma.group.create({
        data: {
          slug: `etag-${randomUUID().slice(0, 8)}`,
          name: "Before",
          definitionSource: "local",
          createdBy: SYSTEM_USER_ID,
        },
      })
    ).id;
    const app = express();
    app.use(express.json());
    app.patch("/groups/:id", ifMatch(readGroup), async (req, res) => {
      const id = req.params.id as string;
      const { name } = req.body as { name: string };
      await prisma.$transaction(async (tx) => {
        await assertIfMatch(req, tx, () => lockRow(tx, '"auth"."groups"', id));
        await tx.group.update({ where: { id }, data: { name } });
      });
      // Another writer commits between this update's commit and its response.
      await prisma.group.update({
        where: { id },
        data: { name: "Concurrent" },
      });
      res.json({ name });
    });
    app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
      res.status((err as { statusCode?: number }).statusCode ?? 500).json({
        error: err.message,
      });
    });
    server = app.listen(0);
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/groups/${groupId}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await prisma.group.delete({ where: { id: groupId } });
  });

  it("is the version the update wrote, not one committed after it", async () => {
    const res = await fetch(url, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "If-Match": etagOf({ name: "Before" }),
      },
      body: JSON.stringify({ name: "Mine" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("etag")).toBe(etagOf({ name: "Mine" }));
  });
});

describe("ETags that change only with an edit", () => {
  let token: string;

  beforeAll(async () => {
    token = await getTestAccessToken();
  });

  afterAll(async () => {
    await cleanupTestEntities();
  });

  it("a bucket's, as uploads change its usage", async () => {
    const bucket = await createTestBucket(token);
    const path = `/v1/files/buckets/${bucket.name}`;
    const before = await withIfMatch(path, token);
    await uploadTestObject(
      token,
      bucket.name,
      "usage.txt",
      createTestFile("usage", "usage.txt", "text/plain")
    );
    expect(await withIfMatch(path, token)).toEqual(before);
  });

  it("a share's, as it is downloaded", async () => {
    const bucket = await createTestBucket(token);
    const objectId = await uploadTestObjectAndGetId(
      token,
      bucket.name,
      "shared.txt",
      createTestFile("shared", "shared.txt", "text/plain")
    );
    const created = await fetch(
      `${BASE_URL}/v1/files/buckets/${bucket.name}/shares`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ kind: "OBJECT", objectId, maxDownloads: 1 }),
      }
    );
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const path = `/v1/files/buckets/${bucket.name}/shares/by-id/${id}`;
    const before = await withIfMatch(path, token);
    expect(await db.shares.atomicIncrementDownloads(id)).not.toBeNull();
    expect(await withIfMatch(path, token)).toEqual(before);
  });

  it("a group's, as members join", async () => {
    const admin = await getTestPrincipalToken({ permissions: ["tereo.admin"] });
    const group = await postGroup(admin);
    const path = `/v1/admin/groups/${group.id}`;
    const before = await withIfMatch(path, admin);
    await prisma.groupMember.create({
      data: {
        groupId: group.id,
        userId: await ensureTestUser(randomUUID()),
        addedBy: SYSTEM_USER_ID,
      },
    });
    expect(await withIfMatch(path, admin)).toEqual(before);
  });
});
