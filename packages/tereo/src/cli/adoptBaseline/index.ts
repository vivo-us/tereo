import pg from "pg";
import {
  adoptBaseline,
  BaselineRefusal,
} from "../../utils/db/migrationBaseline.js";

const USAGE = "Usage: adopt-baseline [--dry-run]";

const MESSAGES = {
  "none-fresh": "No migrations recorded: nothing to adopt.",
  "none-baseline": "Already on the 1.0 baseline: nothing to do.",
  adopted: "Adopted the 1.0 baseline.",
  "would-adopt": "Would adopt the 1.0 baseline (dry run, nothing written).",
};

/**
 * `adopt-baseline [--dry-run]`: moves a database that ran the 0.x migrations
 * onto the 1.0 baseline migration, after checking its schema is what 0.10.0
 * leaves. Run by the migrate image before `prisma migrate deploy`, so it
 * reads only DATABASE_URL. Exits 1 and writes nothing when it refuses.
 */
export async function runAdoptBaselineCli(args: string[]): Promise<void> {
  let dryRun = false;
  for (const arg of args) {
    if (arg === "--dry-run") dryRun = true;
    else {
      console.error(`Unknown argument: ${arg}`);
      console.error(USAGE);
      process.exit(1);
    }
  }
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set.");
    process.exit(1);
  }

  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { action } = await adoptBaseline(client, { dryRun });
    console.log(MESSAGES[action]);
  } catch (err) {
    if (err instanceof BaselineRefusal) {
      console.error(err.message);
      process.exitCode = 1;
      return;
    }
    throw err;
  } finally {
    await client.end();
  }
}
