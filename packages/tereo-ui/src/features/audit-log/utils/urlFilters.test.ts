import { menuFromSearchParams } from "./urlFilters";
import { describe, expect, it } from "vitest";

const matchFilter = (params: string) => {
  const filter = menuFromSearchParams(
    new URLSearchParams(params)
  ).filters?.find((f) => f.title === "Metadata Match");
  if (filter?.type !== "SELECT") throw new Error("no Metadata Match filter");
  return filter.options;
};

describe("the metadata match filter", () => {
  it("starts with nothing selected, so no chip reads as an active filter", () => {
    expect(matchFilter("").filter((o) => o.selected)).toEqual([]);
  });

  it("selects Contains when the URL names it", () => {
    const selected = matchFilter("metaOp=contains").filter((o) => o.selected);
    expect(selected.map((o) => o.id)).toEqual(["contains"]);
  });
});
