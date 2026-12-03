// @module-tag int
// @module-tag auth
// @module-tag security
/**
 * Generated auth enforcement over every route core mounts (`collectRoutes`).
 *
 * What it proves:
 * - every route not in PUBLIC answers 401 to a request without a token;
 * - every route not in PUBLIC, SIGNED_IN_ONLY or RESOURCE_SCOPED answers 403
 *   to a token with no permissions (a fresh user with no roles, in an
 *   organization), and that refusal comes from a permission gate
 *   (`requirePermission`, or a controller's own "one of the following
 *   permissions" check), not from validation, a missing organization or a
 *   missing resource;
 * - RESOURCE_SCOPED routes answer that token with 403.
 *
 * What it does not prove:
 * - which permission, or which level of it, a route requires: a route gated
 *   on `x.read` where it should need `x.write` still passes;
 * - resource-scoped access (organization membership, bucket grants,
 *   ownership): those belong in the routes' own `.permissions` files.
 *
 * CORS preflights (`app.options` in `app.ts`) are mounted on the app, not
 * under `routes/`, so they are outside the table by design.
 */
import { collectRoutes, type RouteEntry } from "../support/routeTable.js";
import { getTestPrincipalToken } from "../support/principals.js";
import { hasPermission } from "../../utils/permissions.js";
import { beforeAll, describe, expect, it } from "vitest";
import { CORE_URL } from "../support/coreUrl.js";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import {
  PROTOCOL,
  PUBLIC,
  RESOURCE_SCOPED,
  SIGNED_IN_ONLY,
  type Allowlist,
} from "../support/routeAllowlists.js";

const PARAM = "00000000-0000-7000-8000-000000000000";

// The messages a permission gate refuses with: `requirePermission`
// (middleware/auth.ts) and the either-of check in
// routes/v1/notifications/notification/controllers.ts.
const PERMISSION_REFUSAL =
  /^(The following permission is required|One of the following permissions is required): /;

const routes = await collectRoutes();

const key = (method: string, path: string) => `${method} ${path}`;
const listed = (list: Allowlist) =>
  new Set(list.map(([method, path]) => key(method, path)));
const publicRoutes = listed(PUBLIC);
const signedInOnly = listed(SIGNED_IN_ONLY);
const resourceScoped = listed(RESOURCE_SCOPED);

const protectedRoutes = routes
  .filter(({ method, path }) => !publicRoutes.has(key(method, path)))
  .map((route) => [route.method.toUpperCase(), route.path, route] as const);

const request = async (route: RouteEntry, token: string | null) => {
  const url = CORE_URL + route.path.replace(/[:*]\w+/g, PARAM);
  const hasBody = route.method !== "get" && route.method !== "head";
  const response = await fetch(url, {
    method: route.method.toUpperCase(),
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(hasBody && { "Content-Type": "application/json" }),
    },
    body: hasBody ? "{}" : undefined,
    redirect: "manual",
  });
  return { status: response.status, body: await response.text() };
};

describe("route table", () => {
  it("finds every route", () => {
    expect(routes.length).toBeGreaterThan(150);
    expect(routes).toEqual(
      expect.arrayContaining(
        [
          // Router mounted at a literal path, then a :param folder.
          { method: "patch", path: "/v1/admin/users/:id" },
          // Router mounted after body-parser middleware.
          { method: "post", path: "/oauth/token" },
          // Wildcard mount under nested :param mounts.
          {
            method: "get",
            path: "/v1/files/buckets/:name/objects/by-key/*objectKey",
          },
          // Router mounted after path-less auth middleware.
          { method: "get", path: "/v1/files/buckets" },
        ].map((route) => expect.objectContaining(route))
      )
    );
  });

  it("reports the permissions each route requires", () => {
    const find = (method: string, path: string) =>
      routes.find((r) => r.method === method && r.path === path);
    expect(find("patch", "/v1/admin/roles/:id")?.permissions).toEqual([
      "tereo.roles.write",
    ]);
    expect(find("get", "/v1/admin/roles")?.permissions).toEqual([
      "tereo.roles.read",
    ]);
    // A path-less requirePermission on the router gates the routes after it;
    // a route naming its own needs both.
    expect(
      find("get", "/v1/admin/identity-providers/:id")?.permissions
    ).toEqual(["tereo.identity-providers.read"]);
    expect(
      find("get", "/v1/admin/identity-providers/:id/scim")?.permissions
    ).toEqual(["tereo.identity-providers.read"]);
    expect(
      find("patch", "/v1/admin/identity-providers/:id")?.permissions
    ).toEqual([
      "tereo.identity-providers.read",
      "tereo.identity-providers.write",
    ]);
  });

  it("lists only routes that exist", () => {
    const table = new Set(routes.map(({ method, path }) => key(method, path)));
    const missing = [...PUBLIC, ...SIGNED_IN_ONLY, ...RESOURCE_SCOPED]
      .map(([method, path]) => key(method, path))
      .filter((entry) => !table.has(entry));
    expect(missing).toEqual([]);
  });
});

// One user with no roles, in an organization so that routes needing
// organization context reach their permission check.
let permissionless: string;
beforeAll(async () => {
  permissionless = await getTestPrincipalToken({
    permissions: [],
    organizationId: "route-permissions",
  });
});

describe.each(protectedRoutes)("%s %s", (_method, path, route) => {
  it("returns 401 without a token", async () => {
    const { status, body } = await request(route, null);
    expect(status, body).toBe(401);
  });

  if (signedInOnly.has(key(route.method, path))) return;

  if (resourceScoped.has(key(route.method, path))) {
    it("returns 403 for a token without permissions", async () => {
      const { status, body } = await request(route, permissionless);
      expect(status, body).toBe(403);
    });
    return;
  }

  it("returns 403 from a permission gate for a token without permissions", async () => {
    const { status, body } = await request(route, permissionless);
    expect(status, body).toBe(403);
    expect(JSON.parse(body).error_description).toMatch(PERMISSION_REFUSAL);
  });
});

const METHOD_NAMES = new Set(["get", "post", "put", "patch", "delete"]);

describe("OpenAPI matches the routes", () => {
  type Parameter = { name?: string; in?: string; required?: boolean };
  type Operation = {
    security?: Array<Record<string, string[]>>;
    description?: string;
    parameters?: Array<Parameter | { $ref: string }>;
    responses?: Record<string, { headers?: Record<string, unknown> }>;
  };
  const spec = parse(
    readFileSync(
      fileURLToPath(
        new URL("../../../openapi/bundled-openapi.yaml", import.meta.url)
      ),
      "utf8"
    ),
    { maxAliasCount: -1 }
  ) as {
    paths: Record<string, Record<string, Operation>>;
    components?: { parameters?: Record<string, Parameter> };
  };

  const norm = (p: string) =>
    p.replace(/\{[^}]+\}|:[A-Za-z_]\w*|\*[A-Za-z_]\w*/g, "{}");
  const operations = Object.entries(spec.paths).flatMap(([p, item]) =>
    Object.entries(item)
      .filter(([method]) => METHOD_NAMES.has(method))
      .map(([method, op]) => ({ method, path: p, op }))
  );
  const documented = (route: RouteEntry) =>
    operations.find(
      (o) => o.method === route.method && norm(o.path) === norm(route.path)
    );
  const listed = (list: Allowlist, route: RouteEntry) =>
    list.some(([m, p]) => m === route.method && p === route.path);
  const own = () =>
    routes.filter(
      (r) => !listed(PUBLIC, r) && !listed(PROTOCOL, r) && documented(r)
    );
  const fails = (check: (route: RouteEntry, op: Operation) => boolean) =>
    own()
      .filter((r) => !check(r, documented(r)!.op))
      .map((r) => `${r.method.toUpperCase()} ${r.path}`);
  // The bundle moves a parameter many operations share into components.
  const resolve = (p: Parameter | { $ref: string }): Parameter =>
    "$ref" in p
      ? (spec.components?.parameters?.[p.$ref.split("/").pop()!] ?? {})
      : p;
  const header = (op: Operation, name: string) =>
    op.parameters
      ?.map(resolve)
      .find((p) => p.in === "header" && p.name === name);

  it("documents only routes that exist", () => {
    const orphans = operations
      .filter(
        (o) =>
          !routes.some(
            (r) => r.method === o.method && norm(r.path) === norm(o.path)
          )
      )
      .map((o) => `${o.method.toUpperCase()} ${o.path}`);
    expect(orphans).toEqual([]);
  });

  it("documents every route that exists, except SCIM's", () => {
    // SCIM (RFC 7644) is documented in docs/scim.md, not in the OpenAPI. A
    // HEAD is its GET's, which the spec documents once.
    const undocumented = routes
      .filter(
        (r) =>
          !r.path.startsWith("/scim/") &&
          !documented(r) &&
          !(r.method === "head" && documented({ ...r, method: "get" }))
      )
      .map((r) => `${r.method.toUpperCase()} ${r.path}`);
    expect(undocumented).toEqual([]);
  });

  // The permissions a request must hold, less any another of them includes
  // (a gate's `read` under the route's own `write`): what the spec names.
  const required = (r: RouteEntry) =>
    r.permissions
      .filter(
        (p) => !r.permissions.some((q) => q !== p && hasPermission([q], p))
      )
      .sort();

  it("gives each operation its route's permissions as the scopes", () => {
    expect(
      fails(
        (r, op) =>
          JSON.stringify([...(op.security?.[0]?.BearerAuth ?? [])].sort()) ===
          JSON.stringify(required(r))
      )
    ).toEqual([]);
  });

  it("names every permission in each description", () => {
    expect(
      fails(
        (r, op) =>
          (op.description ?? "").includes("**Required permissions:**") &&
          required(r).every((p) => (op.description ?? "").includes(`\`${p}\``))
      )
    ).toEqual([]);
  });

  it("documents Idempotency-Key on idempotent POSTs", () => {
    expect(
      fails(
        (r, op) =>
          !r.idempotent ||
          (!!header(op, "Idempotency-Key") && !!op.responses?.["409"])
      )
    ).toEqual([]);
  });

  it("documents a required If-Match on updates", () => {
    expect(
      fails(
        (r, op) =>
          !r.handlers.includes("requireCurrentEtag") ||
          ((header(op, "If-Match")?.required === true ||
            // A PUT that creates takes If-None-Match: * instead.
            !!header(op, "If-None-Match")) &&
            !!op.responses?.["412"] &&
            !!op.responses?.["428"])
      )
    ).toEqual([]);
  });

  it("documents the ETag of resource GETs", () => {
    expect(
      fails(
        (r, op) =>
          !r.handlers.includes("withEtag") ||
          !!op.responses?.["200"]?.headers?.ETag
      )
    ).toEqual([]);
  });

  it("leaves protocol operations without core's headers", () => {
    const touched = routes
      .filter((r) => listed(PROTOCOL, r) && documented(r))
      .filter((r) => {
        const op = documented(r)!.op;
        return (
          !!header(op, "Idempotency-Key") ||
          !!header(op, "If-Match") ||
          !!op.responses?.["428"]
        );
      })
      .map((r) => `${r.method.toUpperCase()} ${r.path}`);
    expect(touched).toEqual([]);
  });

  // A response field holds a secret when its name says so or the spec marks
  // it `x-secret: true` (a signed URL, a link carrying a token).
  const SECRET_NAME = /(secret|token|recoveryCodes)$/i;
  const NOT_STORED = "idempotency_response_not_stored";
  const deref = (node: unknown): Record<string, unknown> | undefined => {
    let value = node as Record<string, unknown> | undefined;
    for (let hops = 0; typeof value?.$ref === "string" && hops < 10; hops++) {
      value = (value.$ref as string)
        .slice(2)
        .split("/")
        .reduce<unknown>(
          (at, part) => (at as Record<string, unknown> | undefined)?.[part],
          spec
        ) as Record<string, unknown> | undefined;
    }
    return value;
  };
  const secretFields = (node: unknown, seen = new Set<unknown>()): string[] => {
    const schema = deref(node);
    if (!schema || typeof schema !== "object" || seen.has(schema)) return [];
    seen.add(schema);
    const nested = ["allOf", "oneOf", "anyOf"].flatMap((k) =>
      ((schema[k] as unknown[] | undefined) ?? []).flatMap((s) =>
        secretFields(s, seen)
      )
    );
    const props = Object.entries(
      (schema.properties as Record<string, unknown> | undefined) ?? {}
    ).flatMap(([name, prop]) => [
      ...(SECRET_NAME.test(name) || deref(prop)?.["x-secret"] === true
        ? [name]
        : []),
      ...secretFields(prop, seen),
    ]);
    return [...nested, ...props, ...secretFields(schema.items, seen)];
  };
  const successSecrets = (op: Operation) =>
    Object.entries(op.responses ?? {})
      .filter(([status]) => status.startsWith("2"))
      .flatMap(([, response]) => {
        const content = deref(response)?.content as
          Record<string, { schema?: unknown }> | undefined;
        return Object.values(content ?? {}).flatMap((c) =>
          secretFields(c.schema)
        );
      });

  /**
   * POSTs whose success response has a secret-named field that is masked
   * there: the secret itself is returned only by another operation.
   */
  const MASKED: Allowlist = [
    ["post", "/v1/webhooks/webhooks/:id/archive", "signingSecret is masked"],
    ["post", "/v1/webhooks/webhooks/:id/restore", "signingSecret is masked"],
    [
      "post",
      "/v1/webhooks/webhooks/:id/revoke-previous-secret",
      "signingSecret is masked",
    ],
  ];

  it("stores no response that holds a secret", () => {
    expect(
      fails(
        (r, op) =>
          !r.idempotent ||
          r.noStore ||
          listed(MASKED, r) ||
          successSecrets(op).length === 0
      )
    ).toEqual([]);
  });

  it("marks no-store only the routes whose response holds a secret", () => {
    expect(
      fails((r, op) => !r.noStore || successSecrets(op).length > 0)
    ).toEqual([]);
    expect(
      routes
        .filter((r) => listed(MASKED, r) && (r.noStore || !documented(r)))
        .map((r) => `${r.method.toUpperCase()} ${r.path}`)
    ).toEqual([]);
  });

  it(`documents ${NOT_STORED} on exactly the no-store routes`, () => {
    expect(
      fails(
        (r, op) => r.noStore === (op.description ?? "").includes(NOT_STORED)
      )
    ).toEqual([]);
  });

  it("uses no retired idempotency codes", () => {
    const text = JSON.stringify(spec);
    expect(text).not.toContain("idempotency_key_conflict");
    expect(text).not.toContain("idempotency_request_in_progress");
  });
});
