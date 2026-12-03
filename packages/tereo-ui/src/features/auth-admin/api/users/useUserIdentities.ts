import type { ConnectedIdentity } from "@/features/auth-admin/api/identity-providers/types";
import fetchAllPages from "@/utils/fetchAllPages";
import { useQuery } from "@tanstack/react-query";
import { useAxios } from "@/lib/auth";

/** Every identity linked to the user, read from every page. */
const useUserIdentities = (userId: string, enabled = true) => {
  const axios = useAxios("auth");

  return useQuery({
    queryKey: ["users", userId, "identities"],
    queryFn: () =>
      fetchAllPages<ConnectedIdentity>(
        axios,
        `/v1/admin/users/${userId}/identities`
      ),
    enabled: !!userId && enabled,
  });
};

export default useUserIdentities;
