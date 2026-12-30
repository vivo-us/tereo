import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { UseInfiniteReturn } from "@kosmeo-ui/react";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { ListSharesResponse, Share } from "./types";
import { useAuth, useAxios } from "@/lib/auth";

const useInfiniteShares = (bucketName: string): UseInfiniteReturn<Share> => {
  const { hasPermission, currentOrganization } = useAuth();
  const axios = useAxios("fileService");

  const [queryString, setQueryString] = useState("limit=25");

  const enabled = hasPermission("tereo.files.shares.read");

  const query = useInfiniteQuery<ListSharesResponse, Error>({
    queryKey: [
      `shares-${bucketName}-infinite`,
      currentOrganization?.id ?? null,
      queryString,
    ],
    enabled,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams(queryString);
      if (pageParam) params.set("cursor", pageParam as string);
      const res = await axios.get<ListSharesResponse>(
        `/buckets/${bucketName}/shares?${params.toString()}`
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

export default useInfiniteShares;
