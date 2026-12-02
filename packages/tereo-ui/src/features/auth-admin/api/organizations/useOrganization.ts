import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import type { Organization } from "./types";
import { useAxios } from "@/lib/auth";

const useOrganization = (id: string, enabled = true) => {
  const axios = useAxios("auth");

  const queryFn = async (): Promise<Organization> => {
    const res = await axios.get(`/v1/admin/organizations/${id}`);
    return versioned(res);
  };

  return useQuery({
    queryKey: ["organizations", id],
    queryFn,
    ...VERSIONED,
    enabled: !!id && enabled,
  });
};

export default useOrganization;
