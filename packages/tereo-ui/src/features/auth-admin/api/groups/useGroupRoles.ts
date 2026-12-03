import { fetchAllPagesAtVersion } from "@/utils/fetchAllPages";
import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import type { GroupRole } from "./types";
import { useAxios } from "@/lib/auth";

const useGroupRoles = (groupId: string) => {
  const axios = useAxios("auth");

  const queryFn = async (): Promise<GroupRole[]> => {
    // Every page, with the group's ETag, which an update of these roles sends.
    const { rows, etag } = await fetchAllPagesAtVersion<GroupRole>(
      axios,
      `/v1/admin/groups/${groupId}/roles`
    );
    return versioned({ data: rows, headers: { etag } });
  };

  return useQuery({
    queryKey: ["groups", groupId, "roles"],
    queryFn,
    ...VERSIONED,
    enabled: !!groupId,
  });
};

export default useGroupRoles;
