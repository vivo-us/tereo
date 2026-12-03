import useLoadMoreList from "@/hooks/useLoadMoreList";
import { useAxios } from "@/lib/auth";

export interface BrandingGrant {
  /** The grant's id. */
  id: string;
  userId: string;
  email: string;
  name: string | null;
  grantedBy: string;
  grantedAt: string;
}

/** The client's active grants, oldest first, a page at a time. */
const useBrandingGrants = (clientId: string) =>
  useLoadMoreList<BrandingGrant>({
    axios: useAxios("auth"),
    queryKey: ["branding", "grants", clientId],
    endpoint: `/v1/admin/branding/clients/${clientId}/grants`,
  });

export default useBrandingGrants;
