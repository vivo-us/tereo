// @module-tag unit
// @module-tag platform
/**
 * Every operation that takes `Idempotency-Key` can answer 409 with one of the
 * idempotency middleware's codes, whatever conflicts the operation documents
 * for itself, so its 409 schema must accept them.
 */
import { checkResponses } from "../support/pure/openapiConformance.js";
import { spec } from "../support/pure/openapiLists.js";
import { describe, expect, it } from "vitest";

const CODES = [
  "idempotency_key_reused",
  "idempotency_key_in_progress",
  "idempotency_response_not_stored",
];

type Node = Record<string, unknown>;

const takesIdempotencyKey = (operation: Node) =>
  ((operation.parameters ?? []) as Node[]).some(
    (p) =>
      String(p.$ref ?? "").endsWith("/IdempotencyKeyHeader") ||
      String(p.name ?? "").toLowerCase() === "idempotency-key"
  );

const operations = Object.entries(spec.paths).flatMap(([path, item]) =>
  Object.entries(item)
    .filter(
      ([method, op]) =>
        ["post", "put", "patch", "delete"].includes(method) &&
        takesIdempotencyKey(op)
    )
    .map(([method]) => ({ path, method }))
);

describe("the 409 of an operation taking Idempotency-Key", () => {
  it("finds the operations", () => {
    expect(operations.length).toBeGreaterThan(50);
  });

  it("accepts every idempotency conflict code", () => {
    // One call, so the spec's validators compile once.
    const findings = checkResponses(
      spec as never,
      operations.flatMap(({ path, method }) =>
        CODES.map((error) => ({
          method,
          route: path,
          status: 409,
          body: { error, error_description: "x", request_id: "r" },
        }))
      )
    ).map(
      (f) =>
        `${f.method.toUpperCase()} ${f.path}: ${f.kind} ${f.errors?.join("; ") ?? ""}`
    );
    expect(findings).toEqual([]);
  });
});
