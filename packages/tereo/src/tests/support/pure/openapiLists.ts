/**
 * The bundled OpenAPI's collection GETs, as standard 5.15's list shape sees
 * them: a GET is a collection when its 200 response is an array, or an
 * object with an array among its top-level properties; the tables below say
 * why a collection is not a 5.15 list. Read by the list-shape convention
 * tests, over the spec (`listShape.unit`) and over the running routes
 * (`listShape`).
 */
import { fileURLToPath } from "url";
import { readFileSync } from "fs";
import { parse } from "yaml";

const OPENAPI = fileURLToPath(
  new URL("../../../../openapi/bundled-openapi.yaml", import.meta.url)
);

/** Paths that follow a published protocol's shapes instead (5.15). */
export const PROTOCOL: [RegExp, string][] = [
  [/^\/\.well-known\//, "OAuth 2.0 / OIDC discovery and JWKS (RFC 8414, 7517)"],
  [/^\/oauth\/userinfo$/, "OIDC Core UserInfo"],
  [/^\/oauth\/consent$/, "the OAuth consent screen's claims and scopes"],
  [/^\/scim\//, "SCIM 2.0 (RFC 7644) pages with startIndex and count"],
];

/** Single resources that embed arrays of their own parts. */
export const SINGLE_RESOURCES: Record<string, string> = {
  "/v1/admin/clients/{id}": "a client with its redirect URIs, scopes, grants",
  "/v1/account/devices/{id}": "a device with its registered keys (at most two)",
  "/v1/admin/devices/{id}": "a device with its registered keys (at most two)",
  "/v1/account/device-approvals/{userCode}":
    "one enrolment request with the organizations the caller may enrol in",
  "/oauth/register/{clientId}":
    "RFC 7592 client information: one device's metadata with its JWK Set (at most two keys)",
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
export const SUMMARIES: Record<string, string> = {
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
export const NO_SORT: Record<string, string> = {
  "/v1/files/buckets/{name}/objects/prefixes":
    "two merged sets (folders, then objects) paged forward in a fixed order",
};

/** Lists whose total may be slow: their description says to ask once. */
export const HIGH_VOLUME = [
  "/v1/audit/entries",
  "/v1/admin/notifications",
  "/v1/webhooks/webhooks/{id}/deliveries",
  "/v1/files/buckets/{name}/objects",
  "/v1/files/buckets/{name}/objects/prefixes",
];

export type Node = Record<string, unknown>;

export const spec = parse(readFileSync(OPENAPI, "utf8"), {
  maxAliasCount: -1,
}) as { paths: Record<string, Record<string, Node>> };

export const deref = (node: unknown): Node | undefined => {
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
export const branches = (node: unknown, seen = new Set<Node>()): Node[] => {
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

export const typesOf = (node: unknown): string[] =>
  branches(node).flatMap((s) =>
    s.type === undefined ? [] : ([] as string[]).concat(s.type as string)
  );

export const isArray = (node: unknown) => typesOf(node).includes("array");

export const properties = (node: unknown): Record<string, unknown> =>
  Object.assign(
    {},
    ...branches(node).map((s) => (s.properties as Node | undefined) ?? {})
  );

export const required = (node: unknown): string[] =>
  branches(node).flatMap((s) => (s.required as string[] | undefined) ?? []);

export const okSchema = (op: Node): unknown => {
  const ok = deref((op.responses as Node | undefined)?.["200"]);
  return (deref(ok?.content) as Node | undefined)?.["application/json"]
    ? deref((deref(ok?.content) as Node)["application/json"])?.schema
    : undefined;
};

export const paramNames = (op: Node, item: Node): string[] =>
  [
    ...((item.parameters as unknown[] | undefined) ?? []),
    ...((op.parameters as unknown[] | undefined) ?? []),
  ]
    .map(deref)
    .filter((p) => p?.in === "query")
    .map((p) => p!.name as string);

export const gets = Object.entries(spec.paths).flatMap(([p, item]) =>
  item.get ? [{ path: p, op: item.get, item }] : []
);

/** Returns why the GET is exempt, or null when it must be a 5.15 list. */
export const exemption = (p: string): string | null =>
  PROTOCOL.find(([re]) => re.test(p))?.[1] ??
  SINGLE_RESOURCES[p] ??
  SUMMARIES[p] ??
  null;

export const collections = gets.filter(({ op }) => {
  const schema = okSchema(op);
  if (schema === undefined) return false;
  if (isArray(schema)) return true;
  return Object.values(properties(schema)).some(isArray);
});

export const lists = collections.filter(({ path: p }) => exemption(p) === null);
