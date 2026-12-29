// @module-tag unit
// @module-tag auth
// @module-tag security
import { describe, expect, it } from "vitest";
import {
  isRedirectOrigin,
  matchesRegisteredUri,
  wildcardUriProblems,
} from "../../utils/redirectUris.js";

const WILDCARD = "https://*.preview.example.com/callback";
const EXACT = "https://app.example.com/callback";

describe("matchesRegisteredUri", () => {
  it("matches a wildcard only for a client that allows them", () => {
    const uri = "https://abc.preview.example.com/callback";
    expect(matchesRegisteredUri([EXACT, WILDCARD], true, uri)).toBe(true);
    expect(matchesRegisteredUri([EXACT, WILDCARD], false, uri)).toBe(false);
  });

  it("still matches exact URIs, and never the pattern itself", () => {
    expect(matchesRegisteredUri([EXACT, WILDCARD], false, EXACT)).toBe(true);
    expect(matchesRegisteredUri([WILDCARD], true, WILDCARD)).toBe(false);
    const starInQuery = "https://app.example.com/cb?scope=*";
    expect(matchesRegisteredUri([starInQuery], false, starInQuery)).toBe(true);
    expect(matchesRegisteredUri([EXACT], true, `${EXACT}/x`)).toBe(false);
    expect(
      matchesRegisteredUri(
        [WILDCARD],
        true,
        "https://a.b.preview.example.com/callback"
      )
    ).toBe(false);
  });

  it("keeps a * URI on a client without wildcards a literal, matching only itself", () => {
    expect(matchesRegisteredUri([WILDCARD], false, WILDCARD)).toBe(true);
    expect(
      matchesRegisteredUri(
        [WILDCARD],
        false,
        "https://abc.preview.example.com/callback"
      )
    ).toBe(false);
  });
});

describe("isRedirectOrigin", () => {
  const client = (wildcardRedirectUris: boolean) => ({
    redirectUris: [EXACT, WILDCARD, "com.example.app:/callback"],
    wildcardRedirectUris,
  });

  it("takes the origins of exact URIs and, when allowed, wildcard matches", () => {
    expect(isRedirectOrigin(client(false), "https://app.example.com")).toBe(
      true
    );
    expect(
      isRedirectOrigin(client(true), "https://abc.preview.example.com")
    ).toBe(true);
  });

  it("refuses wildcard matches for a client without them, and the pattern itself", () => {
    expect(
      isRedirectOrigin(client(false), "https://abc.preview.example.com")
    ).toBe(false);
    expect(
      isRedirectOrigin(client(false), "https://*.preview.example.com")
    ).toBe(false);
    expect(
      isRedirectOrigin(client(true), "https://a.b.preview.example.com")
    ).toBe(false);
  });
});

describe("wildcardUriProblems", () => {
  it("refuses any wildcard on a client without wildcardRedirectUris", () => {
    expect(wildcardUriProblems([EXACT, WILDCARD], false)).toEqual([
      `${WILDCARD}: a wildcard URI needs wildcardRedirectUris on the client`,
    ]);
  });

  it("leaves a * outside the host alone", () => {
    expect(
      wildcardUriProblems(["https://app.example.com/cb?scope=*"], false)
    ).toEqual([]);
  });

  it("checks each wildcard's pattern on a client with them", () => {
    expect(wildcardUriProblems([EXACT, WILDCARD], true)).toEqual([]);
    expect(
      wildcardUriProblems(["https://*.com/cb", "http://*.example.com/cb"], true)
    ).toHaveLength(2);
  });
});
