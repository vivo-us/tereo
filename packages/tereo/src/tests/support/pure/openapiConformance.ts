/**
 * Check that the JSON responses the int suite triggers match the bundled
 * OpenAPI. `globalSetup` records every `res.json` of the test server
 * (`installResponseRecorder`) and, at teardown, writes the findings
 * (`writeConformanceReport`) and fails the run on any (`conformanceFailure`).
 */
import type { Express, Response } from "express";
import type { ValidateFunction } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import path from "path";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "fs";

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
 * Whether a spec path matches a route, segment by segment and ignoring case,
 * as Express routes do: a route param
 * matches only a spec param, and a spec param matches any concrete segment.
 * With `rest`, a final spec param also takes every remaining segment, as an
 * object key with slashes does.
 */
const matches = (specPath: string, route: string, rest = false) => {
  const a = segments(specPath);
  const b = segments(route);
  const last = a.length - 1;
  const lengthFits =
    a.length === b.length ||
    (rest && last >= 0 && isParam(a[last]) && b.length > a.length);
  return (
    lengthFits &&
    a.every((s, i) =>
      isParam(b[i])
        ? isParam(s)
        : isParam(s) || s.toLowerCase() === b[i].toLowerCase()
    )
  );
};

/**
 * The operation documenting `method route`. `route` is an Express template
 * (`/users/:id`) or, in practice, the concrete path (Express 5 gives routers'
 * base paths concretely). Exact-length matches come first; only when there is
 * none may a final param take several segments. Among candidates the one with
 * the most static segments wins, so `/users/me` beats `/users/{id}`.
 */
export const matchOperation = (
  spec: Spec,
  method: string,
  route: string
): { path: string; operation: Node } | null => {
  const m = method.toLowerCase();
  const candidatesFor = (rest: boolean) =>
    Object.entries(spec.paths)
      .filter(([p, item]) => item[m] && matches(p, route, rest))
      .map(([p, item]) => ({
        path: p,
        operation: item[m] as Node,
        statics: segments(p).filter((s) => !isParam(s)).length,
      }))
      .sort((x, y) => y.statics - x.statics);
  const exact = candidatesFor(false);
  const best = exact.length > 0 ? exact[0] : candidatesFor(true)[0];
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

/** Appends one `RecordedResponse` line to `file` for every `res.json` an Express route handler's request sends. */
export const installResponseRecorder = (app: Express, file: string): void => {
  const original = app.response.json;
  app.response.json = function (this: Response, body?: unknown) {
    try {
      const req = this.req;
      // Without a matched route no operation produced the response: an
      // unknown path, a refusal before routing. A CORS preflight is not an
      // operation either, even where a route answers it.
      if (!req.route || req.method === "OPTIONS")
        return original.call(this, body);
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

/** An empty log at `file`, its directory created, so runs never mix. */
export const startConformanceLog = (file: string): void => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, "");
};

/** Checks the recorded responses against the bundled spec and writes the findings to `out`. */
export const writeConformanceReport = async (
  file: string,
  out: string
): Promise<ConformanceFinding[]> => {
  if (!existsSync(file)) {
    writeFileSync(out, JSON.stringify({ responses: 0, findings: [] }, null, 2));
    return [];
  }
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

/** The log of recorded responses, one per process so parallel runs and shards never share a file. */
export const defaultConformanceLog = (packageRoot: string) =>
  path.join(
    packageRoot,
    ".openapi-conformance",
    `responses-${process.pid}.jsonl`
  );

/** The failure message for a run with findings, or null when it has none. */
export const conformanceFailure = (
  findings: ConformanceFinding[]
): string | null => {
  if (findings.length === 0) return null;
  const lines = findings.map((f) => {
    const errors = f.errors?.slice(0, 3).join("; ");
    return `  ${f.method.toUpperCase()} ${f.path} ${f.status} ${f.kind} (x${f.count})${errors ? `: ${errors}` : ""}`;
  });
  return `${findings.length} response(s) do not match the OpenAPI:\n${lines.join("\n")}`;
};
