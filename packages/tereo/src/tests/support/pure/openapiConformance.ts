/**
 * Report-only check that the JSON responses the int suite triggers match the
 * bundled OpenAPI. `globalSetup` records every `res.json` of the test server
 * (`installResponseRecorder`) when `OPENAPI_CONFORMANCE_LOG` is set, and writes
 * the findings at teardown (`writeConformanceReport`). Nothing here fails a run.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "fs";
import type { Express, Response } from "express";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { ValidateFunction } from "ajv";
import path from "path";

type Node = Record<string, unknown>;
type Spec = { paths: Record<string, Node> } & Node;

export type RecordedResponse = {
  method: string;
  route: string;
  status: number;
  body: unknown;
};

export type ConformanceFinding = {
  method: string;
  path: string;
  status: number;
  kind: "no-operation" | "undocumented-status" | "schema-mismatch";
  errors?: string[];
  count: number;
};

const SPEC_ID = "openapi";

const segments = (p: string) => p.split("/").filter(Boolean);

const isParam = (segment: string) => /^(\{.+\}|:.+|\*.+)$/.test(segment);

/**
 * Whether a spec path matches a route, segment by segment: a route param
 * matches only a spec param, and a spec param matches any concrete segment.
 */
const matches = (specPath: string, route: string) => {
  const a = segments(specPath);
  const b = segments(route);
  return (
    a.length === b.length &&
    a.every((s, i) => (isParam(b[i]) ? isParam(s) : isParam(s) || s === b[i]))
  );
};

/**
 * The operation documenting `method route`. `route` is an Express template
 * (`/users/:id`) or, for a response sent outside a matched route, a concrete
 * path. The candidate with the most static segments wins, so `/users/me`
 * beats `/users/{id}`.
 */
export const matchOperation = (
  spec: Spec,
  method: string,
  route: string
): { path: string; operation: Node } | null => {
  const m = method.toLowerCase();
  const candidates = Object.entries(spec.paths)
    .filter(([p, item]) => item[m] && matches(p, route))
    .map(([p, item]) => ({
      path: p,
      operation: item[m] as Node,
      statics: segments(p).filter((s) => !isParam(s)).length,
    }))
    .sort((x, y) => y.statics - x.statics);
  const best = candidates[0];
  return best ? { path: best.path, operation: best.operation } : null;
};

const pointerTo = (parts: string[]) =>
  "#/" +
  parts
    .map((p) => encodeURIComponent(p.replace(/~/g, "~0").replace(/\//g, "~1")))
    .join("/");

const resolveLocal = (spec: Spec, node: Node): Node => {
  const ref = node.$ref;
  if (typeof ref !== "string" || !ref.startsWith("#/")) return node;
  const target = ref
    .slice(2)
    .split("/")
    .map((p) => decodeURIComponent(p).replace(/~1/g, "/").replace(/~0/g, "~"))
    .reduce<unknown>((at, p) => (at as Node | undefined)?.[p], spec);
  return resolveLocal(spec, (target ?? {}) as Node);
};

/** The documented response key for a status: exact, then `4XX`, then `default`. */
const responseKey = (responses: Node, status: number) =>
  [String(status), `${String(status)[0]}XX`, "default"].find(
    (k) => k in responses
  );

/** A copy of the spec whose local `$ref`s point at `openapi#…`, so ajv resolves them from any operation. */
const rebase = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(rebase);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) =>
        k === "$ref" && typeof v === "string" && v.startsWith("#/")
          ? [k, `${SPEC_ID}${v}`]
          : [k, rebase(v)]
      )
    );
  }
  return value;
};

export const checkResponses = (
  spec: Spec,
  responses: RecordedResponse[]
): ConformanceFinding[] => {
  const ajv = new Ajv2020({
    strict: false,
    validateFormats: false,
    allErrors: true,
  });
  ajv.addSchema({ ...(rebase(spec) as Node), $id: SPEC_ID });
  const validators = new Map<string, ValidateFunction>();
  const findings = new Map<string, ConformanceFinding>();

  const add = (finding: Omit<ConformanceFinding, "count">) => {
    const key = JSON.stringify(finding);
    const seen = findings.get(key);
    if (seen) seen.count += 1;
    else findings.set(key, { ...finding, count: 1 });
  };

  for (const r of responses) {
    const method = r.method.toLowerCase();
    const match = matchOperation(spec, method, r.route);
    if (!match) {
      add({ method, path: r.route, status: r.status, kind: "no-operation" });
      continue;
    }
    const base = { method, path: match.path, status: r.status };
    const documented = (match.operation.responses ?? {}) as Node;
    const key = responseKey(documented, r.status);
    if (!key) {
      add({ ...base, kind: "undocumented-status" });
      continue;
    }
    const content = resolveLocal(spec, documented[key] as Node).content as
      Record<string, Node> | undefined;
    if (!content?.["application/json"]?.schema) continue;

    const pointer = pointerTo([
      "paths",
      match.path,
      method,
      "responses",
      key,
      "content",
      "application/json",
      "schema",
    ]);
    const isRef = typeof (documented[key] as Node).$ref === "string";
    const target = isRef
      ? `${SPEC_ID}${String((documented[key] as Node).$ref)}/content/application~1json/schema`
      : `${SPEC_ID}${pointer}`;
    const validate = validators.get(target) ?? ajv.compile({ $ref: target });
    validators.set(target, validate);
    if (!validate(r.body)) {
      add({
        ...base,
        kind: "schema-mismatch",
        errors: (validate.errors ?? []).map((e) =>
          `${e.instancePath || "/"} ${e.message ?? ""}`.trim()
        ),
      });
    }
  }
  return [...findings.values()];
};

/** Appends one `RecordedResponse` line to `file` for every `res.json` the app sends. */
export const installResponseRecorder = (app: Express, file: string): void => {
  const original = app.response.json;
  app.response.json = function (this: Response, body?: unknown) {
    try {
      const req = this.req;
      const concrete = req.originalUrl.split("?")[0];
      const routePath = req.route?.path;
      const template =
        typeof routePath === "string"
          ? `${req.baseUrl}${routePath === "/" && req.baseUrl ? "" : routePath}`
          : null;
      // An app-level error handler sees the matched route without the
      // routers' base paths; the concrete path is right there.
      const route =
        template && matches(template, concrete) ? template : concrete;
      const line: RecordedResponse = {
        method: req.method.toLowerCase(),
        route,
        status: this.statusCode,
        body: JSON.parse(JSON.stringify(body ?? null)) as unknown,
      };
      appendFileSync(file, `${JSON.stringify(line)}\n`);
    } catch {
      // Recording must never change or fail a response.
    }
    return original.call(this, body);
  };
};

/** Checks the recorded responses against the bundled spec and writes the findings to `out`. */
export const writeConformanceReport = async (
  file: string,
  out: string
): Promise<ConformanceFinding[]> => {
  if (!existsSync(file)) return [];
  const { spec } = await import("./openapiLists.js");
  const responses = readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as RecordedResponse);
  const findings = checkResponses(spec as Spec, responses).sort(
    (a, b) =>
      a.path.localeCompare(b.path) ||
      a.method.localeCompare(b.method) ||
      a.status - b.status
  );
  writeFileSync(
    out,
    JSON.stringify({ responses: responses.length, findings }, null, 2)
  );
  return findings;
};

export const conformanceReportPath = (packageRoot: string) =>
  path.join(packageRoot, ".openapi-conformance", "report.json");
