// @module-tag unit
// @module-tag platform
import { createCursorQuerySchema } from "../../utils/parseQueryString.js";
import { ValidationError } from "../../utils/errors.js";
import { describe, expect, it } from "vitest";
import type { Request } from "express";
import { z } from "zod";
import {
  declareQueryKeys,
  refuseBody,
  refuseQuery,
  validateBody,
  validateParams,
  validateQuery,
} from "../../utils/validateReq.js";

const UPPER = "019A6F3E-8C1D-7ABC-9DEF-0123456789AB";
const LOWER = UPPER.toLowerCase();

const req = (part: Partial<Request>) => part as Request;

describe("validateParams, validateQuery, validateBody", () => {
  it("returns a UUID param in lower case and leaves other strings alone", () => {
    const schema = z.object({ id: z.guid(), name: z.string() });
    expect(
      validateParams(schema, req({ params: { id: UPPER, name: UPPER } }))
    ).toEqual({ id: LOWER, name: UPPER });
  });

  it("lower-cases a z.uuid() as it does a z.guid()", () => {
    const schema = z.object({ id: z.uuid() });
    expect(validateParams(schema, req({ params: { id: UPPER } }))).toEqual({
      id: LOWER,
    });
  });

  it("lower-cases UUIDs in a query, through optional and union", () => {
    const schema = z.object({
      versionId: z.guid().optional(),
      organizationId: z.union([z.literal("global"), z.guid()]).optional(),
      scope: z.union([z.literal("global"), z.guid()]),
    });
    expect(
      validateQuery(
        schema,
        req({
          query: { versionId: UPPER, organizationId: UPPER, scope: "global" },
        })
      )
    ).toEqual({ versionId: LOWER, organizationId: LOWER, scope: "global" });
  });

  it("lower-cases UUIDs in a body, through arrays, nested objects and nullable", () => {
    const schema = z
      .object({
        ids: z.array(z.guid()).max(10),
        owner: z.object({ userId: z.guid().nullish() }),
        missing: z.guid().optional(),
        none: z.guid().nullable(),
        label: z.string(),
      })
      .strict();
    expect(
      validateBody(
        schema,
        req({
          body: {
            ids: [UPPER, LOWER],
            owner: { userId: UPPER },
            none: null,
            label: UPPER,
          },
        })
      )
    ).toEqual({
      ids: [LOWER, LOWER],
      owner: { userId: LOWER },
      none: null,
      label: UPPER,
    });
  });

  describe("unknown query keys", () => {
    const schema = z.object({ a: z.string().optional() });

    it("rejects a query key no schema declares", () => {
      let error: unknown;
      try {
        validateQuery(schema, req({ query: { a: "1", zz: "2" } }));
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(ValidationError);
      expect(error).toMatchObject({
        code: "invalid_request",
        details: {
          issues: [{ path: "zz", message: "Unknown query parameter" }],
        },
      });
    });

    it("accepts keys declared by a sibling, and returns only the schema's own", () => {
      expect(
        validateQuery(schema, req({ query: { a: "1", zz: "2" } }), {
          siblings: [z.object({ zz: z.string() })],
        })
      ).toEqual({ a: "1" });
    });

    it("still rejects a key that no sibling declares either", () => {
      expect(() =>
        validateQuery(schema, req({ query: { a: "1", yy: "2" } }), {
          siblings: [z.object({ zz: z.string() })],
        })
      ).toThrow(
        expect.objectContaining({
          details: {
            issues: [{ path: "yy", message: "Unknown query parameter" }],
          },
        })
      );
    });

    it("accepts keys and key prefixes a schema declares for itself", () => {
      const reads = declareQueryKeys(z.object({}), {
        keys: ["sort"],
        prefixes: ["filter["],
      });
      expect(
        validateQuery(
          reads,
          req({ query: { sort: "a", "filter[x]": "1", "filter[y][in]": "2" } })
        )
      ).toEqual({});
      expect(() =>
        validateQuery(reads, req({ query: { filters: "1" } }))
      ).toThrow(/filters: Unknown query parameter/);
      expect(() =>
        validateQuery(reads, req({ query: { "other[x]": "1" } }))
      ).toThrow(/other\[x\]: Unknown query parameter/);
    });

    it.each([
      ["optional", z.object({ a: z.string() }).optional()],
      ["nullable", z.object({ a: z.string() }).nullable()],
      ["default", z.object({ a: z.string() }).default({ a: "x" })],
      ["readonly", z.object({ a: z.string() }).readonly()],
      [
        "pipe",
        z
          .object({ a: z.string() })
          .transform((v) => v)
          .pipe(z.object({ a: z.string() })),
      ],
      [
        "union",
        z.union([z.object({ a: z.string() }), z.object({ b: z.string() })]),
      ],
    ])("reads declared keys through %s", (_name, wrapped) => {
      expect(() =>
        validateQuery(wrapped, req({ query: { a: "1" } }))
      ).not.toThrow();
      expect(() => validateQuery(wrapped, req({ query: { zz: "1" } }))).toThrow(
        /zz: Unknown query parameter/
      );
    });

    it("reads both sides of an intersection", () => {
      const both = z.intersection(
        z.object({ a: z.string() }),
        z.object({ b: z.string() })
      );
      expect(validateQuery(both, req({ query: { a: "1", b: "2" } }))).toEqual({
        a: "1",
        b: "2",
      });
    });

    it("accepts paging and filter keys on a cursor schema", () => {
      const list = createCursorQuerySchema({
        filters: { name: { operators: ["equals"], schema: z.string() } },
        sortFields: { createdAt: "createdAt" },
        defaultSort: "createdAt",
      });
      expect(() =>
        validateQuery(
          list,
          req({
            query: {
              limit: "5",
              cursor: "x",
              includeTotal: "true",
              "filter[name]": "a",
            },
          })
        )
      ).not.toThrow();
      expect(() =>
        validateQuery(list, req({ query: { "filter[nope]": "a" } }))
      ).toThrow(ValidationError);
      expect(() => validateQuery(list, req({ query: { page: "2" } }))).toThrow(
        /Unknown query parameter/
      );
    });

    it("ignores unknown keys when asked, leaving them out of the result", () => {
      expect(
        validateQuery(schema, req({ query: { a: "1", zz: "2" } }), {
          unknownKeys: "ignore",
        })
      ).toEqual({ a: "1" });
    });
  });
});

describe("refuseQuery and refuseBody", () => {
  it("refuseQuery names every key, and accepts those a schema declares", () => {
    expect(() => refuseQuery(req({ query: {} }))).not.toThrow();
    expect(() => refuseQuery(req({ query: { a: "1", b: "2" } }))).toThrow(
      expect.objectContaining({
        details: {
          issues: [
            { path: "a", message: "Unknown query parameter" },
            { path: "b", message: "Unknown query parameter" },
          ],
        },
      })
    );
    expect(() =>
      refuseQuery(req({ query: { a: "1" } }), z.object({ a: z.string() }))
    ).not.toThrow();
  });

  it("refuseBody passes an absent or empty body and names every field otherwise", () => {
    expect(() => refuseBody(req({ body: undefined }))).not.toThrow();
    expect(() => refuseBody(req({ body: {} }))).not.toThrow();
    expect(() => refuseBody(req({ body: { reason: "x", n: 1 } }))).toThrow(
      expect.objectContaining({
        code: "invalid_request",
        details: {
          issues: [
            { path: "reason", message: "Unknown field" },
            { path: "n", message: "Unknown field" },
          ],
        },
      })
    );
    expect(() => refuseBody(req({ body: [1] }))).toThrow(ValidationError);
  });
});
