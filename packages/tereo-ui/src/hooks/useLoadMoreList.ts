import { useInfiniteQuery } from "@tanstack/react-query";
import type { QueryKey } from "@tanstack/react-query";
import { appendNew } from "@/utils/fetchAllPages";
import type { AxiosInstance } from "axios";
import { useMemo } from "react";

/** One page of a core list (standard 5.15). */
export interface ListPage<T> {
  data: T[];
  hasMore: boolean;
  limit: number;
  nextCursor: string | null;
  prevCursor: string | null;
  /** Asked for on the first page only. */
  total?: number;
}

/** Rows a page of a short list holds; "Load more" reads the next one. */
const PAGE_SIZE = 50;

/**
 * A short cursor-paged list inside a page, read one page at a time with a
 * "Load more" button: `rows` holds every page read so far, `total` the rows
 * the list holds in all (asked for on the first page only). Its `sort`,
 * `sortDir` and filters belong in `params`, and in `queryKey` with them.
 */
const useLoadMoreList = <T>({
  axios,
  queryKey,
  endpoint,
  params = {},
  enabled = true,
}: {
  axios: AxiosInstance;
  queryKey: QueryKey;
  endpoint: string;
  params?: Record<string, string>;
  enabled?: boolean;
}) => {
  const query = useInfiniteQuery({
    queryKey,
    enabled,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }): Promise<ListPage<T>> => {
      const res = await axios.get<ListPage<T>>(endpoint, {
        params: {
          ...params,
          limit: PAGE_SIZE,
          ...(pageParam ? { cursor: pageParam } : { includeTotal: "true" }),
        },
      });
      return res.data;
    },
    getNextPageParam: (last) =>
      last.hasMore && last.nextCursor ? last.nextCursor : undefined,
  });
  // A row that moved between pages comes back on a later one: shown once.
  const rows = useMemo(() => {
    const seen = new Set<unknown>();
    return (query.data?.pages ?? []).reduce<T[]>(
      (all, p) => appendNew(all, p.data ?? [], seen),
      []
    );
  }, [query.data]);
  return { ...query, rows, total: query.data?.pages[0]?.total };
};

export default useLoadMoreList;
