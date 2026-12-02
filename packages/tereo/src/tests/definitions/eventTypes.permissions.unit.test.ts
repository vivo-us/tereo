// @module-tag unit
// @module-tag auth
import { EVENT_TYPES } from "../../definitions/eventTypes.js";
import { describe, expect, it } from "vitest";

describe("branding event read permissions", () => {
  it("gates grant events on tereo.branding.admin and the rest on tereo.branding.read", () => {
    const expected: Record<string, string> = {
      "tereo.auth.branding.grant-added": "tereo.branding.admin",
      "tereo.auth.branding.grant-revoked": "tereo.branding.admin",
      "tereo.auth.branding.updated": "tereo.branding.read",
      "tereo.auth.branding.deleted": "tereo.branding.read",
    };
    for (const [eventType, readPermission] of Object.entries(expected)) {
      const def = EVENT_TYPES.find((e) => e.eventType === eventType);
      expect(def, eventType).toBeDefined();
      expect(def?.readPermission).toBe(readPermission);
    }
  });
});
