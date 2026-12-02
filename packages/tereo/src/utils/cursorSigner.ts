import { createHash } from "crypto";
import { z } from "zod";
import {
  encodeCursor,
  decodeCursor,
  buildCursorWhere,
  mergeCursorWhere,
  orderByFor,
  type CursorDirection,
  type CursorKeyResolver,
  type DecodedCursor,
  type ParsedCursorQuery,
} from "./parseQueryString.js";

export interface ListCursorPayload {
  sort: string;
  sortDir: "asc" | "desc";
  sortValue: unknown;
  id: string | number;
  /** Default `next`. */
  direction?: CursorDirection;
}

export interface CursorSigner {
  decodeListCursor(
    raw: string,
    expected: { sort: string; sortDir: "asc" | "desc" }
  ): DecodedCursor;
  encodeListCursor(payload: ListCursorPayload): string;
  applyCursorToWhere(
    parsed: {
      cursor: string | null;
      sort: string;
      sortDir: "asc" | "desc";
      sortPrismaField: string;
      sortNullable?: boolean;
      tiebreaker: string;
      where?: Record<string, unknown>;
    },
    additionalWhere?: Record<string, unknown>
  ): Record<string, unknown> | undefined;
  /**
   * The `where` and `orderBy` to read the page `parsed.cursor` points at:
   * forward from a `next` cursor (or the first page), backward, in reversed
   * order, from a `prev` one.
   */
  pageWindow(
    parsed: CursorWindowQuery,
    additionalWhere?: Record<string, unknown>
  ): CursorWindow;
  /**
   * The list response for rows read through `window`: rows in the list's
   * order, `nextCursor` at the last, `prevCursor` at the first (null on the
   * first page).
   */
  buildCursorPageResponse<T extends Record<string, unknown>>(
    result: { data: T[]; hasMore: boolean },
    query: CursorPageQuery,
    window?: Pick<CursorWindow, "direction">
  ): CursorPage<T>;
}

export type CursorWindowQuery = Pick<
  ParsedCursorQuery,
  | "cursor"
  | "sort"
  | "sortDir"
  | "sortPrismaField"
  | "tiebreaker"
  | "orderBy"
  | "where"
> & { sortNullable?: boolean };

export interface CursorWindow {
  where?: Record<string, unknown>;
  orderBy: Array<Record<string, "asc" | "desc">>;
  direction: CursorDirection;
}

export type CursorPageQuery = Pick<
  ParsedCursorQuery,
  "cursor" | "sort" | "sortDir" | "sortPrismaField" | "tiebreaker" | "limit"
>;

export interface CursorPage<T> {
  data: T[];
  hasMore: boolean;
  limit: number;
  nextCursor: string | null;
  prevCursor: string | null;
}

/**
 * Build a service-scoped cursor signer that reads HMAC keys from the service's
 * env via the `{prefix}_SIGNING_KEY_V{N}` + `{prefix}_ACTIVE_SIGNING_KEY_VERSION`
 * convention. Cursors embed the `kv` they were minted with, so rotating the
 * active version doesn't invalidate in-flight pagination — old cursors keep
 * validating against their original key version until they expire from client
 * state.
 *
 * `listScope` names the list being paged — the request path — when a cursor
 * is minted and when it is read back; a cursor is refused on any other list,
 * even one with the same sort. `listFilters` does the same for the request's
 * filters (`filterHash`).
 */
export const createCursorSigner = (config: {
  env: Record<string, unknown>;
  prefix: string;
  listScope?: () => string | undefined;
  listFilters?: () => string | undefined;
}): CursorSigner => {
  const { env, prefix } = config;

  const currentList = (): string | undefined => {
    const scope = config.listScope?.();
    return scope === undefined
      ? undefined
      : createHash("sha256").update(scope).digest("base64url").slice(0, 16);
  };

  const keyResolver: CursorKeyResolver = (keyVersion) => {
    const raw = env[`${prefix}_SIGNING_KEY_V${keyVersion}`];
    return typeof raw === "string" && raw.length > 0 ? raw : null;
  };

  const getActiveKeyVersion = (): number => {
    const v = env[`${prefix}_ACTIVE_SIGNING_KEY_VERSION`];
    if (typeof v !== "number") {
      throw new Error(
        `${prefix}_ACTIVE_SIGNING_KEY_VERSION is not a number; check env schema`
      );
    }
    return v;
  };

  const getActiveSecret = (): string => {
    const version = getActiveKeyVersion();
    const secret = keyResolver(version);
    if (!secret) {
      throw new Error(
        `${prefix}_SIGNING_KEY_V${version} is not configured; cannot sign cursors`
      );
    }
    return secret;
  };

  const decodeListCursor = (
    raw: string,
    expected: { sort: string; sortDir: "asc" | "desc" }
  ): DecodedCursor =>
    decodeCursor(
      raw,
      { ...expected, list: currentList(), filters: config.listFilters?.() },
      keyResolver
    );

  const encodeListCursor = (payload: ListCursorPayload): string =>
    encodeCursor(
      {
        ...payload,
        keyVersion: getActiveKeyVersion(),
        list: currentList(),
        filters: config.listFilters?.(),
      },
      getActiveSecret()
    );

  const applyCursorToWhere = (
    parsed: {
      cursor: string | null;
      sort: string;
      sortDir: "asc" | "desc";
      sortPrismaField: string;
      sortNullable?: boolean;
      tiebreaker: string;
      where?: Record<string, unknown>;
    },
    additionalWhere?: Record<string, unknown>
  ): Record<string, unknown> | undefined => {
    const base = additionalWhere
      ? mergeCursorWhere(parsed.where, additionalWhere)
      : parsed.where;

    if (!parsed.cursor) return base;

    const decoded = decodeListCursor(parsed.cursor, {
      sort: parsed.sort,
      sortDir: parsed.sortDir,
    });
    const cursorWhere = buildCursorWhere(
      decoded,
      parsed.sortPrismaField,
      parsed.tiebreaker,
      parsed.sortNullable
    );
    return mergeCursorWhere(base, cursorWhere);
  };

  const pageWindow = (
    parsed: CursorWindowQuery,
    additionalWhere?: Record<string, unknown>
  ): CursorWindow => {
    const base = additionalWhere
      ? mergeCursorWhere(parsed.where, additionalWhere)
      : parsed.where;
    if (!parsed.cursor) {
      return { where: base, orderBy: parsed.orderBy, direction: "next" };
    }
    const decoded = decodeListCursor(parsed.cursor, {
      sort: parsed.sort,
      sortDir: parsed.sortDir,
    });
    const cursorWhere = buildCursorWhere(
      decoded,
      parsed.sortPrismaField,
      parsed.tiebreaker,
      parsed.sortNullable
    );
    return {
      where: mergeCursorWhere(base, cursorWhere),
      orderBy: orderByFor(parsed, decoded.p),
      direction: decoded.p,
    };
  };

  const buildCursorPageResponse = <T extends Record<string, unknown>>(
    result: { data: T[]; hasMore: boolean },
    query: CursorPageQuery,
    window: Pick<CursorWindow, "direction"> = { direction: "next" }
  ): CursorPage<T> => {
    const backward = window.direction === "prev";
    // A backward read fetched its rows in reverse.
    const data = backward ? [...result.data].reverse() : result.data;
    const at = (
      row: T | undefined,
      direction: CursorDirection
    ): string | null => {
      const id = row?.[query.tiebreaker];
      if (typeof id !== "string" && typeof id !== "number") return null;
      return encodeListCursor({
        sort: query.sort,
        sortDir: query.sortDir,
        sortValue: row?.[query.sortPrismaField],
        id,
        direction,
      });
    };
    const first = data[0];
    const last = data[data.length - 1];
    // Reading backward, `hasMore` says whether rows precede the page; the
    // page it was read from follows it.
    return {
      data,
      hasMore: backward ? data.length > 0 : result.hasMore,
      limit: query.limit,
      nextCursor: backward || result.hasMore ? at(last, "next") : null,
      prevCursor: (backward ? result.hasMore : query.cursor != null)
        ? at(first, "prev")
        : null,
    };
  };

  return {
    decodeListCursor,
    encodeListCursor,
    applyCursorToWhere,
    pageWindow,
    buildCursorPageResponse,
  };
};

type CursorSigningEnvFields<P extends string> = {
  [K in `${P}_ACTIVE_SIGNING_KEY_VERSION`]: z.ZodDefault<z.ZodNumber>;
};

/**
 * The env field naming the version that signs. The keys themselves,
 * `{prefix}_SIGNING_KEY_V{n}` for any n, can't be listed in a Zod object;
 * the env schema gathers them by name.
 */
export const cursorSigningEnvFields = <P extends string>(
  prefix: P
): CursorSigningEnvFields<P> =>
  ({
    [`${prefix}_ACTIVE_SIGNING_KEY_VERSION`]: z.coerce
      .number()
      .int()
      .positive()
      .default(1),
  }) as CursorSigningEnvFields<P>;

export type { DecodedCursor, CursorKeyResolver };
