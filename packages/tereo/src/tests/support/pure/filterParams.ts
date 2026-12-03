/**
 * The filters each list declares in code (`createCursorQuerySchema`), the
 * OpenAPI list each belongs to, and the query parameters that document them.
 * `scripts/openapi-filters.ts` writes those parameters into the spec; the
 * `openapiFilters` convention test holds the spec to the same function.
 */
import { fileURLToPath } from "url";
import { readdirSync } from "fs";
import path from "path";
import { z } from "zod";
import {
  filtersOf,
  type FilterConfig,
} from "../../../utils/parseQueryString.js";

const ROUTES = fileURLToPath(new URL("../../../routes", import.meta.url));

/** Cursor schemas whose folder does not name their list's URL. */
const PATH_OVERRIDES: Record<string, string> = {
  ListServiceAccessQuerySchema: "/v1/admin/services/access",
  ListUserSessionsQuerySchema: "/v1/admin/users/{id}/sessions",
  ListUpstreamProvidersQuerySchema: "/oauth/upstream/providers",
};

export interface DeclaredList {
  /** The schema's file, relative to `src/routes`. */
  file: string;
  exportName: string;
  filters: Record<string, FilterConfig>;
  /** The OpenAPI path of the list, or null when none matches. */
  path: string | null;
}

const RANGE = ["gte", "lte", "gt", "lt"] as const;

/** The filter's parameter names: `filter[f]`, `filter[f_op]`, `filter[f_gte]`. */
export interface FilterParam {
  name: string;
  description: string;
  schema: Record<string, unknown>;
}

const valueSchema = (config: FilterConfig): Record<string, unknown> => {
  const json = z.toJSONSchema(config.schema, {
    io: "input",
    unrepresentable: "any",
  }) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (Array.isArray(json.enum)) {
    out.type = "string";
    out.enum = json.enum;
  } else if (json.type === "boolean") {
    out.type = "string";
    out.enum = ["true", "false"];
  } else if (json.type === "integer" || json.type === "number") {
    out.type = json.type;
  } else {
    out.type = "string";
    if (
      json.format === "uuid" ||
      /^\^\(\[0-9a-fA-F\]\{8\}/.test(String(json.pattern))
    ) {
      out.format = "uuid";
    }
    for (const key of ["minLength", "maxLength"]) {
      if (typeof json[key] === "number") out[key] = json[key];
    }
  }
  return out;
};

const quoted = (names: string[]) => names.map((n) => `\`${n}\``).join(", ");

/** The documented parameters of one list's filters, in a stable order. */
export const filterParams = (
  filters: Record<string, FilterConfig>
): FilterParam[] => {
  const params: FilterParam[] = [];
  for (const [field, config] of Object.entries(filters)) {
    const value = valueSchema(config);
    const plain = config.operators.filter(
      (op) => !(RANGE as readonly string[]).includes(op)
    );
    const ranges = config.operators.filter((op) =>
      (RANGE as readonly string[]).includes(op)
    );
    if (plain.length > 0) {
      params.push({
        name: `filter[${field}]`,
        description:
          (config.description ?? `Filter by \`${field}\`.`) +
          ` Operators: ${quoted(plain)}` +
          (plain.includes("in") ? "; with `in`, a comma-separated list" : "") +
          (plain.some((op) =>
            ["contains", "startsWith", "endsWith"].includes(op)
          )
            ? ". `contains`, `startsWith` and `endsWith` ignore case and match the value literally"
            : "") +
          ". Repeat the key to add a clause; every clause must hold.",
        schema: value,
      });
    }
    if (plain.length > 1) {
      params.push({
        name: `filter[${field}_op]`,
        description: `The operator of \`filter[${field}]\`: ${quoted(plain)}. Default \`equals\`.`,
        schema: { type: "string", enum: plain, default: "equals" },
      });
    }
    for (const op of RANGE) {
      if (!ranges.includes(op)) continue;
      params.push({
        name: `filter[${field}_${op}]`,
        description: `\`${field}\` ${
          {
            gte: "at or after",
            lte: "at or before",
            gt: "after",
            lt: "before",
          }[op]
        } this value. Repeat the key to add a clause; every clause must hold.`,
        schema: value,
      });
    }
  }
  return params;
};

/** Every `schemas.ts` under `src/routes` that declares a cursor list. */
export const declaredLists = async (
  openapiPaths: string[]
): Promise<DeclaredList[]> => {
  const found: DeclaredList[] = [];
  const dirs = readdirSync(ROUTES, { recursive: true, encoding: "utf8" })
    .filter((f) => path.basename(f) === "schemas.ts")
    .sort();
  for (const file of dirs) {
    const mod = (await import(path.join(ROUTES, file))) as Record<
      string,
      unknown
    >;
    for (const [exportName, value] of Object.entries(mod)) {
      if (typeof value !== "object" || value === null) continue;
      const filters = filtersOf(value);
      if (!filters) continue;
      found.push({
        file,
        exportName,
        filters,
        path:
          PATH_OVERRIDES[exportName] ??
          pathOf(path.dirname(file), openapiPaths),
      });
    }
  }
  return found;
};

/**
 * The OpenAPI path a route folder serves: the folders mirror the URL, with a
 * `{param}` in the spec where the code has a singular folder.
 */
const pathOf = (dir: string, openapiPaths: string[]): string | null => {
  const folders = dir.split(path.sep);
  const hits = openapiPaths.filter((candidate) => {
    const segments = candidate.split("/").filter(Boolean);
    return (
      segments.length === folders.length &&
      segments.every((s, i) => s.startsWith("{") || s === folders[i])
    );
  });
  // `/notifications/connections` fits `/notifications/{id}` too: the path
  // with the fewest parameters is the folder's own.
  const params = (p: string) => (p.match(/\{/g) ?? []).length;
  const best = Math.min(...hits.map(params));
  const own = hits.filter((p) => params(p) === best);
  return own.length === 1 ? own[0] : null;
};
