import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { UseInfiniteReturn } from "@kosmeo-ui/react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useAuth, useAxios } from "@/lib/auth";
import type { Bucket } from "./types";

interface BucketListResponse {
  data: Bucket[];
  hasMore: boolean;
  limit: number;
  nextCursor: string | null;
  prevCursor?: string | null;
}

const useInfiniteBuckets = (): UseInfiniteReturn<Bucket> => {
  const { hasPermission, currentOrganization } = useAuth();
  const axios = useAxios("fileService");

  const [queryString, setQueryString] = useState("limit=10");

  const enabled = hasPermission("tereo.files.buckets.read");

  const query = useInfiniteQuery<BucketListResponse, Error>({
    queryKey: [
      "buckets-infinite",
      currentOrganization?.id ?? null,
      queryString,
    ],
    enabled,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams(queryString);
      if (pageParam) params.set("cursor", pageParam as string);
      const res = await axios.get<BucketListResponse>(
        `/buckets?${params.toString()}`
      );
      return res.data;
    },
    staleTime: 0,
    gcTime: 0,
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

  const allData = (query.data?.pages ?? []).flatMap((p) => p.data);
  const lastPage = query.data?.pages[query.data.pages.length - 1];
  const hasMore = lastPage?.hasMore ?? query.hasNextPage ?? false;

  return {
    data: allData,
    hasMore,
    isLoading: query.isLoading,
    isLoadingMore: query.isFetchingNextPage,
    isReloading: query.isRefetching && allData.length > 0,
    error: query.error,
    onQueryChange,
    loadMore,
    reload,
  };
};

export default useInfiniteBuckets;
