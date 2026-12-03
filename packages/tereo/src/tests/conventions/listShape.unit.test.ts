// @module-tag unit
// @module-tag platform
/**
 * Standard 5.15's list shape, checked over the bundled OpenAPI: every
 * collection GET answers `{ data, hasMore, limit, nextCursor, prevCursor }`
 * (with an optional `total`) and takes `limit`, `cursor`, `sort`, `sortDir`
 * and `includeTotal`. A GET is a collection when its 200 response is an
 * array, or an object with an array among its top-level properties; the
 * operations below that are not lists say why.
 */
import { readdirSync, readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";
import { parse } from "yaml";
import path from "path";

const OPENAPI = fileURLToPath(
  new URL("../../../openapi/bundled-openapi.yaml", import.meta.url)
);
const ROUTES = fileURLToPath(new URL("../../routes", import.meta.url));

/** Paths that follow a published protocol's shapes instead (5.15). */
const PROTOCOL: [RegExp, string][] = [
  [/^\/\.well-known\//, "OAuth 2.0 / OIDC discovery and JWKS (RFC 8414, 7517)"],
  [/^\/oauth\/userinfo$/, "OIDC Core UserInfo"],
  [/^\/oauth\/consent$/, "the OAuth consent screen's claims and scopes"],
  [/^\/scim\//, "SCIM 2.0 (RFC 7644) pages with startIndex and count"],
];

/** Single resources that embed arrays of their own parts. */
const SINGLE_RESOURCES: Record<string, string> = {
  "/v1/admin/clients/{id}": "a client with its redirect URIs, scopes, grants",
  "/v1/admin/roles/{id}": "a role with its permissions",
  "/v1/admin/integrations/{id}": "an integration with its roles and scopes",
  "/v1/admin/services/{id}": "a service with what it declares",
  "/v1/webhooks/webhooks/{id}": "a webhook with its event types",
  "/v1/admin/identity-providers/{id}": "a provider with its scopes",
  "/v1/admin/identity-providers/{id}/scim":
    "a SCIM connection with its live tokens (at most two); every token is paged at /scim/tokens",
  "/v1/admin/identity-providers/{id}/domains/{domainId}":
    "a domain with the roles it grants",
  "/v1/files/buckets/{name}/objects/by-key/{objectKey}":
    "an object with its tags",
  "/v1/files/buckets/{name}/objects/by-id/{id}": "an object with its tags",
  "/v1/files/buckets/{name}/objects/by-id/{id}/versions/{versionId}":
    "an object version",
  "/v1/files/buckets/{name}/multipart/{uploadId}":
    "a multipart upload with its parts (at most 10,000, S3's bound)",
  // A notification sent to many recipients can make these large; they stay
  // embedded because the notification is read as one record.
  "/v1/notifications/{id}": "a notification with its recipients and deliveries",
  "/v1/admin/notifications/{id}":
    "a notification with its recipients and deliveries",
  "/v1/account/me": "the caller's profile with its roles and permissions",
  "/oauth/branding": "a sign-in page's effective branding",
  "/v1/account/service": "the caller's service with what it declares",
};

/** Small summaries, bounded by what they summarize, read whole. */
const SUMMARIES: Record<string, string> = {
  "/oauth/org-select": "the organizations a sign-in may pick, for one screen",
  "/v1/admin/guests/options": "the roles a guest may get and the defaults",
  // One row per OAuth client (branded, and brandable for the picker). Core
  // is deployed once per app, whose clients are its own UIs, services and
  // integrations: a few dozen at most, read whole for one screen.
  "/v1/admin/branding": "the default and the app's clients with branding",
  "/v1/admin/signing-keys": "the current and retiring keys",
  "/v1/audit/entries/facets": "the distinct values the filters offer",
  "/v1/admin/users/{id}/roles": "a user's roles, read whole to edit them",
  "/v1/admin/users/{id}/permissions": "a user's effective permissions",
  "/v1/admin/organizations/{id}/members/{userId}/roles":
    "a member's roles, read whole to edit them",
};

/** Lists that deviate from part of the shape, with the agreed reason. */
const NO_SORT: Record<string, string> = {
  "/v1/files/buckets/{name}/objects/prefixes":
    "two merged sets (folders, then objects) paged forward in a fixed order",
};

/** Lists whose total may be slow: their description says to ask once. */
const HIGH_VOLUME = [
  "/v1/audit/entries",
  "/v1/admin/notifications",
  "/v1/webhooks/webhooks/{id}/deliveries",
  "/v1/files/buckets/{name}/objects",
  "/v1/files/buckets/{name}/objects/prefixes",
];

type Node = Record<string, unknown>;

const spec = parse(readFileSync(OPENAPI, "utf8"), {
  maxAliasCount: -1,
}) as { paths: Record<string, Record<string, Node>> };

const deref = (node: unknown): Node | undefined => {
  let value = node as Node | undefined;
  for (let hops = 0; typeof value?.$ref === "string"; hops++) {
    if (hops > 20) throw new Error(`$ref cycle at ${String(value.$ref)}`);
    const ref = value.$ref as string;
    if (!ref.startsWith("#/")) throw new Error(`External $ref ${ref}`);
    value = ref
      .slice(2)
      .split("/")
      .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"))
      .reduce<unknown>((at, p) => (at as Node | undefined)?.[p], spec) as
      Node | undefined;
  }
  return value;
};

/** The schema and every schema it combines, through allOf/oneOf/anyOf. */
const branches = (node: unknown, seen = new Set<Node>()): Node[] => {
  const schema = deref(node);
  if (!schema || seen.has(schema)) return [];
  seen.add(schema);
  return [
    schema,
    ...["allOf", "oneOf", "anyOf"].flatMap((k) =>
      ((schema[k] as unknown[] | undefined) ?? []).flatMap((s) =>
        branches(s, seen)
      )
    ),
  ];
};

const typesOf = (node: unknown): string[] =>
  branches(node).flatMap((s) =>
    s.type === undefined ? [] : ([] as string[]).concat(s.type as string)
  );

const isArray = (node: unknown) => typesOf(node).includes("array");

const properties = (node: unknown): Record<string, unknown> =>
  Object.assign(
    {},
    ...branches(node).map((s) => (s.properties as Node | undefined) ?? {})
  );

const required = (node: unknown): string[] =>
  branches(node).flatMap((s) => (s.required as string[] | undefined) ?? []);

const okSchema = (op: Node): unknown => {
  const ok = deref((op.responses as Node | undefined)?.["200"]);
  return (deref(ok?.content) as Node | undefined)?.["application/json"]
    ? deref((deref(ok?.content) as Node)["application/json"])?.schema
    : undefined;
};

const paramNames = (op: Node, item: Node): string[] =>
  [
    ...((item.parameters as unknown[] | undefined) ?? []),
    ...((op.parameters as unknown[] | undefined) ?? []),
  ]
    .map(deref)
    .filter((p) => p?.in === "query")
    .map((p) => p!.name as string);

const gets = Object.entries(spec.paths).flatMap(([p, item]) =>
  item.get ? [{ path: p, op: item.get, item }] : []
);

/** Returns why the GET is exempt, or null when it must be a 5.15 list. */
const exemption = (p: string): string | null =>
  PROTOCOL.find(([re]) => re.test(p))?.[1] ??
  SINGLE_RESOURCES[p] ??
  SUMMARIES[p] ??
  null;

const collections = gets.filter(({ op }) => {
  const schema = okSchema(op);
  if (schema === undefined) return false;
  if (isArray(schema)) return true;
  return Object.values(properties(schema)).some(isArray);
});

const lists = collections.filter(({ path: p }) => exemption(p) === null);

describe("collection GETs", () => {
  it("are found", () => {
    // Guards against a detection that finds nothing.
    expect(lists.length).toBeGreaterThan(40);
  });

  it("answer { data, hasMore, limit, nextCursor, prevCursor, total? }", () => {
    const wrong = lists
      .filter(({ path: p, op }) => {
        const schema = okSchema(op);
        const props = properties(schema);
        const need = ["data", "hasMore", "limit", "nextCursor", "prevCursor"];
        return (
          isArray(schema) ||
          !isArray(props.data) ||
          !typesOf(props.hasMore).includes("boolean") ||
          !typesOf(props.limit).includes("integer") ||
          !typesOf(props.nextCursor).includes("string") ||
          // A forward-only list's prevCursor is always null.
          !typesOf(props.prevCursor).includes(
            p in NO_SORT ? "null" : "string"
          ) ||
          !typesOf(props.total).includes("integer") ||
          need.some((n) => !required(schema).includes(n)) ||
          // The page's one collection is `data`.
          Object.entries(props).some(([n, s]) => n !== "data" && isArray(s))
        );
      })
      .map(({ path: p }) => p);
    expect(wrong).toEqual([]);
  });

  it("take limit, cursor, sort, sortDir and includeTotal", () => {
    const missing = lists.flatMap(({ path: p, op, item }) => {
      const names = paramNames(op, item);
      return ["limit", "cursor", "sort", "sortDir", "includeTotal"]
        .filter((n) => !(p in NO_SORT && (n === "sort" || n === "sortDir")))
        .filter((n) => !names.includes(n))
        .map((n) => `${p} ${n}`);
    });
    expect(missing).toEqual([]);
  });

  it("say on the largest lists to ask for a total on the first page only", () => {
    const silent = HIGH_VOLUME.filter((p) => {
      const description = String(spec.paths[p]?.get?.description ?? "");
      return !/first\s+page\s+only/i.test(description);
    });
    expect(silent).toEqual([]);
  });

  it("list only exceptions that exist and hold arrays", () => {
    const listed = [
      ...Object.keys(SINGLE_RESOURCES),
      ...Object.keys(SUMMARIES),
      ...Object.keys(NO_SORT),
      ...HIGH_VOLUME,
    ];
    const stale = listed.filter((p) => !collections.some((c) => c.path === p));
    expect(stale).toEqual([]);
  });
});

interface Parser {
  safeParse(value: unknown): { success: boolean; data?: unknown };
}

const isParser = (value: unknown): value is Parser =>
  typeof (value as Parser | undefined)?.safeParse === "function";

describe("list query schemas", () => {
  // The code side of `includeTotal`: every list's query reads it. That each
  // list then answers `total` is enforced by `buildCursorPageResponse`,
  // which throws when asked for a total it was not given, and by each
  // list's own tests.
  it("read includeTotal on every list", async () => {
    const files = readdirSync(ROUTES, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith("schemas.ts"))
      .map((f) => path.join(ROUTES, f));
    const ignoring: string[] = [];
    let found = 0;
    for (const file of files) {
      const exports = (await import(file)) as Record<string, unknown>;
      for (const [name, schema] of Object.entries(exports)) {
        if (!isParser(schema)) continue;
        const parsed = schema.safeParse({});
        const data = parsed.data as { limit?: unknown } | undefined;
        if (!parsed.success || data?.limit === undefined) continue;
        if (name === "bulkRetrySchema") continue;
        found++;
        const asked = schema.safeParse({ includeTotal: "true" });
        const reads =
          asked.success &&
          (asked.data as { includeTotal?: unknown }).includeTotal === true;
        if (!reads) ignoring.push(`${path.relative(ROUTES, file)} ${name}`);
      }
    }
    expect(found).toBeGreaterThan(30);
    expect(ignoring).toEqual([]);
  });
});
