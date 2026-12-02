// @module-tag unit
// @module-tag auth
import { ROLES, isRequestableCoreRole } from "../../definitions/roles.js";
import { PERMISSION_CATALOG } from "../../definitions/permissions.js";
import { EVENT_TYPES } from "../../definitions/eventTypes.js";
import { describe, expect, it } from "vitest";
import {
  GUEST_CORE_PERMISSIONS,
  isGuestAllowedCorePermission,
} from "../../definitions/guests.js";

describe("guest definitions", () => {
  it("allows exactly the two object permissions, both org-assignable", () => {
    expect([...GUEST_CORE_PERMISSIONS]).toEqual([
      "tereo.files.objects.read",
      "tereo.files.objects.write",
    ]);
    for (const name of GUEST_CORE_PERMISSIONS) {
      const def = PERMISSION_CATALOG.find((p) => p.name === name);
      expect(def?.orgAssignable).toBe(true);
    }
    expect(isGuestAllowedCorePermission("tereo.files.objects.read")).toBe(true);
    expect(isGuestAllowedCorePermission("tereo.files.objects.delete")).toBe(
      false
    );
  });

  it("declares global-only guest permissions", () => {
    for (const name of [
      "tereo.users.guests.read",
      "tereo.users.guests.write",
    ]) {
      const def = PERMISSION_CATALOG.find((p) => p.name === name);
      expect(def).toBeDefined();
      expect(def?.orgAssignable).toBeFalsy();
    }
  });

  it("declares guest_inviter as a requestable role", () => {
    expect(isRequestableCoreRole("guest_inviter")).toBe(true);
    expect(ROLES.find((r) => r.name === "guest_inviter")?.permissions).toEqual([
      "tereo.users.guests.read",
      "tereo.users.guests.write",
    ]);
  });

  it("declares the guest event types with read permissions", () => {
    const expected: Record<string, string> = {
      "tereo.auth.guest.invited": "tereo.users.guests.read",
      "tereo.auth.guest.extended": "tereo.users.guests.read",
      "tereo.auth.guest.promoted": "tereo.users.guests.read",
      "tereo.auth.user.password-setup-link-issued": "tereo.users.read",
      "tereo.auth.user.password-set": "tereo.users.read",
      "tereo.auth.role.guest-assignable-changed": "tereo.roles.read",
    };
    for (const [eventType, readPermission] of Object.entries(expected)) {
      const def = EVENT_TYPES.find((e) => e.eventType === eventType);
      expect(def, eventType).toBeDefined();
      expect(def?.readPermission).toBe(readPermission);
    }
  });
});
