// @module-tag unit
// @module-tag platform
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const row = { id: "org-1", name: "Acme", slug: "acme", code: "ACME" };
const findRow = vi.fn();

vi.mock("../../utils/db/index.js", () => ({
  default: { organizations: { findRow } },
}));
vi.mock("../../definitions/index.js", () => ({
  DEFAULT_ORGANIZATION: { ...row, id: "org-1" },
}));

describe("getDefaultOrganizationId", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    findRow.mockReset().mockResolvedValue(row);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the cached id without reloading while the entry is fresh", async () => {
    const { ensureDefaultOrganization, getDefaultOrganizationId } =
      await import("../../utils/defaultOrganization.js");
    await ensureDefaultOrganization();
    findRow.mockClear();

    expect(getDefaultOrganizationId()).toBe("org-1");
    expect(findRow).not.toHaveBeenCalled();
  });

  it("reloads in the background once the entry is old, still returning the id", async () => {
    const { ensureDefaultOrganization, getDefaultOrganizationId } =
      await import("../../utils/defaultOrganization.js");
    await ensureDefaultOrganization();
    findRow.mockClear();

    vi.advanceTimersByTime(11 * 60_000);
    expect(getDefaultOrganizationId()).toBe("org-1");
    expect(findRow).toHaveBeenCalledTimes(1);
  });
});
