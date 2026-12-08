// @module-tag unit
// @module-tag platform
/**
 * Standard 5.13's idempotency rule, over the routes' source
 * (`support/pure/staticRoutes.ts`): every POST runs the `idempotent`
 * middleware, except a published protocol's endpoints (5.15), unauthenticated
 * POSTs whose caller has no identity to scope a key to, and the routes listed
 * in IDEMPOTENCY_EXEMPT, each with its reason. PUT, PATCH and DELETE are
 * idempotent by method and take no key. `middleware/idempotency.test.ts`
 * covers what the middleware does at run time.
 */
import { describe, expect, it } from "vitest";
import {
  IDEMPOTENCY_EXEMPT,
  PROTOCOL,
  PUBLIC,
  UNAUTHENTICATED_POSTS,
  type Allowlist,
} from "../support/pure/routeAllowlists.js";
import {
  staticRoutes,
  type StaticRoute,
} from "../support/pure/staticRoutes.js";

const routes = staticRoutes();

const name = (r: StaticRoute) => `${r.method.toUpperCase()} ${r.path}`;
const listed = (list: Allowlist, route: StaticRoute) =>
  list.some(([method, p]) => method === route.method && p === route.path);

describe("Idempotency-Key on every authenticated POST", () => {
  it("runs the idempotent middleware on every POST not listed as an exception", () => {
    const missing = routes
      .filter(
        (r) =>
          r.method === "post" &&
          !r.idempotent &&
          !listed(UNAUTHENTICATED_POSTS, r) &&
          !listed(PROTOCOL, r) &&
          !listed(IDEMPOTENCY_EXEMPT, r)
      )
      .map(name);
    expect(missing).toEqual([]);
  });

  it("runs it on no other method", () => {
    expect(
      routes.filter((r) => r.method !== "post" && r.idempotent).map(name)
    ).toEqual([]);
  });

  it("lists as exceptions only POSTs that skip it", () => {
    const stale = routes
      .filter(
        (r) =>
          (listed(UNAUTHENTICATED_POSTS, r) || listed(IDEMPOTENCY_EXEMPT, r)) &&
          (r.method !== "post" || r.idempotent)
      )
      .map(name);
    expect(stale).toEqual([]);
  });

  it("leaves protocol routes as their RFCs define them", () => {
    expect(
      routes.filter((r) => r.idempotent && listed(PROTOCOL, r)).map(name)
    ).toEqual([]);
  });

  it("lists every SCIM route as a protocol route", () => {
    expect(
      routes
        .filter((r) => r.path.startsWith("/scim/") && !listed(PROTOCOL, r))
        .map(name)
    ).toEqual([]);
  });

  it("lists each unauthenticated POST as a deliberate exception, and only those", () => {
    // Anonymous callers have no key scope, and the bodies hold secrets
    // (passwords, one-time tokens): see docs/errors.md.
    expect(
      routes
        .filter(
          (r) =>
            r.method === "post" &&
            !r.idempotent &&
            listed(PUBLIC, r) &&
            !listed(PROTOCOL, r) &&
            !listed(UNAUTHENTICATED_POSTS, r)
        )
        .map(name)
    ).toEqual([]);
    expect(
      routes
        .filter((r) => listed(UNAUTHENTICATED_POSTS, r) && !listed(PUBLIC, r))
        .map(name)
    ).toEqual([]);
  });

  it("keeps protocol routes out of the other exemption lists", () => {
    expect(
      routes
        .filter(
          (r) =>
            listed(PROTOCOL, r) &&
            (listed(IDEMPOTENCY_EXEMPT, r) || listed(UNAUTHENTICATED_POSTS, r))
        )
        .map(name)
    ).toEqual([]);
  });
});

describe("routes whose response holds a secret", () => {
  it("run idempotentNoStore", () => {
    expect(
      routes
        .filter((r) => r.noStore)
        .map(name)
        .sort()
    ).toEqual(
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
        "POST /v1/admin/organizations/:id/invites",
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
