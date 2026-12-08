/**
 * Rule A of the frozen /v1 contract, as a comparison of a frozen snapshot
 * with the current one. Additions pass; what a caller already depends on may
 * not go: a removed path, operation, parameter, response status or response
 * property, a changed type, a removed enum value, a new required input.
 *
 * `compareSchemas` takes one JSON Schema pair, so the provisioning document's
 * schema reuses it with direction "request". Every schema is read through
 * its `$ref`s and `allOf` merged first, so moving a schema into a `$ref` or
 * an `allOf` is not a change; `oneOf`/`anyOf` branches are matched by `$ref` name or
 * discriminator value, then by position; a union against a plain schema is
 * compared branch by branch, with `{type: "null"}` branches read as nullability.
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
  /** Every definition of a property across the merged `allOf` parts. */
  properties: Map<string, unknown[]>;
  required: Set<string>;
  enumValues: unknown[] | null;
  items: unknown;
  additionalProperties: unknown;
  oneOf: unknown[];
  anyOf: unknown[];
  discriminator: string | undefined;
  limits: Record<string, unknown>;
}

const asArray = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

const MAX_KEYS = [
  "maxLength",
  "maxItems",
  "maxProperties",
  "maximum",
  "exclusiveMaximum",
];
const MIN_KEYS = [
  "minLength",
  "minItems",
  "minProperties",
  "minimum",
  "exclusiveMinimum",
];

/** Merges one limit; across `allOf` parts the strictest one holds. */
const mergeLimit = (
  into: Record<string, unknown>,
  key: string,
  value: unknown
) => {
  const old = into[key];
  if (old === undefined) into[key] = value;
  else if (typeof old === "number" && typeof value === "number") {
    into[key] = MAX_KEYS.includes(key)
      ? Math.min(old, value)
      : Math.max(old, value);
  } else if (typeof value === "boolean") into[key] = old === true || value;
  else into[key] = value;
};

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
    discriminator: undefined,
    limits: {},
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
    into.properties.set(name, [...(into.properties.get(name) ?? []), prop]);
  }
  for (const name of asArray(schema.required))
    into.required.add(name as string);
  if (Array.isArray(schema.enum)) into.enumValues = schema.enum;
  if (schema.items !== undefined) into.items = schema.items;
  if (schema.additionalProperties !== undefined) {
    into.additionalProperties = schema.additionalProperties;
  }
  const disc = (schema.discriminator as Schema | undefined)?.propertyName;
  if (typeof disc === "string") into.discriminator = disc;
  for (const key of [...MAX_KEYS, ...MIN_KEYS]) {
    if (schema[key] !== undefined) mergeLimit(into.limits, key, schema[key]);
  }
  for (const key of ["pattern", "format"]) {
    if (schema[key] !== undefined) into.limits[key] = schema[key];
  }
  if ("const" in schema) into.limits.const = schema.const;
  into.oneOf.push(...asArray(schema.oneOf));
  into.anyOf.push(...asArray(schema.anyOf));
  return into;
};

/** The merged definitions of one property, as a node to walk. */
const definition = (defs: unknown[]): unknown =>
  defs.length === 1 ? defs[0] : { allOf: defs };

/** A flat schema turned back into a node, optionally without `null`. */
const unflatten = (flat: Flat, dropNull: boolean): Schema => {
  const schema: Schema = { ...flat.limits };
  if (flat.limits.const === undefined) delete schema.const;
  if (flat.types) {
    const types = [...flat.types].filter((t) => !dropNull || t !== "null");
    if (types.length > 0) schema.type = types;
  }
  if (flat.properties.size > 0) {
    schema.properties = Object.fromEntries(
      [...flat.properties].map(([name, defs]) => [name, definition(defs)])
    );
  }
  if (flat.required.size > 0) schema.required = [...flat.required];
  if (flat.enumValues) schema.enum = flat.enumValues;
  if (flat.items !== undefined) schema.items = flat.items;
  if (flat.additionalProperties !== undefined) {
    schema.additionalProperties = flat.additionalProperties;
  }
  return schema;
};

/** `integer` is a `number`, so a number type accepts integers. */
const accepts = (types: Set<string>, type: string) =>
  types.has(type) || (type === "integer" && types.has("number"));

const sameValue = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Schema pairs already compared, so a recursive schema ends the walk. */
type Visited = Map<Schema, Set<Schema>>;

const cloneVisited = (visited: Visited): Visited =>
  new Map([...visited].map(([k, v]) => [k, new Set(v)]));

const unionOf = (flat: Flat) =>
  flat.oneOf.length > 0
    ? { key: "oneOf", branches: flat.oneOf }
    : flat.anyOf.length > 0
      ? { key: "anyOf", branches: flat.anyOf }
      : null;

const isNullBranch = (node: unknown, resolve: Resolve) => {
  const types = asArray([resolve(node)?.type].flat());
  return types.length > 0 && types.every((t) => t === "null");
};

/** The branches that are not `{type: "null"}`, and whether one was. */
const splitUnion = (branches: unknown[], resolve: Resolve) => ({
  rest: branches.filter((b) => !isNullBranch(b, resolve)),
  nullable: branches.some((b) => isNullBranch(b, resolve)),
});

/** Keys that identify a branch: its discriminator value, then its `$ref`. */
const branchKeys = (
  node: unknown,
  resolve: Resolve,
  discriminator: string | undefined
): (string | undefined)[] => {
  let disc: string | undefined;
  if (discriminator) {
    const prop = flatten(node, resolve).properties.get(discriminator)?.[0];
    const flat = prop === undefined ? undefined : resolve(prop);
    const value =
      flat?.const ??
      (asArray(flat?.enum).length === 1 ? asArray(flat?.enum)[0] : undefined);
    if (value !== undefined) disc = `disc:${JSON.stringify(value)}`;
  }
  const target = (node as Schema | undefined)?.$ref;
  return [
    disc,
    typeof target === "string" ? `ref:${target.split("/").pop()}` : undefined,
  ];
};

/** Pairs frozen with current branches: by key first, then by position. */
const matchBranches = (
  before: unknown[],
  after: unknown[],
  ctx: CompareContext,
  frozenDisc: string | undefined,
  currentDisc: string | undefined
) => {
  const bk = before.map((b) => branchKeys(b, ctx.resolveFrozen, frozenDisc));
  const ak = after.map((b) => branchKeys(b, ctx.resolveCurrent, currentDisc));
  const pairs = new Map<number, number>();
  const used = new Set<number>();
  const pair = (i: number, j: number) => {
    pairs.set(i, j);
    used.add(j);
  };
  for (const pass of [0, 1]) {
    before.forEach((_, i) => {
      const key = bk[i][pass];
      if (pairs.has(i) || !key) return;
      const j = ak.findIndex((k, at) => !used.has(at) && k[pass] === key);
      if (j >= 0) pair(i, j);
    });
  }
  before.forEach((_, i) => {
    if (!pairs.has(i) && i < after.length && !used.has(i)) pair(i, i);
  });
  return { pairs, used };
};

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
  // Schemas synthesised for a union against a plain schema are never revisited.
  if (ctx.path.length > 2000) return [];
  const done = visited.get(frozenSchema) ?? new Set<Schema>();
  if (done.has(currentSchema)) return [];
  visited.set(frozenSchema, done.add(currentSchema));

  const request = ctx.direction === "request";
  const frozen = flatten(frozenSchema, ctx.resolveFrozen);
  const current = flatten(currentSchema, ctx.resolveCurrent);
  const frozenUnion = unionOf(frozen);
  const currentUnion = unionOf(current);
  const out: string[] = [];
  const at = (path: string): CompareContext => ({ ...ctx, path });

  // A plain schema became a union: its properties may now sit in the
  // branches, so the plain one is compared with each branch instead.
  if (currentUnion && !frozenUnion) {
    const { rest, nullable } = splitUnion(
      currentUnion.branches,
      ctx.resolveCurrent
    );
    const plain = unflatten(frozen, true);
    const frozenNullable = frozen.types === null || frozen.types.has("null");
    if (!request && nullable && !frozenNullable) {
      out.push(`${ctx.path}: type "null" is new in the response`);
    }
    if (request && !nullable && frozen.types?.has("null")) {
      out.push(`${ctx.path}: type "null" no longer accepted`);
    }
    const label = `${ctx.path}<${currentUnion.key}>`;
    if (request) {
      const attempts = rest.map((b) =>
        walk(plain, b, at(label), cloneVisited(visited))
      );
      if (rest.length > 0 && attempts.every((a) => a.length > 0)) {
        out.push(
          `${label}: union restructured, no branch accepts what the schema did`
        );
      }
    } else {
      for (const b of rest) out.push(...walk(plain, b, at(label), visited));
    }
    return out;
  }

  // A type check is skipped where a union stands in for the type.
  if (request) {
    if (current.types) {
      if (!frozen.types) {
        if (!frozenUnion) out.push(`${ctx.path}: type narrowed from any`);
      } else {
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
  } else if (frozen.types && !currentUnion) {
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

  const before = frozen.limits;
  const after = current.limits;
  if (request) {
    for (const key of [...MAX_KEYS, ...MIN_KEYS]) {
      const was = before[key];
      const now = after[key];
      if (now === undefined) continue;
      const tighter =
        typeof now === "number"
          ? typeof was !== "number" ||
            (MAX_KEYS.includes(key) ? now < was : now > was)
          : now === true && was !== true;
      if (tighter) {
        out.push(
          `${ctx.path}: ${key} ${JSON.stringify(now)} is tighter than ${JSON.stringify(was)}`
        );
      }
    }
    for (const key of ["pattern", "format"]) {
      if (after[key] !== undefined && after[key] !== before[key]) {
        out.push(`${ctx.path}: ${key} changed or added on an input`);
      }
    }
    if (
      "const" in after &&
      (!("const" in before) || !sameValue(before.const, after.const))
    ) {
      out.push(`${ctx.path}: const changed or added on an input`);
    }
  } else {
    if (before.format !== undefined && before.format !== after.format) {
      out.push(`${ctx.path}: format changed in the response`);
    }
    if (
      "const" in before &&
      (!("const" in after) || !sameValue(before.const, after.const))
    ) {
      out.push(`${ctx.path}: const changed in the response`);
    }
  }

  for (const [name, defs] of frozen.properties) {
    const next = current.properties.get(name);
    if (next === undefined) {
      out.push(`${ctx.path}.${name}: property removed`);
      continue;
    }
    out.push(
      ...walk(
        definition(defs),
        definition(next),
        at(`${ctx.path}.${name}`),
        visited
      )
    );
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

  if (!frozenUnion) return out;
  const split = splitUnion(frozenUnion.branches, ctx.resolveFrozen);
  const label = `${ctx.path}<${frozenUnion.key}`;

  // A union became a plain schema: each branch is compared with it.
  if (!currentUnion) {
    const plain = unflatten(current, true);
    const currentNullable = current.types === null || current.types.has("null");
    if (request && split.nullable && !currentNullable) {
      out.push(`${ctx.path}: type "null" no longer accepted`);
    }
    for (const b of split.rest) {
      out.push(...walk(b, plain, at(`${label}>`), visited));
    }
    return out;
  }

  const next = splitUnion(currentUnion.branches, ctx.resolveCurrent);
  if (request && split.nullable && !next.nullable) {
    out.push(`${ctx.path}: type "null" no longer accepted`);
  }
  if (!request && next.nullable && !split.nullable) {
    out.push(`${ctx.path}: type "null" is new in the response`);
  }
  const { pairs, used } = matchBranches(
    split.rest,
    next.rest,
    ctx,
    frozen.discriminator,
    current.discriminator
  );
  split.rest.forEach((branch, i) => {
    const j = pairs.get(i);
    if (j === undefined) {
      if (request) out.push(`${ctx.path}: ${frozenUnion.key} branch removed`);
      return;
    }
    out.push(...walk(branch, next.rest[j], at(`${label}[${i}]>`), visited));
  });
  if (!request && next.rest.some((_, j) => !used.has(j))) {
    out.push(`${ctx.path}: ${frozenUnion.key} branch added to the response`);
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
  webhooks?: Record<string, Record<string, unknown>>;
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

/** `{id}` and `{xId}` are the same segment: only its position counts. */
const normalizePath = (path: string) => path.replace(/\{[^}]*\}/g, "{}");

/**
 * Path-level and operation-level parameters, keyed by location and name (a
 * path parameter by its position in the template), with a label to print.
 */
const parametersOf = (
  template: string,
  item: Schema,
  op: Schema,
  resolve: Resolve
) => {
  const names = [...template.matchAll(/\{([^}]*)\}/g)].map((m) => m[1]);
  return new Map(
    [...asArray(item.parameters), ...asArray(op.parameters)].flatMap((p) => {
      const param = resolve(p);
      if (!param) return [];
      const label = `${param.in} ${param.name}`;
      const position = names.indexOf(String(param.name));
      const key =
        param.in === "path" && position >= 0 ? `path #${position}` : label;
      return [[key, { param, label }] as const];
    })
  );
};

/** The request body's media types, compared in `direction`. */
const compareBodyContent = (
  label: string,
  what: string,
  frozenContent: unknown,
  currentContent: unknown,
  direction: CompareContext["direction"],
  base: Pick<CompareContext, "resolveFrozen" | "resolveCurrent">
): string[] => {
  const out: string[] = [];
  const media = record(currentContent);
  for (const [type, entry] of Object.entries(record(frozenContent))) {
    const next = media[type];
    if (!next) {
      out.push(`${label}: ${what} type ${type} removed`);
      continue;
    }
    out.push(
      ...compareSchemas(record(entry).schema, record(next).schema, {
        ...base,
        direction,
        path: `${label} ${what} ${type}`,
      })
    );
  }
  return out;
};

const compareOperation = (
  label: string,
  frozenTemplate: string,
  currentTemplate: string,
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

  const before = parametersOf(
    frozenTemplate,
    frozenItem,
    frozenOp,
    frozenResolve
  );
  const after = parametersOf(
    currentTemplate,
    currentItem,
    currentOp,
    currentResolve
  );
  for (const [key, { param, label: name }] of before) {
    const next = after.get(key)?.param;
    if (!next) {
      out.push(`${label}: parameter ${name} removed`);
      continue;
    }
    if (next.required === true && param.required !== true) {
      out.push(`${label}: parameter ${name} is now required`);
    }
    out.push(
      ...compareSchemas(param.schema, next.schema, {
        ...base,
        direction: "request",
        path: `${label} parameter ${name}`,
      })
    );
  }
  for (const [key, { param, label: name }] of after) {
    if (!before.has(key) && param.required === true) {
      out.push(`${label}: new required parameter ${name}`);
    }
  }

  const frozenBody = frozenResolve(frozenOp.requestBody);
  const currentBody = currentResolve(currentOp.requestBody);
  if (frozenBody && !currentBody) out.push(`${label}: request body removed`);
  if (currentBody?.required === true && frozenBody?.required !== true) {
    out.push(`${label}: request body is now required`);
  }
  if (frozenBody && currentBody) {
    out.push(
      ...compareBodyContent(
        label,
        "request body",
        frozenBody.content,
        currentBody.content,
        "request",
        base
      )
    );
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
  const base = { resolveFrozen: frozenResolve, resolveCurrent: currentResolve };
  const out: string[] = [];

  const currentPaths = new Map(
    Object.entries(currentSpec.paths ?? {}).map(([p, item]) => [
      normalizePath(p),
      [p, item] as const,
    ])
  );
  for (const [path, frozenItem] of Object.entries(frozenSpec.paths ?? {})) {
    const found = currentPaths.get(normalizePath(path));
    if (!found) {
      out.push(`${path}: path removed`);
      continue;
    }
    const [currentPath, currentItem] = found;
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
          path,
          currentPath,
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

  // Webhooks are what core sends: their bodies are read by consumers.
  for (const [name, frozenItem] of Object.entries(frozenSpec.webhooks ?? {})) {
    const currentItem = currentSpec.webhooks?.[name];
    if (!currentItem) {
      out.push(`webhook ${name}: removed`);
      continue;
    }
    for (const method of METHODS) {
      const frozenOp = frozenItem[method] as Schema | undefined;
      if (!frozenOp) continue;
      const label = `WEBHOOK ${name} ${method.toUpperCase()}`;
      const currentOp = currentItem[method] as Schema | undefined;
      if (!currentOp) {
        out.push(`${label}: operation removed`);
        continue;
      }
      const frozenBody = frozenResolve(frozenOp.requestBody);
      if (!frozenBody) continue;
      const currentBody = currentResolve(currentOp.requestBody);
      if (!currentBody) {
        out.push(`${label}: request body removed`);
        continue;
      }
      out.push(
        ...compareBodyContent(
          label,
          "request body",
          frozenBody.content,
          currentBody.content,
          "response",
          base
        )
      );
    }
  }
  return out;
};
