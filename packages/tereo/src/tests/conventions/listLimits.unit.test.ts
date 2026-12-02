// @module-tag unit
// @module-tag platform
/**
 * Standard 5.15's paging rules, checked over every route schema and the
 * bundled OpenAPI: a list's `limit` defaults to 50 and is at most 200, and
 * every list response that has a `nextCursor` has a `prevCursor` beside it.
 */
import { readdirSync, readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";
import path from "path";

const ROUTES = fileURLToPath(new URL("../../routes", import.meta.url));
const OPENAPI = fileURLToPath(
  new URL("../../../openapi/bundled-openapi.yaml", import.meta.url)
);

/** Schemas with a `limit` that are not list queries, with the reason. */
const NOT_LISTS: Record<string, string> = {
  // How many failed deliveries one bulk-retry call re-queues.
  bulkRetrySchema: "a batch size, not a page size",
};

const schemaFiles = readdirSync(ROUTES, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith("schemas.ts"))
  .map((f) => path.join(ROUTES, f));

interface Parser {
  safeParse(value: unknown): { success: boolean; data?: unknown };
}

const isParser = (value: unknown): value is Parser =>
  typeof (value as Parser | undefined)?.safeParse === "function";

describe("list limits", () => {
  it("default to 50 and refuse more than 200 on every list query", async () => {
    const lists: string[] = [];
    for (const file of schemaFiles) {
      const exports = (await import(file)) as Record<string, unknown>;
      for (const [name, schema] of Object.entries(exports)) {
        if (!isParser(schema) || name in NOT_LISTS) continue;
        const parsed = schema.safeParse({});
        const limit = (parsed.data as { limit?: unknown } | undefined)?.limit;
        if (!parsed.success || limit === undefined) continue;
        const where = `${path.relative(ROUTES, file)} ${name}`;
        lists.push(where);
        expect(limit, where).toBe(50);
        expect(schema.safeParse({ limit: "200" }).success, where).toBe(true);
        expect(schema.safeParse({ limit: "201" }).success, where).toBe(false);
      }
    }
    // The walk found the lists, rather than nothing.
    expect(lists.length).toBeGreaterThan(20);
  });

  const spec = readFileSync(OPENAPI, "utf8").split("\n");

  it("are documented at most 200 in the OpenAPI", () => {
    const tooBig: string[] = [];
    spec.forEach((line, i) => {
      if (!/^\s*(- )?name: limit$/.test(line)) return;
      const block = spec.slice(i + 1, i + 12);
      const max = block
        .map((l) => /^\s+maximum: (\d+)$/.exec(l)?.[1])
        .find(Boolean);
      if (max !== undefined && Number(max) > 200) tooBig.push(`line ${i + 1}`);
    });
    expect(tooBig).toEqual([]);
  });

  it("put prevCursor beside every nextCursor in the OpenAPI", () => {
    const missing: string[] = [];
    spec.forEach((line, i) => {
      const indent = /^(\s+)nextCursor:$/.exec(line)?.[1];
      if (indent === undefined) return;
      // Siblings share the indent; the properties block ends at a shallower one.
      let j = i + 1;
      let found = false;
      for (; j < spec.length; j++) {
        const l = spec[j];
        if (l.trim() === "") continue;
        const depth = l.length - l.trimStart().length;
        if (depth < indent.length) break;
        if (l === `${indent}prevCursor:`) found = true;
      }
      // Search back too: prevCursor may come first.
      for (let k = i - 1; k >= 0 && !found; k--) {
        const l = spec[k];
        if (l.trim() === "") continue;
        const depth = l.length - l.trimStart().length;
        if (depth < indent.length) break;
        if (l === `${indent}prevCursor:`) found = true;
      }
      if (!found) missing.push(`line ${i + 1}`);
    });
    expect(missing).toEqual([]);
  });
});
