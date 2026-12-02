// @module-tag int
// @module-tag platform
// @module-tag slow
import { RENAMED_PERMISSIONS } from "../../../definitions/renamedPermissions.js";
import { runScript, scratchDatabaseBefore } from "../../support/migrations.js";
import { CORE_SERVICE_ID } from "../../../definitions/coreService.js";
import { SYSTEM_USER_ID } from "../../../definitions/systemUser.js";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import type pg from "pg";

// The permission rename against a database holding core's old names, a
// custom role and an app service from before it.

const MIGRATION = "20261202120000_rename_core_permissions";
const APP_SERVICE_ID = randomUUID();

// Notifications as accepted before the rename: a delegated sender's ceiling
// (an `<area>.admin` bound and an app's name among it), a full-access
// sender's, and none.
const DELEGATED = randomUUID();
const FULL = randomUUID();
const NONE = randomUUID();
const notificationAccess: Record<string, unknown> = {
  [DELEGATED]: {
    organizationId: null,
    ceiling: ["file-service.objects.read", "users.admin", "zz.items.read"],
  },
  [FULL]: { organizationId: null },
  [NONE]: null,
};

describe(`migration ${MIGRATION}`, () => {
  let db: pg.Client;
  let close: () => Promise<void>;
  const permissionId = new Map<string, string>();
  let customRoleId: string;
  let adminRoleId: string;
  let userId: string;

  const insertPermission = async (name: string, serviceId: string) => {
    const id = randomUUID();
    await db.query(
      `INSERT INTO "auth"."permissions" ("id", "name", "display_name", "service_id", "updated_at")
       VALUES ($1, $2, $2, $3, now())`,
      [id, name, serviceId]
    );
    permissionId.set(name, id);
    return id;
  };

  const insertRole = async (
    name: string,
    serviceId: string | null,
    permissions: string[]
  ) => {
    const id = randomUUID();
    await db.query(
      `INSERT INTO "auth"."roles" ("id", "name", "display_name", "service_id", "updated_at")
       VALUES ($1, $2, $2, $3, now())`,
      [id, name, serviceId]
    );
    for (const permission of permissions) {
      await db.query(
        `INSERT INTO "auth"."role_permissions" ("id", "role_id", "permission_id") VALUES ($1, $2, $3)`,
        [randomUUID(), id, permissionId.get(permission)]
      );
    }
    return id;
  };

  const insertEventType = (
    eventType: string,
    serviceId: string,
    readPermission: string
  ) =>
    db.query(
      `INSERT INTO "webhooks"."event_types" ("event_type", "source", "service_id", "read_permission")
       VALUES ($1, 'test', $2, $3)`,
      [eventType, serviceId, readPermission]
    );

  const namesOf = async (ids: string[]) =>
    (
      await db.query<{ id: string; name: string }>(
        `SELECT "id", "name" FROM "auth"."permissions" WHERE "id" = ANY($1::uuid[])`,
        [ids]
      )
    ).rows;

  beforeAll(async () => {
    ({ client: db, close } = await scratchDatabaseBefore(MIGRATION));

    for (const old of Object.keys(RENAMED_PERMISSIONS)) {
      await insertPermission(old, CORE_SERVICE_ID);
    }
    await db.query(
      `INSERT INTO "core"."services" ("id", "slug", "name", "namespace", "created_by", "updated_at")
       VALUES ($1, 'zz-svc', 'zz', 'zz', $2, now())`,
      [APP_SERVICE_ID, SYSTEM_USER_ID]
    );
    await insertPermission("zz.items.read", APP_SERVICE_ID);

    adminRoleId = await insertRole("admin", CORE_SERVICE_ID, ["admin"]);
    customRoleId = await insertRole("custom_ops", null, [
      "file-service.objects.read",
      "webhooks.emit",
      "zz.items.read",
    ]);

    userId = randomUUID();
    await db.query(
      `INSERT INTO "auth"."users" ("id", "email", "user_type", "updated_at")
       VALUES ($1, $2, 'human', now())`,
      [userId, `ops-${userId}@test.local`]
    );
    for (const roleId of [adminRoleId, customRoleId]) {
      await db.query(
        `INSERT INTO "auth"."user_roles" ("id", "user_id", "role_id") VALUES ($1, $2, $3)`,
        [randomUUID(), userId, roleId]
      );
    }

    await insertEventType(
      "tereo.auth.user.created",
      CORE_SERVICE_ID,
      "users.read"
    );
    await insertEventType("zz.item.created", APP_SERVICE_ID, "zz.items.read");
    await insertEventType("zz.audit.copied", APP_SERVICE_ID, "audit-logs.read");

    // Partitions are made at run time, not by migrations.
    await db.query(
      `CREATE TABLE "notifications"."notifications_rename_test" PARTITION OF "notifications"."notifications"
       FOR VALUES FROM ('2000-01-01') TO ('2100-01-01')`
    );
    for (const [id, senderAccess] of Object.entries(notificationAccess)) {
      await db.query(
        `INSERT INTO "notifications"."notifications" ("id", "channel", "sender_user_id", "recipients", "attachments", "sender_access", "updated_at")
         VALUES ($1, 'email', $2, '[]', '[]', $3, now())`,
        [
          id,
          SYSTEM_USER_ID,
          senderAccess === null ? null : JSON.stringify(senderAccess),
        ]
      );
    }
  }, 60_000);

  afterAll(async () => {
    await close?.();
  });

  it("refuses to run while a service's namespace overlaps tereo", async () => {
    const clashId = randomUUID();
    await db.query(
      `INSERT INTO "core"."services" ("id", "slug", "name", "namespace", "created_by", "updated_at")
       VALUES ($1, 'tereo-x-svc', 'x', 'tereo-x', $2, now())`,
      [clashId, SYSTEM_USER_ID]
    );
    await expect(runScript(db, MIGRATION)).rejects.toThrow(/tereo-x/);
    expect((await namesOf([permissionId.get("admin")!]))[0].name).toBe("admin");
    await db.query(`DELETE FROM "core"."services" WHERE "id" = $1`, [clashId]);
  });

  it("refuses to run while a service's permission uses tereo", async () => {
    const id = await insertPermission("tereo.items.read", APP_SERVICE_ID);
    await expect(runScript(db, MIGRATION)).rejects.toThrow(
      /tereo\.items\.read/
    );
    await db.query(`DELETE FROM "auth"."permissions" WHERE "id" = $1`, [id]);
  });

  it("renames core's permissions in place and keeps every grant", async () => {
    await runScript(db, MIGRATION);

    const renamed = await namesOf(
      Object.keys(RENAMED_PERMISSIONS).map((old) => permissionId.get(old)!)
    );
    expect(
      Object.fromEntries(
        Object.keys(RENAMED_PERMISSIONS).map((old) => [
          old,
          renamed.find((r) => r.id === permissionId.get(old))?.name,
        ])
      )
    ).toEqual(RENAMED_PERMISSIONS);

    expect((await namesOf([permissionId.get("zz.items.read")!]))[0].name).toBe(
      "zz.items.read"
    );

    const held = await db.query<{ role_id: string; name: string }>(
      `SELECT ur."role_id", p."name"
       FROM "auth"."user_roles" ur
       JOIN "auth"."role_permissions" rp ON rp."role_id" = ur."role_id"
       JOIN "auth"."permissions" p ON p."id" = rp."permission_id"
       WHERE ur."user_id" = $1`,
      [userId]
    );
    const byRole = (roleId: string) =>
      held.rows
        .filter((r) => r.role_id === roleId)
        .map((r) => r.name)
        .sort();
    expect(byRole(adminRoleId)).toEqual(["tereo.admin"]);
    expect(byRole(customRoleId)).toEqual([
      "tereo.files.objects.read",
      "tereo.webhooks.events.write",
      "zz.items.read",
    ]);

    const readPermission = Object.fromEntries(
      (
        await db.query<{ event_type: string; read_permission: string }>(
          `SELECT "event_type", "read_permission" FROM "webhooks"."event_types"`
        )
      ).rows.map((r) => [r.event_type, r.read_permission])
    );
    expect(readPermission).toMatchObject({
      "tereo.auth.user.created": "tereo.users.read",
      "zz.item.created": "zz.items.read",
      "zz.audit.copied": "tereo.audit.read",
    });
  });

  it("renames the ceiling a pending notification's sender had", async () => {
    const { rows } = await db.query<{ id: string; sender_access: unknown }>(
      `SELECT "id", "sender_access" FROM "notifications"."notifications" WHERE "id" = ANY($1::uuid[])`,
      [[DELEGATED, FULL, NONE]]
    );
    const accessOf = Object.fromEntries(
      rows.map((r) => [r.id, r.sender_access])
    );
    expect(accessOf[DELEGATED]).toEqual({
      organizationId: null,
      ceiling: [
        "tereo.files.objects.read",
        "tereo.users.admin",
        "zz.items.read",
      ],
    });
    expect(accessOf[FULL]).toEqual({ organizationId: null });
    expect(accessOf[NONE]).toBeNull();
  });

  it("changes nothing when run again", async () => {
    await runScript(db, MIGRATION);
    expect((await namesOf([permissionId.get("admin")!]))[0].name).toBe(
      "tereo.admin"
    );
  });
});
