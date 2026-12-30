import { useCallback, useLayoutEffect, useRef } from "react";
import type { UseInfiniteReturn } from "@kosmeo-ui/react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useAuth, useAxios } from "@/lib/auth";

export interface SearchObjectResult {
  id: string;
  key: string;
  contentType: string;
  sizeBytes: string;
  etag: string;
  tags: string[];
  updatedAt: string;
}

interface SearchListResponse {
  data: SearchObjectResult[];
  hasMore: boolean;
  limit: number;
  nextCursor: string | null;
  prevCursor?: string | null;
}

interface UseInfiniteSearchObjectsOptions {
  enabled?: boolean;
}

const PAGE_LIMIT = 50;

// These tables have no sort, filters or page size to change.
const ignoreQuery = () => {};

const buildQueryString = (prefix: string, term: string): string => {
  const params = new URLSearchParams();
  // Express 5's simple query parser collapses repeated keys into an array, which
  // the shared filter parser pairs by index into AND-merged Prisma clauses.
  if (prefix) {
    params.append("filter[objectKey]", prefix);
    params.append("filter[objectKey_op]", "startsWith");
  }
  params.append("filter[objectKey]", term);
  params.append("filter[objectKey_op]", "contains");
  params.append("limit", String(PAGE_LIMIT));
  params.append("sort", "objectKey");
  params.append("sortDir", "asc");
  return params.toString();
};

const useInfiniteSearchObjects = (
  bucketName: string | undefined,
  prefix: string,
  searchTerm: string,
  options?: UseInfiniteSearchObjectsOptions
): UseInfiniteReturn<SearchObjectResult> => {
  const { hasPermission, currentOrganization } = useAuth();
  const axios = useAxios("fileService");

  const trimmed = searchTerm.trim();
  const enabled =
    (options?.enabled ?? true) &&
    hasPermission("tereo.files.objects.read") &&
    !!bucketName &&
    trimmed.length > 0;

  const baseQueryString = enabled ? buildQueryString(prefix, trimmed) : "";

  const query = useInfiniteQuery<SearchListResponse, Error>({
    queryKey: [
      "object-search-infinite",
      bucketName,
      prefix,
      trimmed,
      currentOrganization?.id ?? null,
    ],
    enabled,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams(baseQueryString);
      if (pageParam) params.set("cursor", pageParam as string);
      const res = await axios.get<SearchListResponse>(
        `/buckets/${bucketName}/objects?${params.toString()}`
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
    onQueryChange: ignoreQuery,
    loadMore,
    reload,
  };
};

export default useInfiniteSearchObjects;
