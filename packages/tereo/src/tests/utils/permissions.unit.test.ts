// @module-tag unit
// @module-tag auth
import { hasPermission } from "../../utils/permissions.js";
import { describe, it, expect } from "vitest";

describe("hasPermission", () => {
  it("grants an action outside the ladder only by itself or an admin", () => {
    expect(hasPermission(["zz.items.read"], "zz.items.approve")).toBe(false);
    expect(hasPermission(["zz.items.approve"], "zz.items.approve")).toBe(true);
    expect(hasPermission(["zz.items.admin"], "zz.items.approve")).toBe(true);
  });

  it("grants core's former non-ladder actions, now sub-areas, only by themselves or an admin above", () => {
    expect(
      hasPermission(["tereo.webhooks.read"], "tereo.webhooks.events.write")
    ).toBe(false);
    expect(
      hasPermission(["tereo.webhooks.delete"], "tereo.webhooks.events.write")
    ).toBe(false);
    expect(
      hasPermission(
        ["tereo.webhooks.events.write"],
        "tereo.webhooks.events.write"
      )
    ).toBe(true);
    expect(
      hasPermission(["tereo.webhooks.admin"], "tereo.webhooks.events.write")
    ).toBe(true);
    expect(
      hasPermission(["tereo.services.read"], "tereo.services.access.write")
    ).toBe(false);
    expect(
      hasPermission(["tereo.webhooks.events.write"], "tereo.webhooks.read")
    ).toBe(false);
  });

  it("grants tereo.users.reports.write by tereo.users.admin, not by tereo.users.write", () => {
    expect(
      hasPermission(["tereo.users.write"], "tereo.users.reports.write")
    ).toBe(false);
    expect(
      hasPermission(["tereo.users.admin"], "tereo.users.reports.write")
    ).toBe(true);
  });
});
