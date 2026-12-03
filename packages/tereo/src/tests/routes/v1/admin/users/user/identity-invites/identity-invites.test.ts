// @module-tag int
// @module-tag auth
import { createLinkedIdentities } from "../../../../../../support/identityProviders.js";
import { getTestPrincipalToken } from "../../../../../../support/principals.js";
import { createTestUser } from "../../../../../../support/auth/users.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  getPage,
  readTotals,
  walkPages,
} from "../../../../../../support/pages.js";

const cleanups: (() => Promise<void>)[] = [];
let reader: string;

beforeAll(async () => {
  reader = await getTestPrincipalToken({ permissions: ["tereo.users.read"] });
});

afterAll(async () => {
  for (const cleanup of cleanups) await cleanup();
});

const userWith = async (count: number) => {
  const user = await createTestUser();
  const linked = await createLinkedIdentities(user.id, count);
  cleanups.push(linked.remove);
  return {
    path: `/v1/admin/users/${user.id}/identity-invites`,
    ids: linked.invites,
  };
};

describe("GET /v1/admin/users/:id/identity-invites", () => {
  it("pages them oldest first, forward and back", async () => {
    const { path, ids } = await userWith(5);
    const { pages, forward, backward } = await walkPages(path, reader, {
      limit: "2",
    });
    expect(pages.map((p) => p.body.data.length)).toEqual([2, 2, 1]);
    expect(pages[0].body).toMatchObject({ limit: 2, prevCursor: null });
    expect(forward).toEqual(ids);
    expect(backward).toEqual(ids);
    // The fixture gives later invites earlier expiries.
    const bySoonest = await walkPages(path, reader, {
      sort: "expiresAt",
      limit: "2",
    });
    expect(bySoonest.forward).toEqual([...ids].reverse());
    const first = (await getPage(path, reader, { limit: "1" })).body
      .data[0] as unknown as Record<string, unknown>;
    expect(Object.keys(first).sort()).toEqual([
      "createdAt",
      "expiresAt",
      "id",
      "provider",
    ]);
  });

  it("counts them with includeTotal", async () => {
    const { path } = await userWith(3);
    expect(await readTotals(path, reader, { limit: "2" })).toEqual({
      total: 3,
      nextTotal: 3,
      omittedWithoutFlag: true,
    });
  });

  it("defaults to 50 a page and refuses a limit over 200", async () => {
    const { path } = await userWith(1);
    expect((await getPage(path, reader)).body).toMatchObject({
      limit: 50,
      hasMore: false,
      nextCursor: null,
      prevCursor: null,
    });
    const over = await getPage(path, reader, { limit: "201" });
    expect(over.status).toBe(400);
    expect(over.body.error).toBe("invalid_request");
  });

  it("refuses another user's cursor and a cursor read under another sort direction", async () => {
    const a = await userWith(2);
    const b = await userWith(2);
    const cursor = (await getPage(a.path, reader, { limit: "1" })).body
      .nextCursor!;
    for (const res of [
      await getPage(b.path, reader, { limit: "1", cursor }),
      await getPage(a.path, reader, { limit: "1", sortDir: "desc", cursor }),
    ]) {
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("invalid_cursor");
    }
  });

  it("returns 404 for a missing user and 403 without tereo.users.read", async () => {
    const missing = await getPage(
      `/v1/admin/users/${randomUUID()}/identity-invites`,
      reader
    );
    expect(missing.status).toBe(404);
    const { path } = await userWith(1);
    const none = await getTestPrincipalToken({ permissions: [] });
    expect((await getPage(path, none)).status).toBe(403);
  });
});
