import { BadRequestError } from "./errors.js";
import { createHash } from "crypto";
import { z } from "zod";
import {
  encodeCursor,
  decodeCursor,
  buildCursorWhere,
  mergeCursorWhere,
  orderByFor,
  valueAtPath,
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
  /** Reads the row at `sortValue` and `id` too, not only those past it. */
  inclusive?: boolean;
}

export interface CursorSigner {
  decodeListCursor(
    raw: string,
    expected: { sort: string; sortDir: "asc" | "desc" }
  ): DecodedCursor;
  encodeListCursor(payload: ListCursorPayload): string;
  /**
   * The `where` and `orderBy` to read the page `parsed.cursor` points at:
   * forward from a `next` cursor (or the first page), backward, in reversed
   * order, from a `prev` one.
   */
  pageWindow(
    parsed: CursorWindowQuery,
    additionalWhere?: Record<string, unknown>,
    options?: PageWindowOptions
  ): CursorWindow;
  /**
   * The list response for rows read through `window`: rows in the list's
   * order, `nextCursor` at the last, `prevCursor` at the first (null on the
   * first page). `hasMore` says whether a page follows this one: on a page
   * read backward it does, the page the cursor was taken from. A page with
   * no rows mints its cursors where the request's cursor stood, reading that
   * row too, so an empty page still leads back and forth without a skip.
   */
  buildCursorPageResponse<T extends Record<string, unknown>>(
    result: CursorResult<T>,
    query: CursorPageQuery,
    window: Pick<CursorWindow, "direction">,
    options?: PageResponseOptions<T>
  ): CursorPage<T>;
}

/**
 * For a sort value JSON can't carry as is (a bigint travels as a string),
 * `decodeSortValue` turns the cursor's value back into the column's type.
 */
export interface PageWindowOptions {
  decodeSortValue?: (k: unknown) => unknown;
}

/**
 * `sortValue` reads a row's sort value when it isn't the row's
 * `sortPrismaField` as JSON can carry it (a bigint, or a joined column).
 */
export interface PageResponseOptions<T> {
  sortValue?: (row: T) => unknown;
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
> & { sortNullable?: boolean; includeTotal?: boolean };

export interface CursorWindow {
  where?: Record<string, unknown>;
  orderBy: Array<Record<string, "asc" | "desc">>;
  direction: CursorDirection;
  /** The cursor read, for a list that pages in its own SQL. */
  cursor?: DecodedCursor;
  /**
   * With `includeTotal`, the `where` to count `total` over: the window's
   * filters without the cursor's keyset clause (`{}` when there are none).
   * Absent otherwise, so a `db` function counts only when it is set.
   */
  countWhere?: Record<string, unknown>;
}

export type CursorPageQuery = Pick<
  ParsedCursorQuery,
  "cursor" | "sort" | "sortDir" | "sortPrismaField" | "tiebreaker" | "limit"
> & { includeTotal?: boolean };

export interface CursorPage<T> {
  data: T[];
  hasMore: boolean;
  limit: number;
  nextCursor: string | null;
  prevCursor: string | null;
  /** The rows the filters match, when the list offers `includeTotal`. */
  total?: number;
}

export interface CursorResult<T> {
  data: T[];
  hasMore: boolean;
  total?: number;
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

  const pageWindow = (
    parsed: CursorWindowQuery,
    additionalWhere?: Record<string, unknown>,
    options: PageWindowOptions = {}
  ): CursorWindow => {
    const base = additionalWhere
      ? mergeCursorWhere(parsed.where, additionalWhere)
      : parsed.where;
    const count = parsed.includeTotal ? { countWhere: base ?? {} } : {};
    if (!parsed.cursor) {
      return {
        where: base,
        orderBy: parsed.orderBy,
        direction: "next",
        ...count,
      };
    }
    const decoded = decodeListCursor(parsed.cursor, {
      sort: parsed.sort,
      sortDir: parsed.sortDir,
    });
    if (options.decodeSortValue) {
      // A cursor with a valid tag but a value the column can't take (a
      // non-numeric string for a bigint) is the client's fault, not a 500.
      try {
        decoded.k = options.decodeSortValue(decoded.k);
      } catch {
        throw new BadRequestError(
          "invalid_cursor",
          "Cursor payload is malformed"
        );
      }
    }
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
      cursor: decoded,
      ...count,
    };
  };

  const buildCursorPageResponse = <T extends Record<string, unknown>>(
    result: CursorResult<T>,
    query: CursorPageQuery,
    window: Pick<CursorWindow, "direction">,
    options: PageResponseOptions<T> = {}
  ): CursorPage<T> => {
    if (query.includeTotal && result.total === undefined) {
      // Every list offers includeTotal; one whose read left it out is a bug.
      throw new Error("The list was asked for a total and counted none");
    }
    const backward = window.direction === "prev";
    // A backward read fetched its rows in reverse.
    const data = backward ? [...result.data].reverse() : result.data;
    const sortValueOf =
      options.sortValue ??
      ((row: T) => valueAtPath(row, query.sortPrismaField));
    const at = (
      row: T | undefined,
      direction: CursorDirection
    ): string | null => {
      const id = row?.[query.tiebreaker];
      if (!row || (typeof id !== "string" && typeof id !== "number")) {
        return null;
      }
      return encodeListCursor({
        sort: query.sort,
        sortDir: query.sortDir,
        sortValue: sortValueOf(row),
        id,
        direction,
      });
    };
    // Where the request's cursor stood, reading its row too: for a page
    // with no row of its own to mint a cursor at.
    const atRequestCursor = (direction: CursorDirection): string | null => {
      if (query.cursor == null) return null;
      const read = decodeListCursor(query.cursor, {
        sort: query.sort,
        sortDir: query.sortDir,
      });
      return encodeListCursor({
        sort: query.sort,
        sortDir: query.sortDir,
        sortValue: read.k,
        id: read.id,
        direction,
        inclusive: true,
      });
    };
    const first = data[0];
    const last = data[data.length - 1];
    const total = result.total !== undefined && { total: result.total };
    if (backward) {
      // `result.hasMore` says whether rows precede the page. The page the
      // cursor was taken from follows it.
      return {
        data,
        hasMore: true,
        limit: query.limit,
        nextCursor: last ? at(last, "next") : atRequestCursor("next"),
        prevCursor: result.hasMore ? at(first, "prev") : null,
        ...total,
      };
    }
    return {
      data,
      hasMore: result.hasMore,
      limit: query.limit,
      nextCursor: result.hasMore ? at(last, "next") : null,
      prevCursor:
        query.cursor == null
          ? null
          : first
            ? at(first, "prev")
            : atRequestCursor("prev"),
      ...total,
    };
  };

  return {
    decodeListCursor,
    encodeListCursor,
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
