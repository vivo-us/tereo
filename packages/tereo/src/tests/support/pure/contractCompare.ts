/**
 * Rule A of the frozen /v1 contract, as a comparison of a frozen snapshot
 * with the current one. Additions pass; what a caller already depends on may
 * not go: a removed path, operation, parameter, response status or response
 * property, a changed type, a removed enum value, a new required input.
 *
 * `compareSchemas` takes one JSON Schema pair, so the provisioning document's
 * schema reuses it with direction "request". Every schema is read through
 * its `$ref`s and `allOf` merged first, so moving a schema into a `$ref` or
 * an `allOf` is not a change; `oneOf`/`anyOf` branches are compared by index.
 */

export type Schema = Record<string, unknown>;

/** Follows `$ref`s to the schema they name; undefined when it is missing. */
export type Resolve = (node: unknown) => Schema | undefined;

export interface CompareContext {
  /** request: what callers send; response: what callers read. */
  direction: "request" | "response";
  /** Where the schemas sit, for the violation messages. */
  path: string;
  resolveFrozen: Resolve;
  resolveCurrent: Resolve;
}

/** A schema with its `allOf` merged in and `$ref`s followed one level. */
interface Flat {
  types: Set<string> | null;
  properties: Map<string, unknown>;
  required: Set<string>;
  enumValues: unknown[] | null;
  items: unknown;
  additionalProperties: unknown;
  oneOf: unknown[];
  anyOf: unknown[];
}

const asArray = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

const flatten = (
  node: unknown,
  resolve: Resolve,
  into: Flat = {
    types: null,
    properties: new Map(),
    required: new Set(),
    enumValues: null,
    items: undefined,
    additionalProperties: undefined,
    oneOf: [],
    anyOf: [],
  },
  seen = new Set<Schema>()
): Flat => {
  const schema = resolve(node);
  if (!schema || seen.has(schema)) return into;
  seen.add(schema);
  for (const part of asArray(schema.allOf)) flatten(part, resolve, into, seen);

  let types = schema.type === undefined ? null : asArray([schema.type].flat());
  if (types === null && schema.properties !== undefined) types = ["object"];
  if (types === null && schema.items !== undefined) types = ["array"];
  if (types !== null) {
    if (schema.nullable === true) types = [...types, "null"];
    into.types = new Set([...(into.types ?? []), ...(types as string[])]);
  }
  for (const [name, prop] of Object.entries(
    (schema.properties as Schema | undefined) ?? {}
  )) {
    // Merged parts constrain the same property: keep the first, compare it.
    if (!into.properties.has(name)) into.properties.set(name, prop);
  }
  for (const name of asArray(schema.required))
    into.required.add(name as string);
  if (Array.isArray(schema.enum)) into.enumValues = schema.enum;
  if (schema.items !== undefined) into.items = schema.items;
  if (schema.additionalProperties !== undefined) {
    into.additionalProperties = schema.additionalProperties;
  }
  into.oneOf.push(...asArray(schema.oneOf));
  into.anyOf.push(...asArray(schema.anyOf));
  return into;
};

/** `integer` is a `number`, so a number type accepts integers. */
const accepts = (types: Set<string>, type: string) =>
  types.has(type) || (type === "integer" && types.has("number"));

const sameValue = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Schema pairs already compared, so a recursive schema ends the walk. */
type Visited = Map<Schema, Set<Schema>>;

const walk = (
  frozenNode: unknown,
  currentNode: unknown,
  ctx: CompareContext,
  visited: Visited
): string[] => {
  const frozenSchema = ctx.resolveFrozen(frozenNode);
  const currentSchema = ctx.resolveCurrent(currentNode);
  if (!frozenSchema) return [];
  if (!currentSchema) return [`${ctx.path}: schema removed`];
  const done = visited.get(frozenSchema) ?? new Set<Schema>();
  if (done.has(currentSchema)) return [];
  visited.set(frozenSchema, done.add(currentSchema));

  const request = ctx.direction === "request";
  const frozen = flatten(frozenSchema, ctx.resolveFrozen);
  const current = flatten(currentSchema, ctx.resolveCurrent);
  const out: string[] = [];
  const at = (path: string): CompareContext => ({ ...ctx, path });

  // A schema without a type allows anything: narrowing it for a request, or
  // widening it for a response, changes the contract.
  if (request) {
    if (current.types) {
      if (!frozen.types) out.push(`${ctx.path}: type narrowed from any`);
      else {
        for (const t of frozen.types) {
          if (!accepts(current.types, t)) {
            out.push(`${ctx.path}: type "${t}" no longer accepted`);
          }
        }
      }
    }
  } else if (current.types) {
    for (const t of current.types) {
      if (frozen.types && !accepts(frozen.types, t)) {
        out.push(`${ctx.path}: type "${t}" is new in the response`);
      }
    }
  } else if (frozen.types) {
    out.push(`${ctx.path}: type no longer declared`);
  }

  if (frozen.enumValues) {
    if (current.enumValues) {
      for (const value of frozen.enumValues) {
        if (!current.enumValues.some((v) => sameValue(v, value))) {
          out.push(`${ctx.path}: enum value ${JSON.stringify(value)} removed`);
        }
      }
    }
  } else if (request && current.enumValues) {
    out.push(`${ctx.path}: enum added to an input that accepted any value`);
  }

  for (const [name, prop] of frozen.properties) {
    const next = current.properties.get(name);
    if (next === undefined) {
      out.push(`${ctx.path}.${name}: property removed`);
      continue;
    }
    out.push(...walk(prop, next, at(`${ctx.path}.${name}`), visited));
  }

  for (const name of current.required) {
    if (request && !frozen.required.has(name)) {
      out.push(`${ctx.path}.${name}: now required`);
    }
  }
  if (!request) {
    for (const name of frozen.required) {
      if (!current.required.has(name)) {
        out.push(`${ctx.path}.${name}: no longer always present`);
      }
    }
  }

  if (frozen.items !== undefined) {
    out.push(
      ...(current.items === undefined
        ? [`${ctx.path}[]: items removed`]
        : walk(frozen.items, current.items, at(`${ctx.path}[]`), visited))
    );
  }

  const fap = frozen.additionalProperties;
  const cap = current.additionalProperties;
  if (request && fap !== false && cap === false) {
    out.push(`${ctx.path}: additional properties no longer accepted`);
  }
  if (fap !== undefined && typeof fap === "object" && typeof cap === "object") {
    out.push(...walk(fap, cap, at(`${ctx.path}{}`), visited));
  }

  for (const key of ["oneOf", "anyOf"] as const) {
    const before = frozen[key];
    const after = current[key];
    // A union refactored away cannot be matched branch by branch.
    if (before.length === 0 || after.length === 0) continue;
    if (request && after.length < before.length) {
      out.push(`${ctx.path}: ${key} branch removed`);
    }
    if (!request && after.length > before.length) {
      out.push(`${ctx.path}: ${key} branch added to the response`);
    }
    for (let i = 0; i < Math.min(before.length, after.length); i++) {
      out.push(
        ...walk(before[i], after[i], at(`${ctx.path}<${key}[${i}]>`), visited)
      );
    }
  }
  return out;
};

/** Rule-A violations between one frozen schema and its current version. */
export const compareSchemas = (
  frozen: unknown,
  current: unknown,
  ctx: CompareContext
): string[] => walk(frozen, current, ctx, new Map());

// --- OpenAPI ---------------------------------------------------------------

type Spec = {
  paths?: Record<string, Record<string, unknown>>;
  [key: string]: unknown;
};

const METHODS = ["get", "put", "post", "delete", "options", "head", "patch"];

/** A resolver for `#/...` references into one spec document. */
export const resolverFor =
  (spec: Spec): Resolve =>
  (node) => {
    let value = node as Schema | undefined;
    for (let hops = 0; typeof value?.$ref === "string"; hops++) {
      const ref = value.$ref;
      if (hops > 20 || !ref.startsWith("#/")) return undefined;
      value = ref
        .slice(2)
        .split("/")
        .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"))
        .reduce<unknown>((at, p) => (at as Schema | undefined)?.[p], spec) as
        Schema | undefined;
    }
    return value;
  };

const record = (value: unknown): Schema => (value ?? {}) as Schema;

/** Path-level and operation-level parameters, keyed by location and name. */
const parametersOf = (item: Schema, op: Schema, resolve: Resolve) =>
  new Map(
    [...asArray(item.parameters), ...asArray(op.parameters)].flatMap((p) => {
      const param = resolve(p);
      return param ? [[`${param.in} ${param.name}`, param] as const] : [];
    })
  );

const compareOperation = (
  label: string,
  frozenItem: Schema,
  currentItem: Schema,
  frozenOp: Schema,
  currentOp: Schema,
  frozenResolve: Resolve,
  currentResolve: Resolve
): string[] => {
  const out: string[] = [];
  const base = {
    resolveFrozen: frozenResolve,
    resolveCurrent: currentResolve,
  };

  const before = parametersOf(frozenItem, frozenOp, frozenResolve);
  const after = parametersOf(currentItem, currentOp, currentResolve);
  for (const [key, param] of before) {
    const next = after.get(key);
    if (!next) {
      out.push(`${label}: parameter ${key} removed`);
      continue;
    }
    if (next.required === true && param.required !== true) {
      out.push(`${label}: parameter ${key} is now required`);
    }
    out.push(
      ...compareSchemas(param.schema, next.schema, {
        ...base,
        direction: "request",
        path: `${label} parameter ${key}`,
      })
    );
  }
  for (const [key, param] of after) {
    if (!before.has(key) && param.required === true) {
      out.push(`${label}: new required parameter ${key}`);
    }
  }

  const frozenBody = frozenResolve(frozenOp.requestBody);
  const currentBody = currentResolve(currentOp.requestBody);
  if (frozenBody && !currentBody) out.push(`${label}: request body removed`);
  if (currentBody?.required === true && frozenBody?.required !== true) {
    out.push(`${label}: request body is now required`);
  }
  if (frozenBody && currentBody) {
    const media = record(currentBody.content);
    for (const [type, entry] of Object.entries(record(frozenBody.content))) {
      const next = media[type];
      if (!next) {
        out.push(`${label}: request body type ${type} removed`);
        continue;
      }
      out.push(
        ...compareSchemas(record(entry).schema, record(next).schema, {
          ...base,
          direction: "request",
          path: `${label} request body ${type}`,
        })
      );
    }
  }

  const responses = record(currentOp.responses);
  for (const [status, frozenResponse] of Object.entries(
    record(frozenOp.responses)
  )) {
    const currentResponse = currentResolve(responses[status]);
    if (!currentResponse) {
      out.push(`${label}: response ${status} removed`);
      continue;
    }
    const media = record(currentResponse.content);
    for (const [type, entry] of Object.entries(
      record(frozenResolve(frozenResponse)?.content)
    )) {
      const next = media[type];
      if (!next) {
        out.push(`${label}: response ${status} type ${type} removed`);
        continue;
      }
      out.push(
        ...compareSchemas(record(entry).schema, record(next).schema, {
          ...base,
          direction: "response",
          path: `${label} response ${status} ${type}`,
        })
      );
    }
  }
  return out;
};

/** Rule-A violations between the frozen bundled OpenAPI and the current one. */
export const compareOpenapi = (
  frozenSpec: Spec,
  currentSpec: Spec
): string[] => {
  const frozenResolve = resolverFor(frozenSpec);
  const currentResolve = resolverFor(currentSpec);
  const out: string[] = [];
  for (const [path, frozenItem] of Object.entries(frozenSpec.paths ?? {})) {
    const currentItem = currentSpec.paths?.[path];
    if (!currentItem) {
      out.push(`${path}: path removed`);
      continue;
    }
    for (const method of METHODS) {
      const frozenOp = frozenItem[method] as Schema | undefined;
      if (!frozenOp) continue;
      const currentOp = currentItem[method] as Schema | undefined;
      const label = `${method.toUpperCase()} ${path}`;
      if (!currentOp) {
        out.push(`${label}: operation removed`);
        continue;
      }
      out.push(
        ...compareOperation(
          label,
          frozenItem,
          currentItem,
          frozenOp,
          currentOp,
          frozenResolve,
          currentResolve
        )
      );
    }
  }
  return out;
};
