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

/** One page of a core list (standard 5.15). */
export interface ListPage<T> {
  data: T[];
  hasMore: boolean;
  limit: number;
  /** Reads the page after this one; `null` on the last page. */
  nextCursor: string | null;
  /** Reads the page before this one; `null` on the first page. */
  prevCursor: string | null;
}

/**
 * A page as core sent it, normalised: a core older than `prevCursor` leaves
 * it out, and the page then says `null`, as it does on a first page.
 */
export const toListPage = <P extends { prevCursor?: string | null }>(
  page: P
): P & { prevCursor: string | null } => ({
  ...page,
  prevCursor: page.prevCursor ?? null,
});

/** Reads a cursor-paginated list to its end, `MAX_PAGE_SIZE` rows a request. */
export const readAllPages = async <T>(
  read: (page: PageQuery) => Promise<Page<T>>
): Promise<T[]> => {
  const rows: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await read({ limit: MAX_PAGE_SIZE, cursor });
    rows.push(...page.data);
    cursor = (page.hasMore && page.nextCursor) || undefined;
  } while (cursor);
  return rows;
};
