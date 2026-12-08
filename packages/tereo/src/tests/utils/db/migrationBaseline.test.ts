// @module-tag int
// @module-tag platform
// @module-tag slow
import { LEGACY_CHAIN } from "../../../utils/db/migrationBaseline/legacyChain.js";
import { createScratchDatabase, runScript } from "../../support/migrations.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import path from "node:path";
import pg from "pg";
import {
  adoptBaseline,
  BASELINE_NAME,
  BaselineRefusal,
  describeSchema,
  expectedSchema,
} from "../../../utils/db/migrationBaseline.js";

// The step that moves a 0.10.0 database onto the 1.0 baseline. A "0.10.0
// database" here is the baseline's schema with the old chain's rows in
// `_prisma_migrations`: the schemas are identical, which the committed
// schema.json (checked against the migrate-deployed test database) and the
// one-time equivalence proof in the task that squashed the chain establish.

const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../.."
);

const migrateDeploy = (url: string) =>
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: packageRoot,
    env: { ...process.env, DATABASE_URL: url },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

type Row = {
  migration_name: string;
  checksum: string;
  finished_at: Date | null;
  rolled_back_at: Date | null;
};

const migrationRows = async (client: pg.Client) =>
  (
    await client.query<Row & { id: string }>(
      `SELECT * FROM "public"."_prisma_migrations" ORDER BY migration_name`
    )
  ).rows;

describe("adoptBaseline", () => {
  const closers: Array<() => Promise<void>> = [];
  let legacyTemplate: string;
  let reference: Awaited<ReturnType<typeof createScratchDatabase>>;
  let prototype: Awaited<ReturnType<typeof createScratchDatabase>>;

  // A database as 0.10.0 leaves it.
  const legacyDatabase = async () => {
    const db = await createScratchDatabase(legacyTemplate);
    closers.push(db.close);
    return db;
  };

  beforeAll(async () => {
    reference = await createScratchDatabase();
    closers.push(reference.close);
    migrateDeploy(reference.url);

    prototype = await createScratchDatabase();
    closers.push(prototype.close);
    await runScript(prototype.client, BASELINE_NAME);
    // The table as Prisma creates it.
    await prototype.client.query(`
      CREATE TABLE "public"."_prisma_migrations" (
        id VARCHAR(36) PRIMARY KEY NOT NULL,
        checksum VARCHAR(64) NOT NULL,
        finished_at TIMESTAMPTZ,
        migration_name VARCHAR(255) NOT NULL,
        logs TEXT,
        rolled_back_at TIMESTAMPTZ,
        started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        applied_steps_count INTEGER NOT NULL DEFAULT 0
      )`);
    for (const { name, checksum } of LEGACY_CHAIN) {
      await prototype.client.query(
        `INSERT INTO "public"."_prisma_migrations"
           (id, checksum, migration_name, started_at, finished_at, applied_steps_count)
         VALUES ($1, $2, $3, now(), now(), 1)`,
        [randomUUID(), checksum, name]
      );
    }
    await prototype.client.end();
    legacyTemplate = prototype.name;
  }, 120_000);

  afterAll(async () => {
    for (const close of closers.reverse()) await close();
  });

  it("matches the committed schema.json to the migrate-deployed test database", async () => {
    const client = new pg.Client({
      connectionString: process.env.DATABASE_URL,
    });
    await client.connect();
    try {
      const described = await describeSchema(client);
      // The test database's own trigger, from the test support schema.
      delete described.triggers["core.outbox.outbox_test_log"];
      expect(described).toEqual(expectedSchema);
    } finally {
      await client.end();
    }
  });

  it("does nothing to a fresh database", async () => {
    const db = await createScratchDatabase();
    closers.push(db.close);
    expect(await adoptBaseline(db.client)).toEqual({ action: "none-fresh" });
    const { rows } = await db.client.query(
      `SELECT to_regclass('public._prisma_migrations') AS t`
    );
    expect(rows[0].t).toBeNull();
  });

  it("does nothing to a database already on the baseline", async () => {
    const before = await migrationRows(reference.client);
    expect(before.map((r) => r.migration_name)).toEqual([BASELINE_NAME]);
    expect(await adoptBaseline(reference.client)).toEqual({
      action: "none-baseline",
    });
    expect(await migrationRows(reference.client)).toEqual(before);
  });

  it("does nothing once later migrations follow the baseline row", async () => {
    const db = await legacyDatabase();
    await adoptBaseline(db.client);
    await db.client.query(
      `INSERT INTO "public"."_prisma_migrations"
         (id, checksum, migration_name, started_at, finished_at, applied_steps_count)
       VALUES ($1, 'x', '20270101000000_later', now(), now(), 1)`,
      [randomUUID()]
    );
    const before = await migrationRows(db.client);
    expect(await adoptBaseline(db.client)).toEqual({ action: "none-baseline" });
    expect(await migrationRows(db.client)).toEqual(before);
  });

  it("adopts a 0.10.0 database so that migrate deploy has nothing to apply", async () => {
    const db = await legacyDatabase();
    expect(await adoptBaseline(db.client)).toEqual({ action: "adopted" });

    const adopted = await migrationRows(db.client);
    const fresh = await migrationRows(reference.client);
    const strip = (rows: typeof adopted) =>
      rows.map(({ migration_name, checksum, finished_at, rolled_back_at }) => ({
        migration_name,
        checksum,
        finishedSet: finished_at !== null,
        rolled_back_at,
      }));
    expect(strip(adopted)).toEqual(strip(fresh));
    expect(
      await db.client
        .query(
          `SELECT logs, applied_steps_count, length(id) AS id_length FROM "public"."_prisma_migrations"`
        )
        .then((r) => r.rows)
    ).toEqual(
      (
        await reference.client.query(
          `SELECT logs, applied_steps_count, length(id) AS id_length FROM "public"."_prisma_migrations"`
        )
      ).rows
    );
    expect(await describeSchema(db.client)).toEqual(
      await describeSchema(reference.client)
    );

    expect(migrateDeploy(db.url)).toContain("No pending migrations to apply");
    expect(await migrationRows(db.client)).toEqual(adopted);
    expect(await adoptBaseline(db.client)).toEqual({ action: "none-baseline" });
    expect(await migrationRows(db.client)).toEqual(adopted);
  }, 60_000);

  it("reports a dry run and writes nothing", async () => {
    const db = await legacyDatabase();
    const before = await migrationRows(db.client);
    expect(await adoptBaseline(db.client, { dryRun: true })).toEqual({
      action: "would-adopt",
    });
    expect(await migrationRows(db.client)).toEqual(before);
    expect(before).toHaveLength(LEGACY_CHAIN.length);
  });

  it("warns about a differing checksum and still adopts", async () => {
    const db = await legacyDatabase();
    await db.client.query(
      `UPDATE "public"."_prisma_migrations" SET checksum = 'edited' WHERE migration_name = $1`,
      [LEGACY_CHAIN[3].name]
    );
    const warnings: string[] = [];
    expect(
      await adoptBaseline(db.client, { warn: (m) => warnings.push(m) })
    ).toEqual({ action: "adopted" });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(LEGACY_CHAIN[3].name);
  });

  it("is not refused over a partition the partition job created", async () => {
    const db = await legacyDatabase();
    await db.client.query(
      `CREATE TABLE "audit"."audit_log_entries_p2030_01" PARTITION OF "audit"."audit_log_entries"
         FOR VALUES FROM ('2030-01-01') TO ('2030-02-01')`
    );
    await db.client.query(
      `CREATE INDEX "audit_log_entries_p2030_01_extra" ON "audit"."audit_log_entries_p2030_01" ("action")`
    );
    expect(await adoptBaseline(db.client)).toEqual({ action: "adopted" });
  });

  it("is not refused over a renamed NOT NULL constraint", async () => {
    const db = await legacyDatabase();
    const { rows } = await db.client.query(
      `SELECT conname FROM pg_constraint
       WHERE conrelid = 'auth.user_link_tokens'::regclass AND contype = 'n' LIMIT 1`
    );
    // PostgreSQL before 18 keeps no such rows; the column's NOT NULL is the same.
    if (rows[0]) {
      await db.client.query(
        `ALTER TABLE "auth"."user_link_tokens" RENAME CONSTRAINT "${rows[0].conname}" TO "renamed_not_null"`
      );
    }
    expect(await adoptBaseline(db.client)).toEqual({ action: "adopted" });
  });

  describe("refuses", () => {
    const refusal = async (db: { client: pg.Client }) => {
      const before = await migrationRows(db.client);
      const error = await adoptBaseline(db.client).then(
        () => null,
        (e: unknown) => e
      );
      expect(error).toBeInstanceOf(BaselineRefusal);
      expect(await migrationRows(db.client)).toEqual(before);
      return (error as BaselineRefusal).message;
    };

    it("a database missing a legacy migration", async () => {
      const db = await legacyDatabase();
      await db.client.query(
        `DELETE FROM "public"."_prisma_migrations" WHERE migration_name = $1`,
        [LEGACY_CHAIN[5].name]
      );
      const message = await refusal(db);
      expect(message).toContain("not all applied");
      expect(message).toContain(LEGACY_CHAIN[5].name);
    });

    it("an unfinished migration", async () => {
      const db = await legacyDatabase();
      await db.client.query(
        `UPDATE "public"."_prisma_migrations" SET finished_at = NULL WHERE migration_name = $1`,
        [LEGACY_CHAIN[7].name]
      );
      const message = await refusal(db);
      expect(message).toContain("unfinished or rolled back");
      expect(message).toContain(LEGACY_CHAIN[7].name);
    });

    it("a rolled-back migration", async () => {
      const db = await legacyDatabase();
      await db.client.query(
        `UPDATE "public"."_prisma_migrations" SET rolled_back_at = now() WHERE migration_name = $1`,
        [LEGACY_CHAIN[8].name]
      );
      const message = await refusal(db);
      expect(message).toContain("unfinished or rolled back");
      expect(message).toContain(LEGACY_CHAIN[8].name);
    });

    it("a migration outside the 0.10.0 chain", async () => {
      const db = await legacyDatabase();
      await db.client.query(
        `INSERT INTO "public"."_prisma_migrations"
           (id, checksum, migration_name, started_at, finished_at, applied_steps_count)
         VALUES ($1, 'x', '20261230000000_mystery', now(), now(), 1)`,
        [randomUUID()]
      );
      const message = await refusal(db);
      expect(message).toContain("not part of the 0.10.0 chain");
      expect(message).toContain("20261230000000_mystery");
    });

    it("a recorded but unfinished baseline", async () => {
      const db = await legacyDatabase();
      await db.client.query(
        `INSERT INTO "public"."_prisma_migrations"
           (id, checksum, migration_name, started_at, applied_steps_count)
         VALUES ($1, 'x', $2, now(), 0)`,
        [randomUUID(), BASELINE_NAME]
      );
      expect(await refusal(db)).toContain(BASELINE_NAME);
    });

    it("a stray table, with a hint about detached partitions", async () => {
      const db = await legacyDatabase();
      await db.client.query(
        `CREATE TABLE "audit"."audit_log_entries_p2020_01" (id int)`
      );
      const message = await refusal(db);
      expect(message).toContain("audit.audit_log_entries_p2020_01");
      expect(message).toContain("detached partition");
      expect(message).toContain("--dry-run");
    });

    it("a schema that drifted (a dropped index)", async () => {
      const db = await legacyDatabase();
      const { rows } = await db.client.query<{ indexname: string }>(
        `SELECT indexname FROM pg_indexes WHERE schemaname = 'auth' AND indexname NOT LIKE '%pkey' LIMIT 1`
      );
      await db.client.query(`DROP INDEX "auth"."${rows[0].indexname}"`);
      const message = await refusal(db);
      expect(message).toContain("schema differs");
      expect(message).toContain(`index auth.${rows[0].indexname}: missing`);
    });
  });
});
