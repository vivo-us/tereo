/**
 * Walks a Zod schema and reports the first object that would silently drop
 * unknown keys. Records are free-form maps by design and are skipped.
 */
interface Node {
  _zod: { def: Record<string, unknown> & { type: string } };
}

export interface StrictResult {
  strict: boolean;
  /** Dotted path to the first non-strict object, "" for the root. */
  path: string;
}

const join = (base: string, key: string) => (base ? `${base}.${key}` : key);

const walk = (schema: Node, path: string): StrictResult => {
  const def = schema._zod.def;
  const children = (nodes: Node[], keyOf?: (i: number) => string) => {
    for (const [i, child] of nodes.entries()) {
      const result = walk(child, keyOf ? join(path, keyOf(i)) : path);
      if (!result.strict) return result;
    }
    return { strict: true, path };
  };

  switch (def.type) {
    case "object": {
      const catchall = def.catchall as Node | undefined;
      if (catchall?._zod.def.type !== "never") return { strict: false, path };
      const shape = def.shape as Record<string, Node>;
      const keys = Object.keys(shape);
      return children(
        keys.map((k) => shape[k]),
        (i) => keys[i]
      );
    }
    case "array":
      return walk(def.element as Node, path);
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "readonly":
    case "nonoptional":
    case "catch":
    case "promise":
      return walk(def.innerType as Node, path);
    case "union":
      return children(def.options as Node[]);
    case "intersection":
      return children([def.left as Node, def.right as Node]);
    case "tuple":
      return children(def.items as Node[]);
    case "pipe":
      // Both ends: `in` reads the body, `out` may be an object of its own.
      return children([def.in as Node, def.out as Node]);
    case "lazy":
      return walk((def.getter as () => Node)(), path);
    default:
      // record, string, number, enum, literal, ...
      return { strict: true, path };
  }
};

export const isStrictDeep = (schema: unknown): StrictResult =>
  walk(schema as Node, "");

/**
 * The names of the schemas a source file parses a request body with:
 * `validateBody(Schema, req)`, `Schema.parse(req.body)` and
 * `Schema.safeParse(req.body)`.
 */
export const bodySchemaNames = (source: string): Set<string> =>
  new Set([
    ...[...source.matchAll(/validateBody\(\s*(\w+)/g)].map((m) => m[1]),
    ...[
      ...source.matchAll(/(\w+)\s*\.(?:safeParse|parse)\(\s*req\.body\b/g),
    ].map((m) => m[1]),
  ]);
