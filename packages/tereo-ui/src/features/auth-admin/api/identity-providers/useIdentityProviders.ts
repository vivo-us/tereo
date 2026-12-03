import fetchAllPages from "@/utils/fetchAllPages";
import { useQuery } from "@tanstack/react-query";
import type { IdentityProvider } from "./types";
import { useAxios } from "@/lib/auth";

/** Every identity provider, read from every page: for pickers. */
const useIdentityProviders = (enabled = true) => {
  const axios = useAxios("auth");

  return useQuery({
    queryKey: ["identity-providers"],
    queryFn: () =>
      fetchAllPages<IdentityProvider>(axios, "/v1/admin/identity-providers"),
    enabled,
  });
};

export default useIdentityProviders;
