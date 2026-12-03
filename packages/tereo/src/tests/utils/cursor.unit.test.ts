// @module-tag unit
// @module-tag platform
import type { DecodedCursor } from "../../utils/cursorSigner.js";
import { pageLoadedRows } from "../../utils/cursor.js";
import { describe, expect, it } from "vitest";

type Row = { id: string; at: Date | null };

const rows: Row[] = [
  { id: "a", at: new Date("2026-10-02T00:00:00Z") },
  { id: "b", at: null },
  { id: "c", at: new Date("2026-10-01T00:00:00Z") },
  { id: "d", at: new Date("2026-10-02T00:00:00Z") },
  { id: "e", at: null },
];

const query = (sortDir: "asc" | "desc") => ({
  cursor: "x",
  sort: "at",
  sortDir,
  sortPrismaField: "at",
  tiebreaker: "id",
  limit: 10,
});

/** A cursor as `pageWindow` decodes it: a date travels as its ISO string. */
const cursor = (
  sortDir: "asc" | "desc",
  p: "next" | "prev",
  row: Row,
  i?: true
): DecodedCursor => ({
  v: 3,
  kv: 1,
  s: "at",
  d: sortDir,
  p,
  k: row.at === null ? null : row.at.toISOString(),
  id: row.id,
  ...(i && { i }),
});

const ids = (result: { data: Row[] }) => result.data.map((r) => r.id);
const byId = (id: string) => rows.find((r) => r.id === id)!;

describe("pageLoadedRows", () => {
  it.each([
    ["asc", ["c", "a", "d", "b", "e"]],
    ["desc", ["b", "e", "a", "d", "c"]],
  ] as const)(
    "orders %s with NULLs where Postgres puts them, ties by id",
    (sortDir, order) => {
      expect(
        ids(pageLoadedRows(rows, query(sortDir), { direction: "next" }))
      ).toEqual(order);
    }
  );

  it.each([
    ["asc", "next", "a", ["d", "b", "e"]],
    ["asc", "prev", "d", ["a", "c"]],
    ["asc", "next", "b", ["e"]],
    ["asc", "prev", "b", ["d", "a", "c"]],
    ["desc", "next", "e", ["a", "d", "c"]],
    ["desc", "next", "a", ["d", "c"]],
    ["desc", "prev", "a", ["e", "b"]],
  ] as const)(
    "reads %s %s from row %s past a date cursor",
    (sortDir, p, from, expected) => {
      expect(
        ids(
          pageLoadedRows(rows, query(sortDir), {
            direction: p,
            cursor: cursor(sortDir, p, byId(from)),
          })
        )
      ).toEqual(expected);
    }
  );

  it("reads an inclusive cursor's own row too", () => {
    expect(
      ids(
        pageLoadedRows(rows, query("asc"), {
          direction: "next",
          cursor: cursor("asc", "next", byId("a"), true),
        })
      )
    ).toEqual(["a", "d", "b", "e"]);
  });
});
