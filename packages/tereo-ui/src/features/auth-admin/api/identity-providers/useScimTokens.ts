import useLoadMoreList from "@/hooks/useLoadMoreList";
import type { ScimToken } from "./types";
import { useAxios } from "@/lib/auth";

/** Every token of the provider's SCIM connection, revoked ones too, a page at a time. */
const useScimTokens = (providerId: string, enabled: boolean) =>
  useLoadMoreList<ScimToken>({
    axios: useAxios("auth"),
    queryKey: ["identity-providers", providerId, "scim", "tokens"],
    endpoint: `/v1/admin/identity-providers/${providerId}/scim/tokens`,
    enabled: enabled && !!providerId,
  });

export default useScimTokens;
