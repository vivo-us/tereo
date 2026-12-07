// @module-tag unit
// @module-tag platform
/**
 * Every /v1 request body refuses unknown fields: a field the route does not
 * declare is a 400, never silently dropped. Free-form maps (`z.record`) stay
 * open. /oauth and /scim bodies keep their RFCs and are not scanned.
 */
import { fileURLToPath, pathToFileURL } from "url";
import { readdirSync, readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import path from "path";
import { z } from "zod";
import {
  bodySchemaNames,
  isStrictDeep,
} from "../support/pure/strictSchemas.js";

const V1 = fileURLToPath(new URL("../../routes/v1", import.meta.url));

/**
 * Schemas read ahead of a strict one on the same body, keyed by
 * `<file under routes/v1>:<schema name>`, with the reason.
 */
const PRE_READS: Record<string, string> = {
  "admin/groups/controllers.ts:CreateGroupScopeSchema":
    "reads organizationId to authorize, then CreateGroupSchema (strict) parses the whole body",
};

// Handlers live in controllers.ts; route-local middleware may read a body too.
const handlerFiles = readdirSync(V1, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith("controllers.ts") || f.endsWith("middleware.ts"))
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

  it("accepts a strict object extended with more fields, and refuses a loose one", () => {
    const base = z.strictObject({ a: z.string() });
    expect(isStrictDeep(base.extend({ b: z.string() })).strict).toBe(true);
    expect(
      isStrictDeep(z.object({ a: z.string() }).extend({ b: z.string() })).strict
    ).toBe(false);
  });

  it("refuses passthrough and loose objects", () => {
    expect(isStrictDeep(z.object({}).passthrough()).strict).toBe(false);
    expect(isStrictDeep(z.looseObject({})).strict).toBe(false);
    expect(isStrictDeep(z.object({}).strip()).strict).toBe(false);
  });

  it("checks every member of a discriminated union, naming nothing but the failing shape", () => {
    const strictMember = z.strictObject({ kind: z.literal("a") });
    const looseMember = z.object({ kind: z.literal("b") });
    expect(
      isStrictDeep(z.discriminatedUnion("kind", [strictMember, strictMember]))
        .strict
    ).toBe(true);
    expect(
      isStrictDeep(z.discriminatedUnion("kind", [strictMember, looseMember]))
        .strict
    ).toBe(false);
  });

  it("checks both sides of an intersection", () => {
    const strict = z.strictObject({ a: z.string() });
    const loose = z.object({ b: z.string() });
    expect(isStrictDeep(z.intersection(strict, strict)).strict).toBe(true);
    expect(isStrictDeep(z.intersection(strict, loose)).strict).toBe(false);
    expect(isStrictDeep(z.intersection(loose, strict)).strict).toBe(false);
  });

  it("checks both ends of a pipe", () => {
    const strict = z.strictObject({ a: z.string() });
    const loose = z.object({ a: z.string() });
    expect(isStrictDeep(strict.pipe(strict)).strict).toBe(true);
    expect(isStrictDeep(loose.pipe(strict)).strict).toBe(false);
    expect(isStrictDeep(strict.pipe(loose)).strict).toBe(false);
    // A transform between them is no object at all.
    expect(isStrictDeep(strict.transform((v) => v)).strict).toBe(true);
  });

  it("looks through wrappers, arrays and unions", () => {
    const schema = z.strictObject({
      list: z.array(z.union([z.strictObject({}), z.object({})])).optional(),
    });
    expect(isStrictDeep(schema).strict).toBe(false);
  });
});

describe("bodySchemaNames", () => {
  it("finds validateBody, parse and safeParse on the request body", () => {
    const source = `
      validateBody(AlphaSchema, req);
      const a = BetaSchema.parse(req.body);
      const b = GammaSchema.safeParse(req.body);
      DeltaSchema.parse(req.query);
    `;
    expect([...bodySchemaNames(source)].sort()).toEqual([
      "AlphaSchema",
      "BetaSchema",
      "GammaSchema",
    ]);
  });
});

describe("strict bodies", () => {
  it("every /v1 body schema refuses unknown fields", async () => {
    const failures: string[] = [];
    let checked = 0;
    for (const controllers of handlerFiles) {
      const source = readFileSync(controllers, "utf8");
      const idents = bodySchemaNames(source);
      if (idents.size === 0) continue;
      const modules = importsOf(source);
      const rel = path.relative(V1, controllers);
      for (const ident of idents) {
        if (`${rel}:${ident}` in PRE_READS) continue;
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
