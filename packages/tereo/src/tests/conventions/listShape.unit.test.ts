// @module-tag unit
// @module-tag platform
/**
 * Standard 5.15's list shape, checked over the bundled OpenAPI: every
 * collection GET answers `{ data, hasMore, limit, nextCursor, prevCursor }`
 * (with an optional `total`) and takes `limit`, `cursor`, `sort`, `sortDir`
 * and `includeTotal`. A GET is a collection when its 200 response is an
 * array, or an object with an array among its top-level properties
 * (`support/pure/openapiLists.ts`, which says why the others are not lists).
 * `listShape.test.ts` checks the running routes answer the shape.
 */
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";
import { readdirSync } from "fs";
import path from "path";
import {
  HIGH_VOLUME,
  NO_SORT,
  SINGLE_RESOURCES,
  SUMMARIES,
  collections,
  isArray,
  lists,
  okSchema,
  paramNames,
  properties,
  required,
  spec,
  typesOf,
} from "../support/pure/openapiLists.js";

const ROUTES = fileURLToPath(new URL("../../routes", import.meta.url));

describe("collection GETs", () => {
  it("are found", () => {
    // Guards against a detection that finds nothing.
    expect(lists.length).toBeGreaterThan(40);
  });

  it("answer { data, hasMore, limit, nextCursor, prevCursor, total? }", () => {
    const wrong = lists
      .filter(({ path: p, op }) => {
        const schema = okSchema(op);
        const props = properties(schema);
        const need = ["data", "hasMore", "limit", "nextCursor", "prevCursor"];
        return (
          isArray(schema) ||
          !isArray(props.data) ||
          !typesOf(props.hasMore).includes("boolean") ||
          !typesOf(props.limit).includes("integer") ||
          !typesOf(props.nextCursor).includes("string") ||
          // A forward-only list's prevCursor is always null.
          !typesOf(props.prevCursor).includes(
            p in NO_SORT ? "null" : "string"
          ) ||
          !typesOf(props.total).includes("integer") ||
          need.some((n) => !required(schema).includes(n)) ||
          // The page's one collection is `data`.
          Object.entries(props).some(([n, s]) => n !== "data" && isArray(s))
        );
      })
      .map(({ path: p }) => p);
    expect(wrong).toEqual([]);
  });

  it("take limit, cursor, sort, sortDir and includeTotal", () => {
    const missing = lists.flatMap(({ path: p, op, item }) => {
      const names = paramNames(op, item);
      return ["limit", "cursor", "sort", "sortDir", "includeTotal"]
        .filter((n) => !(p in NO_SORT && (n === "sort" || n === "sortDir")))
        .filter((n) => !names.includes(n))
        .map((n) => `${p} ${n}`);
    });
    expect(missing).toEqual([]);
  });

  it("say on the largest lists to ask for a total on the first page only", () => {
    const silent = HIGH_VOLUME.filter((p) => {
      const description = String(spec.paths[p]?.get?.description ?? "");
      return !/first\s+page\s+only/i.test(description);
    });
    expect(silent).toEqual([]);
  });

  it("list only exceptions that exist and hold arrays", () => {
    const listed = [
      ...Object.keys(SINGLE_RESOURCES),
      ...Object.keys(SUMMARIES),
      ...Object.keys(NO_SORT),
      ...HIGH_VOLUME,
    ];
    const stale = listed.filter((p) => !collections.some((c) => c.path === p));
    expect(stale).toEqual([]);
  });
});

interface Parser {
  safeParse(value: unknown): { success: boolean; data?: unknown };
}

const isParser = (value: unknown): value is Parser =>
  typeof (value as Parser | undefined)?.safeParse === "function";

describe("list query schemas", () => {
  // The code side of `includeTotal`: every list's query reads it. That each
  // list then answers `total` is enforced by `buildCursorPageResponse`,
  // which throws when asked for a total it was not given, and by each
  // list's own tests.
  it("read includeTotal on every list", async () => {
    const files = readdirSync(ROUTES, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith("schemas.ts"))
      .map((f) => path.join(ROUTES, f));
    const ignoring: string[] = [];
    let found = 0;
    for (const file of files) {
      const exports = (await import(file)) as Record<string, unknown>;
      for (const [name, schema] of Object.entries(exports)) {
        if (!isParser(schema)) continue;
        const parsed = schema.safeParse({});
        const data = parsed.data as { limit?: unknown } | undefined;
        if (!parsed.success || data?.limit === undefined) continue;
        if (name === "bulkRetrySchema") continue;
        found++;
        const asked = schema.safeParse({ includeTotal: "true" });
        const reads =
          asked.success &&
          (asked.data as { includeTotal?: unknown }).includeTotal === true;
        if (!reads) ignoring.push(`${path.relative(ROUTES, file)} ${name}`);
      }
    }
    expect(found).toBeGreaterThan(30);
    expect(ignoring).toEqual([]);
  });
});
