import { useInfiniteCursor } from "@kosmeo-ui/react";
import { useAuth, useAxios } from "@/lib/auth";
import type { Organization } from "./types";

const useInfiniteOrganizations = () => {
  const { hasPermission } = useAuth();
  const axios = useAxios("auth");

  return useInfiniteCursor<Organization>({
    axiosInstance: axios,
    endpoint: `/v1/admin/organizations`,
    queryKey: "organizations",
    enabled: hasPermission("tereo.organizations.read"),
  });
};

export default useInfiniteOrganizations;
