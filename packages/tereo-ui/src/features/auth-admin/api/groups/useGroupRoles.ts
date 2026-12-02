import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import type { GroupRole } from "./types";
import { useAxios } from "@/lib/auth";

const useGroupRoles = (groupId: string) => {
  const axios = useAxios("auth");

  const queryFn = async (): Promise<GroupRole[]> => {
    // With the group's ETag, which an update of these roles sends.
    const res = await axios.get(`/v1/admin/groups/${groupId}/roles`);
    return versioned({ data: res.data.data, headers: res.headers });
  };

  return useQuery({
    queryKey: ["groups", groupId, "roles"],
    queryFn,
    ...VERSIONED,
    enabled: !!groupId,
  });
};

export default useGroupRoles;
