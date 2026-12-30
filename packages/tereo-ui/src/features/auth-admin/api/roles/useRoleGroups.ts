import useLoadMoreList from "@/hooks/useLoadMoreList";
import type { RoleGroup } from "./types";
import { useAxios } from "@/lib/auth";

/** The live groups holding the role by name, a page at a time. */
const useRoleGroups = (roleId: string, enabled = true) =>
  useLoadMoreList<RoleGroup>({
    axios: useAxios("auth"),
    queryKey: ["roles", roleId, "groups"],
    endpoint: `/v1/admin/roles/${roleId}/groups`,
    enabled: !!roleId && enabled,
  });

export default useRoleGroups;
