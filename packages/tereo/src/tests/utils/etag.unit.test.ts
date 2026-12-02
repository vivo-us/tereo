// @module-tag unit
// @module-tag platform
import { etagOf, requireIfMatch } from "../../utils/etag.js";
import { describe, expect, it } from "vitest";
import {
  PreconditionFailedError,
  PreconditionRequiredError,
} from "../../utils/errors.js";

describe("etagOf", () => {
  it("is stable for the same representation, whatever its key order", () => {
    expect(etagOf({ a: 1, b: [1, { c: 2, d: 3 }] })).toBe(
      etagOf({ b: [1, { d: 3, c: 2 }], a: 1 })
    );
  });

  it("changes when a field changes", () => {
    expect(etagOf({ a: 1 })).not.toBe(etagOf({ a: 2 }));
  });

  it("is a quoted strong tag", () => {
    expect(etagOf({})).toMatch(/^"[A-Za-z0-9_-]{27}"$/);
  });
});

describe("requireIfMatch", () => {
  const tag = etagOf({ id: "x" });

  it("requires the header", () => {
    let thrown: unknown;
    try {
      requireIfMatch(undefined, tag);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(PreconditionRequiredError);
    expect(thrown).toMatchObject({
      statusCode: 428,
      code: "precondition_required",
    });
  });

  it("passes the current tag, or one of a list", () => {
    expect(() => requireIfMatch(tag, tag)).not.toThrow();
    expect(() => requireIfMatch(`"other", ${tag}`, tag)).not.toThrow();
  });

  it("refuses * like a missing header", () => {
    expect(() => requireIfMatch("*", tag)).toThrow(PreconditionRequiredError);
  });

  it("refuses a stale or weak tag", () => {
    expect(() => requireIfMatch(etagOf({ id: "y" }), tag)).toThrow(
      PreconditionFailedError
    );
    expect(() => requireIfMatch(`W/${tag}`, tag)).toThrow(
      PreconditionFailedError
    );
  });
});
