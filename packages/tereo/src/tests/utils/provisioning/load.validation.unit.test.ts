// @module-tag unit
// @module-tag provisioning
import { describe, expect, it } from "vitest";
import {
  ProvisioningError,
  parseDocuments,
} from "../../../utils/provisioning/load.js";

const client = (extra: Record<string, unknown> = {}) => ({
  clientId: "c1",
  name: "C1",
  redirectUris: ["https://app.example.com/callback"],
  ...extra,
});

const parseClient = (extra: Record<string, unknown> = {}) =>
  parseDocuments(
    [
      {
        file: "a.json",
        text: JSON.stringify({ version: "1.0.0", clients: [client(extra)] }),
      },
    ],
    {}
  ).documents[0].clients[0];

describe("parseDocuments: a client's liveEvents", () => {
  it("defaults to false", () => {
    expect(parseClient().liveEvents).toBe(false);
  });

  it("reads true", () => {
    expect(parseClient({ liveEvents: true }).liveEvents).toBe(true);
  });

  it("refuses a non-boolean", () => {
    let problems: string[] = [];
    try {
      parseClient({ liveEvents: "yes" });
    } catch (err) {
      if (!(err instanceof ProvisioningError)) throw err;
      problems = err.problems;
    }
    expect(problems.join("\n")).toContain("liveEvents");
  });
});

const problemsOf = (extra: Record<string, unknown>): string[] => {
  try {
    parseClient(extra);
  } catch (err) {
    if (!(err instanceof ProvisioningError)) throw err;
    return err.problems;
  }
  return [];
};

describe("parseDocuments: a client's wildcard redirect URIs", () => {
  const WILDCARD = "https://*.preview.example.com/callback";

  it("defaults wildcardRedirectUris to false", () => {
    expect(parseClient().wildcardRedirectUris).toBe(false);
  });

  it("accepts wildcard URIs on a client with wildcardRedirectUris", () => {
    const parsed = parseClient({
      wildcardRedirectUris: true,
      redirectUris: [WILDCARD],
      postLogoutRedirectUris: ["https://*.preview.example.com"],
    });
    expect(parsed.wildcardRedirectUris).toBe(true);
    expect(parsed.redirectUris).toEqual([WILDCARD]);
  });

  it("refuses a wildcard URI on a client without it", () => {
    expect(problemsOf({ redirectUris: [WILDCARD] }).join("\n")).toContain(
      "needs wildcardRedirectUris"
    );
    expect(
      problemsOf({
        postLogoutRedirectUris: ["https://*.preview.example.com"],
      }).join("\n")
    ).toContain("needs wildcardRedirectUris");
  });

  it.each([
    ["https://*.com/callback", "two labels"],
    ["https://*.co.uk/callback", "public suffix"],
    ["http://*.preview.example.com/callback", "https"],
    ["https://a.*.example.com/callback", "first label"],
  ])("refuses the pattern %s", (pattern, reason) => {
    expect(
      problemsOf({ wildcardRedirectUris: true, redirectUris: [pattern] }).join(
        "\n"
      )
    ).toContain(reason);
  });
});
