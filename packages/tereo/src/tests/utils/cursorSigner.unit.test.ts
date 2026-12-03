// @module-tag unit
// @module-tag platform
import { createCursorSigner } from "../../utils/cursorSigner.js";
import { requestPath } from "../../utils/requestId.js";
import { describe, expect, it } from "vitest";
import { createHmac } from "crypto";

const KEY = Buffer.alloc(32, 7).toString("base64");

const env = {
  CURSOR_SIGNING_KEY_V1: KEY,
  CURSOR_ACTIVE_SIGNING_KEY_VERSION: 1,
};

/**
 * A signer whose current list is whatever `list.path` holds, and whose
 * current filters are `list.filters`.
 */
const signerOn = (list: { path: string | undefined; filters?: string }) =>
  createCursorSigner({
    env,
    prefix: "CURSOR",
    listScope: () => list.path,
    listFilters: () => list.filters,
  });

const page = { sort: "createdAt", sortDir: "desc" as const };

const mint = (signer: ReturnType<typeof signerOn>) =>
  signer.encodeListCursor({
    ...page,
    sortValue: new Date("2026-10-01T00:00:00Z"),
    id: "row-1",
  });

describe("createCursorSigner", () => {
  it("reads a cursor back on the list that minted it", () => {
    const list = { path: "/webhooks/v1/webhooks/a/deliveries" };
    const signer = signerOn(list);
    expect(signer.decodeListCursor(mint(signer), page).id).toBe("row-1");
  });

  it("refuses a cursor on another list with the same sort", () => {
    const list = { path: "/webhooks/v1/webhooks/a/deliveries" };
    const signer = signerOn(list);
    const cursor = mint(signer);

    list.path = "/webhooks/v1/webhooks/b/deliveries";
    expect(() => signer.decodeListCursor(cursor, page)).toThrow(/another list/);
  });

  it("reads back the direction a cursor pages in", () => {
    const signer = signerOn({ path: "/admin/users" });
    const cursor = signer.encodeListCursor({
      ...page,
      sortValue: "2026-10-01T00:00:00.000Z",
      id: "row-1",
      direction: "prev",
    });
    expect(signer.decodeListCursor(cursor, page).p).toBe("prev");
    expect(signer.decodeListCursor(mint(signer), page).p).toBe("next");
  });

  it("refuses a cursor read with other filters", () => {
    const list = { path: "/admin/users", filters: "A" };
    const signer = signerOn(list);
    const cursor = mint(signer);

    list.filters = "B";
    expect(() => signer.decodeListCursor(cursor, page)).toThrow(
      /does not match the request's filters/
    );
  });

  it("refuses a version-2 cursor, which carries no filters", () => {
    const signer = signerOn({ path: "/admin/users" });
    const b64 = Buffer.from(
      JSON.stringify({
        v: 2,
        l: "x",
        kv: 1,
        s: page.sort,
        d: page.sortDir,
        k: "2026-10-01T00:00:00.000Z",
        id: "row-1",
      })
    ).toString("base64url");
    const tag = createHmac("sha256", KEY)
      .update(b64)
      .digest()
      .subarray(0, 16)
      .toString("base64url");

    expect(() => signer.decodeListCursor(`${b64}.${tag}`, page)).toThrow(
      /version unsupported/
    );
  });

  it("refuses a version-1 cursor, which names no list", () => {
    const signer = signerOn({ path: "/admin/users" });
    const b64 = Buffer.from(
      JSON.stringify({
        v: 1,
        kv: 1,
        s: page.sort,
        d: page.sortDir,
        k: "2026-10-01T00:00:00.000Z",
        id: "row-1",
      })
    ).toString("base64url");
    const tag = createHmac("sha256", KEY)
      .update(b64)
      .digest()
      .subarray(0, 16)
      .toString("base64url");

    expect(() => signer.decodeListCursor(`${b64}.${tag}`, page)).toThrow(
      /version unsupported/
    );
  });

  describe("pageWindow and buildCursorPageResponse", () => {
    const signer = signerOn({ path: "/admin/roles", filters: "F" });
    const query = {
      limit: 3,
      sort: "createdAt",
      sortDir: "desc" as const,
      sortPrismaField: "createdAt",
      sortNullable: false,
      tiebreaker: "id",
      orderBy: [{ createdAt: "desc" }, { id: "asc" }] as Array<
        Record<string, "asc" | "desc">
      >,
      where: { name: "x" },
    };
    const row = (id: string) => ({ id, createdAt: "2026-10-01T00:00:00.000Z" });
    const at = (id: string, direction: "next" | "prev") =>
      signer.encodeListCursor({
        sort: query.sort,
        sortDir: query.sortDir,
        sortValue: "2026-10-01T00:00:00.000Z",
        id,
        direction,
      });

    it("pages forward from the first page without a prevCursor", () => {
      const window = signer.pageWindow({ ...query, cursor: null });
      expect(window).toEqual({
        where: { name: "x" },
        orderBy: query.orderBy,
        direction: "next",
      });
      const page = signer.buildCursorPageResponse(
        { data: [row("a"), row("b"), row("c")], hasMore: true },
        { ...query, cursor: null },
        window
      );
      expect(page.prevCursor).toBeNull();
      expect(signer.decodeListCursor(page.nextCursor!, query)).toMatchObject({
        id: "c",
        p: "next",
      });
    });

    it("reverses the order to read a previous page", () => {
      const cursor = at("d", "prev");
      const window = signer.pageWindow({ ...query, cursor });
      expect(window.direction).toBe("prev");
      expect(window.orderBy).toEqual([{ createdAt: "asc" }, { id: "desc" }]);
    });

    it("puts a previous page's rows back in order and mints both cursors", () => {
      const cursor = at("d", "prev");
      const window = signer.pageWindow({ ...query, cursor });
      const page = signer.buildCursorPageResponse(
        { data: [row("c"), row("b"), row("a")], hasMore: true },
        { ...query, cursor },
        window
      );
      expect(page.data.map((r) => r.id)).toEqual(["a", "b", "c"]);
      expect(page.hasMore).toBe(true);
      expect(signer.decodeListCursor(page.prevCursor!, query)).toMatchObject({
        id: "a",
        p: "prev",
      });
      expect(signer.decodeListCursor(page.nextCursor!, query)).toMatchObject({
        id: "c",
        p: "next",
      });
    });

    it("gives the first page no prevCursor when read backward", () => {
      const cursor = at("d", "prev");
      const page = signer.buildCursorPageResponse(
        { data: [row("c"), row("b"), row("a")], hasMore: false },
        { ...query, cursor },
        signer.pageWindow({ ...query, cursor })
      );
      expect(page.prevCursor).toBeNull();
      expect(page.hasMore).toBe(true);
      expect(signer.decodeListCursor(page.nextCursor!, query)).toMatchObject({
        id: "c",
        p: "next",
      });
    });

    it("gives a page reached by a cursor a prevCursor at its first row", () => {
      const cursor = at("c", "next");
      const page = signer.buildCursorPageResponse(
        { data: [row("d"), row("e")], hasMore: false },
        { ...query, cursor },
        signer.pageWindow({ ...query, cursor })
      );
      expect(page.nextCursor).toBeNull();
      expect(signer.decodeListCursor(page.prevCursor!, query)).toMatchObject({
        id: "d",
        p: "prev",
      });
    });

    it("counts over the filters without the cursor, only when asked", () => {
      const cursor = at("c", "next");
      expect(
        signer.pageWindow({ ...query, cursor, includeTotal: true }).countWhere
      ).toEqual({ name: "x" });
      expect(
        signer.pageWindow({
          ...query,
          cursor: null,
          where: undefined,
          includeTotal: true,
        }).countWhere
      ).toEqual({});
      expect(
        signer.pageWindow({ ...query, cursor }).countWhere
      ).toBeUndefined();
    });

    it("answers total when asked, and refuses a read that counted none", () => {
      const window = signer.pageWindow({ ...query, cursor: null });
      const asked = { ...query, cursor: null, includeTotal: true };
      expect(
        signer.buildCursorPageResponse(
          { data: [row("a")], hasMore: false, total: 1 },
          asked,
          window
        ).total
      ).toBe(1);
      expect(() =>
        signer.buildCursorPageResponse(
          { data: [row("a")], hasMore: false },
          asked,
          window
        )
      ).toThrow("counted none");
    });

    it("leads an empty page read forward back to where its cursor stood", () => {
      const cursor = at("c", "next");
      const page = signer.buildCursorPageResponse(
        { data: [], hasMore: false },
        { ...query, cursor },
        signer.pageWindow({ ...query, cursor })
      );
      expect(page).toMatchObject({ hasMore: false, nextCursor: null });
      const prev = signer.decodeListCursor(page.prevCursor!, query);
      expect(prev).toMatchObject({ id: "c", p: "prev", i: true });
      expect(
        signer.pageWindow({ ...query, cursor: page.prevCursor }).where
      ).toEqual({
        AND: [
          { name: "x" },
          {
            OR: [
              { createdAt: { gt: "2026-10-01T00:00:00.000Z" } },
              { createdAt: "2026-10-01T00:00:00.000Z", id: { lte: "c" } },
            ],
          },
        ],
      });
    });

    it("says a page follows an empty page read backward, from its cursor's row", () => {
      const cursor = at("d", "prev");
      const page = signer.buildCursorPageResponse(
        { data: [], hasMore: false },
        { ...query, cursor },
        signer.pageWindow({ ...query, cursor })
      );
      expect(page).toMatchObject({ hasMore: true, prevCursor: null });
      expect(signer.decodeListCursor(page.nextCursor!, query)).toMatchObject({
        id: "d",
        p: "next",
        i: true,
      });
    });
  });

  it("normalizes the request path", () => {
    expect(requestPath("/admin/users/?limit=5")).toBe("/admin/users");
    expect(requestPath("/admin/users")).toBe("/admin/users");
    expect(requestPath("/")).toBe("/");
    expect(requestPath("//?x=1")).toBe("/");
    expect(requestPath("/a//")).toBe("/a");
  });

  it("normalizes a long run of slashes that is not at the end in linear time", () => {
    const path = `/a${"/".repeat(200_000)}b`;
    const started = performance.now();
    expect(requestPath(path)).toBe(path);
    expect(performance.now() - started).toBeLessThan(100);
  });
});
