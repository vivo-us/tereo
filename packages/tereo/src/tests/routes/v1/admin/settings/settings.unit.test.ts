// @module-tag unit
// @module-tag auth
import { settingsVersion } from "../../../../../routes/v1/admin/settings/controllers.js";
import { describe, expect, it } from "vitest";

describe("The settings' ETag", () => {
  it("is the same on replicas with different rate limits", () => {
    const settings = { totpPolicy: "optional", totpRecoveryCodeCount: 10 };
    const on = (perSecond: number) =>
      settingsVersion({
        ...settings,
        rateLimits: {
          perSecond,
          internalPerSecond: 100,
          preAuthPerSecond: 5,
          preAuthInternalPerSecond: 50,
        },
      });
    expect(on(10)).toEqual(on(20));
  });
});
