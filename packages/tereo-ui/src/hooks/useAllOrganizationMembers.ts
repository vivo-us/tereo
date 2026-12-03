import type { OrganizationMember } from "@/lib/types/organization";
import fetchAllPages from "@/utils/fetchAllPages";
import { useQuery } from "@tanstack/react-query";
import { useAxios } from "@/lib/auth";

/** Every member of the organization, read from every page: for pickers. */
const useAllOrganizationMembers = (orgId: string, enabled = true) => {
  const axios = useAxios("auth");
  return useQuery({
    queryKey: ["organizations", orgId, "members", "all"],
    queryFn: () =>
      fetchAllPages<OrganizationMember>(
        axios,
        `/v1/admin/organizations/${orgId}/members`
      ),
    enabled: !!orgId && enabled,
  });
};

export default useAllOrganizationMembers;
