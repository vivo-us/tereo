import type { CursorPage, ProviderDomain } from "./types";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useAxios } from "@/lib/auth";

/** A provider's domains a page at a time, by domain. */
const useProviderDomains = (providerId: string) => {
  const axios = useAxios("auth");

  return useInfiniteQuery({
    queryKey: ["identity-providers", providerId, "domains"],
    enabled: !!providerId,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }): Promise<CursorPage<ProviderDomain>> => {
      const res = await axios.get(
        `/v1/admin/identity-providers/${providerId}/domains`,
        { params: { limit: 50, ...(pageParam ? { cursor: pageParam } : {}) } }
      );
      return res.data;
    },
    getNextPageParam: (last) =>
      last.hasMore && last.nextCursor ? last.nextCursor : undefined,
  });
};

export default useProviderDomains;
