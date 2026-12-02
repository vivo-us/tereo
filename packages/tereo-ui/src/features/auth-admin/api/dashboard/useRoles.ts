import type { Role } from "@/features/auth-admin/api/roles/types";
import { useQuery } from "@tanstack/react-query";
import { useAuth, useAxios } from "@/lib/auth";

interface DashboardPage {
  data: Role[];
  hasMore: boolean;
}

/**
 * Newest first, one page (core's cap) — the dashboard's count and recent
 * list. Core's cursor lists return no total.
 */
const useRoles = () => {
  const axios = useAxios("auth");
  const { hasPermission } = useAuth();

  const queryFn = async (): Promise<DashboardPage> => {
    const res = await axios.get("/v1/admin/roles", {
      params: { limit: 200, sort: "createdAt", sortDir: "desc" },
    });
    return res.data;
  };

  return useQuery({
    queryKey: ["dashboard", "roles"],
    queryFn,
    enabled: hasPermission("tereo.roles.read"),
  });
};

export default useRoles;
