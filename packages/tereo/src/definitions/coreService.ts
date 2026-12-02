// Core's own row in `core.services`, inserted by the registration migration.
// Core declares its permissions, system roles, buckets and event types at
// start, through the same path app services use, but in-process and with no
// OAuth client.
export const CORE_SERVICE = {
  id: "00000000-0000-7000-8000-000000000002",
  slug: "core",
  name: "tereo",
  namespace: "tereo",
} as const;

export const CORE_SERVICE_ID = CORE_SERVICE.id;

/** `source` recorded on every audit entry and webhook event core produces. */
export const CORE_SOURCE = "tereo";

/**
 * Slugs no service or integration may take: core's own, and `CORE_SOURCE` —
 * a service writes and reads audit entries under its slug as their source, so
 * one slugged `tereo` would pass for core.
 */
export const CORE_RESERVED_SLUGS: readonly string[] = [
  CORE_SERVICE.slug,
  CORE_SOURCE,
];

/**
 * Namespaces no service may take: `tereo`, under which core declares its
 * permissions, event types (`tereo.…`) and buckets (`tereo-…`), and `admin`,
 * the superuser's name before `tereo.admin` and still the superuser to an
 * older SDK. Core's own declaration is checked against them.
 */
export const CORE_RESERVED_NAMESPACES = ["tereo", "admin"] as const;
