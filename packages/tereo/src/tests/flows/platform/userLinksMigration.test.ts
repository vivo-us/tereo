// @module-tag int
// @module-tag platform
// @module-tag slow
import { runScript, scratchDatabaseBefore } from "../../support/migrations.js";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import type pg from "pg";

// The user_links migration against a database holding accounts from before it.

const MIGRATION = "20261108120000_user_links";

describe(`migration ${MIGRATION}`, () => {
  let scratch: pg.Client;
  let close: () => Promise<void>;

  beforeAll(async () => {
    ({ client: scratch, close } = await scratchDatabaseBefore(MIGRATION));
  }, 60_000);

  afterAll(async () => {
    await close?.();
  });

  it("marks existing people verified, never service accounts", async () => {
    const insert = (userType: string, expiresAt: Date | null) =>
      scratch
        .query<{ id: string }>(
          `INSERT INTO "auth"."users" ("id", "email", "user_type", "expires_at", "updated_at")
           VALUES ($1::uuid, $2, $3::"auth"."user_type", $4, now()) RETURNING "id"`,
          [
            randomUUID(),
            `${userType}-${randomUUID()}@test.local`,
            userType,
            expiresAt,
          ]
        )
        .then((r) => r.rows[0].id);
    const human = await insert("human", null);
    const guest = await insert("guest", new Date(Date.now() + 86_400_000));
    const service = await insert("service_account", null);

    await runScript(scratch, MIGRATION);

    const { rows } = await scratch.query<{
      id: string;
      email_verified_at: Date | null;
    }>(
      `SELECT "id", "email_verified_at" FROM "auth"."users" WHERE "id" = ANY($1::uuid[])`,
      [[human, guest, service]]
    );
    const verifiedAt = new Map(rows.map((r) => [r.id, r.email_verified_at]));
    expect(verifiedAt.get(human)).toBeInstanceOf(Date);
    expect(verifiedAt.get(guest)).toBeInstanceOf(Date);
    expect(verifiedAt.get(service)).toBeNull();

    const { rows: columns } = await scratch.query<{ data_type: string }>(
      `SELECT "data_type" FROM "information_schema"."columns"
       WHERE "table_schema" = 'auth' AND "table_name" = 'users' AND "column_name" = 'email_verified_at'`
    );
    expect(columns[0].data_type).toBe("timestamp without time zone");
  });
});
