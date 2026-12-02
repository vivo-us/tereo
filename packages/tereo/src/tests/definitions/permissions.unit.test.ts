// @module-tag unit
// @module-tag auth
import { PERMISSION_CATALOG } from "../../definitions/permissions.js";
import { CORE_SCOPES } from "../../definitions/coreScopes.js";
import { hasPermission } from "../../utils/permissions.js";
import { describe, expect, it } from "vitest";

describe("core permissions", () => {
  it.each(["read", "write", "archive", "admin"])(
    "declares tereo.groups.%s as not org-assignable",
    (action) => {
      const def = PERMISSION_CATALOG.find(
        (p) => p.name === `tereo.groups.${action}`
      );
      expect(def).toBeDefined();
      expect(def?.orgAssignable).toBe(false);
    }
  );

  it("puts the groups permissions within core:admin and core:admin.read", () => {
    const ceiling = (name: string) =>
      CORE_SCOPES.find((s) => s.name === name)?.ceiling ?? [];
    expect(ceiling("core:admin")).toContain("tereo.groups.admin");
    expect(ceiling("core:admin.read")).toContain("tereo.groups.read");
  });

  it("declares tereo.users.reports.write as not org-assignable", () => {
    const def = PERMISSION_CATALOG.find(
      (p) => p.name === "tereo.users.reports.write"
    );
    expect(def).toBeDefined();
    expect(def?.orgAssignable ?? false).toBe(false);
  });

  it("puts tereo.users.reports.write within core:admin, not core:admin.read", () => {
    const ceiling = (name: string) =>
      CORE_SCOPES.find((s) => s.name === name)?.ceiling ?? [];
    expect(
      hasPermission(ceiling("core:admin"), "tereo.users.reports.write")
    ).toBe(true);
    expect(
      hasPermission(ceiling("core:admin.read"), "tereo.users.reports.write")
    ).toBe(false);
  });
});
