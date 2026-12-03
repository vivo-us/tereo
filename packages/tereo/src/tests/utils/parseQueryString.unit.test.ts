// @module-tag unit
// @module-tag platform
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  atPath,
  buildCursorWhere,
  createCursorQuerySchema,
  filterHash,
  orderByFor,
  valueAtPath,
  type DecodedCursor,
} from "../../utils/parseQueryString.js";

const schema = createCursorQuerySchema({
  filters: {
    createdAt: { operators: ["gte", "lte"], schema: z.coerce.date() },
    name: {
      operators: ["equals", "contains", "startsWith", "endsWith"],
      schema: z.string(),
    },
    active: { operators: ["equals"], schema: z.boolean() },
  },
  sortFields: { createdAt: "createdAt" },
  defaultSort: "createdAt",
});

const where = (query: Record<string, unknown>) => schema.parse(query).where;

const A = "2026-01-01T00:00:00.000Z";

const B = "2026-02-01T00:00:00.000Z";

const range = { createdAt: { gte: new Date(A), lte: new Date(B) } };

describe("parseQueryString filters", () => {
  it("merges _gte and _lte suffixes in either order", () => {
    expect(
      where({ "filter[createdAt_gte]": A, "filter[createdAt_lte]": B })
    ).toEqual(range);
    expect(
      where({ "filter[createdAt_lte]": B, "filter[createdAt_gte]": A })
    ).toEqual(range);
  });

  it("refuses a range operator as an _op value", () => {
    for (const op of ["gte", "lte", "gt", "lt"]) {
      expect(() =>
        where({ "filter[createdAt]": A, "filter[createdAt_op]": op })
      ).toThrow(/range/i);
    }
  });

  it("adds a clause for each repeat of a range key", () => {
    expect(where({ "filter[createdAt_gte]": [A, B] })).toEqual({
      createdAt: { gte: new Date(A) },
      AND: [{ createdAt: { gte: new Date(B) } }],
    });
    expect(() => where({ "filter[createdAt_gte]": [A, "nope"] })).toThrow();
  });

  it("refuses a query on a list with no filters", () => {
    const bare = createCursorQuerySchema({
      sortFields: { id: "id" },
      defaultSort: "id",
    });
    expect(bare.parse({ limit: "5" }).where).toBeUndefined();
    expect(() => bare.parse({ "filter[name]": "x" })).toThrow(/not allowed/);
    expect(() => bare.parse({ "filter[name_op]": "equals" })).toThrow(
      /not allowed/
    );
  });

  it("refuses an _op key with an unknown field or no value beside it", () => {
    expect(() => where({ "filter[bogus_op]": "equals" })).toThrow(
      /not allowed/
    );
    expect(() => where({ "filter[name_op]": "contains" })).toThrow(/needs/);
    expect(() => where({ "filter[name_gte_op]": "contains" })).toThrow(
      /not allowed/
    );
    expect(
      where({ "filter[name]": "x", "filter[name_op]": "contains" })
    ).toEqual({ name: { contains: "x", mode: "insensitive" } });
  });

  it("never folds a case-insensitive clause into another", () => {
    expect(
      where({
        "filter[name]": ["x", "y"],
        "filter[name_op]": ["equals", "contains"],
      })
    ).toEqual({
      name: { equals: "x" },
      AND: [{ name: { contains: "y", mode: "insensitive" } }],
    });
  });

  it("refuses a filter named after an Object member as a validation issue", () => {
    for (const key of [
      "filter[constructor]",
      "filter[toString]",
      "filter[__proto__]",
      "filter[constructor_gte]",
    ]) {
      const parse = () => schema.safeParse({ [key]: "x" });
      expect(parse, key).not.toThrow();
      expect(parse().success, key).toBe(false);
    }
  });

  it("matches a text filter against the words true and false", () => {
    expect(where({ "filter[name]": "true" })).toEqual({
      name: { equals: "true" },
    });
    expect(
      where({ "filter[name]": "false", "filter[name_op]": "contains" })
    ).toEqual({ name: { contains: "false", mode: "insensitive" } });
  });

  it("turns true and false into booleans for a boolean filter only", () => {
    expect(where({ "filter[active]": "false" })).toEqual({
      active: { equals: false },
    });
    expect(schema.safeParse({ "filter[active]": "yes" }).success).toBe(false);
  });

  it("escapes LIKE wildcards in contains, startsWith and endsWith", () => {
    for (const op of ["contains", "startsWith", "endsWith"]) {
      expect(
        where({ "filter[name]": "a_b%c\\d", "filter[name_op]": op })
      ).toEqual({ name: { [op]: "a\\_b\\%c\\\\d", mode: "insensitive" } });
    }
    expect(where({ "filter[name]": "a_b%" })).toEqual({
      name: { equals: "a_b%" },
    });
  });
});

describe("parseQueryString caps", () => {
  const capped = createCursorQuerySchema({
    filters: {
      name: { operators: ["equals", "in"], schema: z.string() },
      key: {
        operators: ["equals"],
        schema: z.string(),
        maxValueLength: 1024,
      },
      createdAt: { operators: ["gte"], schema: z.string() },
    },
    sortFields: { createdAt: "createdAt" },
    defaultSort: "createdAt",
  });
  const ok = (query: Record<string, unknown>) =>
    capped.safeParse(query).success;

  it("caps a filter value at 500 characters unless the filter allows more", () => {
    expect(ok({ "filter[name]": "a".repeat(500) })).toBe(true);
    expect(ok({ "filter[name]": "a".repeat(501) })).toBe(false);
    expect(ok({ "filter[createdAt_gte]": "a".repeat(501) })).toBe(false);
    expect(ok({ "filter[key]": "a".repeat(1024) })).toBe(true);
    expect(ok({ "filter[key]": "a".repeat(1025) })).toBe(false);
  });

  it("caps each value of an in list, and the list at 100 values", () => {
    const list = (n: number, len = 1) =>
      Array.from({ length: n }, () => "a".repeat(len)).join(",");
    const inFilter = (value: string) => ({
      "filter[name]": value,
      "filter[name_op]": "in",
    });
    expect(ok(inFilter(list(100)))).toBe(true);
    expect(ok(inFilter(list(101)))).toBe(false);
    expect(ok(inFilter(list(2, 501)))).toBe(false);
  });

  it("caps a repeated filter at 20 clauses", () => {
    const repeated = (n: number) => ({
      "filter[name]": Array.from({ length: n }, (_, i) => `v${i}`),
    });
    expect(ok(repeated(20))).toBe(true);
    expect(ok(repeated(21))).toBe(false);
  });
});

describe("buildCursorWhere", () => {
  const cursor = (
    d: "asc" | "desc",
    k: unknown,
    p: "next" | "prev"
  ): DecodedCursor => ({ v: 3, kv: 1, s: "n", d, k, id: "m", p });

  it("reads forward past the cursor's row", () => {
    expect(buildCursorWhere(cursor("asc", 5, "next"), "n", "id")).toEqual({
      OR: [{ n: { gt: 5 } }, { n: 5, id: { gt: "m" } }],
    });
  });

  it("reads backward before the cursor's row, ascending", () => {
    expect(buildCursorWhere(cursor("asc", 5, "prev"), "n", "id")).toEqual({
      OR: [{ n: { lt: 5 } }, { n: 5, id: { lt: "m" } }],
    });
  });

  it("reads backward descending, NULLs first", () => {
    expect(
      buildCursorWhere(cursor("desc", 5, "prev"), "n", "id", true)
    ).toEqual({
      OR: [{ n: { gt: 5 } }, { n: 5, id: { lt: "m" } }, { n: null }],
    });
  });

  it("reads backward from a NULL ascending, through every non-NULL row", () => {
    expect(buildCursorWhere(cursor("asc", null, "prev"), "n", "id")).toEqual({
      OR: [{ n: null, id: { lt: "m" } }, { n: { not: null } }],
    });
  });

  it("reads backward when the sort field is the tie-breaker", () => {
    expect(buildCursorWhere(cursor("asc", "k", "prev"), "id", "id")).toEqual({
      id: { lt: "k" },
    });
    expect(buildCursorWhere(cursor("desc", "k", "prev"), "id", "id")).toEqual({
      id: { gt: "k" },
    });
  });

  it.each([
    ["forward", "next", { OR: [{ n: { gt: 5 } }, { n: 5, id: { gte: "m" } }] }],
    [
      "backward",
      "prev",
      { OR: [{ n: { lt: 5 } }, { n: 5, id: { lte: "m" } }] },
    ],
  ] as const)(
    "reads %s from an inclusive cursor's own row on",
    (_name, p, where) => {
      expect(
        buildCursorWhere({ ...cursor("asc", 5, p), i: true }, "n", "id")
      ).toEqual(where);
    }
  );

  it("reads an inclusive cursor's row when the sort is the tie-breaker", () => {
    expect(
      buildCursorWhere({ ...cursor("desc", "k", "next"), i: true }, "id", "id")
    ).toEqual({ id: { lte: "k" } });
  });
});

describe("includeTotal", () => {
  it("is read strictly, on every list", () => {
    expect(schema.parse({}).includeTotal).toBe(false);
    expect(schema.parse({ includeTotal: "true" }).includeTotal).toBe(true);
    expect(schema.parse({ includeTotal: "false" }).includeTotal).toBe(false);
    expect(schema.safeParse({ includeTotal: "yes" }).success).toBe(false);
  });
});

describe("a sort field on a related row", () => {
  const nested = createCursorQuerySchema({
    sortFields: { email: "user.email" },
    defaultSort: "email",
    defaultDir: "asc",
  });

  it("orders by the nested field, then id", () => {
    expect(nested.parse({}).orderBy).toEqual([
      { user: { email: "asc" } },
      { id: "asc" },
    ]);
    expect(
      orderByFor(
        {
          orderBy: [],
          sortPrismaField: "user.email",
          sortDir: "asc",
          tiebreaker: "id",
        },
        "prev"
      )
    ).toEqual([{ user: { email: "desc" } }, { id: "desc" }]);
  });

  it("reads past the cursor's row through the relation", () => {
    expect(
      buildCursorWhere(
        { v: 3, kv: 1, s: "email", d: "asc", k: "b@x", id: "m", p: "next" },
        "user.email",
        "id"
      )
    ).toEqual({
      OR: [
        { user: { email: { gt: "b@x" } } },
        { user: { email: "b@x" }, id: { gt: "m" } },
      ],
    });
  });

  it("reads a row's value at the path", () => {
    expect(valueAtPath({ user: { email: "a@x" } }, "user.email")).toBe("a@x");
    expect(valueAtPath({ user: null }, "user.email")).toBeUndefined();
    expect(atPath("a.b", 1)).toEqual({ a: { b: 1 } });
  });
});

describe("filterHash", () => {
  it("ignores paging parameters, empty values and key order", () => {
    expect(
      filterHash({
        a: "1",
        b: "2",
        limit: "5",
        cursor: "x",
        sort: "name",
        sortDir: "asc",
        includeTotal: "true",
        c: "",
        d: undefined,
      })
    ).toBe(filterHash({ b: "2", a: "1" }));
  });

  it("changes with a filter's value", () => {
    expect(filterHash({ a: "1" })).not.toBe(filterHash({ a: "2" }));
  });

  it("tells a repeated value from a single one", () => {
    expect(filterHash({ a: ["1", "2"] })).not.toBe(filterHash({ a: "1" }));
  });

  it("tells a filter from no filter", () => {
    expect(filterHash({ a: "1" })).not.toBe(filterHash({}));
  });
});
