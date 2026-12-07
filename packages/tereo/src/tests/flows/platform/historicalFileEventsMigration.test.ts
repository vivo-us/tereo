// @module-tag int
// @module-tag platform
// @module-tag slow
import { runScript, scratchDatabaseBefore } from "../../support/migrations.js";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { isFileEvent } from "../../../utils/webhookAccess.js";
import { randomUUID } from "node:crypto";
import type pg from "pg";

// Finished deliveries from before 0.9 keep their `file-service.*` names, which
// the bucket checks no longer recognise, until this migration renames them.

const MIGRATION = "20261207203329_rename_historical_file_event_types";
const CORE_SERVICE = "00000000-0000-7000-8000-000000000002";
const SYSTEM_USER = "00000000-0000-7000-8000-000000000001";

describe(`migration ${MIGRATION}`, () => {
  let scratch: pg.Client;
  let close: () => Promise<void>;

  beforeAll(async () => {
    ({ client: scratch, close } = await scratchDatabaseBefore(MIGRATION));
  }, 60_000);

  afterAll(async () => {
    await close?.();
  });

  it("renames finished file-service deliveries so isFileEvent matches", async () => {
    for (const name of [
      "file-service.share.created",
      "tereo.files.share.created",
    ]) {
      await scratch.query(
        `INSERT INTO "webhooks"."event_types" ("event_type", "source", "service_id")
         VALUES ($1, 'core', $2::uuid)`,
        [name, CORE_SERVICE]
      );
    }
    // Partitions are made by a job, not a migration.
    await scratch.query(
      `CREATE TABLE "webhooks"."webhook_deliveries_default"
       PARTITION OF "webhooks"."webhook_deliveries" DEFAULT`
    );
    const endpointId = randomUUID();
    await scratch.query(
      `INSERT INTO "webhooks"."webhook_endpoints"
         ("id", "owner_service_id", "url", "signing_secret", "signing_secret_hint", "created_by", "updated_at")
       VALUES ($1::uuid, $2::uuid, 'https://example.test/hook', 'x', 'abc', $3::uuid, now())`,
      [endpointId, CORE_SERVICE, SYSTEM_USER]
    );
    const insert = (status: string, eventType: string) => {
      const id = randomUUID();
      return scratch
        .query(
          `INSERT INTO "webhooks"."webhook_deliveries"
             ("id", "webhook_endpoint_id", "event_type", "payload", "status", "updated_at")
           VALUES ($1::uuid, $2::uuid, $3, $4::jsonb, $5::"webhooks"."webhook_delivery_status", now())`,
          [id, endpointId, eventType, JSON.stringify({ eventType }), status]
        )
        .then(() => id);
    };
    const failed = await insert("failed", "file-service.share.created");
    const success = await insert("success", "file-service.share.created");
    const untouched = await insert("success", "tereo.files.share.created");

    const before = await scratch.query<{ event_type: string }>(
      `SELECT "event_type" FROM "webhooks"."webhook_deliveries" WHERE "id" = $1::uuid`,
      [failed]
    );
    expect(isFileEvent(before.rows[0].event_type)).toBe(false);

    await runScript(scratch, MIGRATION);

    const { rows } = await scratch.query<{
      id: string;
      event_type: string;
      payload: { eventType: string };
    }>(
      `SELECT "id", "event_type", "payload" FROM "webhooks"."webhook_deliveries"
       WHERE "id" = ANY($1::uuid[])`,
      [[failed, success, untouched]]
    );
    for (const row of rows) {
      expect(row.event_type).toBe("tereo.files.share.created");
      expect(row.payload.eventType).toBe("tereo.files.share.created");
      expect(isFileEvent(row.event_type)).toBe(true);
    }
  });
});
