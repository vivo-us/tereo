import { useAxios, usePublicAxios } from "@/lib/auth";
import { useMutation } from "@tanstack/react-query";

export interface InviteAnswer {
  token: string;
  /** With a password, creates the account (signed out only). */
  name?: string;
  password?: string;
}

export interface AcceptedInvite {
  organization: { id: string; name: string; slug: string };
  role: string;
}

/** Signed in, the user's token goes with the request; signed out, none does. */
export const useAcceptOrganizationInvite = (signedIn: boolean) => {
  const authed = useAxios("auth");
  const open = usePublicAxios("auth");
  return useMutation({
    mutationFn: async (body: InviteAnswer): Promise<AcceptedInvite> => {
      const res = await (signedIn ? authed : open).post(
        "/v1/organization-invites/accept",
        body
      );
      return res.data;
    },
  });
};

export const useDeclineOrganizationInvite = () => {
  const axios = usePublicAxios("auth");
  return useMutation({
    mutationFn: async (token: string): Promise<void> => {
      await axios.post("/v1/organization-invites/decline", { token });
    },
  });
};
