// @module-tag int
// @module-tag auth
// @module-tag security
import { createAdminUser, createTestUser } from "../../support/auth/users.js";
import { browserLogin, newPkce } from "../../support/browserLogin.js";
import { getAccessTokenForUser } from "../../support/auth/login.js";
import { createTestClient } from "../../support/auth/clients.js";
import { BASE_URL } from "../../support/auth/constants.js";
import { describe, it, expect, beforeAll } from "vitest";
import { prisma } from "../../../utils/db/prisma.js";

/**
 * A development client with `wildcardRedirectUris` takes sign-ins from any
 * page a one-label pattern matches (a preview proxy's), with PKCE as ever; a
 * client without it matches exactly. CORS and the cookie origin check follow
 * the same patterns.
 */

const PATTERN = "https://*.preview.example.com/callback";
const PREVIEW_ORIGIN = "https://k3f9.preview.example.com";
const PREVIEW_URI = `${PREVIEW_ORIGIN}/callback`;

type Client = Awaited<ReturnType<typeof createTestClient>>;

let preview: Client;
let exact: Client;
let adminToken: string;

const allowWildcards = (client: Client, redirectUris: string[]) =>
  prisma.oAuthClient.update({
    where: { id: client.id },
    data: { wildcardRedirectUris: true, redirectUris },
  });

const authorize = (client: Client, redirectUri: string) => {
  const pkce = newPkce();
  return fetch(
    `${BASE_URL}/oauth/authorize?${new URLSearchParams({
      response_type: "code",
      client_id: client.clientId,
      redirect_uri: redirectUri,
      scope: "openid",
      state: pkce.state,
      code_challenge: pkce.challenge,
      code_challenge_method: "S256",
    })}`,
    { redirect: "manual" }
  );
};

const adminRequest = (method: string, path: string, body: unknown) =>
  fetch(`${BASE_URL}/v1/admin/clients${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${adminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

beforeAll(async () => {
  preview = await createTestClient({ redirectUris: [PATTERN] });
  await allowWildcards(preview, [PATTERN]);
  // Holds the pattern as a literal, as it could only by a direct write.
  exact = await createTestClient({ redirectUris: [PATTERN] });
  const admin = await createAdminUser();
  adminToken = await getAccessTokenForUser(admin, await createTestClient());
});

describe("authorize and token exchange through a wildcard redirect URI", () => {
  it("signs in at a matching page and exchanges the code with PKCE", async () => {
    const user = await createTestUser();
    const { code, verifier, redirectUrl } = await browserLogin({
      clientId: preview.clientId,
      redirectUri: PREVIEW_URI,
      scope: "openid",
      email: user.email,
      password: user.plainPassword,
    });
    expect(new URL(redirectUrl).origin).toBe(PREVIEW_ORIGIN);

    const token = await fetch(`${BASE_URL}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: PREVIEW_ORIGIN },
      body: JSON.stringify({
        grant_type: "authorization_code",
        code,
        redirect_uri: PREVIEW_URI,
        client_id: preview.clientId,
        code_verifier: verifier,
      }),
    });
    expect(token.status).toBe(200);
    const tokens = (await token.json()) as { access_token?: string };
    expect(tokens.access_token).toBeTruthy();
  });

  it("refuses the code for another page the pattern matches", async () => {
    const user = await createTestUser();
    const { code, verifier } = await browserLogin({
      clientId: preview.clientId,
      redirectUri: PREVIEW_URI,
      scope: "openid",
      email: user.email,
      password: user.plainPassword,
    });
    const token = await fetch(`${BASE_URL}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grant_type: "authorization_code",
        code,
        redirect_uri: "https://other.preview.example.com/callback",
        client_id: preview.clientId,
        code_verifier: verifier,
      }),
    });
    expect(token.status).toBe(400);
    expect(((await token.json()) as { error: string }).error).toBe(
      "invalid_grant"
    );
  });

  it.each([
    ["two labels", "https://a.b.preview.example.com/callback"],
    ["the bare domain", "https://preview.example.com/callback"],
    ["plain http", "http://k3f9.preview.example.com/callback"],
    ["another path", "https://k3f9.preview.example.com/other"],
    ["the pattern itself", PATTERN],
  ])("refuses %s", async (_, redirectUri) => {
    const res = await authorize(preview, redirectUri);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "invalid_request"
    );
  });

  it("matches a client without wildcardRedirectUris exactly", async () => {
    expect((await authorize(exact, PREVIEW_URI)).status).toBe(400);
  });
});

describe("registering wildcard redirect URIs", () => {
  const body = {
    name: "Preview client",
    clientType: "public",
    redirectUris: [PATTERN],
    grantTypes: ["authorization_code"],
  };

  it("refuses them on a client without wildcardRedirectUris", async () => {
    const res = await adminRequest("POST", "", body);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "invalid_request"
    );
  });

  it("refuses a pattern under a public suffix", async () => {
    const res = await adminRequest("POST", "", {
      ...body,
      redirectUris: ["https://*.co.uk/callback"],
      wildcardRedirectUris: true,
    });
    expect(res.status).toBe(400);
  });

  it("creates a client with them, and refuses turning the setting off", async () => {
    const created = await adminRequest("POST", "", {
      ...body,
      wildcardRedirectUris: true,
    });
    expect(created.status).toBe(201);
    const client = (await created.json()) as {
      id: string;
      wildcardRedirectUris: boolean;
      redirectUris: string[];
    };
    expect(client.wildcardRedirectUris).toBe(true);
    expect(client.redirectUris).toEqual([PATTERN]);

    const off = await adminRequest("PATCH", `/${client.id}`, {
      wildcardRedirectUris: false,
    });
    expect(off.status).toBe(400);

    const both = await adminRequest("PATCH", `/${client.id}`, {
      wildcardRedirectUris: false,
      redirectUris: [PREVIEW_URI],
    });
    expect(both.status).toBe(200);
    expect(
      ((await both.json()) as { wildcardRedirectUris: boolean })
        .wildcardRedirectUris
    ).toBe(false);
  });
});

describe("CORS and the cookie origin check", () => {
  const preflight = (origin: string) =>
    fetch(`${BASE_URL}/oauth/token`, {
      method: "OPTIONS",
      headers: { Origin: origin, "Access-Control-Request-Method": "POST" },
    });

  // The test server's ALTERNATE_PUBLIC_ORIGINS is http://*.preview.localhost
  // (setup/testEnv.ts).
  it("answers a preflight from an origin an alternate pattern matches", async () => {
    const allowed = await preflight("http://k3f9.preview.localhost");
    expect(allowed.headers.get("access-control-allow-origin")).toBe(
      "http://k3f9.preview.localhost"
    );
    for (const origin of [
      "http://a.b.preview.localhost",
      "http://preview.localhost",
    ]) {
      const refused = await preflight(origin);
      expect(refused.headers.get("access-control-allow-origin")).toBeNull();
    }
  });

  const revoke = (client: Client, origin: string) =>
    fetch(`${BASE_URL}/oauth/revoke`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: `trt_${client.clientId}=not-a-real-token`,
        "Sec-Fetch-Site": "same-site",
        Origin: origin,
      },
      body: new URLSearchParams({ client_id: client.clientId }),
    });

  it("lets a page the client's wildcard matches use its cookies", async () => {
    expect((await revoke(preview, PREVIEW_ORIGIN)).status).toBe(200);
    expect(
      (await revoke(preview, "https://a.b.preview.example.com")).status
    ).toBe(403);
  });

  it("does not for a client without wildcardRedirectUris", async () => {
    expect((await revoke(exact, PREVIEW_ORIGIN)).status).toBe(403);
  });
});
