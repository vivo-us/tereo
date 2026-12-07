import type { Organization } from "@/features/auth-admin/api/organizations/types";
import { hasRowActions } from "./OrganizationList";
import { describe, expect, it } from "vitest";

const org = (over: Partial<Organization>) =>
  ({ id: "o", isActive: true, archivedAt: null, ...over }) as Organization;

describe("hasRowActions", () => {
  it("is false when every organization is active: nothing to archive", () => {
    expect(hasRowActions([org({}), org({})], true)).toBe(false);
  });

  it("is true once one is inactive or archived", () => {
    expect(hasRowActions([org({}), org({ isActive: false })], true)).toBe(true);
    expect(
      hasRowActions([org({ archivedAt: "2026-12-01T00:00:00Z" })], true)
    ).toBe(true);
  });

  it("is false without the archive permission", () => {
    expect(hasRowActions([org({ isActive: false })], false)).toBe(false);
  });

  it("is false for an empty list", () => {
    expect(hasRowActions([], true)).toBe(false);
  });
});
