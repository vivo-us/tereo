import fetchAllPages from "@/utils/fetchAllPages";
import { useQuery } from "@tanstack/react-query";
import { usePublicAxios } from "@/lib/auth";

export interface UpstreamProvider {
  slug: string;
  displayName: string;
}

/** The active identity providers a user can sign in with, every page. */
const useUpstreamProviders = () => {
  const axios = usePublicAxios("auth");

  return useQuery({
    queryKey: ["upstream-providers"],
    queryFn: () =>
      fetchAllPages<UpstreamProvider>(axios, "/oauth/upstream/providers"),
    staleTime: 60_000,
  });
};

export default useUpstreamProviders;
