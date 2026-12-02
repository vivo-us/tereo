import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import { useAxios } from "@/lib/auth";
import type { Group } from "./types";

const useGroup = (id: string, enabled = true) => {
  const axios = useAxios("auth");

  const queryFn = async (): Promise<Group> => {
    const res = await axios.get(`/v1/admin/groups/${id}`);
    return versioned(res);
  };

  return useQuery({
    queryKey: ["groups", id],
    queryFn,
    ...VERSIONED,
    enabled: !!id && enabled,
  });
};

export default useGroup;
