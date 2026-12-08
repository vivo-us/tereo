import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { describeSchema } from "../src/utils/db/migrationBaseline.js";

// Rewrites src/utils/db/migrationBaseline/schema.json from a database built
// with `prisma migrate deploy` (DATABASE_URL). The file describes the 1.0
// baseline, which `adopt-baseline` compares an old database against, so it is
// written once and never regenerated for later migrations.
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const target = fileURLToPath(
    new URL("../src/utils/db/migrationBaseline/schema.json", import.meta.url)
  );
  await writeFile(
    target,
    JSON.stringify(await describeSchema(client), null, 2) + "\n"
  );
  console.log(`Wrote ${target}`);
} finally {
  await client.end();
}
