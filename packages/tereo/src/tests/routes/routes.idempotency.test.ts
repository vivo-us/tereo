// @module-tag int
// @module-tag platform

import { collectRoutes, type RouteEntry } from "../support/routeTable.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  IDEMPOTENCY_EXEMPT,
  PROTOCOL,
  PUBLIC,
  type Allowlist,
} from "../support/routeAllowlists.js";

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
          !listed(PUBLIC, r) &&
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
  });

  it("keeps protocol routes out of the other exemption lists", () => {
    const both = routes
      .filter((r) => listed(PROTOCOL, r) && listed(IDEMPOTENCY_EXEMPT, r))
      .map((r) => `${r.method.toUpperCase()} ${r.path}`);
    expect(both).toEqual([]);
  });
});
