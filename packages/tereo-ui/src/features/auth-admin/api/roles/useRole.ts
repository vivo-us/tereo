import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import { useAxios } from "@/lib/auth";
import type { Role } from "./types";

const useRole = (id: string, enabled = true) => {
  const axios = useAxios("auth");

  const queryFn = async (): Promise<Role> => {
    const res = await axios.get(`/v1/admin/roles/${id}`);
    return versioned(res);
  };

  return useQuery({
    queryKey: ["roles", id],
    queryFn,
    ...VERSIONED,
    enabled: !!id && enabled,
  });
};

export default useRole;
