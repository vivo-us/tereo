import { issuesOf, ValidationError } from "./errors.js";
import type { ValidationIssue } from "./errors.js";
import type { ZodSchema, z } from "zod";
import type { Request } from "express";

type SchemaDef = {
  type: string;
  format?: string;
  innerType?: ZodSchema;
  element?: ZodSchema;
  shape?: Record<string, ZodSchema>;
  options?: ZodSchema[];
  in?: ZodSchema;
  left?: ZodSchema;
  right?: ZodSchema;
};

type QueryDeclaration = { keys?: string[]; prefixes?: string[] };

const declarations = new WeakMap<object, QueryDeclaration>();

/**
 * Accepts query keys (and key prefixes such as `filter[`) beyond a schema's
 * own shape, for schemas that read the whole query themselves.
 */
export const declareQueryKeys = <T extends ZodSchema>(
  schema: T,
  decl: QueryDeclaration
): T => {
  declarations.set(schema, decl);
  return schema;
};

const collectDeclared = (
  schema: ZodSchema,
  into: { keys: Set<string>; prefixes: string[] }
): void => {
  const decl = declarations.get(schema);
  if (decl) {
    for (const key of decl.keys ?? []) into.keys.add(key);
    into.prefixes.push(...(decl.prefixes ?? []));
  }
  const def = schema._zod.def as SchemaDef;
  if (def.type === "object" && def.shape) {
    for (const key of Object.keys(def.shape)) into.keys.add(key);
  } else if (def.type === "pipe" && def.in) {
    collectDeclared(def.in, into);
  } else if (WRAPPERS.has(def.type) && def.innerType) {
    collectDeclared(def.innerType, into);
  } else if (def.type === "union" && def.options) {
    for (const option of def.options) collectDeclared(option, into);
  } else if (def.type === "intersection" && def.left && def.right) {
    collectDeclared(def.left, into);
    collectDeclared(def.right, into);
  }
};

type ValidateQueryOptions = {
  /** Other schemas that read the same query: their keys are declared too. */
  siblings?: ZodSchema[];
  /** `"ignore"` for protocol routes whose RFC lets clients send extra parameters. */
  unknownKeys?: "reject" | "ignore";
};

const refuseUnknownQueryKeys = (query: unknown, schemas: ZodSchema[]): void => {
  if (query === null || typeof query !== "object") return;
  const declared = { keys: new Set<string>(), prefixes: [] as string[] };
  for (const schema of schemas) collectDeclared(schema, declared);
  const issues: ValidationIssue[] = Object.keys(query)
    .filter(
      (key) =>
        !declared.keys.has(key) &&
        !declared.prefixes.some((prefix) => key.startsWith(prefix))
    )
    .map((key) => ({ path: key, message: "Unknown query parameter" }));
  if (issues.length > 0) {
    throw new ValidationError(
      `Invalid request query. ${issues.map((i) => `${i.path}: ${i.message}`).join(", ")}`,
      issues
    );
  }
};

const WRAPPERS = new Set([
  "optional",
  "nullable",
  "default",
  "prefault",
  "nonoptional",
  "readonly",
  "catch",
]);

/**
 * `value` with every string that `schema` declares as a UUID in lower case.
 * `z.guid()` accepts either case and returns the caller's spelling, while a
 * uuid column and everything read from it is lower case: an id used as a
 * string — a path, a lock or limiter key, a secret's name — has to match.
 */
export const lowerCaseUuids = (schema: ZodSchema, value: unknown): unknown => {
  const def = schema._zod.def as SchemaDef;
  if (def.type === "string") {
    return typeof value === "string" &&
      (def.format === "guid" || def.format === "uuid")
      ? value.toLowerCase()
      : value;
  }
  if (WRAPPERS.has(def.type) && def.innerType) {
    return lowerCaseUuids(def.innerType, value);
  }
  if (def.type === "array" && def.element && Array.isArray(value)) {
    const element = def.element;
    return value.map((item) => lowerCaseUuids(element, item));
  }
  if (
    def.type === "object" &&
    def.shape &&
    value !== null &&
    typeof value === "object"
  ) {
    const out: Record<string, unknown> = { ...value };
    for (const [key, field] of Object.entries(def.shape)) {
      if (key in out) out[key] = lowerCaseUuids(field, out[key]);
    }
    return out;
  }
  if (def.type === "union" && def.options) {
    const option = def.options.find((o) => o.safeParse(value).success);
    return option ? lowerCaseUuids(option, value) : value;
  }
  return value;
};

export const validateParams = <T extends ZodSchema>(
  schema: T,
  req: Request
): z.infer<T> => {
  const result = schema.safeParse(req.params);
  if (!result.success) {
    const message = result.error.issues
      .map((e) => `${e.path.join(".")}: ${e.message}`)
      .join(", ");
    throw new ValidationError(
      `Invalid request params. ${message}`,
      issuesOf(result.error)
    );
  }
  return lowerCaseUuids(schema, result.data) as z.infer<T>;
};

export const validateQuery = <T extends ZodSchema>(
  schema: T,
  req: Request,
  opts: ValidateQueryOptions = {}
): z.infer<T> => {
  if (opts.unknownKeys !== "ignore") {
    refuseUnknownQueryKeys(req.query, [schema, ...(opts.siblings ?? [])]);
  }
  const result = schema.safeParse(req.query);
  if (!result.success) {
    const message = result.error.issues
      .map((e) => `${e.path.join(".")}: ${e.message}`)
      .join(", ");
    throw new ValidationError(
      `Invalid request query. ${message}`,
      issuesOf(result.error)
    );
  }
  return lowerCaseUuids(schema, result.data) as z.infer<T>;
};

/**
 * For a handler that takes no query: any key is a 400 `invalid_request`.
 * `allow` names schemas whose keys an earlier middleware reads from the query.
 */
export const refuseQuery = (req: Request, ...allow: ZodSchema[]): void => {
  refuseUnknownQueryKeys(req.query, allow);
};

/**
 * For a handler that reads no body: an absent body or `{}` passes, anything
 * else is a 400 `invalid_request` with one issue per field.
 */
export const refuseBody = (req: Request): void => {
  const body: unknown = req.body;
  if (body === undefined || body === null) return;
  const issues: ValidationIssue[] =
    typeof body === "object" && !Array.isArray(body)
      ? Object.keys(body).map((key) => ({
          path: key,
          message: "Unknown field",
        }))
      : [{ path: "", message: "Request body must be empty" }];
  if (issues.length > 0) {
    throw new ValidationError(
      `Invalid request body. ${issues.map((i) => `${i.path}: ${i.message}`).join(", ")}`,
      issues
    );
  }
};

export const validateBody = <T extends ZodSchema>(
  schema: T,
  req: Request
): z.infer<T> => {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    const message = result.error.issues
      .map((e) => `${e.path.join(".")}: ${e.message}`)
      .join(", ");
    throw new ValidationError(
      `Invalid request body. ${message}`,
      issuesOf(result.error)
    );
  }
  return lowerCaseUuids(schema, result.data) as z.infer<T>;
};

/** Header names arrive lowercased: key the schema by `"x-metadata"`, not `"X-Metadata"`. */
export const validateHeaders = <T extends ZodSchema>(
  schema: T,
  req: Request
): z.infer<T> => {
  const result = schema.safeParse(req.headers);
  if (!result.success) {
    const message = result.error.issues
      .map((e) => `${e.path.join(".")}: ${e.message}`)
      .join(", ");
    throw new ValidationError(
      `Invalid request headers. ${message}`,
      issuesOf(result.error)
    );
  }
  return result.data;
};
