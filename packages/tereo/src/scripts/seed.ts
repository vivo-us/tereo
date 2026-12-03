import "../preload.js";
import { disconnectDatabase } from "../utils/db/index.js";
import { ensurePartitions } from "./seed/core.js";
import type { SeedResult } from "./seed/types.js";
import { logger } from "../utils/logger.js";
import {
  seedDefaultClient,
  seedDefaultOrganization,
  seedDefaultScopes,
  seedSystemUser,
} from "./seed/bootstrapEntities.js";

/**
 * Seeds a fresh database: auth's bootstrap entities (scopes, the system user,
 * the default login client, the default organization) and the first
 * partitions. Idempotent — safe to run on every deploy.
 *
 * Core's permissions, system roles, buckets and event types are not seeded:
 * core registers them itself on every start (utils/coreRegistration.ts). It
 * creates no person either: the first admin comes from setup (utils/setup.ts).
 */
async function main() {
  logger.info("Starting database seed");
  await seedDefaultScopes();
  await seedSystemUser();
  await seedDefaultClient();
  const defaultOrg = await seedDefaultOrganization();
  await ensurePartitions();

  const result: SeedResult = { defaultOrganizationId: defaultOrg.id };
  logger.info(result, "Seed completed");
}

main()
  .catch((err) => {
    logger.error({ err }, "Seed failed");
    process.exitCode = 1;
  })
  .finally(disconnectDatabase);
