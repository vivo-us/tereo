import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import type { UserRolesResponse } from "./types";
import { useAxios } from "@/lib/auth";

const useUserRoles = (userId: string) => {
  const axios = useAxios("auth");

  const queryFn = async (): Promise<UserRolesResponse> => {
    // With the user's ETag, which an update of these roles sends.
    const res = await axios.get(`/v1/admin/users/${userId}/roles`);
    return versioned(res);
  };

  return useQuery({
    queryKey: ["users", userId, "roles"],
    queryFn,
    ...VERSIONED,
    enabled: !!userId,
  });
};

export default useUserRoles;
