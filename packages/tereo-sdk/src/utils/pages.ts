/** Core's largest `limit`: reading a whole list takes the fewest requests. */
export const MAX_PAGE_SIZE = 200;

export interface PageQuery {
  limit: number;
  cursor?: string;
}

export interface Page<T> {
  data: T[];
  hasMore: boolean;
  nextCursor: string | null;
}

/** The paging parameters every core list takes (standard 5.15). */
export interface ListQuery {
  /** 1 to 200, default 50. */
  limit?: number;
  /** A page's `nextCursor` or `prevCursor`, read with the same sort and filters. */
  cursor?: string;
  sortDir?: "asc" | "desc";
  /**
   * Adds `total` to the page: the rows the filters match across every page.
   * Ask on the first page only; on the largest lists a count is slow.
   */
  includeTotal?: boolean;
}

/** One page of a core list (standard 5.15). */
export interface ListPage<T> {
  data: T[];
  hasMore: boolean;
  limit: number;
  /** Reads the page after this one; `null` on the last page. */
  nextCursor: string | null;
  /** Reads the page before this one; `null` on the first page. */
  prevCursor: string | null;
  /** With `includeTotal`: the rows the filters match across every page. */
  total?: number;
}

/**
 * A page as core sent it, normalised: a core older than `prevCursor` leaves
 * it out, and the page then says `null`, as it does on a first page.
 */
export const toListPage = <
  P extends { data: unknown; prevCursor?: string | null },
>(
  page: P
): P & { prevCursor: string | null } => ({
  ...page,
  prevCursor: page.prevCursor ?? null,
});

/**
 * Reads a cursor-paginated list to its end, `MAX_PAGE_SIZE` rows a request.
 * A row whose sort value changed while the list was read can come back on a
 * later page (standard 5.15): a row whose `id` was already read is dropped.
 */
export const readAllPages = async <T>(
  read: (page: PageQuery) => Promise<Page<T>>
): Promise<T[]> => {
  const rows: T[] = [];
  const seen = new Set<unknown>();
  let cursor: string | undefined;
  do {
    const page = await read({ limit: MAX_PAGE_SIZE, cursor });
    for (const row of page.data) {
      const id = (row as { id?: unknown } | null)?.id;
      if (id !== undefined && id !== null) {
        if (seen.has(id)) continue;
        seen.add(id);
      }
      rows.push(row);
    }
    cursor = (page.hasMore && page.nextCursor) || undefined;
  } while (cursor);
  return rows;
};
