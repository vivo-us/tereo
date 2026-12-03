import { DEFAULT_ORGANIZATION } from "../definitions/index.js";
import { logger } from "./logger.js";
import db from "./db/index.js";

const DEFAULT_ORG_ID = DEFAULT_ORGANIZATION.id;
const DEFAULT_ORG_CODE = DEFAULT_ORGANIZATION.code;
const DEFAULT_ORG_SLUG = DEFAULT_ORGANIZATION.slug;
const DEFAULT_ORG_NAME = DEFAULT_ORGANIZATION.name;

// The id never changes, but the cached name and slug do (setup renames the
// organization), so the entry is reloaded in the background once it is old.
const DEFAULT_ORG_TTL_MS = 10 * 60_000;

let cachedDefaultOrg: {
  id: string;
  name: string;
  slug: string;
  code: string;
} | null = null;
let cachedAt = 0;
let refreshing = false;

/**
 * Called at server startup (after seed creates the row). Found by its fixed
 * id: setup renames the organization, slug included. Caches the org so webhook emitters can call getDefaultOrganizationId() synchronously without a DB hit.
 */
export async function ensureDefaultOrganization(): Promise<{
  id: string;
  name: string;
  slug: string;
  code: string;
}> {
  let org = await db.organizations.findRow(DEFAULT_ORG_ID);
  if (org) {
    logger.info(
      { organizationId: org.id },
      "Default organization already exists"
    );
  } else {
    // ON CONFLICT DO NOTHING: another replica or the seed may insert it first.
    await db.organizations.insertIfAbsent([
      {
        id: DEFAULT_ORG_ID,
        name: DEFAULT_ORG_NAME,
        slug: DEFAULT_ORG_SLUG,
        code: DEFAULT_ORG_CODE,
        isDefault: true,
      },
    ]);
    org = await db.organizations.getRow(DEFAULT_ORG_ID);
    logger.info({ organizationId: org.id }, "Ensured default organization");
  }

  cachedDefaultOrg = {
    id: org.id,
    name: org.name,
    slug: org.slug,
    code: org.code,
  };
  cachedAt = Date.now();
  return cachedDefaultOrg;
}

/**
 * Returns the default organization id. Throws if `ensureDefaultOrganization`
 * has not been called yet — callers must run during/after server startup.
 */
export function getDefaultOrganizationId(): string {
  if (!cachedDefaultOrg) {
    throw new Error(
      "Default organization not loaded — ensureDefaultOrganization() must run before any webhook emission"
    );
  }
  if (!refreshing && Date.now() - cachedAt > DEFAULT_ORG_TTL_MS) {
    refreshing = true;
    ensureDefaultOrganization()
      .catch((err) => {
        logger.warn({ err }, "Could not reload the default organization");
      })
      .finally(() => {
        refreshing = false;
      });
  }
  return cachedDefaultOrg.id;
}
