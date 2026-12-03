// @module-tag unit
// @module-tag platform
// @module-tag security
/**
 * Standard 5.7: `requirePermission(…)` is on every protected route, and a
 * route that authorizes otherwise (in its controller, by another credential,
 * or not at all) is listed with its reason. Checked over the routes' source
 * (`support/pure/staticRoutes.ts`); `routes/routes.permissions.test.ts`
 * proves the same lists against the running server (401 without a token,
 * 403 without a permission).
 */
import { describe, expect, it } from "vitest";
import {
  ETAG_EXEMPT,
  IDEMPOTENCY_EXEMPT,
  PROTOCOL,
  PUBLIC,
  RESOURCE_SCOPED,
  SIGNED_IN_ONLY,
  UNAUTHENTICATED_POSTS,
  type Allowlist,
} from "../support/pure/routeAllowlists.js";
import {
  staticRoutes,
  type StaticRoute,
} from "../support/pure/staticRoutes.js";

const routes = staticRoutes();

const LISTS: Record<string, Allowlist> = {
  PUBLIC,
  SIGNED_IN_ONLY,
  RESOURCE_SCOPED,
  PROTOCOL,
  UNAUTHENTICATED_POSTS,
  IDEMPOTENCY_EXEMPT,
  ETAG_EXEMPT,
};

const name = (r: { method: string; path: string }) =>
  `${r.method.toUpperCase()} ${r.path}`;
const listed = (list: Allowlist, route: StaticRoute) =>
  list.some(([method, p]) => method === route.method && p === route.path);

describe("route authorization", () => {
  it("finds the routes", () => {
    expect(routes.length).toBeGreaterThan(150);
    expect(routes.filter((r) => r.gated).length).toBeGreaterThan(100);
  });

  it("gates every route with a permission, or lists it with its reason", () => {
    const ungated = routes
      .filter(
        (r) =>
          !r.gated &&
          ![PUBLIC, SIGNED_IN_ONLY, RESOURCE_SCOPED, PROTOCOL].some((list) =>
            listed(list, r)
          )
      )
      .map(name);
    expect(ungated).toEqual([]);
  });

  it("lists only public and signed-in-only routes that no permission gates", () => {
    const contradictory = routes
      .filter(
        (r) => r.gated && (listed(PUBLIC, r) || listed(SIGNED_IN_ONLY, r))
      )
      .map(name);
    expect(contradictory).toEqual([]);
  });

  it("lists a route in at most one of PUBLIC, SIGNED_IN_ONLY and RESOURCE_SCOPED", () => {
    const twice = routes
      .filter(
        (r) =>
          [PUBLIC, SIGNED_IN_ONLY, RESOURCE_SCOPED].filter((list) =>
            listed(list, r)
          ).length > 1
      )
      .map(name);
    expect(twice).toEqual([]);
  });

  it.each(Object.entries(LISTS))("%s names only mounted routes", (_, list) => {
    const stale = list
      .filter(
        ([method, p]) =>
          !routes.some((r) => r.method === method && r.path === p)
      )
      .map(([method, p]) => name({ method, path: p }));
    expect(stale).toEqual([]);
  });

  it.each(Object.entries(LISTS))(
    "%s gives each route once, with a reason",
    (_, list) => {
      const keys = list.map(([method, p]) => name({ method, path: p }));
      expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
      expect(
        list
          .filter(([, , reason]) => reason.trim() === "")
          .map(([method, p]) => name({ method, path: p }))
      ).toEqual([]);
    }
  );
});
