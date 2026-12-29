// @module-tag int
// @module-tag auth
// @module-tag security
import { ensureDefaultOrganization } from "../../../utils/defaultOrganization.js";
import { createAdminUser, createTestUser } from "../../support/auth/users.js";
import { applyProvisioning } from "../../../utils/provisioning/index.js";
import { getAccessTokenForUser } from "../../support/auth/login.js";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestClient } from "../../support/auth/clients.js";
import { LOGIN_CLIENT } from "../../../definitions/index.js";
import { BASE_URL } from "../../support/auth/constants.js";
import { prisma } from "../../../utils/db/prisma.js";
import { request } from "node:http";
import env from "../../../env.js";
import {
  removeLoginClients,
  newClientSpec,
} from "../../support/provisioning.js";
import {
  absorbCookies,
  browserLogin,
  cookieHeader,
  newPkce,
} from "../../support/browserLogin.js";

/**
 * A development client with `wildcardRedirectUris` takes sign-ins from any
 * page a one-label pattern matches (a preview proxy's), with PKCE and the
 * consent screen every time; a client without it matches exactly, and a `*`
 * URI it stored before the setting existed stays a literal. The cookie
 * origin check follows the same patterns; ALTERNATE_PUBLIC_ORIGINS makes
 * only the origin a request was addressed to core's own.
 */

const PATTERN = "https://*.preview.example.com/callback";
const LOGOUT_PATTERN = "https://*.preview.example.com/signed-out";
const PREVIEW_ORIGIN = "https://k3f9.preview.example.com";
const PREVIEW_URI = `${PREVIEW_ORIGIN}/callback`;

type Client = Awaited<ReturnType<typeof createTestClient>>;

let preview: Client;
let exact: Client;
let adminToken: string;

const authorizeQuery = (
  clientId: string,
  redirectUri: string,
  extra: Record<string, string> = {}
) => {
  const pkce = newPkce();
  return new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: "openid",
    state: pkce.state,
    code_challenge: pkce.challenge,
    code_challenge_method: "S256",
    ...extra,
  });
};

const authorize = (client: Client, redirectUri: string) =>
  fetch(
    `${BASE_URL}/oauth/authorize?${authorizeQuery(client.clientId, redirectUri)}`,
    { redirect: "manual" }
  );

const adminRequest = (method: string, path: string, body: unknown) =>
  fetch(`${BASE_URL}/v1/admin/clients${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${adminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

const errorOf = async (res: Response) =>
  (await res.json()) as { error: string; error_description?: string };

/** A client whose wildcard URIs were set through the admin API. */
const wildcardClient = async (extra: Record<string, unknown> = {}) => {
  const client = await createTestClient();
  const res = await adminRequest("PATCH", `/${client.id}`, {
    wildcardRedirectUris: true,
    redirectUris: [PATTERN],
    postLogoutRedirectUris: [LOGOUT_PATTERN],
    ...extra,
  });
  expect(res.status).toBe(200);
  return client;
};

/** A request with its own Host header, which fetch cannot send. */
const requestAt = (
  host: string,
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: string
) =>
  new Promise<{ status: number; location?: string }>((resolve, reject) => {
    const base = new URL(BASE_URL);
    const req = request(
      {
        hostname: base.hostname,
        port: base.port,
        method,
        path,
        headers: { ...headers, Host: host },
      },
      (res) => {
        res.resume();
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            location: res.headers.location,
          })
        );
      }
    );
    req.on("error", reject);
    req.end(body);
  });

beforeAll(async () => {
  const admin = await createAdminUser();
  adminToken = await getAccessTokenForUser(admin, await createTestClient());
  preview = await wildcardClient();
  // Holds the pattern as a literal, as a client could before the setting.
  exact = await createTestClient({
    redirectUris: [PATTERN],
    postLogoutRedirectUris: [LOGOUT_PATTERN],
  });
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

  it("refuses the code for another page the pattern matches, and takes it for its own", async () => {
    const user = await createTestUser();
    const { code, verifier } = await browserLogin({
      clientId: preview.clientId,
      redirectUri: PREVIEW_URI,
      scope: "openid",
      email: user.email,
      password: user.plainPassword,
    });
    const exchange = (redirectUri: string) =>
      fetch(`${BASE_URL}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
          client_id: preview.clientId,
          code_verifier: verifier,
        }),
      });

    const other = await exchange("https://other.preview.example.com/callback");
    expect(other.status).toBe(400);
    expect(await errorOf(other)).toEqual({
      error: "invalid_grant",
      error_description:
        "The provided authorization grant is invalid, expired, or revoked",
    });
    // The refusal left the code unspent, so it was the URI that failed.
    expect((await exchange(PREVIEW_URI)).status).toBe(200);
  });

  it.each([
    ["two labels", "https://a.b.preview.example.com/callback"],
    ["the bare domain", "https://preview.example.com/callback"],
    ["plain http", "http://k3f9.preview.example.com/callback"],
    ["another path", "https://k3f9.preview.example.com/other"],
    ["the pattern itself", PATTERN],
    ["a trailing dot", "https://k3f9.preview.example.com./callback"],
  ])("refuses %s", async (_, redirectUri) => {
    const res = await authorize(preview, redirectUri);
    expect(res.status).toBe(400);
    expect((await errorOf(res)).error).toBe("invalid_request");
  });

  it("matches a legacy * URI on a client without wildcardRedirectUris only exactly", async () => {
    expect((await authorize(exact, PREVIEW_URI)).status).toBe(400);
    // The literal itself is still the registered URI it always was.
    expect((await authorize(exact, PATTERN)).status).toBe(302);
  });

  it("checks the redirect URI of the login POST the same way", async () => {
    const user = await createTestUser();
    // The login page's POST, after a GET (at `startUri`) that set its
    // session cookie.
    const post = async (client: Client, startUri = PREVIEW_URI) => {
      const query = authorizeQuery(client.clientId, PREVIEW_URI);
      const jar = new Map<string, string>();
      const start = await fetch(
        `${BASE_URL}/oauth/authorize?${authorizeQuery(client.clientId, startUri)}`,
        { redirect: "manual" }
      );
      expect(start.status).toBe(302);
      absorbCookies(jar, start);
      return fetch(`${BASE_URL}/oauth/authorize`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookieHeader(jar),
        },
        body: JSON.stringify({
          ...Object.fromEntries(query),
          email: user.email,
          password: user.plainPassword,
        }),
      });
    };
    const accepted = await post(preview);
    expect(accepted.status).toBe(200);
    // The legacy literal starts a login, but the page it would send the
    // code to is not that literal.
    const refused = await post(exact, PATTERN);
    expect(refused.status).toBe(400);
    expect(await errorOf(refused)).toMatchObject({
      error: "invalid_request",
      error_description: "Invalid redirect URI",
    });
  });

  it("checks the redirect URI of an upstream sign-in's start", async () => {
    // Checked before the provider is looked up, so none is needed: an
    // accepted URI gets as far as the missing login session.
    const start = (client: Client) =>
      fetch(
        `${BASE_URL}/oauth/upstream/no-such-provider/start?${authorizeQuery(
          client.clientId,
          PREVIEW_URI
        )}`,
        { redirect: "manual" }
      );
    const accepted = await start(preview);
    expect(accepted.status).toBe(302);
    expect(
      new URL(accepted.headers.get("location") ?? "").searchParams.get("error")
    ).toBe("session_expired");
    expect((await start(exact)).status).toBe(400);
  });
});

describe("the consent screen for a wildcard client", () => {
  it("is shown even with consentRequired false, and prompt=none gets consent_required", async () => {
    const created = await adminRequest("POST", "", {
      name: "Preview, no consent",
      clientType: "public",
      redirectUris: [PATTERN],
      grantTypes: ["authorization_code"],
      scopes: ["openid"],
      consentRequired: false,
      wildcardRedirectUris: true,
    });
    expect(created.status).toBe(201);
    const { clientId } = (await created.json()) as { clientId: string };
    const user = await createTestUser();

    const jar = new Map<string, string>();
    const query = authorizeQuery(clientId, PREVIEW_URI);
    absorbCookies(
      jar,
      await fetch(`${BASE_URL}/oauth/authorize?${query}`, {
        redirect: "manual",
      })
    );
    const login = await fetch(`${BASE_URL}/oauth/authorize`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader(jar),
      },
      body: JSON.stringify({
        ...Object.fromEntries(query),
        email: user.email,
        password: user.plainPassword,
      }),
    });
    expect(login.status).toBe(200);
    const next = new URL(
      ((await login.json()) as { redirect_url: string }).redirect_url
    );
    expect(next.pathname).toMatch(/\/consent$/);
    expect(next.searchParams.get("code")).toBeNull();

    // Signed in and approved once, a silent request is still refused.
    const signedIn = await browserLogin({
      clientId,
      redirectUri: PREVIEW_URI,
      scope: "openid",
      email: user.email,
      password: user.plainPassword,
    });
    const silent = await fetch(
      `${BASE_URL}/oauth/authorize?${authorizeQuery(clientId, PREVIEW_URI, {
        prompt: "none",
      })}`,
      { redirect: "manual", headers: { Cookie: cookieHeader(signedIn.jar) } }
    );
    expect(silent.status).toBe(302);
    const location = new URL(silent.headers.get("location") ?? "");
    expect(location.origin).toBe(PREVIEW_ORIGIN);
    expect(location.searchParams.get("error")).toBe("consent_required");
    expect(location.searchParams.get("code")).toBeNull();
  });
});

describe("end-session's post_logout_redirect_uri", () => {
  const endSession = (client: Client, uri: string) =>
    fetch(`${BASE_URL}/oauth/end-session`, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: client.clientId,
        post_logout_redirect_uri: uri,
      }),
    });

  it("takes a page the opted-in client's pattern matches", async () => {
    const uri = `${PREVIEW_ORIGIN}/signed-out`;
    const res = await endSession(preview, uri);
    expect(res.status).toBe(302);
    const confirm = new URL(res.headers.get("location") ?? "");
    expect(confirm.searchParams.get("post_logout_redirect_uri")).toBe(uri);
  });

  it.each([
    [
      "a client without the setting",
      () => exact,
      `${PREVIEW_ORIGIN}/signed-out`,
    ],
    ["the pattern itself", () => preview, LOGOUT_PATTERN],
    [
      "a nested label",
      () => preview,
      "https://a.b.preview.example.com/signed-out",
    ],
  ])("refuses %s", async (_, client, uri) => {
    const res = await endSession(client(), uri);
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toEqual({
      error: "invalid_request",
      error_description:
        "post_logout_redirect_uri is not registered for this client",
    });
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
    expect((await errorOf(res)).error).toBe("invalid_request");
  });

  it.each([
    "https://*.co.uk/callback",
    "https://*.com./callback",
    "https://*.github.io./callback",
  ])("refuses the pattern %s", async (pattern) => {
    const res = await adminRequest("POST", "", {
      ...body,
      redirectUris: [pattern],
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

  it("leaves a legacy * URI alone when other fields change, and refuses adding one", async () => {
    const legacy = await createTestClient({ redirectUris: [PATTERN] });
    const renamed = await adminRequest("PATCH", `/${legacy.id}`, {
      name: "Renamed",
    });
    expect(renamed.status).toBe(200);

    const kept = await adminRequest("PATCH", `/${legacy.id}`, {
      redirectUris: [PATTERN, "https://app.example.com/callback"],
    });
    expect(kept.status).toBe(200);

    const added = await adminRequest("PATCH", `/${legacy.id}`, {
      redirectUris: [PATTERN, "https://*.other.example.com/callback"],
    });
    expect(added.status).toBe(400);
  });

  it("refuses the setting on core's login client", async () => {
    const login = await prisma.oAuthClient.findUniqueOrThrow({
      where: { clientId: LOGIN_CLIENT.clientId },
    });
    const res = await adminRequest("PATCH", `/${login.id}`, {
      wildcardRedirectUris: true,
    });
    expect(res.status).toBe(409);
  });
});

describe("a provisioned client's wildcardRedirectUris", () => {
  const spec = newClientSpec({
    redirectUris: [PATTERN],
    wildcardRedirectUris: true,
  });
  const apply = (client: typeof spec) =>
    applyProvisioning({
      documents: [
        {
          file: "wildcard.json",
          version: "1.0.0",
          service: null,
          roles: [],
          clients: [client],
        },
      ],
    });
  const row = () =>
    prisma.oAuthClient.findUniqueOrThrow({
      where: { clientId: spec.clientId },
    });

  beforeAll(() => ensureDefaultOrganization());
  afterAll(() => removeLoginClients([spec.clientId]));

  it("is applied, turned off, and refused through the admin API", async () => {
    await apply(spec);
    const created = await row();
    expect(created.wildcardRedirectUris).toBe(true);
    expect(created.redirectUris).toEqual([PATTERN]);

    const patched = await adminRequest("PATCH", `/${created.id}`, {
      wildcardRedirectUris: false,
    });
    expect(patched.status).toBe(409);

    await apply({
      ...spec,
      redirectUris: [PREVIEW_URI],
      wildcardRedirectUris: false,
    });
    expect((await row()).wildcardRedirectUris).toBe(false);
  });

  it("keeps a * URI on a client without the setting as a literal", async () => {
    await apply({ ...spec, wildcardRedirectUris: false });
    const stored = await row();
    expect(stored.wildcardRedirectUris).toBe(false);
    expect(stored.redirectUris).toEqual([PATTERN]);
    const res = await fetch(
      `${BASE_URL}/oauth/authorize?${authorizeQuery(spec.clientId, PREVIEW_URI)}`,
      { redirect: "manual" }
    );
    expect(res.status).toBe(400);
  });
});

describe("CORS and the cookie origin check", () => {
  // The test server's ALTERNATE_PUBLIC_ORIGINS is http://*.preview.localhost
  // (setup/testEnv.ts).
  const ALTERNATE_HOST = "k3f9.preview.localhost";
  const ALTERNATE = `http://${ALTERNATE_HOST}`;

  it("sends no CORS headers to an origin an alternate pattern matches", async () => {
    for (const origin of [ALTERNATE, "http://other.preview.localhost"]) {
      const res = await fetch(`${BASE_URL}/oauth/token`, {
        method: "OPTIONS",
        headers: { Origin: origin, "Access-Control-Request-Method": "POST" },
      });
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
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

  it("counts only the alternate origin a request was addressed to as core's own", async () => {
    const client = await createTestClient();
    const revokeAt = (origin: string) =>
      requestAt(
        ALTERNATE_HOST,
        "POST",
        "/oauth/revoke",
        {
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: `trt_${client.clientId}=not-a-real-token`,
          "Sec-Fetch-Site": "same-site",
          Origin: origin,
        },
        new URLSearchParams({ client_id: client.clientId }).toString()
      );
    expect((await revokeAt(ALTERNATE)).status).toBe(200);
    expect((await revokeAt("http://other.preview.localhost")).status).toBe(403);
  });

  it("sends the login client's browser to the login page for the address it used", async () => {
    const res = await requestAt(
      ALTERNATE_HOST,
      "GET",
      `/oauth/authorize?${authorizeQuery(
        LOGIN_CLIENT.clientId,
        `${env.UI_BASE_URL}/callback`
      )}`
    );
    expect(res.status).toBe(302);
    const location = new URL(res.location ?? "");
    expect(location.pathname).toMatch(/\/login$/);
    // Links move only when core serves the UI; a UI on its own server (as
    // in the test environment) has no known alternate and stays put.
    const uiOrigin = new URL(env.UI_BASE_URL).origin;
    expect(location.origin).toBe(
      uiOrigin === new URL(env.PUBLIC_URL).origin ? ALTERNATE : uiOrigin
    );
  });
});
