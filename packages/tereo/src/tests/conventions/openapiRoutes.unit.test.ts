// @module-tag unit
// @module-tag platform
/**
 * Standard 5.10: the OpenAPI documents every route core mounts, and nothing
 * else, and says who may call it. Routes come from the source
 * (`support/pure/staticRoutes.ts`), operations from the bundled spec.
 * `routes/routes.permissions.test.ts` checks each operation's permission
 * scope and headers against the mounted routes.
 *
 * Nothing mounted is left out: `/health` is in the spec, and the admin UI's
 * files and shell are middleware at the end of `routes/index.ts`, not routes.
 */
import { PUBLIC, type Allowlist } from "../support/pure/routeAllowlists.js";
import { spec, type Node } from "../support/pure/openapiLists.js";
import { describe, expect, it } from "vitest";
import {
  staticRoutes,
  type StaticRoute,
} from "../support/pure/staticRoutes.js";

const routes = staticRoutes();

const METHODS = new Set(["get", "post", "put", "patch", "delete", "head"]);

const operations = Object.entries(spec.paths).flatMap(([p, item]) =>
  Object.entries(item)
    .filter(([method]) => METHODS.has(method))
    .map(([method, op]) => ({ method, path: p, op: op as Node }))
);

// `/users/{id}`, `/users/:id` and `/objects/*objectKey` alike.
const shape = (p: string) =>
  p.replace(/\{[^}]+\}|:[A-Za-z_]\w*|\*[A-Za-z_]\w*/g, "{}");

const operationFor = (route: { method: string; path: string }) =>
  operations.find(
    (o) => o.method === route.method && shape(o.path) === shape(route.path)
  );

/** The operation documenting a route; a HEAD may be documented by its GET. */
const documenting = (route: StaticRoute) =>
  operationFor(route) ??
  (route.method === "head"
    ? operationFor({ ...route, method: "get" })
    : undefined);

const name = (r: { method: string; path: string }) =>
  `${r.method.toUpperCase()} ${r.path}`;
const listed = (list: Allowlist, route: StaticRoute) =>
  list.some(([method, p]) => method === route.method && p === route.path);

/**
 * Object reads `routes/v1/files/index.ts` admits without a token, for public
 * buckets (`createRequireAuth`'s `publicRoutes`); a private bucket still
 * needs one. Their operations take a token or none.
 */
const PUBLIC_BUCKET_READS: Allowlist = [
  ["get", "/v1/files/buckets/:name/objects", "the object list"],
  ["get", "/v1/files/buckets/:name/objects/prefixes", "the prefix list"],
  ["get", "/v1/files/buckets/:name/objects/*objectKey", "a download by key"],
  ["head", "/v1/files/buckets/:name/objects/*objectKey", "a HEAD by key"],
  [
    "get",
    "/v1/files/buckets/:name/objects/by-key/*objectKey",
    "an object's metadata by key",
  ],
  ["get", "/v1/files/buckets/:name/objects/by-id/:id", "an object by id"],
  [
    "get",
    "/v1/files/buckets/:name/objects/by-id/:id/versions",
    "an object's versions",
  ],
  [
    "get",
    "/v1/files/buckets/:name/objects/by-id/:id/versions/:versionId",
    "one version",
  ],
  [
    "get",
    "/v1/files/buckets/:name/objects/by-id/:id/versions/:versionId/download",
    "a version's download",
  ],
];

type Requirement = Record<string, string[]>;
const security = (op: Node) => op.security as Requirement[] | undefined;
/** The caller may send no credential at all. */
const anonymous = (op: Node) => {
  const s = security(op);
  return !!s && (s.length === 0 || s.some((r) => Object.keys(r).length === 0));
};
/** The caller may send a core access token. */
const takesBearer = (op: Node) =>
  !!security(op)?.some((r) => "BearerAuth" in r);

describe("OpenAPI operations and routes", () => {
  it("finds both", () => {
    expect(routes.length).toBeGreaterThan(150);
    expect(operations.length).toBeGreaterThan(150);
  });

  it("documents every mounted route", () => {
    expect(routes.filter((r) => !documenting(r)).map(name)).toEqual([]);
  });

  it("documents only mounted routes", () => {
    const orphans = operations.filter(
      (o) =>
        !routes.some(
          (r) => r.method === o.method && shape(r.path) === shape(o.path)
        )
    );
    expect(orphans.map(name)).toEqual([]);
  });

  it("asks for a core access token on every route that takes one", () => {
    const wrong = routes
      .filter((r) => !listed(PUBLIC, r))
      .filter((r) => {
        const op = documenting(r)?.op;
        return !!op && !takesBearer(op);
      })
      .map(name);
    expect(wrong).toEqual([]);
  });

  it("asks for none on routes that take another credential or none", () => {
    const wrong = routes
      .filter((r) => listed(PUBLIC, r))
      .filter((r) => {
        const op = documenting(r)?.op;
        return !!op && takesBearer(op);
      })
      .map(name);
    expect(wrong).toEqual([]);
  });

  it("lets anonymous callers reach exactly the public routes and public-bucket reads", () => {
    const wrong = routes
      .filter((r) => {
        const op = documenting(r)?.op;
        if (!op) return false;
        const open = listed(PUBLIC, r) || listed(PUBLIC_BUCKET_READS, r);
        // A route taking another credential (client credentials, a SCIM
        // token) need not admit anonymous callers.
        return open
          ? listed(PUBLIC_BUCKET_READS, r) && !anonymous(op)
          : anonymous(op);
      })
      .map(name);
    expect(wrong).toEqual([]);
  });

  it("lists only public-bucket reads that exist and no permission gates", () => {
    const stale = PUBLIC_BUCKET_READS.filter(
      ([method, p]) =>
        !routes.some((r) => r.method === method && r.path === p && !r.gated)
    ).map(([method, p]) => name({ method, path: p }));
    expect(stale).toEqual([]);
  });
});
