import { getRedisClient, initializeRedis } from "../../utils/redis.js";
import type { RouteMethod } from "./pure/staticRoutes.js";
import { Router } from "express";
import env from "../../env.js";

export type { RouteMethod };

/**
 * A route core mounts, with Express-style params (`/v1/admin/users/:id`):
 * every permission a request must hold to reach it (the one a path-less
 * `requirePermission` on a router above it names, then its own; empty with
 * neither), whether it runs the `idempotent` middleware, and its handlers'
 * names in order.
 */
export type RouteEntry = {
  method: RouteMethod;
  path: string;
  permissions: string[];
  idempotent: boolean;
  noStore: boolean;
  handlers: string[];
};

const METHODS: readonly string[] = [
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "head",
];

interface RouterLike {
  stack: Array<{
    handle: unknown;
    route?: {
      path: unknown;
      methods: Record<string, boolean>;
      stack: Array<{ handle: unknown }>;
    };
  }>;
  use: (...args: unknown[]) => unknown;
}

type Mount = { path: string; handlers: unknown[] };

const isRouter = (value: unknown): value is RouterLike =>
  typeof value === "function" &&
  Array.isArray((value as Partial<RouterLike>).stack);

const join = (prefix: string, path: string) =>
  path === "/" ? prefix || "/" : `${prefix}${path}`;

/**
 * Every route under `routes/index.ts`, with its full path. Router 2 layers
 * don't keep the path they were mounted at, so `Router.prototype.use` is
 * wrapped while the route modules load to record each mount, then the tree is
 * walked from the root. Throws on anything it can't place (a non-string path
 * or method it doesn't know) rather than leaving a route out of the table.
 */
export const collectRoutes = async (): Promise<RouteEntry[]> => {
  // `express.Router` is the `router` package; its routers inherit from this.
  // The route modules build their rate limiters on import, which needs Redis;
  // this runs at collection time, before setup's beforeAll connects it.
  try {
    getRedisClient();
  } catch (err) {
    if (!(err instanceof Error && /not initialized/.test(err.message))) {
      throw err;
    }
    await initializeRedis(env);
  }

  const proto = (Router as unknown as { prototype: RouterLike }).prototype;
  const original = proto.use;
  const mounts = new Map<RouterLike, Mount[]>();

  proto.use = function (this: RouterLike, ...args: unknown[]) {
    const [first, ...rest] = args;
    const hasPath = typeof first !== "function" && !Array.isArray(first);
    if (hasPath && typeof first !== "string") {
      throw new Error(`Unsupported mount path: ${String(first)}`);
    }
    const list = mounts.get(this) ?? [];
    list.push({
      path: hasPath ? (first as string) : "/",
      handlers: (hasPath ? rest : args).flat(Infinity),
    });
    mounts.set(this, list);
    return original.apply(this, args);
  };

  const { idempotent, idempotentNoStore } =
    await import("../../middleware/idempotency.js");

  let root: unknown;
  try {
    ({ default: root } = await import("../../routes/index.js"));
  } finally {
    proto.use = original;
  }
  if (!isRouter(root) || !mounts.has(root)) {
    throw new Error(
      "routes/index.js loaded before collectRoutes could record its mounts"
    );
  }

  const routes: RouteEntry[] = [];
  // A router's stack holds its routes and its `use` layers in the order they
  // were registered; the `use` layers line up one for one with the handlers
  // recorded in `mounts`. A path-less `requirePermission` gates every route
  // registered after it, in this router and in the routers it mounts later.
  const walk = (router: RouterLike, prefix: string, gate: string | null) => {
    const uses = (mounts.get(router) ?? []).flatMap(({ path, handlers }) =>
      handlers.map((handler) => ({ path, handler }))
    );
    let next = 0;
    for (const layer of router.stack) {
      const { route } = layer;
      if (!route) {
        const use = uses[next++];
        if (use?.handler !== layer.handle) {
          throw new Error(`Unrecorded middleware under ${prefix || "/"}`);
        }
        if (isRouter(use.handler)) {
          walk(use.handler, join(prefix, use.path), gate);
          continue;
        }
        const permission = (use.handler as { permission?: unknown }).permission;
        if (typeof permission !== "string") continue;
        if (use.path !== "/") {
          throw new Error(
            `requirePermission mounted at ${join(prefix, use.path)}: only path-less gates are supported`
          );
        }
        gate = permission;
        continue;
      }
      if (typeof route.path !== "string") {
        throw new Error(`Unsupported route path under ${prefix}`);
      }
      for (const method of Object.keys(route.methods)) {
        if (!METHODS.includes(method)) {
          throw new Error(`Unsupported method ${method} on ${route.path}`);
        }
        const handles = route.stack.map((layer) => layer.handle);
        const permission = handles
          .map((h) => (h as { permission?: unknown }).permission)
          .find((p): p is string => typeof p === "string");
        routes.push({
          method: method as RouteMethod,
          path: join(prefix, route.path),
          permissions: [
            ...new Set(
              [gate, permission].filter(
                (p): p is string => typeof p === "string"
              )
            ),
          ],
          idempotent:
            handles.includes(idempotent) || handles.includes(idempotentNoStore),
          noStore: handles.includes(idempotentNoStore),
          handlers: handles.map((h) =>
            typeof h === "function" ? h.name : String(h)
          ),
        });
      }
    }
    if (next !== uses.length) {
      throw new Error(`Recorded middleware missing under ${prefix || "/"}`);
    }
  };
  walk(root, "", null);
  return routes;
};
