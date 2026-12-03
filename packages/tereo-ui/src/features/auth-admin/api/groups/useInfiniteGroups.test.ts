import { describe, expect, it } from "vitest";
import { rewrite } from "./useInfiniteGroups";

describe("useInfiniteGroups rewrite", () => {
  it("lifts the archived flag, keeps the filters and drops sorting and operators", () => {
    expect(
      rewrite(
        "/v1/admin/groups?limit=25&sort=name&sortDir=asc&filter[includeArchived]=true&filter[q]=sup&filter[q_op]=contains",
        undefined
      )
    ).toBe("/v1/admin/groups?limit=25&includeArchived=true&filter%5Bq%5D=sup");
  });

  it("pins the organization", () => {
    expect(rewrite("/v1/admin/groups?filter[definitionSource]=", "o1")).toBe(
      "/v1/admin/groups?filter%5BorganizationId%5D=o1"
    );
  });
});
