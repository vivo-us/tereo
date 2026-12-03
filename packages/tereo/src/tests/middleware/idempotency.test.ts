// @module-tag int
// @module-tag platform

import { collectRoutes, type RouteEntry } from "../support/routeTable.js";
import { getTestPrincipalToken } from "../support/principals.js";
import { beforeAll, describe, expect, it } from "vitest";
import { BASE_URL } from "../support/auth/constants.js";
import { prisma } from "../../utils/db/prisma.js";
import { randomUUID } from "node:crypto";
import {
  IDEMPOTENCY_EXEMPT,
  UNAUTHENTICATED_POSTS,
  PROTOCOL,
  PUBLIC,
  type Allowlist,
} from "../support/routeAllowlists.js";

const PERMISSIONS = ["tereo.roles.write", "tereo.groups.write"];

const post = (
  path: string,
  token: string,
  body: unknown,
  key: string | undefined
) =>
  fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(key === undefined ? {} : { "Idempotency-Key": key }),
    },
    body: JSON.stringify(body),
  });

const roleBody = () => {
  const name = `idem-${randomUUID().slice(0, 8)}`;
  return { name, displayName: name };
};

const countRoles = (name: string) => prisma.role.count({ where: { name } });

describe("Idempotency-Key on POST", () => {
  it("replays the first response", async () => {
    const token = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const body = roleBody();
    const key = randomUUID();
    const first = await post("/v1/admin/roles", token, body, key);
    const second = await post("/v1/admin/roles", token, body, key);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.headers.get("idempotent-replayed")).toBe("true");
    expect(first.headers.get("idempotent-replayed")).toBeNull();
    const [a, b] = [await first.json(), await second.json()];
    expect(b.id).toBe(a.id);
    expect(await countRoles(body.name)).toBe(1);
  });

  it("refuses the key with another body", async () => {
    const token = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const key = randomUUID();
    await post("/v1/admin/roles", token, roleBody(), key);
    const res = await post("/v1/admin/roles", token, roleBody(), key);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("idempotency_key_reused");
  });

  it("refuses the key on another path", async () => {
    const token = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const key = randomUUID();
    const body = roleBody();
    await post("/v1/admin/roles", token, body, key);
    const res = await post("/v1/admin/groups", token, { name: body.name }, key);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("idempotency_key_reused");
  });

  it("keeps keys per caller", async () => {
    const one = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const two = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const key = randomUUID();
    const a = await post("/v1/admin/roles", one, roleBody(), key);
    const b = await post("/v1/admin/roles", two, roleBody(), key);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(b.headers.get("idempotent-replayed")).toBeNull();
  });

  it("runs a concurrent duplicate once", async () => {
    const token = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const body = roleBody();
    const key = randomUUID();
    const results = await Promise.all([
      post("/v1/admin/roles", token, body, key),
      post("/v1/admin/roles", token, body, key),
    ]);
    for (const res of results) {
      expect([201, 409]).toContain(res.status);
      if (res.status === 409) {
        expect((await res.json()).error).toBe("idempotency_key_in_progress");
      }
    }
    expect(await countRoles(body.name)).toBe(1);
  });

  it("stores the answer of a request whose client went away, and replays it to the retry", async () => {
    const token = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const name = `idem-${randomUUID().slice(0, 8)}`;
    const key = randomUUID();
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    // Holds group inserts back, so the handler is still running when its
    // client gives up.
    const holder = prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`LOCK TABLE "auth"."groups" IN EXCLUSIVE MODE`;
        locked();
        await released;
      },
      { timeout: 15_000 }
    );
    await isLocked;
    const abort = new AbortController();
    const first = fetch(`${BASE_URL}/v1/admin/groups`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "Idempotency-Key": key,
      },
      body: JSON.stringify({ name, slug: name }),
      signal: abort.signal,
    }).catch(() => "aborted");
    await new Promise((r) => setTimeout(r, 300));
    abort.abort();
    expect(await first).toBe("aborted");
    await new Promise((r) => setTimeout(r, 100));
    release();
    await holder;

    let retry: Response;
    const deadline = Date.now() + 10_000;
    for (;;) {
      retry = await post("/v1/admin/groups", token, { name, slug: name }, key);
      if (retry.status !== 409 || Date.now() > deadline) break;
      const { error } = (await retry.json()) as { error: string };
      expect(error).toBe("idempotency_key_in_progress");
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(retry.status).toBe(201);
    expect(retry.headers.get("idempotent-replayed")).toBe("true");
    expect(await prisma.group.count({ where: { name } })).toBe(1);
  });

  it("replays a 4xx answer", async () => {
    const token = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const body = { name: "" };
    const key = randomUUID();
    const first = await post("/v1/admin/roles", token, body, key);
    const second = await post("/v1/admin/roles", token, body, key);
    expect(first.status).toBe(400);
    expect(second.status).toBe(400);
    expect(second.headers.get("idempotent-replayed")).toBe("true");
    expect(await second.json()).toEqual(await first.json());
  });

  it("runs a request again after a 409, which holds only for now", async () => {
    const token = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const body = roleBody();
    const existing = await post("/v1/admin/roles", token, body, undefined);
    const key = randomUUID();
    expect((await post("/v1/admin/roles", token, body, key)).status).toBe(409);
    const { id } = (await existing.json()) as { id: string };
    await prisma.role.update({
      where: { id },
      data: { name: `${body.name}-x` },
    });
    const retry = await post("/v1/admin/roles", token, body, key);
    expect(retry.status).toBe(201);
    expect(retry.headers.get("idempotent-replayed")).toBeNull();
  });

  it("refuses a key that is too long", async () => {
    const token = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const res = await post(
      "/v1/admin/roles",
      token,
      roleBody(),
      "k".repeat(256)
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("invalid_idempotency_key");
  });

  it("runs without a key as before", async () => {
    const token = await getTestPrincipalToken({ permissions: PERMISSIONS });
    const body = roleBody();
    const res = await post("/v1/admin/roles", token, body, undefined);
    expect(res.status).toBe(201);
    expect(res.headers.get("idempotent-replayed")).toBeNull();
  });
});

describe("Idempotency-Key on a route whose response holds a secret", () => {
  const clientBody = () => ({
    name: `idem-${randomUUID().slice(0, 8)}`,
    clientType: "confidential",
    redirectUris: ["https://app.example.com/callback"],
    grantTypes: ["authorization_code"],
  });
  const token = () =>
    getTestPrincipalToken({ permissions: ["tereo.clients.write"] });

  it("stores the claim and the request's hash, never the secret", async () => {
    const auth = await token();
    const key = randomUUID();
    const res = await post("/v1/admin/clients", auth, clientBody(), key);
    expect(res.status).toBe(201);
    const { clientSecret } = (await res.json()) as { clientSecret: string };
    expect(clientSecret).toEqual(expect.any(String));
    const records = await prisma.idempotencyRecord.findMany({ where: { key } });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      responseStatus: 201,
      responseBody: null,
    });
    expect(records[0].requestHash).toMatch(/^[0-9a-f]{64}$/);
    expect(
      JSON.stringify(records, (_k, v: unknown) =>
        typeof v === "bigint" ? v.toString() : v
      )
    ).not.toContain(clientSecret);
  });

  it("answers a retry of the same request with 409 idempotency_response_not_stored", async () => {
    const auth = await token();
    const body = clientBody();
    const key = randomUUID();
    await post("/v1/admin/clients", auth, body, key);
    const retry = await post("/v1/admin/clients", auth, body, key);
    expect(retry.status).toBe(409);
    expect(retry.headers.get("idempotent-replayed")).toBeNull();
    const error = (await retry.json()) as {
      error: string;
      error_description: string;
    };
    expect(error.error).toBe("idempotency_response_not_stored");
    expect(error.error_description).toMatch(/succeeded/);
    expect(await prisma.oAuthClient.count({ where: { name: body.name } })).toBe(
      1
    );
  });

  it("refuses the key with another request as idempotency_key_reused", async () => {
    const auth = await token();
    const key = randomUUID();
    await post("/v1/admin/clients", auth, clientBody(), key);
    const other = await post("/v1/admin/clients", auth, clientBody(), key);
    expect(other.status).toBe(409);
    expect((await other.json()).error).toBe("idempotency_key_reused");
  });
});

let routes: RouteEntry[];

beforeAll(async () => {
  routes = await collectRoutes();
});

const listed = (list: Allowlist, route: RouteEntry) =>
  list.some(([method, path]) => method === route.method && path === route.path);

const unmatched = (list: Allowlist) =>
  list
    .filter(
      ([method, path]) =>
        !routes.some((r) => r.method === method && r.path === path)
    )
    .map(([method, path]) => `${method.toUpperCase()} ${path}`);

describe("Idempotency-Key on every authenticated POST", () => {
  it("runs the idempotent middleware on every POST that takes a bearer token", () => {
    const missing = routes
      .filter(
        (r) =>
          r.method === "post" &&
          !r.idempotent &&
          !listed(UNAUTHENTICATED_POSTS, r) &&
          !listed(PROTOCOL, r) &&
          !listed(IDEMPOTENCY_EXEMPT, r)
      )
      .map((r) => `POST ${r.path}`);
    expect(missing).toEqual([]);
  });

  it("leaves protocol routes as their RFCs define them", () => {
    const touched = routes
      .filter((r) => r.idempotent && listed(PROTOCOL, r))
      .map((r) => `${r.method.toUpperCase()} ${r.path}`);
    expect(touched).toEqual([]);
  });

  it("lists every SCIM route as a protocol route", () => {
    const unlisted = routes
      .filter((r) => r.path.startsWith("/scim/") && !listed(PROTOCOL, r))
      .map((r) => `${r.method.toUpperCase()} ${r.path}`);
    expect(unlisted).toEqual([]);
  });

  it("names only routes that exist", () => {
    expect(unmatched(PROTOCOL)).toEqual([]);
    expect(unmatched(IDEMPOTENCY_EXEMPT)).toEqual([]);
    expect(unmatched(UNAUTHENTICATED_POSTS)).toEqual([]);
  });

  it("lists each unauthenticated POST as a deliberate exception, and only those", () => {
    // Anonymous callers have no key scope, and the bodies hold secrets
    // (passwords, one-time tokens): see docs/errors.md.
    const unlisted = routes
      .filter(
        (r) =>
          r.method === "post" &&
          !r.idempotent &&
          listed(PUBLIC, r) &&
          !listed(PROTOCOL, r) &&
          !listed(UNAUTHENTICATED_POSTS, r)
      )
      .map((r) => `POST ${r.path}`);
    expect(unlisted).toEqual([]);
    const signedIn = routes
      .filter((r) => r.idempotent && listed(UNAUTHENTICATED_POSTS, r))
      .map((r) => `POST ${r.path}`);
    expect(signedIn).toEqual([]);
  });

  it("keeps protocol routes out of the other exemption lists", () => {
    const both = routes
      .filter((r) => listed(PROTOCOL, r) && listed(IDEMPOTENCY_EXEMPT, r))
      .map((r) => `${r.method.toUpperCase()} ${r.path}`);
    expect(both).toEqual([]);
  });
});

describe("routes whose response holds a secret", () => {
  it("run idempotentNoStore", () => {
    const noStore = routes
      .filter((r) => r.noStore)
      .map((r) => `${r.method.toUpperCase()} ${r.path}`)
      .sort();
    expect(noStore).toEqual(
      [
        "POST /v1/account/identities",
        "POST /v1/account/photo",
        "POST /v1/account/totp/recovery-codes",
        "POST /v1/account/totp/setup",
        "POST /v1/account/totp/setup/verify",
        "POST /v1/admin/clients",
        "POST /v1/admin/clients/:id/regenerate-secret",
        "POST /v1/admin/guests",
        "POST /v1/admin/guests/:id/password-setup-link",
        "POST /v1/admin/identity-providers/:id/scim/tokens",
        "POST /v1/admin/integrations",
        "POST /v1/admin/integrations/:id/regenerate-secret",
        "POST /v1/admin/services",
        "POST /v1/admin/services/:id/regenerate-secret",
        "POST /v1/files/buckets/:name/archives",
        "POST /v1/files/buckets/:name/objects/by-id/:id/presign",
        "POST /v1/files/buckets/:name/shares",
        "POST /v1/webhooks/webhooks",
        "POST /v1/webhooks/webhooks/:id/rotate-secret",
      ].sort()
    );
  });
});
