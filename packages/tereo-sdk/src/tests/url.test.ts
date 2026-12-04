import { trimTrailingSlashes } from "../utils/url.js";
import { describe, expect, it } from "vitest";

describe("trimTrailingSlashes", () => {
  it.each([
    ["https://core.test", "https://core.test"],
    ["https://core.test/", "https://core.test"],
    ["https://core.test///", "https://core.test"],
    ["https://core.test/a/", "https://core.test/a"],
    ["///", ""],
    ["", ""],
  ])("trims %j to %j", (input, expected) => {
    expect(trimTrailingSlashes(input)).toBe(expected);
  });

  it("stays linear on a long run of slashes before another character", () => {
    const input = `${"/".repeat(200_000)}x`;
    const started = performance.now();
    expect(trimTrailingSlashes(input)).toBe(input);
    expect(performance.now() - started).toBeLessThan(100);
  });
});
