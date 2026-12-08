// @module-tag unit
// @module-tag auth
import { PERMISSION_CATALOG } from "../../definitions/permissions.js";
import { CORE_SCOPES } from "../../definitions/coreScopes.js";
import { describe, expect, it } from "vitest";

describe("permission names", () => {
  it("names every core permission under `tereo.`", () => {
    expect(
      PERMISSION_CATALOG.filter((p) => !p.name.startsWith("tereo.")).map(
        (p) => p.name
      )
    ).toEqual([]);
  });

  // Scope names are stored by clients, consents, refresh tokens and
  // trustedCoreScopes, so they do not follow permission names.
  it("leaves core's scope names unchanged", () => {
    expect(CORE_SCOPES.map((scope) => scope.name)).toEqual([
      "core:account",
      "core:events",
      "core:organizations",
      "core:admin",
      "core:admin.read",
      "core:files",
      "core:files.read",
      "core:audit",
      "core:audit.read",
      "core:webhooks",
      "core:webhooks.read",
    ]);
  });
});
