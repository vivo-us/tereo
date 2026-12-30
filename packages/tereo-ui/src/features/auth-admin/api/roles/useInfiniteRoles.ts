import useFlagLiftingAxios from "@/features/auth-admin/api/shared/useFlagLiftingAxios";
import { useInfiniteCursor } from "@kosmeo-ui/react";
import { useAuth } from "@/lib/auth";
import type { Role } from "./types";

const useInfiniteRoles = () => {
  const { hasPermission } = useAuth();
  const axios = useFlagLiftingAxios("includeRetired");

  return useInfiniteCursor<Role>({
    axiosInstance: axios,
    endpoint: `/v1/admin/roles`,
    queryKey: "roles",
    enabled: hasPermission("tereo.roles.read"),
  });
};

export default useInfiniteRoles;
