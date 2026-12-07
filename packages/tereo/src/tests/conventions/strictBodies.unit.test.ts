// @module-tag unit
// @module-tag platform
/**
 * Every /v1 request body refuses unknown fields: a field the route does not
 * declare is a 400, never silently dropped. Free-form maps (`z.record`) stay
 * open. /oauth and /scim bodies keep their RFCs and are not scanned.
 */
import { isStrictDeep } from "../support/pure/strictSchemas.js";
import { fileURLToPath, pathToFileURL } from "url";
import { readdirSync, readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import path from "path";
import { z } from "zod";

const V1 = fileURLToPath(new URL("../../routes/v1", import.meta.url));

/** Schemas read ahead of a strict one on the same body, with the reason. */
const PRE_READS: Record<string, string> = {
  CreateGroupScopeSchema:
    "reads organizationId to authorize, then CreateGroupSchema (strict) parses the whole body",
};

const controllerFiles = readdirSync(V1, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith("controllers.ts"))
  .map((f) => path.join(V1, f));

/** Maps each imported name to the relative module it comes from. */
const importsOf = (source: string): Map<string, string> => {
  const map = new Map<string, string>();
  for (const m of source.matchAll(
    /import\s*\{([^}]*)\}\s*from\s*"(\.[^"]*)"/g
  )) {
    for (const name of m[1].split(",")) {
      const local = name
        .trim()
        .split(/\s+as\s+/)
        .pop();
      if (local) map.set(local, m[2]);
    }
  }
  return map;
};

describe("isStrictDeep", () => {
  it("accepts a strict object", () => {
    expect(isStrictDeep(z.strictObject({ a: z.string() }))).toEqual({
      strict: true,
      path: "",
    });
  });

  it("rejects a plain object at the root", () => {
    expect(isStrictDeep(z.object({ a: z.string() }))).toEqual({
      strict: false,
      path: "",
    });
  });

  it("skips records", () => {
    const schema = z.strictObject({ m: z.record(z.string(), z.unknown()) });
    expect(isStrictDeep(schema).strict).toBe(true);
  });

  it("names a nested non-strict object", () => {
    const schema = z.strictObject({ o: z.object({ a: z.string() }) });
    expect(isStrictDeep(schema)).toEqual({ strict: false, path: "o" });
  });

  it("looks through wrappers, arrays and unions", () => {
    const schema = z.strictObject({
      list: z.array(z.union([z.strictObject({}), z.object({})])).optional(),
    });
    expect(isStrictDeep(schema).strict).toBe(false);
  });
});

describe("strict bodies", () => {
  it("every /v1 body schema refuses unknown fields", async () => {
    const failures: string[] = [];
    let checked = 0;
    for (const controllers of controllerFiles) {
      const source = readFileSync(controllers, "utf8");
      const idents = new Set(
        [...source.matchAll(/validateBody\(\s*(\w+)/g)].map((m) => m[1])
      );
      if (idents.size === 0) continue;
      const modules = importsOf(source);
      const rel = path.relative(V1, controllers);
      for (const ident of idents) {
        if (ident in PRE_READS) continue;
        checked++;
        const from = modules.get(ident);
        if (!from) {
          failures.push(`${rel}: ${ident} (not imported from a module)`);
          continue;
        }
        const file = path.resolve(path.dirname(controllers), from);
        const exports = (await import(
          pathToFileURL(file.replace(/\.js$/, ".ts")).href
        )) as Record<string, unknown>;
        if (!exports[ident]) {
          failures.push(`${rel}: ${ident} (not exported from ${from})`);
          continue;
        }
        const result = isStrictDeep(exports[ident]);
        if (!result.strict) {
          failures.push(`${rel}: ${ident} (${result.path || "root"})`);
        }
      }
    }
    expect(checked).toBeGreaterThan(50);
    expect(failures).toEqual([]);
  });
});
