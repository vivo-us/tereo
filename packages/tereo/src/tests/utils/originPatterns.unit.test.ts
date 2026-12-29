// @module-tag unit
// @module-tag auth
// @module-tag security
import { describe, expect, it } from "vitest";
import {
  exactOriginProblem,
  matchesEntry,
  matchesWildcard,
  wildcardOriginOf,
  wildcardProblem,
} from "../../utils/originPatterns.js";

describe("wildcardProblem", () => {
  it.each([
    ["https://*.preview.example.com", "origin"],
    ["https://*.preview.example.com:8443", "origin"],
    ["http://*.localhost", "origin"],
    ["http://*.localhost:5173", "origin"],
    ["http://*.preview.localhost", "origin"],
    ["https://*.preview.example.com/callback", "uri"],
    ["https://*.example.com/auth/callback?x=1", "uri"],
  ] as const)("accepts %s as a %s pattern", (pattern, kind) => {
    expect(wildcardProblem(pattern, kind)).toBeUndefined();
  });

  it.each([
    ["https://a.*.example.com", "first label"],
    ["https://*example.com", "first label"],
    ["https://*", "first label"],
    ["*.example.com", "first label"],
    ["https://*.*.example.com", "only one"],
    ["https://*.example.com/*", "only one"],
    ["http://*.example.com", "https"],
    ["https://*.com", "two labels"],
    ["https://*.co.uk", "public suffix"],
    ["https://*.github.io", "public suffix"],
    ["https://*.Example.com", "lowercase"],
    ["https://*.example.com:443", "default port"],
    ["https://*.1.2.3", "not a valid URL"],
    ["https://*.com.", "end in a dot"],
    ["https://*.co.uk.", "end in a dot"],
    ["https://*.github.io.", "end in a dot"],
    ["https://*.example.com./callback", "end in a dot"],
    ["http://*.localhost.", "end in a dot"],
  ])("refuses %s (%s)", (pattern, reason) => {
    expect(wildcardProblem(pattern, "uri")).toContain(reason);
  });

  it("refuses an empty label", () => {
    expect(wildcardProblem("https://*.preview..example.com", "origin")).toMatch(
      /empty label|not a valid URL/
    );
  });

  it("refuses a path in an origin pattern", () => {
    expect(wildcardProblem("https://*.example.com/", "origin")).toContain(
      "no path"
    );
    expect(
      wildcardProblem("https://*.example.com/callback", "origin")
    ).toContain("no path");
  });
});

describe("matchesWildcard", () => {
  const PATTERN = "https://*.preview.example.com/callback";

  it("matches exactly one label in place of the *", () => {
    expect(
      matchesWildcard(PATTERN, "https://abc.preview.example.com/callback")
    ).toBe(true);
    expect(
      matchesWildcard(PATTERN, "https://k3f9-x.preview.example.com/callback")
    ).toBe(true);
  });

  it.each([
    ["two labels", "https://a.b.preview.example.com/callback"],
    ["no label", "https://preview.example.com/callback"],
    ["an empty label", "https://.preview.example.com/callback"],
    ["another scheme", "http://abc.preview.example.com/callback"],
    ["another path", "https://abc.preview.example.com/callback/x"],
    ["a query", "https://abc.preview.example.com/callback?x=1"],
    ["a port", "https://abc.preview.example.com:8443/callback"],
    ["another domain", "https://abc.preview.example.com.evil.com/callback"],
    ["user info", "https://evil.com@abc.preview.example.com/callback"],
    ["uppercase", "https://ABC.preview.example.com/callback"],
    ["an uppercase domain label", "https://abc.Preview.example.com/callback"],
    ["an empty inner label", "https://abc..preview.example.com/callback"],
    ["a trailing dot", "https://abc.preview.example.com./callback"],
    ["a leading hyphen", "https://-abc.preview.example.com/callback"],
    [
      "a 64-character label",
      `https://${"a".repeat(64)}.preview.example.com/callback`,
    ],
    ["the pattern itself", PATTERN],
  ])("refuses %s", (_, value) => {
    expect(matchesWildcard(PATTERN, value)).toBe(false);
  });

  it("matches an origin pattern only against origins", () => {
    expect(
      matchesWildcard("http://*.localhost:5173", "http://app.localhost:5173")
    ).toBe(true);
    expect(
      matchesWildcard("http://*.localhost:5173", "http://app.localhost:5174")
    ).toBe(false);
    expect(
      matchesWildcard("https://*.example.com", "https://a.example.com/")
    ).toBe(false);
  });
});

describe("matchesEntry", () => {
  it("compares an exact entry exactly and a pattern by label", () => {
    expect(matchesEntry("https://a.example.com", "https://a.example.com")).toBe(
      true
    );
    expect(matchesEntry("https://a.example.com", "https://b.example.com")).toBe(
      false
    );
    expect(matchesEntry("https://*.example.com", "https://b.example.com")).toBe(
      true
    );
  });
});

describe("wildcardOriginOf", () => {
  it("cuts a wildcard redirect URI down to its origin pattern", () => {
    expect(wildcardOriginOf("https://*.example.com:8443/cb?x=1")).toBe(
      "https://*.example.com:8443"
    );
    expect(wildcardOriginOf("https://app.example.com/cb")).toBeNull();
  });
});

describe("exactOriginProblem", () => {
  it("accepts an origin and refuses a path, a trailing slash or junk", () => {
    expect(exactOriginProblem("https://core.example.com")).toBeUndefined();
    expect(exactOriginProblem("http://localhost:4012")).toBeUndefined();
    expect(exactOriginProblem("https://core.example.com/")).toBeDefined();
    expect(exactOriginProblem("https://core.example.com/x")).toBeDefined();
    expect(exactOriginProblem("core.example.com")).toBeDefined();
  });
});
