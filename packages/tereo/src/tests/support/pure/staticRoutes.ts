/**
 * The routes core mounts, read from the source of `src/routes` without
 * loading it: loading the route modules builds their rate limiters, which
 * need Redis, so `.unit` convention tests use this table and `int` tests use
 * `collectRoutes` (`support/routeTable.ts`), which walks the real routers.
 * `routes/routes.permissions.test.ts` checks the two agree.
 *
 * It follows the route layout the `routes` skill sets out (and
 * `conventions/routeLayout.unit.test.ts` enforces): each `index.ts` creates
 * one router, wires routes with `router.<method>("<path>", …handlers)` and
 * mounts sub-routers imported from `./<folder>/index.js` with
 * `router.use("<path>", …, subRouter)`. Throws on a call it can't place
 * rather than leaving a route out.
 */
import { fileURLToPath } from "url";
import { readFileSync } from "fs";
import path from "path";

export type RouteMethod = "get" | "post" | "put" | "patch" | "delete" | "head";

export type StaticRoute = {
  method: RouteMethod;
  /** Express-style: `/v1/admin/users/:id`, `/v1/files/…/objects/*objectKey`. */
  path: string;
  /** A permission gate is on its chain, its own or a path-less one above it. */
  gated: boolean;
  /** It runs `idempotent` or `idempotentNoStore`. */
  idempotent: boolean;
  /** It runs `idempotentNoStore`. */
  noStore: boolean;
};

const ROUTES = fileURLToPath(new URL("../../../routes", import.meta.url));

/** Middleware factories that refuse a caller without a named permission. */
const GATE = /^(requirePermission|requireWebhookPermission)\(/;

const CALL = /\b([A-Za-z_$][\w$]*)\.(get|post|put|patch|delete|head|use)\(/g;
const ROUTER = /\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*(?:express\.)?Router\(/g;
const DEFAULT_IMPORT =
  /\bimport\s+([A-Za-z_$][\w$]*)\s+from\s+["'](\.[^"']+)["']/g;
const STRING = /^(["'`])(.*)\1$/s;

/** The source with comments blanked out, strings kept. */
const stripComments = (source: string): string => {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < source.length && source[j] !== c)
        j += source[j] === "\\" ? 2 : 1;
      out += source.slice(i, j + 1);
      i = j + 1;
    } else if (source.startsWith("//", i)) {
      while (i < source.length && source[i] !== "\n") i++;
    } else if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  return out;
};

/** The top-level arguments of the call whose `(` is at `open`. */
const callArguments = (source: string, open: number): string[] => {
  const args: string[] = [];
  let depth = 0;
  let start = open + 1;
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < source.length && source[j] !== c)
        j += source[j] === "\\" ? 2 : 1;
      i = j;
    } else if (c === "(" || c === "[" || c === "{") {
      depth++;
    } else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) {
        args.push(source.slice(start, i));
        return args.map((a) => a.trim()).filter((a) => a !== "");
      }
    } else if (c === "," && depth === 1) {
      args.push(source.slice(start, i));
      start = i + 1;
    }
  }
  throw new Error(`Unclosed call at offset ${open}`);
};

const join = (prefix: string, routePath: string) =>
  routePath === "/" ? prefix || "/" : `${prefix}${routePath}`;

const where = (file: string) => path.relative(ROUTES, file);

/** Every route under `routes/index.ts`, in registration order. */
export const staticRoutes = (): StaticRoute[] => {
  const routes: StaticRoute[] = [];

  const walk = (file: string, prefix: string, inherited: boolean) => {
    const source = stripComments(readFileSync(file, "utf8"));
    const routers = [...source.matchAll(ROUTER)].map((m) => m[1]);
    if (routers.length !== 1) {
      throw new Error(
        `${where(file)}: expected one Router(), found ${routers.length}`
      );
    }
    const subRouters = new Map<string, string>(
      [...source.matchAll(DEFAULT_IMPORT)]
        .map(([, name, spec]): [string, string] => [
          name,
          path.resolve(path.dirname(file), spec).replace(/\.js$/, ".ts"),
        ])
        .filter(([, target]) => path.basename(target) === "index.ts")
    );

    let gated = inherited;
    for (const match of source.matchAll(CALL)) {
      const [, receiver, verb] = match;
      if (receiver !== routers[0]) continue;
      const args = callArguments(source, match.index + match[0].length - 1);
      const literal = STRING.exec(args[0] ?? "");
      const routePath = literal ? literal[2] : "/";
      const rest = literal ? args.slice(1) : args;

      if (verb === "use") {
        for (const arg of rest) {
          const target = subRouters.get(arg);
          if (target) {
            walk(target, join(prefix, routePath), gated);
          } else if (GATE.test(arg)) {
            if (routePath !== "/") {
              throw new Error(
                `${where(file)}: a permission gate mounted at ${routePath}; only path-less gates are supported`
              );
            }
            gated = true;
          }
        }
        continue;
      }

      if (!literal) {
        throw new Error(`${where(file)}: ${verb}() without a literal path`);
      }
      routes.push({
        method: verb as RouteMethod,
        path: join(prefix, routePath),
        gated: gated || rest.some((arg) => GATE.test(arg)),
        idempotent: rest.some(
          (arg) => arg === "idempotent" || arg === "idempotentNoStore"
        ),
        noStore: rest.includes("idempotentNoStore"),
      });
    }
  };

  walk(path.join(ROUTES, "index.ts"), "", false);
  return routes;
};
