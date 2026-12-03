// @module-tag unit
// @module-tag platform
/**
 * Standard 5.15: a list's OpenAPI lists each filter it allows, and its
 * operators, as query parameters. The filters a list declares in code
 * (`createCursorQuerySchema`) are the truth; `npm run openapi:filters`
 * writes the parameters from them, and this holds the bundled spec to them,
 * so a filter added in code without the spec (or the reverse) fails here.
 */
import { deref, gets, lists, type Node } from "../support/pure/openapiLists.js";
import { declaredLists, filterParams } from "../support/pure/filterParams.js";
import { describe, expect, it } from "vitest";

const queryParams = (op: Node, item: Node): Node[] =>
  [
    ...((item.parameters as unknown[] | undefined) ?? []),
    ...((op.parameters as unknown[] | undefined) ?? []),
  ]
    .map(deref)
    .filter((p): p is Node => p?.in === "query");

const declared = await declaredLists(gets.map(({ path }) => path));

describe("list filters in the OpenAPI", () => {
  it("finds every list's declared filters", () => {
    expect(declared.length).toBeGreaterThan(40);
    expect(declared.filter((d) => d.path === null)).toEqual([]);
  });

  it("documents a filter or operator only where the list declares it", () => {
    const byPath = new Map(declared.map((d) => [d.path, d.filters]));
    const wrong: string[] = [];
    // Lists only: a facets or single-entry read takes `filter[organizationId]`
    // as a scope, not as a list's filter.
    for (const { path, op, item } of lists) {
      const params = queryParams(op, item).filter((p) =>
        String(p.name).startsWith("filter[")
      );
      if (params.length === 0) continue;
      const filters = byPath.get(path);
      if (!filters) {
        wrong.push(`${path} documents filters its list does not declare`);
        continue;
      }
      const expected = new Map(
        filterParams(filters).map((p) => [p.name, p.schema])
      );
      for (const p of params) {
        const schema = expected.get(String(p.name));
        if (!schema) {
          wrong.push(`${path}: ${String(p.name)} is not declared`);
        } else if (String(p.name).endsWith("_op")) {
          const documented = (p.schema as Node | undefined)?.enum;
          if (JSON.stringify(documented) !== JSON.stringify(schema.enum)) {
            wrong.push(`${path}: ${String(p.name)} lists other operators`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it("documents every declared filter, operator and range bound", () => {
    const missing: string[] = [];
    for (const { path, filters } of declared) {
      const entry = gets.find((g) => g.path === path);
      if (!entry) {
        missing.push(`${path} has no GET`);
        continue;
      }
      const names = new Set(
        queryParams(entry.op, entry.item).map((p) => String(p.name))
      );
      for (const { name } of filterParams(filters)) {
        if (!names.has(name)) missing.push(`${path}: ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("leaves no placeholder parameter", () => {
    const placeholders = gets.flatMap(({ path, op, item }) =>
      queryParams(op, item)
        .map((p) => String(p.name))
        .filter((name) => /^filter\[field(_op)?\]$/.test(name))
        .map((name) => `${path}: ${name}`)
    );
    expect(placeholders).toEqual([]);
  });

  it("has a declaration for every list that documents filters", () => {
    const documenting = lists.filter(({ op, item }) =>
      queryParams(op, item).some((p) => String(p.name).startsWith("filter["))
    );
    const paths = new Set(declared.map((d) => d.path));
    expect(
      documenting.map(({ path }) => path).filter((p) => !paths.has(p))
    ).toEqual([]);
  });
});
