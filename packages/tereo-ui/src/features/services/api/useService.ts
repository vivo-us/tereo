import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import type { ServiceDetail } from "./types";
import { useAxios } from "@/lib/auth";

const useService = (id: string, enabled = true) => {
  const axios = useAxios("auth");

  const queryFn = async (): Promise<ServiceDetail> => {
    const res = await axios.get(`/v1/admin/services/${id}`);
    return versioned(res);
  };

  return useQuery({
    queryKey: ["services", id],
    queryFn,
    ...VERSIONED,
    enabled: !!id && enabled,
  });
};

export default useService;
