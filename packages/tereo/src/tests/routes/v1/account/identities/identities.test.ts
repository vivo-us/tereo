// @module-tag int
// @module-tag auth
import { createLinkedIdentities } from "../../../../support/identityProviders.js";
import { getPage, readTotals, walkPages } from "../../../../support/pages.js";
import { getUiAccessTokenForUser } from "../../../../support/auth/login.js";
import { createTestUser } from "../../../../support/auth/users.js";
import { afterAll, describe, expect, it } from "vitest";

const PATH = "/v1/account/identities";
const cleanups: (() => Promise<void>)[] = [];

afterAll(async () => {
  for (const cleanup of cleanups) await cleanup();
});

const userWith = async (count: number) => {
  const user = await createTestUser();
  const linked = await createLinkedIdentities(user.id, count);
  cleanups.push(linked.remove);
  return { token: await getUiAccessTokenForUser(user), ...linked };
};

describe("GET /v1/account/identities", () => {
  it("pages the caller's identities oldest first, forward and back", async () => {
    const { token, identities } = await userWith(5);
    const { pages, forward, backward } = await walkPages(PATH, token, {
      limit: "2",
    });
    expect(pages.map((p) => p.body.data.length)).toEqual([2, 2, 1]);
    expect(pages[0].body).toMatchObject({ limit: 2, prevCursor: null });
    expect(forward).toEqual(identities);
    expect(backward).toEqual(identities);
    const newest = await getPage(PATH, token, { sortDir: "desc", limit: "1" });
    expect(newest.body.data[0].id).toBe(identities[4]);
  });

  it("counts them with includeTotal", async () => {
    const { token } = await userWith(3);
    expect(await readTotals(PATH, token, { limit: "2" })).toEqual({
      total: 3,
      nextTotal: 3,
      omittedWithoutFlag: true,
    });
  });

  it("defaults to 50 a page and refuses a limit over 200", async () => {
    const { token } = await userWith(1);
    expect((await getPage(PATH, token)).body).toMatchObject({
      limit: 50,
      hasMore: false,
      nextCursor: null,
      prevCursor: null,
    });
    const over = await getPage(PATH, token, { limit: "201" });
    expect(over.status).toBe(400);
    expect(over.body.error).toBe("invalid_request");
  });

  it("refuses a cursor read under another sort direction or on another list", async () => {
    const { token, invites } = await userWith(3);
    expect(invites).toHaveLength(3);
    const first = await getPage(PATH, token, { limit: "1" });
    const cursor = first.body.nextCursor!;
    const resorted = await getPage(PATH, token, {
      limit: "1",
      sortDir: "desc",
      cursor,
    });
    expect(resorted.status).toBe(400);
    expect(resorted.body.error).toBe("invalid_cursor");
    const elsewhere = await getPage("/v1/account/organizations", token, {
      limit: "1",
      cursor,
    });
    expect(elsewhere.status).toBe(400);
    expect(elsewhere.body.error).toBe("invalid_cursor");
  });
});
