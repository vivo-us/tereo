import type { ConnectedIdentity } from "@/features/auth-admin/api/identity-providers/types";
import fetchAllPages from "@/utils/fetchAllPages";
import { useQuery } from "@tanstack/react-query";
import { useAxios } from "@/lib/auth";

/** Every identity linked to the signed-in user, read from every page. */
const useAccountIdentities = () => {
  const axios = useAxios("auth");

  return useQuery({
    queryKey: ["account", "identities"],
    queryFn: () =>
      fetchAllPages<ConnectedIdentity>(axios, "/v1/account/identities"),
  });
};

export default useAccountIdentities;
