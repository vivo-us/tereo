import useLoadMoreList from "@/hooks/useLoadMoreList";
import type { OrganizationMember } from "./types";
import { useAxios } from "@/lib/auth";

/** The organization's members by email, a page at a time. */
const useOrganizationMembers = (orgId: string, enabled = true) =>
  useLoadMoreList<OrganizationMember>({
    axios: useAxios("auth"),
    queryKey: ["organizations", orgId, "members"],
    endpoint: `/v1/admin/organizations/${orgId}/members`,
    enabled: !!orgId && enabled,
  });

export default useOrganizationMembers;
