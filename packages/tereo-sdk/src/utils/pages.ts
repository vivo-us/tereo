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
