import useLoadMoreList from "@/hooks/useLoadMoreList";
import type { RoleUser } from "./types";
import { useAxios } from "@/lib/auth";

/** The role's direct assignments by email, a page at a time. */
const useRoleUsers = (roleId: string, enabled = true) =>
  useLoadMoreList<RoleUser>({
    axios: useAxios("auth"),
    queryKey: ["roles", roleId, "users"],
    endpoint: `/v1/admin/roles/${roleId}/users`,
    enabled: !!roleId && enabled,
  });

export default useRoleUsers;
