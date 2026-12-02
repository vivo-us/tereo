// @module-tag int
// @module-tag platform
// @module-tag slow
import { runScript, scratchDatabaseBefore } from "../../support/migrations.js";
import { CORE_SERVICE_ID } from "../../../definitions/coreService.js";
import { SYSTEM_USER_ID } from "../../../definitions/systemUser.js";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import type pg from "pg";
import {
  RENAMED_BUCKETS,
  RENAMED_EVENT_TYPES,
} from "../../../definitions/renamedEventTypes.js";

// The event type and bucket renames against a database holding core's old
// names, a subscribed endpoint, deliveries, outbox rows and an app service.

const EVENTS = "20261202140000_rename_core_event_types";
const BUCKETS = "20261202140100_rename_core_buckets";
const APP_SERVICE_ID = randomUUID();

describe(`migrations ${EVENTS} and ${BUCKETS}`, () => {
  let db: pg.Client;
  let close: () => Promise<void>;
  let endpointId: string;
  let pendingId: string;
  let sentId: string;
  let outboxId: string;
  const bucketId = new Map<string, number>();

  const insertEventType = (eventType: string, serviceId: string) =>
    db.query(
      `INSERT INTO "webhooks"."event_types" ("event_type", "description", "source", "service_id", "read_permission")
       VALUES ($1, 'd', 'tereo', $2, 'tereo.users.read')`,
      [eventType, serviceId]
    );

  const insertDelivery = async (eventType: string, status: string) => {
    const id = randomUUID();
    await db.query(
      `INSERT INTO "webhooks"."webhook_deliveries" ("id", "webhook_endpoint_id", "event_type", "payload", "status", "updated_at")
       VALUES ($1, $2, $3, $4, $5::"webhooks"."WebhookDeliveryStatus", now())`,
      [id, endpointId, eventType, { id: randomUUID(), eventType }, status]
    );
    return id;
  };

  const insertBucket = async (name: string, serviceId: string | null) => {
    const { rows } = await db.query<{ id: number }>(
      `INSERT INTO "files"."buckets" ("name", "created_by", "owner_id", "service_id", "updated_at")
       VALUES ($1, $2, $2, $3, now()) RETURNING "id"`,
      [name, SYSTEM_USER_ID, serviceId]
    );
    bucketId.set(name, rows[0].id);
    return rows[0].id;
  };

  const eventTypeRows = async () =>
    Object.fromEntries(
      (
        await db.query<{
          event_type: string;
          retired_at: Date | null;
          missing_since: Date | null;
        }>(
          `SELECT "event_type", "retired_at", "missing_since" FROM "webhooks"."event_types"`
        )
      ).rows.map((r) => [r.event_type, r])
    );

  beforeAll(async () => {
    ({ client: db, close } = await scratchDatabaseBefore(EVENTS));

    await db.query(`
      DO $$
      DECLARE
        start date := date_trunc('month', now())::date;
      BEGIN
        EXECUTE format(
          'CREATE TABLE IF NOT EXISTS "webhooks"."webhook_deliveries_rename_test" PARTITION OF "webhooks"."webhook_deliveries" FOR VALUES FROM (%L) TO (%L)',
          start, (start + interval '1 month')::date
        );
      END $$`);

    for (const old of Object.keys(RENAMED_EVENT_TYPES)) {
      await insertEventType(old, CORE_SERVICE_ID);
    }
    await db.query(
      `INSERT INTO "core"."services" ("id", "slug", "name", "namespace", "created_by", "updated_at")
       VALUES ($1, 'auth-svc', 'auth', 'auth', $2, now())`,
      [APP_SERVICE_ID, SYSTEM_USER_ID]
    );
    // An app service that took a freed prefix keeps its own names.
    await insertEventType("auth.thing.happened", APP_SERVICE_ID);

    endpointId = randomUUID();
    await db.query(
      `INSERT INTO "webhooks"."webhook_endpoints" ("id", "owner_service_id", "url", "signing_secret", "created_by", "updated_at")
       VALUES ($1, $2, 'https://hooks.test/in', 'secret', $3, now())`,
      [endpointId, APP_SERVICE_ID, SYSTEM_USER_ID]
    );
    for (const eventType of [
      "file-service.object.created",
      "auth.user.created",
      "auth.thing.happened",
    ]) {
      await db.query(
        `INSERT INTO "webhooks"."webhook_endpoint_event_types" ("webhook_endpoint_id", "event_type") VALUES ($1, $2)`,
        [endpointId, eventType]
      );
    }
    pendingId = await insertDelivery("file-service.object.created", "PENDING");
    sentId = await insertDelivery("auth.user.created", "SUCCESS");

    outboxId = randomUUID();
    await db.query(
      `INSERT INTO "core"."outbox" ("id", "destination", "payload") VALUES ($1, 'webhook', $2)`,
      [outboxId, { eventType: "auth.user.created", entityId: "u1" }]
    );

    for (const old of Object.keys(RENAMED_BUCKETS)) {
      await insertBucket(old, CORE_SERVICE_ID);
    }
  }, 60_000);

  afterAll(async () => {
    await close?.();
  });

  it("refuses to run while an app event type uses tereo", async () => {
    await insertEventType("tereo.thing.happened", APP_SERVICE_ID);
    await expect(runScript(db, EVENTS)).rejects.toThrow(
      /tereo\.thing\.happened/
    );
    expect((await eventTypeRows())["auth.user.created"].retired_at).toBeNull();
    await db.query(
      `DELETE FROM "webhooks"."event_types" WHERE "event_type" = 'tereo.thing.happened'`
    );
  });

  it("copies core's event types, moves what is waiting and retires the old names", async () => {
    await runScript(db, EVENTS);

    const rows = await eventTypeRows();
    for (const [old, now] of Object.entries(RENAMED_EVENT_TYPES)) {
      expect(rows[now]?.retired_at).toBeNull();
      expect(rows[now]?.missing_since).toBeNull();
      expect(rows[old]?.retired_at).not.toBeNull();
    }
    expect(rows["auth.thing.happened"].retired_at).toBeNull();

    const subscribed = (
      await db.query<{ event_type: string }>(
        `SELECT "event_type" FROM "webhooks"."webhook_endpoint_event_types" WHERE "webhook_endpoint_id" = $1 ORDER BY 1`,
        [endpointId]
      )
    ).rows.map((r) => r.event_type);
    expect(subscribed).toEqual([
      "auth.thing.happened",
      "tereo.auth.user.created",
      "tereo.files.object.created",
    ]);

    const delivery = async (id: string) =>
      (
        await db.query<{ event_type: string; payload: { eventType: string } }>(
          `SELECT "event_type", "payload" FROM "webhooks"."webhook_deliveries" WHERE "id" = $1`,
          [id]
        )
      ).rows[0];
    expect(await delivery(pendingId)).toMatchObject({
      event_type: "tereo.files.object.created",
      payload: { eventType: "tereo.files.object.created" },
    });
    expect(await delivery(sentId)).toMatchObject({
      event_type: "auth.user.created",
      payload: { eventType: "auth.user.created" },
    });

    const outbox = (
      await db.query<{ payload: { eventType: string; entityId: string } }>(
        `SELECT "payload" FROM "core"."outbox" WHERE "id" = $1`,
        [outboxId]
      )
    ).rows[0];
    expect(outbox.payload).toEqual({
      eventType: "tereo.auth.user.created",
      entityId: "u1",
    });
  });

  it("refuses to rename buckets onto a live bucket that has the name", async () => {
    const clash = await insertBucket("tereo-reports", null);
    await expect(runScript(db, BUCKETS)).rejects.toThrow(/tereo-reports/);
    await db.query(`DELETE FROM "files"."buckets" WHERE "id" = $1`, [clash]);
  });

  it("renames core's buckets in place and core's namespace to tereo", async () => {
    await runScript(db, BUCKETS);

    const names = Object.fromEntries(
      (
        await db.query<{ id: number; name: string }>(
          `SELECT "id", "name" FROM "files"."buckets" WHERE "service_id" = $1`,
          [CORE_SERVICE_ID]
        )
      ).rows.map((r) => [r.id, r.name])
    );
    for (const [old, now] of Object.entries(RENAMED_BUCKETS)) {
      expect(names[bucketId.get(old)!]).toBe(now);
    }
    const { rows } = await db.query<{ namespace: string }>(
      `SELECT "namespace" FROM "core"."services" WHERE "id" = $1`,
      [CORE_SERVICE_ID]
    );
    expect(rows[0].namespace).toBe("tereo");
  });

  it("changes nothing when run again", async () => {
    const before = await eventTypeRows();
    await runScript(db, EVENTS);
    await runScript(db, BUCKETS);
    const after = await eventTypeRows();
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
    expect(after["tereo.auth.user.created"].retired_at).toBeNull();
  });
});
