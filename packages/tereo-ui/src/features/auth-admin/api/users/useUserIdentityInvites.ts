import type { IdentityInvite } from "@/features/auth-admin/api/identity-providers/types";
import fetchAllPages from "@/utils/fetchAllPages";
import { useQuery } from "@tanstack/react-query";
import { useAxios } from "@/lib/auth";

/**
 * Every outstanding invite of the user, read from every page. Its key sits
 * under the identities', so what invalidates those refetches these too.
 */
const useUserIdentityInvites = (userId: string, enabled = true) => {
  const axios = useAxios("auth");

  return useQuery({
    queryKey: ["users", userId, "identities", "invites"],
    queryFn: () =>
      fetchAllPages<IdentityInvite>(
        axios,
        `/v1/admin/users/${userId}/identity-invites`
      ),
    enabled: !!userId && enabled,
  });
};

export default useUserIdentityInvites;
