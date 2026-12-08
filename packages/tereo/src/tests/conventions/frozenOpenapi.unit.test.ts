// @module-tag unit
// @module-tag platform
/**
 * The /v1 contract is frozen (rule A): the bundled OpenAPI may grow but not
 * lose or tighten what `openapi/frozen/v1.yaml` records. The compare is
 * proven over small inline specs, one per rule, then run on the real pair.
 */
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";
import { readFileSync } from "fs";
import { parse } from "yaml";
import {
  compareOpenapi,
  compareSchemas,
} from "../support/pure/contractCompare.js";

const read = (p: string) =>
  parse(readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8"), {
    maxAliasCount: -1,
  });

type Json = Record<string, unknown>;

/** A spec the test edits in place after building it. */
type Editable = { paths: Record<string, Record<string, Record<string, Json>>> };

const obj = (properties: Json, extra: Json = {}): Json => ({
  type: "object",
  properties,
  ...extra,
});

/** A spec with one GET, a body-less request and one response schema. */
const withResponse = (
  schema: Json,
  components: Json = {},
  status = "200"
): Json => ({
  paths: {
    "/v1/things": {
      get: {
        responses: {
          [status]: {
            description: "ok",
            content: { "application/json": { schema } },
          },
        },
      },
    },
  },
  components: { schemas: components },
});

/** A spec with one POST taking `schema` and optional query parameters. */
const withRequest = (
  schema: Json,
  parameters: Json[] = [],
  components: Json = {}
): Json => ({
  paths: {
    "/v1/things": {
      post: {
        parameters,
        requestBody: { content: { "application/json": { schema } } },
        responses: { "201": { description: "made" } },
      },
    },
  },
  components: { schemas: components },
});

const compare = (frozen: Json, current: Json) =>
  compareOpenapi(frozen, current);

const str = { type: "string" };
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const query = (name: string, required = false) => ({
  name,
  in: "query",
  required,
  schema: str,
});

describe("rule A over inline specs", () => {
  it("passes an unchanged spec", () => {
    const spec = withResponse(obj({ id: str }));
    expect(compare(spec, structuredClone(spec))).toEqual([]);
  });

  it("fails a removed path", () => {
    expect(compare(withResponse(str), { paths: {} })).toEqual([
      "/v1/things: path removed",
    ]);
  });

  it("fails a removed operation", () => {
    const current = { paths: { "/v1/things": { post: {} } } };
    expect(compare(withResponse(str), current)).toEqual([
      "GET /v1/things: operation removed",
    ]);
  });

  it("fails a removed response status", () => {
    expect(compare(withResponse(str), withResponse(str, {}, "201"))).toEqual([
      "GET /v1/things: response 200 removed",
    ]);
  });

  it("fails a removed response property", () => {
    const out = compare(
      withResponse(obj({ id: str, name: str })),
      withResponse(obj({ id: str }))
    );
    expect(out).toEqual([
      "GET /v1/things response 200 application/json.name: property removed",
    ]);
  });

  it("fails a removed response property behind a $ref", () => {
    const out = compare(
      withResponse(ref("Thing"), { Thing: obj({ id: str, name: str }) }),
      withResponse(ref("Thing"), { Thing: obj({ id: str }) })
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toContain(".name: property removed");
  });

  it("fails a removed response property behind allOf", () => {
    const out = compare(
      withResponse(
        { allOf: [ref("A"), ref("B")] },
        { A: obj({ a: str }), B: obj({ b: str }) }
      ),
      withResponse({ allOf: [ref("A")] }, { A: obj({ a: str }) })
    );
    expect(out.join()).toContain(".b: property removed");
  });

  it("fails a changed property type", () => {
    const out = compare(
      withResponse(obj({ n: { type: "integer" } })),
      withResponse(obj({ n: str }))
    );
    expect(out.join()).toContain('type "string" is new in the response');
  });

  it("fails a response that starts to return null", () => {
    const out = compare(
      withResponse(obj({ n: str })),
      withResponse(obj({ n: { type: ["string", "null"] } }))
    );
    expect(out.join()).toContain('type "null" is new in the response');
  });

  it("fails a request that stops accepting a type", () => {
    const out = compare(
      withRequest(obj({ n: { type: ["string", "null"] } })),
      withRequest(obj({ n: str }))
    );
    expect(out.join()).toContain('type "null" no longer accepted');
  });

  it("fails a new required request property", () => {
    const out = compare(
      withRequest(obj({ a: str })),
      withRequest(obj({ a: str, b: str }, { required: ["b"] }))
    );
    expect(out.join()).toContain(".b: now required");
  });

  it("fails an optional request property becoming required", () => {
    const out = compare(
      withRequest(obj({ a: str })),
      withRequest(obj({ a: str }, { required: ["a"] }))
    );
    expect(out.join()).toContain(".a: now required");
  });

  it("fails a removed request property", () => {
    const out = compare(
      withRequest(obj({ a: str, b: str })),
      withRequest(obj({ a: str }))
    );
    expect(out.join()).toContain(".b: property removed");
  });

  it("fails a new required query parameter", () => {
    const body = obj({ a: str });
    expect(
      compare(withRequest(body), withRequest(body, [query("q", true)]))
    ).toEqual(["POST /v1/things: new required parameter query q"]);
  });

  it("fails an optional query parameter becoming required", () => {
    const body = obj({ a: str });
    expect(
      compare(
        withRequest(body, [query("q")]),
        withRequest(body, [query("q", true)])
      )
    ).toEqual(["POST /v1/things: parameter query q is now required"]);
  });

  it("fails a removed query parameter", () => {
    const body = obj({ a: str });
    expect(compare(withRequest(body, [query("q")]), withRequest(body))).toEqual(
      ["POST /v1/things: parameter query q removed"]
    );
  });

  it("fails a removed enum value in a request and in a response", () => {
    const wide = { type: "string", enum: ["a", "b"] };
    const narrow = { type: "string", enum: ["a"] };
    expect(compare(withRequest(wide), withRequest(narrow)).join()).toContain(
      'enum value "b" removed'
    );
    expect(compare(withResponse(wide), withResponse(narrow)).join()).toContain(
      'enum value "b" removed'
    );
  });

  it("fails a request body that becomes required", () => {
    const frozen = withRequest(str) as Editable;
    const current = structuredClone(frozen);
    (current.paths["/v1/things"].post.requestBody as Json).required = true;
    expect(compare(frozen, current)).toEqual([
      "POST /v1/things: request body is now required",
    ]);
  });

  it("fails a removed oneOf branch of a request", () => {
    const out = compare(
      withRequest({ oneOf: [str, { type: "integer" }] }),
      withRequest({ oneOf: [str] })
    );
    expect(out.join()).toContain("oneOf branch removed");
  });

  it("passes additions", () => {
    const frozen = withResponse(
      obj({ id: str, kind: { enum: ["a"], type: "string" } })
    );
    const current = withResponse(
      obj(
        { id: str, extra: str, kind: { enum: ["a", "b"], type: "string" } },
        { required: [] }
      )
    ) as Editable;
    current.paths["/v1/other"] = { get: {} };
    (current.paths["/v1/things"].get.responses as Json)["404"] = {
      description: "none",
    };
    expect(compare(frozen, current)).toEqual([]);
    const body = obj({ a: str });
    expect(
      compare(
        withRequest(body),
        withRequest(obj({ a: str, b: str }), [query("q")])
      )
    ).toEqual([]);
  });

  it("passes a schema moved into a $ref, an allOf or a recursive schema", () => {
    const inline = obj({ id: str, child: obj({ id: str }) });
    expect(
      compare(
        withResponse(inline),
        withResponse(ref("Thing"), {
          Thing: obj({ id: str, child: { allOf: [ref("Child")] } }),
          Child: obj({ id: str }),
        })
      )
    ).toEqual([]);
    const tree = { Node: obj({ next: ref("Node"), id: str }) };
    expect(
      compare(withResponse(ref("Node"), tree), withResponse(ref("Node"), tree))
    ).toEqual([]);
  });

  it("reads nullable as a type list", () => {
    expect(
      compare(
        withResponse(obj({ n: { type: ["string", "null"] } })),
        withResponse(obj({ n: { type: "string", nullable: true } }))
      )
    ).toEqual([]);
  });
});

describe("compareSchemas", () => {
  const same = (node: unknown) => node as Json;
  const ctx = (direction: "request" | "response") => ({
    direction,
    path: "doc",
    resolveFrozen: same,
    resolveCurrent: same,
  });

  it("compares one schema pair for a caller outside OpenAPI", () => {
    const frozen = obj({ a: str });
    expect(
      compareSchemas(frozen, obj({ a: str, b: str }), ctx("request"))
    ).toEqual([]);
    expect(compareSchemas(frozen, obj({}), ctx("request"))).toEqual([
      "doc.a: property removed",
    ]);
  });
});

describe("the frozen /v1 OpenAPI", () => {
  it("is still honoured by the bundled OpenAPI", () => {
    const violations = compareOpenapi(
      read("../../../openapi/frozen/v1.yaml"),
      read("../../../openapi/bundled-openapi.yaml")
    );
    expect(
      violations,
      "The /v1 contract is frozen (rule A): additions are allowed, removals " +
        "and tightening are not. If this change is deliberate, update the " +
        "snapshot with `npm run contracts:freeze -w tereo`."
    ).toEqual([]);
  });
});
