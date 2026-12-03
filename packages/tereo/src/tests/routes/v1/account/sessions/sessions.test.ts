// @module-tag int
// @module-tag auth

import { BASE_URL, HTTP_STATUS } from "../../../../support/auth/constants.js";
import { getPage, readTotals, walkPages } from "../../../../support/pages.js";
import { getAccessTokenForUser } from "../../../../support/auth/login.js";
import { createTestClient } from "../../../../support/auth/clients.js";
import { createTestUser } from "../../../../support/auth/users.js";
import { describe, it, expect, beforeAll } from "vitest";

interface SessionsResponse {
  data: Array<{
    id: string;
    clientId: string;
    clientName: string;
    scopes: string[];
    createdAt: string;
    expiresAt: string;
    isCurrent: boolean;
  }>;
}

interface RevokeAllSessionsResponse {
  revokedCount: number;
  currentSessionRevoked: boolean;
}

interface ErrorResponse {
  error?: string;
  error_description?: string;
  message?: string;
  [key: string]: unknown;
}

let testClient: Awaited<ReturnType<typeof createTestClient>>;
let accessToken: string;

beforeAll(async () => {
  testClient = await createTestClient();
  const testUser = await createTestUser({ name: "Test User" });
  accessToken = await getAccessTokenForUser(testUser, testClient);
});

describe("GET /v1/account/sessions", () => {
  it("should return 200 with sessions list", async () => {
    const response = await fetch(`${BASE_URL}/v1/account/sessions`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    const data = (await response.json()) as SessionsResponse;

    expect(response.status).toBe(HTTP_STATUS.OK);
    expect(data.data).toBeDefined();
    expect(Array.isArray(data.data)).toBe(true);

    // Should have at least one session (the current one)
    expect(data.data.length).toBeGreaterThanOrEqual(1);

    // Validate session structure
    const currentSession = data.data.find((s) => s.isCurrent);
    expect(currentSession).toBeDefined();
    expect(currentSession?.clientId).toBeDefined();
    expect(currentSession?.clientName).toBeDefined();
    expect(currentSession?.createdAt).toBeDefined();
    expect(currentSession?.expiresAt).toBeDefined();
  });

  it("refuses a filter, since sessions declares none", async () => {
    for (const query of ["filter[clientId]=x", "filter[clientId_op]=equals"]) {
      const response = await fetch(
        `${BASE_URL}/v1/account/sessions?${encodeURI(query)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      expect(response.status, query).toBe(HTTP_STATUS.BAD_REQUEST);
    }
  });

  it("pages the caller's sessions newest first, both ways, and counts them", async () => {
    const user = await createTestUser();
    const tokens: string[] = [];
    for (let i = 0; i < 3; i++) {
      tokens.push(await getAccessTokenForUser(user, testClient));
    }
    const token = tokens[2];
    const path = "/v1/account/sessions";

    const { pages, forward, backward } = await walkPages(path, token, {
      limit: "2",
    });
    expect(pages.map((p) => p.body.data.length)).toEqual([2, 1]);
    expect(pages[0].body).toMatchObject({ limit: 2, prevCursor: null });
    expect(backward).toEqual(forward);
    const asc = await walkPages(path, token, { limit: "2", sortDir: "asc" });
    expect(asc.forward).toEqual([...forward].reverse());
    expect(await readTotals(path, token, { limit: "2" })).toEqual({
      total: 3,
      nextTotal: 3,
      omittedWithoutFlag: true,
    });

    const resorted = await getPage(path, token, {
      limit: "2",
      sort: "expiresAt",
      cursor: pages[0].body.nextCursor!,
    });
    expect(resorted.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(resorted.body.error).toBe("invalid_cursor");
    expect((await getPage(path, token, { limit: "201" })).status).toBe(
      HTTP_STATUS.BAD_REQUEST
    );
    expect((await getPage(path, token)).body.limit).toBe(50);
  });

  it("leaves out the current session with excludeCurrent, and counts the others", async () => {
    const user = await createTestUser();
    const tokens: string[] = [];
    for (let i = 0; i < 3; i++) {
      tokens.push(await getAccessTokenForUser(user, testClient));
    }
    const path = "/v1/account/sessions";
    // The current session is the newest: last on the oldest-first page.
    const page = await getPage(path, tokens[2], {
      excludeCurrent: "true",
      includeTotal: "true",
      sortDir: "asc",
      limit: "1",
    });
    expect(page.status).toBe(HTTP_STATUS.OK);
    expect(page.body).toMatchObject({ total: 2, hasMore: true });
    const all = await walkPages(path, tokens[2], { excludeCurrent: "true" });
    expect(all.forward).toHaveLength(2);
    const plain = await getPage(path, tokens[2]);
    const current = (
      plain.body.data as unknown as SessionsResponse["data"]
    ).find((s) => s.isCurrent)!;
    expect(all.forward).not.toContain(current.id);

    const flagged = await getPage(path, tokens[2], {
      excludeCurrent: "true",
      limit: "1",
    });
    const unflagged = await getPage(path, tokens[2], {
      limit: "1",
      cursor: flagged.body.nextCursor!,
    });
    expect(unflagged.body.error).toBe("invalid_cursor");
  });

  it("should return 401 with error for request without auth token", async () => {
    const response = await fetch(`${BASE_URL}/v1/account/sessions`);

    expect(response.status).toBe(HTTP_STATUS.UNAUTHORIZED);

    const data = (await response.json()) as ErrorResponse;
    expect(data.error).toBeDefined();
  });
});

describe("DELETE /v1/account/sessions", () => {
  it("should return 200 with revocation details when revoking all sessions", async () => {
    // Create a separate user for session revocation test
    const sessionUser = await createTestUser();
    const sessionToken = await getAccessTokenForUser(sessionUser, testClient);

    const response = await fetch(`${BASE_URL}/v1/account/sessions`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${sessionToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ includeCurrentSession: false }),
    });

    const data = (await response.json()) as RevokeAllSessionsResponse;

    expect(response.status).toBe(HTTP_STATUS.OK);
    expect(typeof data.revokedCount).toBe("number");
    expect(data.currentSessionRevoked).toBe(false);
  });

  it("should return 401 with error for request without auth token", async () => {
    const response = await fetch(`${BASE_URL}/v1/account/sessions`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ includeCurrentSession: false }),
    });

    expect(response.status).toBe(HTTP_STATUS.UNAUTHORIZED);

    const data = (await response.json()) as ErrorResponse;
    expect(data.error).toBeDefined();
  });
});
