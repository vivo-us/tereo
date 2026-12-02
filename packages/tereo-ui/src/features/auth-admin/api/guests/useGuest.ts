import type { User } from "@/features/auth-admin/api/users/types";
import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import { useAxios } from "@/lib/auth";

/** A guest, with its ETag: what an extension starts from. */
const useGuest = (id: string, enabled = true) => {
  const axios = useAxios("auth");

  return useQuery({
    queryKey: ["guests", id],
    queryFn: async (): Promise<User> =>
      versioned(await axios.get(`/v1/admin/guests/${id}`)),
    ...VERSIONED,
    enabled: !!id && enabled,
  });
};

export default useGuest;
