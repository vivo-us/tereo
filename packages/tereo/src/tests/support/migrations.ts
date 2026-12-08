import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import path from "node:path";
import pg from "pg";

// Running one migration against a scratch database that holds every earlier
// one, with rows from before it.

export const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../prisma/migrations"
);

export const migrationSql = async (name: string) =>
  readFile(path.join(migrationsDir, name, "migration.sql"), "utf8");

/**
 * The script's statements, one by one: as one multi-statement query they would
 * share a transaction, which a new enum value may not be used in.
 */
export const statements = (sql: string): string[] => {
  const out: string[] = [];
  let start = 0;
  let i = 0;
  while (i < sql.length) {
    const rest = sql.slice(i);
    if (rest.startsWith("--")) {
      const end = sql.indexOf("\n", i);
      i = end === -1 ? sql.length : end + 1;
    } else if (rest.startsWith("/*")) {
      i = sql.indexOf("*/", i + 2) + 2;
    } else if (sql[i] === "'" || sql[i] === '"') {
      i = sql.indexOf(sql[i], i + 1) + 1;
    } else if (/^\$\w*\$/.test(rest)) {
      const tag = /^\$\w*\$/.exec(rest)![0];
      i = sql.indexOf(tag, i + tag.length) + tag.length;
    } else if (sql[i] === ";") {
      out.push(sql.slice(start, i));
      start = ++i;
    } else {
      i++;
    }
  }
  out.push(sql.slice(start));
  return out.filter((s) => s.replace(/--.*$/gm, "").trim() !== "");
};

export const runScript = async (client: pg.Client, name: string) => {
  for (const statement of statements(await migrationSql(name))) {
    await client.query(statement);
  }
};

/**
 * A database migrated up to, not including, `migration`. `close` drops it.
 */
export const scratchDatabaseBefore = async (migration: string) => {
  const name = `${new URL(process.env.DATABASE_URL!).pathname.slice(1)}_migration_${randomUUID().slice(0, 8)}`;
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = `/${name}`;
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  const earlier = (await readdir(migrationsDir, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && e.name < migration)
    .map((e) => e.name)
    .sort();
  for (const earlierName of earlier) await runScript(client, earlierName);
  return {
    client,
    close: async () => {
      await client.end();
      await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
      await admin.end();
    },
  };
};

/**
 * An empty scratch database, or a copy of `template` (a scratch database made
 * here, with no open connection). `close` drops it.
 */
export const createScratchDatabase = async (template?: string) => {
  const name = `${new URL(process.env.DATABASE_URL!).pathname.slice(1)}_baseline_${randomUUID().slice(0, 8)}`;
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = `/${name}`;
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await admin.query(
    `CREATE DATABASE "${name}"${template ? ` TEMPLATE "${template}"` : ""}`
  );
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  let closed = false;
  return {
    name,
    url: url.toString(),
    client,
    close: async () => {
      if (closed) return;
      closed = true;
      await client.end();
      await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
      await admin.end();
    },
  };
};
