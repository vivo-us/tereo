import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import type { OAuthClient } from "./types";
import { useAxios } from "@/lib/auth";

const useClient = (id: string, enabled = true) => {
  const axios = useAxios("auth");

  const queryFn = async (): Promise<OAuthClient> => {
    const res = await axios.get(`/v1/admin/clients/${id}`);
    return versioned(res);
  };

  return useQuery({
    queryKey: ["clients", id],
    queryFn,
    ...VERSIONED,
    enabled: !!id && enabled,
  });
};

export default useClient;
