import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import type { Integration } from "./types";
import { useAxios } from "@/lib/auth";

const useIntegration = (id: string, enabled = true) => {
  const axios = useAxios("auth");

  const queryFn = async (): Promise<Integration> => {
    const res = await axios.get(`/v1/admin/integrations/${id}`);
    return versioned(res);
  };

  return useQuery({
    queryKey: ["integrations", id],
    queryFn,
    ...VERSIONED,
    enabled: !!id && enabled,
  });
};

export default useIntegration;
