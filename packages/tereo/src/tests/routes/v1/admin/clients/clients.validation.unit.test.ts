// @module-tag unit
// @module-tag auth
import { CreateClientSchema } from "../../../../../routes/v1/admin/clients/schemas.js";
import { describe, expect, it } from "vitest";

describe("POST /v1/admin/clients", () => {
  describe("CreateClientSchema", () => {
    it.each([
      [
        "a public client without redirectUris",
        {
          name: "Test Client",
          clientType: "public",
          grantTypes: ["authorization_code"],
        },
        ["redirectUris"],
      ],
      [
        "an empty grantTypes",
        { name: "No Grants", clientType: "confidential", grantTypes: [] },
        ["grantTypes"],
      ],
      [
        "a non-boolean liveEvents",
        {
          name: "Live",
          clientType: "confidential",
          grantTypes: ["authorization_code"],
          liveEvents: "yes",
        },
        ["liveEvents"],
      ],
      [
        "a wildcard redirect URI without wildcardRedirectUris",
        {
          name: "Preview",
          clientType: "public",
          redirectUris: ["https://*.preview.example.com/callback"],
          grantTypes: ["authorization_code"],
        },
        ["redirectUris"],
      ],
      [
        "a wildcard post-logout URI without wildcardRedirectUris",
        {
          name: "Preview",
          clientType: "public",
          redirectUris: ["https://app.example.com/callback"],
          postLogoutRedirectUris: ["https://*.preview.example.com"],
          grantTypes: ["authorization_code"],
        },
        ["postLogoutRedirectUris"],
      ],
      [
        "a wildcard under a public suffix",
        {
          name: "Preview",
          clientType: "public",
          redirectUris: ["https://*.github.io/callback"],
          grantTypes: ["authorization_code"],
          wildcardRedirectUris: true,
        },
        ["redirectUris"],
      ],
      [
        "a wildcard that is not the first label",
        {
          name: "Preview",
          clientType: "public",
          redirectUris: ["https://app.*.example.com/callback"],
          grantTypes: ["authorization_code"],
          wildcardRedirectUris: true,
        },
        ["redirectUris"],
      ],
      [
        "the client_credentials grant: a machine identity is added as a service",
        {
          name: "Machine",
          clientType: "confidential",
          redirectUris: [],
          scopes: ["openid"],
          grantTypes: ["client_credentials"],
        },
        ["grantTypes", 0],
      ],
    ])("rejects %s", (_label, body, path) => {
      const result = CreateClientSchema.safeParse(body);
      expect(result.success).toBe(false);
      expect(result.error?.issues[0].path).toEqual(path);
    });

    it("accepts wildcard URIs on a client with wildcardRedirectUris", () => {
      const result = CreateClientSchema.safeParse({
        name: "Preview",
        clientType: "public",
        redirectUris: [
          "https://*.preview.example.com/callback",
          "http://*.localhost:5173/callback",
        ],
        postLogoutRedirectUris: ["https://*.preview.example.com"],
        grantTypes: ["authorization_code"],
        wildcardRedirectUris: true,
      });
      expect(result.success).toBe(true);
      expect(result.data?.wildcardRedirectUris).toBe(true);
    });

    it("defaults wildcardRedirectUris to false", () => {
      const result = CreateClientSchema.parse({
        name: "Exact",
        clientType: "confidential",
        grantTypes: ["authorization_code"],
      });
      expect(result.wildcardRedirectUris).toBe(false);
    });
  });
});
