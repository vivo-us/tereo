import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import type { UserDetail } from "./types";
import { useAxios } from "@/lib/auth";

const useUser = (id: string, enabled = true) => {
  const axios = useAxios("auth");

  const queryFn = async (): Promise<UserDetail> => {
    const res = await axios.get(`/v1/admin/users/${id}`);
    return versioned(res);
  };

  return useQuery({
    queryKey: ["users", id],
    queryFn,
    ...VERSIONED,
    enabled: !!id && enabled,
  });
};

export default useUser;
