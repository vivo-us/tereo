// @module-tag unit
// @module-tag auth
import { RENAMED_PERMISSIONS } from "../../definitions/renamedPermissions.js";
import { CORE_RESERVED_NAMESPACES } from "../../definitions/coreService.js";
import { CORE_SCOPES } from "../../definitions/coreScopes.js";
import { EVENT_TYPES } from "../../definitions/eventTypes.js";
import { hasPermission } from "../../utils/permissions.js";
import { BUCKETS } from "../../definitions/buckets.js";
import { ROLES } from "../../definitions/roles.js";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";
import { readFileSync } from "fs";
import {
  PERMISSION_CATALOG,
  SUPERUSER_PERMISSION,
} from "../../definitions/permissions.js";

const NAME = /^tereo\.([a-z][a-z-]*\.)*(read|write|archive|delete|admin)$/;
const catalog = PERMISSION_CATALOG.map((p) => p.name);
const oldNames = Object.keys(RENAMED_PERMISSIONS);
const newNames = Object.values(RENAMED_PERMISSIONS);

describe("renamed permissions", () => {
  it("names every core permission tereo.<area>.<level>", () => {
    expect(catalog.filter((name) => !NAME.test(name))).toEqual([]);
  });

  it("maps every old name to a declared one", () => {
    expect(newNames.filter((name) => !catalog.includes(name))).toEqual([]);
    expect(new Set(newNames).size).toBe(newNames.length);
    expect(oldNames.filter((name) => catalog.includes(name))).toEqual([]);
  });

  it("covers the whole catalog", () => {
    expect(catalog.filter((name) => !newNames.includes(name))).toEqual([]);
  });

  it("makes tereo.admin the superuser over every service", () => {
    expect(SUPERUSER_PERMISSION).toBe("tereo.admin");
    expect(hasPermission(["tereo.admin"], "zz.items.delete")).toBe(true);
    expect(hasPermission(["admin"], "tereo.users.read")).toBe(false);
    expect(hasPermission(["tereo.files.admin"], "zz.items.read")).toBe(false);
  });

  it("changes no access", () => {
    const changed: string[] = [];
    for (const a of oldNames) {
      for (const b of oldNames) {
        const before = hasPermission([a], b);
        const after = hasPermission(
          [RENAMED_PERMISSIONS[a]],
          RENAMED_PERMISSIONS[b]
        );
        // `admin` was the superuser by name; `hasPermission` now knows only
        // `tereo.admin`, so evaluate the old side as it was.
        const was = a === "admin" ? true : before;
        if (was !== after) changed.push(`${a} → ${b}: ${was} → ${after}`);
      }
    }
    expect(changed).toEqual([]);
  });

  it("names only declared permissions in system roles", () => {
    const named = ROLES.flatMap((role) => role.permissions);
    expect(named.filter((name) => !catalog.includes(name))).toEqual([]);
  });

  // A ceiling is an upper bound, so `<area>.admin` may stand for an area's
  // permissions without being declared itself.
  it("bounds scope ceilings by declared permissions", () => {
    const ceilings = CORE_SCOPES.flatMap((scope) => scope.ceiling);
    const undeclared = ceilings.filter(
      (name) =>
        !catalog.includes(name) &&
        !catalog.some((declared) => hasPermission([name], declared))
    );
    expect(undeclared).toEqual([]);
  });

  it("reserves tereo and admin, and releases permissions and audit-logs", () => {
    const reserved: readonly string[] = CORE_RESERVED_NAMESPACES;
    expect(reserved).toContain("tereo");
    expect(reserved).toContain("admin");
    expect(reserved).not.toContain("permissions");
    expect(reserved).not.toContain("audit-logs");
  });

  it("keeps every core event type and bucket inside a reserved prefix", () => {
    const reserved: readonly string[] = CORE_RESERVED_NAMESPACES;
    const outside = [
      ...EVENT_TYPES.map((e) => e.eventType).filter(
        (name) =>
          !reserved.some((ns) => name === ns || name.startsWith(`${ns}.`))
      ),
      ...BUCKETS.map((b) => b.bucketName).filter(
        (name) => !reserved.some((ns) => name.startsWith(`${ns}-`))
      ),
    ];
    expect(outside).toEqual([]);
  });
  it("has the migration rename exactly the table, for core's rows only", () => {
    const sql = readFileSync(
      fileURLToPath(
        new URL(
          "../../../prisma/migrations/20261202120001_rename_core_permissions/migration.sql",
          import.meta.url
        )
      ),
      "utf8"
    );
    const pairs = Object.fromEntries(
      [...sql.matchAll(/\('([^']+)', '(tereo\.[^']+)'\)/g)].map((m) => [
        m[1],
        m[2],
      ])
    );
    const renamed = Object.fromEntries(
      Object.entries(pairs).filter(([old]) =>
        Object.hasOwn(RENAMED_PERMISSIONS, old)
      )
    );
    expect(renamed).toEqual(RENAMED_PERMISSIONS);
    // The rest rename stored ceilings' `<area>.admin` bounds, which are not
    // permissions of their own.
    const bounds = Object.entries(pairs).filter(
      ([old]) => !Object.hasOwn(RENAMED_PERMISSIONS, old)
    );
    expect(
      bounds.filter(
        ([old, name]) => !old.endsWith(".admin") || name !== `tereo.${old}`
      )
    ).toEqual([]);
    expect(sql).toContain(
      `p."service_id" = '00000000-0000-7000-8000-000000000002'`
    );
  });
});
