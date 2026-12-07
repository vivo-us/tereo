import { useQuery } from "@tanstack/react-query";
import { usePublicAxios } from "@/lib/auth";

export interface OrganizationInviteDetails {
  organization: { id: string; name: string; slug: string };
  role: "owner" | "admin" | "member";
  inviter: { name: string };
  email: string;
  expiresAt: string;
  /** The address is on an SSO-only domain: no password account here. */
  ssoOnly: boolean;
  /** Sent by email: only then may someone with no account create one from the link. */
  emailed: boolean;
}

/** Inspecting consumes nothing; any failure reads as an unusable link. */
const useInspectOrganizationInvite = (token: string) => {
  const axios = usePublicAxios("auth");
  return useQuery({
    queryKey: ["organization-invite", token],
    enabled: !!token,
    retry: false,
    staleTime: Infinity,
    queryFn: async (): Promise<OrganizationInviteDetails> => {
      const res = await axios.post("/v1/organization-invites/inspect", {
        token,
      });
      return res.data;
    },
  });
};

export default useInspectOrganizationInvite;
