import type { CursorPage, IdentityProvider } from "./types";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useAxios } from "@/lib/auth";

/** The identity providers a page at a time, by display name. */
const useInfiniteIdentityProviders = () => {
  const axios = useAxios("auth");

  return useInfiniteQuery({
    queryKey: ["identity-providers", "pages"],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }): Promise<CursorPage<IdentityProvider>> => {
      const res = await axios.get("/v1/admin/identity-providers", {
        params: { limit: 50, ...(pageParam ? { cursor: pageParam } : {}) },
      });
      return res.data;
    },
    getNextPageParam: (last) =>
      last.hasMore && last.nextCursor ? last.nextCursor : undefined,
  });
};

export default useInfiniteIdentityProviders;
