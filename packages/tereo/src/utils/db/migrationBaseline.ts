import baselineSchema from "./migrationBaseline/schema.json" with { type: "json" };
import { LEGACY_CHAIN } from "./migrationBaseline/legacyChain.js";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type pg from "pg";

// Moves a database that ran the 0.x migration chain onto the 1.0 baseline:
// Prisma's record of what ran is rewritten, the schema is not touched. Runs
// before `prisma migrate deploy` in the migrate image, so it uses `pg`
// directly and nothing that reads core's env.

export const BASELINE_NAME = "20261208000000_baseline_1_0";

const SCHEMAS = [
  "auth",
  "files",
  "webhooks",
  "notifications",
  "audit",
  "core",
] as const;

// Held for the adopt transaction so two migrate jobs do not interleave.
const ADVISORY_LOCK_KEY = "tereo.adopt-baseline";

const baselineSqlPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../prisma/migrations",
  BASELINE_NAME,
  "migration.sql"
);

export type SchemaDescription = {
  tables: Record<
    string,
    {
      partitionKey: string | null;
      columns: Record<
        string,
        {
          type: string;
          notNull: boolean;
          default: string | null;
          generated: string | null;
        }
      >;
    }
  >;
  constraints: Record<string, string>;
  indexes: Record<string, string>;
  enums: Record<string, string[]>;
  functions: Record<string, string>;
  triggers: Record<string, string>;
  sequences: Record<string, string>;
};

export class BaselineRefusal extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "BaselineRefusal";
  }
}

export type AdoptAction =
  "none-fresh" | "none-baseline" | "adopted" | "would-adopt";

const sortedObject = <T>(entries: Array<[string, T]>): Record<string, T> =>
  Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

// Tables that are partitions of another table are left out of everything,
// and so are the constraints Postgres clones onto a foreign key when a
// partition of the table it references is attached (`conparentid`): the
// partition job creates partitions at run time, so two healthy databases
// differ in them. NOT NULL constraints (`contype = 'n'`, PostgreSQL 18 and
// later) are left out too: an older server has no such rows, and their names
// depend on the history, so the columns' `notNull` is what is compared.
const TABLES_SQL = `
  SELECT c.oid, n.nspname AS schema, c.relname AS name,
         CASE WHEN c.relkind = 'p' THEN pg_get_partkeydef(c.oid) END AS partition_key
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = ANY($1) AND c.relkind IN ('r', 'p') AND NOT c.relispartition`;

/**
 * A normalized, sorted description of the six schemas: what two databases
 * must share to count as the same schema.
 */
export async function describeSchema(
  client: pg.Client
): Promise<SchemaDescription> {
  const schemas = [...SCHEMAS];
  const tableRows = (await client.query(TABLES_SQL, [schemas])).rows as Array<{
    oid: number;
    schema: string;
    name: string;
    partition_key: string | null;
  }>;
  const tableName = new Map(
    tableRows.map((t) => [t.oid, `${t.schema}.${t.name}`])
  );
  const oids = tableRows.map((t) => t.oid);

  const columns = (
    await client.query(
      `SELECT a.attrelid AS oid, a.attname AS name,
              format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS not_null,
              pg_get_expr(d.adbin, d.adrelid) AS "default",
              NULLIF(a.attgenerated::text || a.attidentity::text, '') AS generated
       FROM pg_attribute a
       LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = ANY($1) AND a.attnum > 0 AND NOT a.attisdropped`,
      [oids]
    )
  ).rows as Array<{
    oid: number;
    name: string;
    type: string;
    not_null: boolean;
    default: string | null;
    generated: string | null;
  }>;

  const tables: SchemaDescription["tables"] = {};
  for (const t of tableRows.sort((a, b) =>
    tableName.get(a.oid)! < tableName.get(b.oid)! ? -1 : 1
  )) {
    tables[tableName.get(t.oid)!] = {
      partitionKey: t.partition_key,
      columns: sortedObject(
        columns
          .filter((c) => c.oid === t.oid)
          .map(
            (
              c
            ): [
              string,
              SchemaDescription["tables"][string]["columns"][string],
            ] => [
              c.name,
              {
                type: c.type,
                notNull: c.not_null,
                default: c.default,
                generated: c.generated,
              },
            ]
          )
      ),
    };
  }

  const constraints = (
    await client.query(
      `SELECT conrelid AS oid, conname AS name, pg_get_constraintdef(oid) AS def
       FROM pg_constraint WHERE conrelid = ANY($1)
         AND conparentid = 0 AND contype <> 'n'`,
      [oids]
    )
  ).rows as Array<{ oid: number; name: string; def: string }>;

  const indexes = (
    await client.query(
      `SELECT n.nspname AS schema, ic.relname AS name, pg_get_indexdef(i.indexrelid) AS def
       FROM pg_index i
       JOIN pg_class ic ON ic.oid = i.indexrelid
       JOIN pg_namespace n ON n.oid = ic.relnamespace
       WHERE i.indrelid = ANY($1)`,
      [oids]
    )
  ).rows as Array<{ schema: string; name: string; def: string }>;

  const enumRows = (
    await client.query(
      `SELECT n.nspname AS schema, t.typname AS name, e.enumlabel AS label
       FROM pg_type t
       JOIN pg_namespace n ON n.oid = t.typnamespace
       JOIN pg_enum e ON e.enumtypid = t.oid
       WHERE n.nspname = ANY($1)
       ORDER BY n.nspname, t.typname, e.enumsortorder`,
      [schemas]
    )
  ).rows as Array<{ schema: string; name: string; label: string }>;
  const enums: Record<string, string[]> = {};
  for (const e of enumRows)
    (enums[`${e.schema}.${e.name}`] ??= []).push(e.label);

  const functions = (
    await client.query(
      `SELECT n.nspname AS schema, p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS name,
              pg_get_functiondef(p.oid) AS def
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = ANY($1) AND p.prokind IN ('f', 'p')`,
      [schemas]
    )
  ).rows as Array<{ schema: string; name: string; def: string }>;

  const triggers = (
    await client.query(
      `SELECT tgrelid AS oid, tgname AS name, pg_get_triggerdef(oid) AS def
       FROM pg_trigger WHERE NOT tgisinternal AND tgrelid = ANY($1)`,
      [oids]
    )
  ).rows as Array<{ oid: number; name: string; def: string }>;

  const sequences = (
    await client.query(
      `SELECT n.nspname AS schema, c.relname AS name,
              format_type(s.seqtypid, NULL) || ' start ' || s.seqstart || ' increment ' || s.seqincrement
                || ' min ' || s.seqmin || ' max ' || s.seqmax || ' cache ' || s.seqcache
                || CASE WHEN s.seqcycle THEN ' cycle' ELSE '' END
                || COALESCE(' owned by ' || oc.relname || '.' || oa.attname, '') AS def
       FROM pg_sequence s
       JOIN pg_class c ON c.oid = s.seqrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       LEFT JOIN pg_depend dep ON dep.objid = c.oid AND dep.deptype = 'a' AND dep.classid = 'pg_class'::regclass
       LEFT JOIN pg_class oc ON oc.oid = dep.refobjid
       LEFT JOIN pg_attribute oa ON oa.attrelid = dep.refobjid AND oa.attnum = dep.refobjsubid
       WHERE n.nspname = ANY($1)`,
      [schemas]
    )
  ).rows as Array<{ schema: string; name: string; def: string }>;

  return {
    tables,
    constraints: sortedObject(
      constraints.map((c): [string, string] => [
        `${tableName.get(c.oid)}.${c.name}`,
        c.def,
      ])
    ),
    indexes: sortedObject(
      indexes.map((i): [string, string] => [`${i.schema}.${i.name}`, i.def])
    ),
    enums: sortedObject(Object.entries(enums)),
    functions: sortedObject(
      functions.map((f): [string, string] => [`${f.schema}.${f.name}`, f.def])
    ),
    triggers: sortedObject(
      triggers.map((t): [string, string] => [
        `${tableName.get(t.oid)}.${t.name}`,
        t.def,
      ])
    ),
    sequences: sortedObject(
      sequences.map((s): [string, string] => [`${s.schema}.${s.name}`, s.def])
    ),
  };
}

/** What differs between two descriptions, one line per object. */
export function diffDescriptions(
  actual: SchemaDescription,
  expected: SchemaDescription
): string[] {
  const out: string[] = [];
  const compare = (label: string, a: unknown, e: unknown) => {
    const ao = a as Record<string, unknown>;
    const eo = e as Record<string, unknown>;
    for (const key of new Set([...Object.keys(ao), ...Object.keys(eo)])) {
      if (!(key in eo)) out.push(`${label} ${key}: not in the 1.0 schema`);
      else if (!(key in ao)) out.push(`${label} ${key}: missing`);
      else if (JSON.stringify(ao[key]) !== JSON.stringify(eo[key]))
        out.push(`${label} ${key}: differs`);
    }
  };
  compare("table", actual.tables, expected.tables);
  compare("constraint", actual.constraints, expected.constraints);
  compare("index", actual.indexes, expected.indexes);
  compare("enum", actual.enums, expected.enums);
  compare("function", actual.functions, expected.functions);
  compare("trigger", actual.triggers, expected.triggers);
  compare("sequence", actual.sequences, expected.sequences);
  return out;
}

export const expectedSchema = baselineSchema as SchemaDescription;

const MIGRATIONS_TABLE = `"public"."_prisma_migrations"`;

type MigrationRow = {
  migration_name: string;
  checksum: string;
  finished_at: Date | null;
  rolled_back_at: Date | null;
};

const refuse = (reason: string): never => {
  throw new BaselineRefusal(
    `Refusing to move this database onto the 1.0 baseline: ${reason}`
  );
};

/**
 * Brings Prisma's record of a database that ran the 0.x chain up to the 1.0
 * baseline, after checking the database is exactly what 0.10.0 leaves. A fresh
 * database, or one already on the baseline, is left alone and nothing is
 * written. `dryRun` reports what would happen.
 */
export async function adoptBaseline(
  client: pg.Client,
  {
    dryRun = false,
    warn = (message: string) => console.warn(message),
  }: { dryRun?: boolean; warn?: (message: string) => void } = {}
): Promise<{ action: AdoptAction }> {
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      ADVISORY_LOCK_KEY,
    ]);

    const exists = (
      await client.query(
        "SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS exists"
      )
    ).rows[0].exists as boolean;
    const rows = exists
      ? ((
          await client.query(
            `SELECT migration_name, checksum, finished_at, rolled_back_at FROM ${MIGRATIONS_TABLE}`
          )
        ).rows as MigrationRow[])
      : [];
    if (rows.length === 0) {
      await client.query("ROLLBACK");
      return { action: "none-fresh" };
    }

    // Later migrations add rows after the baseline's, so its row, finished,
    // is what marks a database as adopted.
    const baselineRow = rows.find((r) => r.migration_name === BASELINE_NAME);
    if (baselineRow) {
      if (!baselineRow.finished_at || baselineRow.rolled_back_at) {
        refuse(
          `the baseline migration ${BASELINE_NAME} is recorded but not finished or was rolled back. Resolve it with \`prisma migrate resolve\` first.`
        );
      }
      await client.query("ROLLBACK");
      return { action: "none-baseline" };
    }

    const legacyNames = new Set(LEGACY_CHAIN.map((m) => m.name));
    const unknown = rows
      .map((r) => r.migration_name)
      .filter((n) => !legacyNames.has(n));
    if (unknown.length > 0) {
      refuse(
        `_prisma_migrations holds migrations that are not part of the 0.10.0 chain: ${unknown.join(", ")}.`
      );
    }
    const byName = new Map(rows.map((r) => [r.migration_name, r]));
    const missing = LEGACY_CHAIN.filter((m) => !byName.has(m.name)).map(
      (m) => m.name
    );
    if (missing.length > 0) {
      refuse(
        `the 0.10.0 migrations are not all applied (missing: ${missing.join(", ")}). Upgrade to tereo 0.10.0 first.`
      );
    }
    const unfinished = rows
      .filter((r) => !r.finished_at || r.rolled_back_at)
      .map((r) => r.migration_name);
    if (unfinished.length > 0) {
      refuse(
        `these migrations are unfinished or rolled back: ${unfinished.join(", ")}. Resolve them with \`prisma migrate resolve\` first.`
      );
    }

    const drift = diffDescriptions(
      await describeSchema(client),
      expectedSchema
    );
    if (drift.length > 0) {
      const strayTable = drift.some(
        (d) => d.startsWith("table ") && d.endsWith("not in the 1.0 schema")
      )
        ? "\nA table that is not in the 1.0 schema may be a detached partition (a `*_pYYYY_MM` table left after `DETACH PARTITION`). Review it, then drop or reattach it. Run with --dry-run to review without writing."
        : "";
      refuse(
        `the database schema differs from what 0.10.0 leaves:\n  ${drift.join("\n  ")}${strayTable}`
      );
    }

    for (const m of LEGACY_CHAIN) {
      if (byName.get(m.name)!.checksum !== m.checksum) {
        warn(
          `Checksum of ${m.name} differs from the released one; continuing, the schema matches.`
        );
      }
    }

    if (dryRun) {
      await client.query("ROLLBACK");
      return { action: "would-adopt" };
    }

    const checksum = createHash("sha256")
      .update(await readFile(baselineSqlPath))
      .digest("hex");
    await client.query(
      `DELETE FROM ${MIGRATIONS_TABLE} WHERE migration_name = ANY($1)`,
      [[...legacyNames]]
    );
    await client.query(
      `INSERT INTO ${MIGRATIONS_TABLE}
         (id, checksum, migration_name, logs, rolled_back_at, started_at, finished_at, applied_steps_count)
       VALUES ($1, $2, $3, NULL, NULL, now(), now(), 1)`,
      [randomUUID(), checksum, BASELINE_NAME]
    );
    await client.query("COMMIT");
    return { action: "adopted" };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  }
}
