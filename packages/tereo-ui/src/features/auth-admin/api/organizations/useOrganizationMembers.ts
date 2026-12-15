import useLoadMoreList from "@/hooks/useLoadMoreList";
import type { OrganizationMember } from "./types";
import { useAxios } from "@/lib/auth";

/** The organization's members by email, a page at a time. */
const useOrganizationMembers = (
  orgId: string,
  enabled = true,
  /** Devices are members too, but the list leaves them out unless asked. */
  includeDevices = false
) =>
  useLoadMoreList<OrganizationMember>({
    axios: useAxios("auth"),
    queryKey: ["organizations", orgId, "members", { includeDevices }],
    endpoint: `/v1/admin/organizations/${orgId}/members`,
    params: includeDevices ? { includeDevices: "true" } : {},
    enabled: !!orgId && enabled,
  });

export default useOrganizationMembers;
