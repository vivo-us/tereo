import type { AccountOrganizationInvite } from "./types";
import useLoadMoreList from "@/hooks/useLoadMoreList";
import { useAxios } from "@/lib/auth";

/** Pending invitations addressed to the signed-in user. */
const useAccountOrganizationInvites = () =>
  useLoadMoreList<AccountOrganizationInvite>({
    axios: useAxios("auth"),
    queryKey: ["account", "organization-invites"],
    endpoint: "/v1/account/organization-invites",
  });

export default useAccountOrganizationInvites;
