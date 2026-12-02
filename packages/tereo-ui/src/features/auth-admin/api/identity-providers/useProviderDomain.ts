import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import type { ProviderDomain } from "./types";
import { useAxios } from "@/lib/auth";

/** One of a provider's domains, with its ETag: what an edit starts from. */
const useProviderDomain = (
  providerId: string,
  domainId: string | undefined,
  enabled = true
) => {
  const axios = useAxios("auth");

  return useQuery({
    queryKey: ["identity-providers", providerId, "domains", domainId],
    queryFn: async (): Promise<ProviderDomain> =>
      versioned(
        await axios.get(
          `/v1/admin/identity-providers/${providerId}/domains/${domainId}`
        )
      ),
    ...VERSIONED,
    enabled: !!providerId && !!domainId && enabled,
  });
};

export default useProviderDomain;
