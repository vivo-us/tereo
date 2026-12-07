import useLoadMoreList from "@/hooks/useLoadMoreList";
import type { OrganizationInvite } from "./types";
import { useAxios } from "@/lib/auth";

/** The organization's pending invites, newest first. */
const useOrganizationInvites = (orgId: string, enabled = true) =>
  useLoadMoreList<OrganizationInvite>({
    axios: useAxios("auth"),
    queryKey: ["organizations", orgId, "invites"],
    endpoint: `/v1/admin/organizations/${orgId}/invites`,
    params: { "filter[status]": "pending" },
    enabled: !!orgId && enabled,
  });

export default useOrganizationInvites;
