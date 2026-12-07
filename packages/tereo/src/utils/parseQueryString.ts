import { createHash, createHmac, timingSafeEqual } from "crypto";
import { declareQueryKeys } from "./validateReq.js";
import { BadRequestError } from "./errors.js";
import { escapeLike } from "./db/like.js";
import { z } from "zod";

type Operator =
  | "equals"
  | "contains"
  | "in"
  | "gte"
  | "lte"
  | "gt"
  | "lt"
  | "startsWith"
  | "endsWith";

/** Ranges are spelled in the key (`filter[x_gte]`), never as an `_op` value. */
const RANGE_OPERATORS = new Set(["gte", "lte", "gt", "lt"]);

export interface FilterConfig {
  /** Allowed operators for this field */
  operators: Operator[];
  /** Zod schema to validate the filter value */
  schema: z.ZodType;
  /** What the filter matches, for the OpenAPI parameter's description. */
  description?: string;
  /** The Prisma field path (defaults to the filter key) */
  prismaField?: string;
  /**
   * Turns one parsed clause (`{ equals: v }`, `{ contains: v, mode }`, …) into
   * a `where` fragment, for filters that aren't a plain column: a relation
   * (`{ some: … }`) or a derived flag (`archived` → `archivedAt`). Fragments
   * are ANDed at the where root. Not applied to `_gte`/`_lte` range keys.
   */
  toWhere?: (clause: Record<string, unknown>) => Record<string, unknown>;
  /** The most values one `in` filter may list (default `MAX_IN_VALUES`). */
  maxInValues?: number;
  /** The longest one filter value may be (default `MAX_FILTER_VALUE_LENGTH`). */
  maxValueLength?: number;
}

export const MAX_FILTER_VALUE_LENGTH = 500;
export const MAX_IN_VALUES = 100;
// Repeated keys (`?filter[x]=a&filter[x]=b`) each become a clause.
export const MAX_CLAUSES_PER_FILTER = 20;

/**
 * Checked before a filter's own schema, so a filter on an unbounded column
 * (`z.string()`) cannot take a value of any size.
 */
const checkValueLength = (
  value: unknown,
  filterConfig: FilterConfig,
  filterKey: string,
  key: string,
  ctx: z.RefinementCtx
): boolean => {
  const max = filterConfig.maxValueLength ?? MAX_FILTER_VALUE_LENGTH;
  if (typeof value !== "string" || value.length <= max) return true;
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path: [key],
    message: `Values for "${filterKey}" may be at most ${max} characters`,
  });
  return false;
};

const CASE_INSENSITIVE_OPS = new Set(["contains", "startsWith", "endsWith"]);

/**
 * Merge every clause collected for one field into the top-level `where`.
 * Clauses whose keys don't clash fold into one per-field filter, so
 * `_lte` + `_gte` (in any order, suffix or `_op` form) yield one
 * `{ gte, lte }`. Clashing clauses (two `equals`, two `gte`, a
 * case-insensitive one beside another) go to a top-level
 * `where.AND` array instead — Prisma rejects `AND` inside a per-field filter.
 */
const mergeClausesIntoWhere = (
  where: Record<string, unknown>,
  prismaField: string,
  clauses: Record<string, unknown>[]
): void => {
  const merged: Record<string, unknown> = {};
  const clashing: Record<string, unknown>[] = [];
  for (const clause of clauses) {
    // `mode` applies to every operator in a filter, so a case-insensitive
    // clause never shares one with another operator.
    const clashes =
      Object.keys(merged).length > 0 &&
      ("mode" in clause ||
        "mode" in merged ||
        Object.keys(clause).some((op) => op in merged));
    if (clashes) clashing.push(clause);
    else Object.assign(merged, clause);
  }
  if (Object.keys(merged).length > 0) where[prismaField] = merged;
  if (clashing.length === 0) return;
  if (!Array.isArray(where.AND)) where.AND = [];
  const andArr = where.AND as Record<string, unknown>[];
  for (const clause of clashing) {
    andArr.push({ [prismaField]: clause });
  }
};

/**
 * Query values arrive as strings: "true"/"false" become booleans only when the
 * schema refuses the string, so a text filter can still match those words.
 */
const parseFilterValue = (schema: z.ZodType, value: unknown) => {
  const result = schema.safeParse(value);
  if (result.success || (value !== "true" && value !== "false")) return result;
  const coerced = schema.safeParse(value === "true");
  return coerced.success ? coerced : result;
};

/**
 * Build one or more Prisma filter clauses for a single field.
 *
 * Supports compound filters via repeated query keys (Express 5 simple parser
 * collapses `?filter[X]=A&filter[X]=B` into `{ "filter[X]": ["A","B"] }`).
 * Values and operators are paired by index; a scalar operator broadcasts to
 * all values; mismatched lengths are a validation error. Single-clause cases
 * are merged with the field's other clauses by `mergeClausesIntoWhere`.
 */
const buildFilterClauses = (
  filterKey: string,
  rawValue: unknown,
  rawOperator: unknown,
  filterConfig: FilterConfig,
  key: string,
  operatorKey: string,
  ctx: z.RefinementCtx
): Record<string, unknown>[] => {
  const values = Array.isArray(rawValue) ? rawValue : [rawValue];
  if (values.length > MAX_CLAUSES_PER_FILTER) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [key],
      message: `At most ${MAX_CLAUSES_PER_FILTER} values for "${filterKey}"`,
    });
    return [];
  }

  let operators: string[];
  if (Array.isArray(rawOperator)) {
    operators = rawOperator.map((o) => String(o));
  } else {
    const single =
      typeof rawOperator === "string" && rawOperator.length > 0
        ? rawOperator
        : "equals";
    operators = new Array(values.length).fill(single);
  }

  if (operators.length !== values.length) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [operatorKey],
      message: `Operator count (${operators.length}) does not match value count (${values.length}) for filter "${filterKey}"`,
    });
    return [];
  }

  const clauses: Record<string, unknown>[] = [];

  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    const operator = operators[i];

    if (RANGE_OPERATORS.has(operator)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [operatorKey],
        message: `Write a range as "filter[${filterKey}_${operator}]", not as an operator`,
      });
      return [];
    }
    if (!filterConfig.operators.includes(operator as Operator)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [operatorKey],
        message: `Operator "${operator}" not allowed for "${filterKey}"`,
      });
      return [];
    }

    if (operator === "in") {
      const inValues =
        typeof value === "string" ? value.split(",").map((v) => v.trim()) : [];
      const maxInValues = filterConfig.maxInValues ?? MAX_IN_VALUES;
      if (inValues.length > maxInValues) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `At most ${maxInValues} values for "${filterKey}"`,
        });
        return [];
      }

      const validated: unknown[] = [];
      let inHadError = false;
      for (const v of inValues) {
        if (!checkValueLength(v, filterConfig, filterKey, key, ctx)) {
          inHadError = true;
          continue;
        }
        const result = filterConfig.schema.safeParse(v);
        if (!result.success) {
          result.error.issues.forEach((issue) =>
            ctx.addIssue({ ...issue, path: [key] })
          );
          inHadError = true;
        } else {
          validated.push(result.data);
        }
      }
      if (inHadError) return [];
      if (validated.length > 0) clauses.push({ in: validated });
      continue;
    }

    if (!checkValueLength(value, filterConfig, filterKey, key, ctx)) return [];
    const result = parseFilterValue(filterConfig.schema, value);
    if (!result.success) {
      result.error.issues.forEach((issue) =>
        ctx.addIssue({ ...issue, path: [key] })
      );
      return [];
    }

    if (CASE_INSENSITIVE_OPS.has(operator)) {
      // Prisma hands these to LIKE as they are, so `_` and `%` would match
      // any character or run.
      const pattern =
        typeof result.data === "string" ? escapeLike(result.data) : result.data;
      clauses.push({ [operator]: pattern, mode: "insensitive" });
    } else {
      clauses.push({ [operator]: result.data });
    }
  }

  return clauses;
};

// 2 added `l`, the list the cursor was minted for; 3 added `f`, the filters it
// was minted under, and `p`, the way it pages. Older cursors are refused: a
// version-1 one could be replayed on another list, a version-2 one under
// other filters.
const CURSOR_VERSION = 3;

/** Query parameters that page a list rather than filter it. */
export const PAGING_PARAMS = [
  "limit",
  "cursor",
  "sort",
  "sortDir",
  "includeTotal",
] as const;

const PAGING = new Set<string>(PAGING_PARAMS);

/**
 * A short hash of a request's filters: every query parameter but the paging
 * ones and empty values, in key order. The raw query is hashed, not the
 * parsed `where`, because some lists read flags (`includeArchived`,
 * `deleted`) with a second schema.
 */
export const filterHash = (query: Record<string, unknown>): string => {
  const filters = Object.keys(query)
    .filter((key) => !PAGING.has(key))
    .sort()
    .flatMap((key) => {
      const raw = query[key];
      if (raw === undefined || raw === "") return [];
      return [[key, Array.isArray(raw) ? raw.map(String) : String(raw)]];
    });
  return createHash("sha256")
    .update(JSON.stringify(filters))
    .digest("base64url")
    .slice(0, 16);
};

export type CursorDirection = "next" | "prev";

export interface DecodedCursor {
  v: number;
  // The list the cursor belongs to (a hash of the request path), so it cannot
  // page through another list that sorts the same way. Absent when the cursor
  // was minted outside a request.
  l?: string;
  // The filters it was minted under (`filterHash`), so it cannot page a list
  // filtered differently. Absent when minted outside a request.
  f?: string;
  // `next` reads the rows after the cursor's row, `prev` the rows before.
  p: CursorDirection;
  // Signing key version used to produce the HMAC. Embedded so cursors minted
  // under an older key stay verifiable after a key rotation — callers pass a
  // resolver to `decodeCursor` that maps version → secret.
  kv: number;
  s: string;
  d: "asc" | "desc";
  k: unknown;
  id: string | number;
  // Set when the read includes the cursor's own row: a cursor minted where a
  // page had no row of its own to stand on (an empty page), at the position of
  // the cursor that read it.
  i?: true;
}

export type CursorKeyResolver = (keyVersion: number) => string | null;

const signCursor = (payload: string, secret: string): string =>
  createHmac("sha256", secret)
    .update(payload)
    .digest()
    .subarray(0, 16)
    .toString("base64url");

const verifyCursor = (
  payload: string,
  tag: string,
  secret: string
): boolean => {
  try {
    const expected = Buffer.from(signCursor(payload, secret), "base64url");
    const got = Buffer.from(tag, "base64url");
    if (expected.length !== got.length) return false;
    return timingSafeEqual(expected, got);
  } catch {
    return false;
  }
};

export const encodeCursor = (
  payload: {
    sort: string;
    sortDir: "asc" | "desc";
    sortValue: unknown;
    id: string | number;
    keyVersion: number;
    list?: string;
    filters?: string;
    direction?: CursorDirection;
    inclusive?: boolean;
  },
  hmacSecret: string
): string => {
  const body: DecodedCursor = {
    v: CURSOR_VERSION,
    ...(payload.list !== undefined && { l: payload.list }),
    ...(payload.filters !== undefined && { f: payload.filters }),
    p: payload.direction ?? "next",
    kv: payload.keyVersion,
    s: payload.sort,
    d: payload.sortDir,
    k:
      payload.sortValue instanceof Date
        ? payload.sortValue.toISOString()
        : payload.sortValue,
    id: payload.id,
    ...(payload.inclusive && { i: true as const }),
  };
  const b64 = Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
  return `${b64}.${signCursor(b64, hmacSecret)}`;
};

export const decodeCursor = (
  raw: string,
  expected: {
    sort: string;
    sortDir: "asc" | "desc";
    list?: string;
    filters?: string;
  },
  keyResolver: CursorKeyResolver
): DecodedCursor => {
  const parts = raw.split(".");
  if (parts.length !== 2) {
    throw new BadRequestError("invalid_cursor", "Cursor is malformed");
  }
  const [b64, tag] = parts;
  // Parse the payload first so we can look up the signing key by its embedded
  // version, THEN verify. The payload isn't trusted until verifyCursor passes,
  // so we only read the `kv` field (an integer) and reject anything else.
  let decoded: DecodedCursor;
  try {
    decoded = JSON.parse(Buffer.from(b64, "base64url").toString("utf8"));
  } catch {
    throw new BadRequestError("invalid_cursor", "Cursor payload invalid");
  }
  if (typeof decoded?.kv !== "number" || !Number.isInteger(decoded.kv)) {
    throw new BadRequestError("invalid_cursor", "Cursor missing key version");
  }
  const secret = keyResolver(decoded.kv);
  if (!secret) {
    throw new BadRequestError(
      "invalid_cursor",
      "Cursor signing key version is not configured"
    );
  }
  if (!verifyCursor(b64, tag, secret)) {
    throw new BadRequestError("invalid_cursor", "Cursor signature invalid");
  }
  if (decoded.v !== CURSOR_VERSION) {
    throw new BadRequestError("invalid_cursor", "Cursor version unsupported");
  }
  if (decoded.l !== expected.list) {
    throw new BadRequestError(
      "invalid_cursor",
      "Cursor belongs to another list"
    );
  }
  if (decoded.f !== expected.filters) {
    throw new BadRequestError(
      "invalid_cursor",
      "Cursor does not match the request's filters"
    );
  }
  if (decoded.p !== "next" && decoded.p !== "prev") {
    throw new BadRequestError("invalid_cursor", "Cursor direction invalid");
  }
  if (decoded.s !== expected.sort || decoded.d !== expected.sortDir) {
    throw new BadRequestError(
      "invalid_cursor",
      "Cursor does not match requested sort"
    );
  }
  return decoded;
};

interface CursorQuerySchemaConfig {
  filters?: Record<string, FilterConfig>;
  sortFields: Record<string, string>;
  defaultSort: string;
  defaultDir?: "asc" | "desc";
  defaultLimit?: number;
  maxLimit?: number;
  tiebreaker?: string;
  /** Keys of `sortFields` whose column can be NULL. */
  nullableSortFields?: string[];
}

export interface ParsedCursorQuery {
  /**
   * `includeTotal=true`: the response carries `total`, the rows the filters
   * match on every page. Every list offers it.
   */
  includeTotal: boolean;
  limit: number;
  sort: string;
  sortDir: "asc" | "desc";
  sortPrismaField: string;
  sortNullable: boolean;
  tiebreaker: string;
  cursor: string | null;
  orderBy: Array<Record<string, "asc" | "desc">>;
  where?: Record<string, unknown>;
  /**
   * The validated clauses of each filter (`{ equals: v }`, `{ in: [...] }`,
   * range clauses under the field's name), for a controller that must read a
   * value itself, such as a permission check on `filter[organizationId]`.
   */
  filterClauses: Record<string, Record<string, unknown>[]>;
}

const flip = (dir: "asc" | "desc"): "asc" | "desc" =>
  dir === "asc" ? "desc" : "asc";

/**
 * `{ user: { email: value } }` for the field `user.email`: a sort field may
 * name a column of a related row (one per row), which Prisma filters and
 * orders by nested objects.
 */
export const atPath = (
  field: string,
  value: unknown
): Record<string, unknown> =>
  field
    .split(".")
    .reduceRight<unknown>((inner, key) => ({ [key]: inner }), value) as Record<
    string,
    unknown
  >;

/** A row's value at a sort field's path (`user.email`). */
export const valueAtPath = (row: unknown, field: string): unknown =>
  field
    .split(".")
    .reduce<unknown>(
      (value, key) =>
        value === null || value === undefined
          ? undefined
          : (value as Record<string, unknown>)[key],
      row
    );

/** One `orderBy` entry; a nested one is typed as Prisma reads it loosely. */
const orderOn = (
  field: string,
  dir: "asc" | "desc"
): Record<string, "asc" | "desc"> =>
  atPath(field, dir) as Record<string, "asc" | "desc">;

/**
 * Build a Prisma `where` clause that reads past the given decoded cursor,
 * using keyset (tuple) comparison on (sortField, tiebreaker): the rows after
 * its row for a `next` cursor, the rows before it for a `prev` one.
 *
 * A backward read is a forward read in the reversed order: the sort
 * direction flips, and so does the tiebreaker's, which `pageWindow` orders
 * descending to match.
 */
export const buildCursorWhere = (
  decoded: DecodedCursor,
  sortPrismaField: string,
  tiebreaker: string,
  nullable = false
): Record<string, unknown> => {
  const backward = decoded.p === "prev";
  const dir = backward ? flip(decoded.d) : decoded.d;
  const op = dir === "asc" ? "gt" : "lt";
  // An inclusive cursor reads its own row too: only the comparison that
  // singles that row out (the tiebreaker's) takes the equal case.
  const orEqual = decoded.i === true ? "e" : "";
  // When sorting by the tiebreaker itself, the field is unique — no second
  // disambiguation clause is needed (and emitting one would produce a
  // duplicate-key object literal that silently drops the equality clause).
  if (sortPrismaField === tiebreaker) {
    return atPath(sortPrismaField, { [op + orEqual]: decoded.k });
  }
  // The tiebreaker is ordered asc reading forward (see
  // `createCursorQuerySchema`) whatever the primary sort's direction, and
  // desc reading backward, so its comparison follows the read's direction,
  // not the sort's. Reusing `op` would step through ties the wrong way.
  const pastTie = {
    [tiebreaker]: { [(backward ? "lt" : "gt") + orEqual]: decoded.id },
  };
  // Postgres puts NULLs last ascending and first descending, and no
  // comparison matches them, so they need their own clauses.
  if (decoded.k === null) {
    return {
      OR: [
        { ...atPath(sortPrismaField, null), ...pastTie },
        ...(dir === "desc" ? [atPath(sortPrismaField, { not: null })] : []),
      ],
    };
  }
  return {
    OR: [
      atPath(sortPrismaField, { [op]: decoded.k }),
      { ...atPath(sortPrismaField, decoded.k), ...pastTie },
      ...(nullable && dir === "asc" ? [atPath(sortPrismaField, null)] : []),
    ],
  };
};

/**
 * The `orderBy` for a read in `direction`: the query's own order forward,
 * the reverse of it (sort and tiebreaker both flipped) backward.
 */
export const orderByFor = (
  query: Pick<
    ParsedCursorQuery,
    "orderBy" | "sortPrismaField" | "sortDir" | "tiebreaker"
  >,
  direction: CursorDirection
): Array<Record<string, "asc" | "desc">> => {
  if (direction === "next") return query.orderBy;
  const order: Array<Record<string, "asc" | "desc">> = [
    orderOn(query.sortPrismaField, flip(query.sortDir)),
  ];
  if (query.sortPrismaField !== query.tiebreaker) {
    order.push({ [query.tiebreaker]: "desc" });
  }
  return order;
};

const parseFilters = (
  rest: Record<string, unknown>,
  filters: Record<string, FilterConfig>,
  ctx: z.RefinementCtx
): {
  where: Record<string, unknown>;
  filterClauses: Record<string, Record<string, unknown>[]>;
} => {
  const where: Record<string, unknown> = {};
  const filterClauses: Record<string, Record<string, unknown>[]> = {};
  const filterRegex = /^filter\[(.+?)\]$/;
  // Clauses per Prisma field, merged once every key is read so the result
  // doesn't depend on the order of the query string.
  const fieldClauses = new Map<string, Record<string, unknown>[]>();
  // Own properties only: `filter[constructor]` must not find Object's.
  const filterFor = (name: string): FilterConfig | undefined =>
    Object.hasOwn(filters, name) ? filters[name] : undefined;
  const addClauses = (field: string, clauses: Record<string, unknown>[]) => {
    fieldClauses.set(field, [...(fieldClauses.get(field) ?? []), ...clauses]);
  };

  for (const [key, rawValue] of Object.entries(rest)) {
    const match = key.match(filterRegex);
    if (!match || rawValue === undefined || rawValue === "") continue;

    const filterKey = match[1];
    // An `_op` key belongs to the field it names, which must be allowed and
    // present: the field's own pass reads and checks the operator.
    if (filterKey.endsWith("_op") && !filterFor(filterKey)) {
      const base = filterKey.slice(0, -"_op".length);
      const baseValue = rest[`filter[${base}]`];
      if (!filterFor(base)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `Filter field "${base}" is not allowed`,
        });
      } else if (baseValue === undefined || baseValue === "") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `"${key}" needs "filter[${base}]"`,
        });
      }
      continue;
    }

    const rangeMatch = filterKey.match(/^(.+?)_(gte|lte|gt|lt)$/);
    if (rangeMatch) {
      const [, fieldName, operator] = rangeMatch;
      const filterConfig = filterFor(fieldName);

      if (!filterConfig) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `Filter field "${fieldName}" is not allowed`,
        });
        continue;
      }

      if (!filterConfig.operators.includes(operator as Operator)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `Operator "${operator}" not allowed for "${fieldName}"`,
        });
        continue;
      }

      // A repeated key adds a clause; every clause must hold.
      const values = Array.isArray(rawValue) ? rawValue : [rawValue];
      if (values.length > MAX_CLAUSES_PER_FILTER) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `At most ${MAX_CLAUSES_PER_FILTER} values for "${fieldName}"`,
        });
        continue;
      }
      const rangeClauses: Record<string, unknown>[] = [];
      let valid = true;
      for (const value of values) {
        if (!checkValueLength(value, filterConfig, fieldName, key, ctx)) {
          valid = false;
          continue;
        }
        const valueResult = filterConfig.schema.safeParse(value);
        if (!valueResult.success) {
          valueResult.error.issues.forEach((issue) => {
            ctx.addIssue({ ...issue, path: [key] });
          });
          valid = false;
          continue;
        }
        rangeClauses.push({ [operator]: valueResult.data });
      }
      if (valid)
        addClauses(filterConfig.prismaField || fieldName, rangeClauses);
      continue;
    }

    const filterConfig = filterFor(filterKey);
    if (!filterConfig) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: `Filter field "${filterKey}" is not allowed`,
      });
      continue;
    }

    const operatorKey = `filter[${filterKey}_op]`;
    const clauses = buildFilterClauses(
      filterKey,
      rawValue,
      rest[operatorKey],
      filterConfig,
      key,
      operatorKey,
      ctx
    );
    if (clauses.length === 0) continue;
    filterClauses[filterKey] = clauses;

    if (filterConfig.toWhere) {
      if (!Array.isArray(where.AND)) where.AND = [];
      for (const clause of clauses) {
        (where.AND as Record<string, unknown>[]).push(
          filterConfig.toWhere(clause)
        );
      }
      continue;
    }

    addClauses(filterConfig.prismaField || filterKey, clauses);
  }

  for (const [field, clauses] of fieldClauses) {
    mergeClausesIntoWhere(where, field, clauses);
  }
  return { where, filterClauses };
};

const declaredFilters = new WeakMap<object, Record<string, FilterConfig>>();

/**
 * The filters a schema from `createCursorQuerySchema` declares. The OpenAPI
 * documents them as parameters; a convention test holds the two together.
 */
export const filtersOf = (
  schema: object
): Record<string, FilterConfig> | undefined => declaredFilters.get(schema);

/**
 * Creates a Zod schema for cursor-paginated list endpoints.
 *
 * The parsed output exposes `cursor` as the raw opaque string — HMAC decode
 * happens in the controller (which owns the signing key) via `decodeCursor()`.
 * Use `buildCursorWhere()` + `encodeCursor()` alongside this schema.
 */
export const createCursorQuerySchema = (config: CursorQuerySchemaConfig) => {
  const {
    filters = {},
    sortFields,
    defaultSort,
    defaultDir = "desc",
    defaultLimit = 50,
    maxLimit = 200,
    tiebreaker = "id",
    nullableSortFields = [],
  } = config;

  const sortFieldKeys = Object.keys(sortFields);
  if (sortFieldKeys.length === 0) {
    throw new Error("createCursorQuerySchema requires at least one sortField");
  }
  if (!sortFields[defaultSort]) {
    throw new Error(`defaultSort "${defaultSort}" is not in sortFields`);
  }

  const schema = z
    .object({
      limit: z.coerce.number().int().min(1).max(maxLimit).default(defaultLimit),
      cursor: z.string().optional(),
      sort: z.enum(sortFieldKeys as [string, ...string[]]).default(defaultSort),
      sortDir: z.enum(["asc", "desc"]).default(defaultDir),
      // Strict: z.coerce.boolean() would read "false" as true.
      includeTotal: z.enum(["true", "false"]).optional(),
    })
    .passthrough()
    .transform((data, ctx): ParsedCursorQuery => {
      const { limit, cursor, sort, sortDir, includeTotal, ...rest } = data;
      const sortPrismaField = sortFields[sort];

      // Always: a list with no filters refuses every `filter[...]`.
      const { where, filterClauses } = parseFilters(rest, filters, ctx);

      const orderBy: Array<Record<string, "asc" | "desc">> = [
        orderOn(sortPrismaField, sortDir as "asc" | "desc"),
      ];
      if (sortPrismaField !== tiebreaker) {
        orderBy.push({ [tiebreaker]: "asc" });
      }

      return {
        includeTotal: includeTotal === "true",
        limit,
        sort,
        sortDir,
        sortPrismaField,
        sortNullable: nullableSortFields.includes(sort),
        tiebreaker,
        cursor: cursor ?? null,
        orderBy,
        where: Object.keys(where).length > 0 ? where : undefined,
        filterClauses,
      };
    });
  declaredFilters.set(schema, filters);
  return declareQueryKeys(schema, {
    keys: [...PAGING_PARAMS],
    prefixes: ["filter["],
  });
};

/**
 * Merges a filter `where` with a keyset `cursorWhere` into a single Prisma
 * where clause (using AND if both are present).
 */
export const mergeCursorWhere = (
  where: Record<string, unknown> | undefined,
  cursorWhere: Record<string, unknown> | undefined
): Record<string, unknown> | undefined => {
  if (!where && !cursorWhere) return undefined;
  if (!where) return cursorWhere;
  if (!cursorWhere) return where;
  return { AND: [where, cursorWhere] };
};
