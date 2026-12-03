import { getRequestPath, getRequestQuery } from "./requestId.js";
import { filterHash, valueAtPath } from "./parseQueryString.js";
import env from "../env.js";
import {
  createCursorSigner,
  type CursorPageQuery,
  type CursorResult,
  type CursorWindow,
} from "./cursorSigner.js";

const requestFilters = (): string | undefined => {
  const query = getRequestQuery();
  return query === undefined ? undefined : filterHash(query);
};

/**
 * Signs the opaque cursors every list endpoint hands out. One key for the
 * whole service (`CURSOR_SIGNING_KEY_V{n}`), deliberately distinct from the
 * OAuth2 JWT keys — those are RSA for asymmetric token signing; this is a
 * symmetric HMAC for cursor MAC tags. A cursor is bound to the request path
 * and the filters of the list that minted it.
 */
export const {
  decodeListCursor,
  encodeListCursor,
  pageWindow,
  buildCursorPageResponse,
} = createCursorSigner({
  env,
  prefix: "CURSOR",
  listScope: getRequestPath,
  listFilters: requestFilters,
});

export { buildCursorWhere, mergeCursorWhere } from "./parseQueryString.js";

// A cursor carries a date as its ISO string, a row as a Date: compared as
// strings, which order as the dates do.
const comparable = (v: unknown): unknown =>
  v instanceof Date ? v.toISOString() : v;

/**
 * Orders two sort values ascending, NULL (or a missing value) after every
 * other, as Postgres does: last ascending and, the order reversed, first
 * descending, as the lists the database pages put them.
 */
const compareValues = (a: unknown, b: unknown): number => {
  const x = comparable(a);
  const y = comparable(b);
  const xNull = x === null || x === undefined;
  const yNull = y === null || y === undefined;
  if (xNull || yNull) return xNull === yNull ? 0 : xNull ? 1 : -1;
  return (x as string | number) < (y as string | number)
    ? -1
    : (x as string | number) > (y as string | number)
      ? 1
      : 0;
};

/**
 * A page of rows already read in full, for a bounded list no query pages by
 * keyset (a recursive one, or one held in memory): the rows after a `next`
 * cursor's row, or before a `prev` one, cut as `pageWindow`'s `where` and
 * `orderBy` would cut them, with every row counted as `total` when asked.
 * Feed the result to `buildCursorPageResponse` with the same `window`.
 */
export const pageLoadedRows = <T extends Record<string, unknown>>(
  rows: T[],
  query: CursorPageQuery,
  window: Pick<CursorWindow, "direction" | "cursor">
): CursorResult<T> => {
  const key = (row: T): [unknown, unknown] => [
    valueAtPath(row, query.sortPrismaField),
    row[query.tiebreaker],
  ];
  const compare = (
    [ak, aid]: [unknown, unknown],
    [bk, bid]: [unknown, unknown]
  ) =>
    (query.sortDir === "asc" ? 1 : -1) * compareValues(ak, bk) ||
    compareValues(aid, bid);
  const ordered = [...rows].sort((a, b) => compare(key(a), key(b)));
  const { cursor } = window;
  // An inclusive cursor reads its own row too.
  const past = (r: T, sign: 1 | -1) => {
    const c = sign * compare(key(r), [cursor!.k, cursor!.id]);
    return c > 0 || (c === 0 && cursor!.i === true);
  };
  const read = !cursor
    ? ordered
    : window.direction === "prev"
      ? ordered.filter((r) => past(r, -1)).reverse()
      : ordered.filter((r) => past(r, 1));
  return {
    data: read.slice(0, query.limit),
    hasMore: read.length > query.limit,
    ...(query.includeTotal && { total: rows.length }),
  };
};
