import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { UseInfiniteReturn } from "@kosmeo-ui/react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useAuth, useAxios } from "@/lib/auth";
import type {
  CursorPage,
  EventType,
  EventTypeRow,
} from "@/features/webhooks/api/types";

/**
 * `GET /event-types` for InfiniteScroll. Mirrors @kosmeo-ui/react's
 * `useInfiniteCursor`, which keys and dedupes rows by `id` — event types have
 * none (their primary key is `eventType`), so rows get `id = eventType` here.
 */
const useInfiniteEventTypes = (): UseInfiniteReturn<EventTypeRow> => {
  const { hasPermission } = useAuth();
  const axios = useAxios("webhooks");

  const [queryString, setQueryString] = useState("limit=50");

  const query = useInfiniteQuery<CursorPage<EventType>, Error>({
    queryKey: ["webhook-event-types", "infinite", queryString],
    enabled: hasPermission("tereo.webhooks.event-types.read"),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) =>
      last.hasMore && last.nextCursor ? last.nextCursor : undefined,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams(queryString);
      if (pageParam) params.set("cursor", pageParam as string);
      const res = await axios.get<CursorPage<EventType>>(
        `/event-types?${params.toString()}`
      );
      return res.data;
    },
  });

  const queryRef = useRef(query);
  useLayoutEffect(() => {
    queryRef.current = query;
  });

  const onQueryChange = useCallback((newQueryString: string) => {
    setQueryString(new URLSearchParams(newQueryString).toString());
  }, []);

  const loadMore = useCallback(() => {
    const q = queryRef.current;
    // The default cancels and resends a request already in flight.
    if (q.hasNextPage) void q.fetchNextPage({ cancelRefetch: false });
  }, []);

  const reload = useCallback(() => {
    queryRef.current.refetch();
  }, []);

  const data = useMemo(
    () =>
      (query.data?.pages ?? []).flatMap((p) =>
        p.data.map((et) => ({ ...et, id: et.eventType }))
      ),
    [query.data]
  );

  const lastPage = query.data?.pages[query.data.pages.length - 1];

  return {
    data,
    hasMore: lastPage?.hasMore ?? query.hasNextPage ?? false,
    isLoading: query.isLoading,
    isLoadingMore: query.isFetchingNextPage,
    isReloading: query.isRefetching && data.length > 0,
    error: query.error,
    onQueryChange,
    loadMore,
    reload,
  };
};

export default useInfiniteEventTypes;
