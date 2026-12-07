import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { AxiosError } from "axios";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

/** Accepting joins the organization, so the user's memberships are read again. */
const useAnswerAccountInvite = (answer: "accept" | "decline") => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  return useMutation({
    mutationFn: async (inviteId: string): Promise<void> => {
      await axios.post(
        `/v1/account/organization-invites/${inviteId}/${answer}`
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["account", "organization-invites"],
      });
      if (answer === "accept") await queryClient.invalidateQueries();
      toast.success(
        answer === "accept" ? "Invite accepted" : "Invite declined"
      );
    },
    onError: (error: AxiosError<{ error_description?: string }>) => {
      toast.error(
        error.response?.data?.error_description ||
          `Failed to ${answer} the invite`
      );
    },
  });
};

export default useAnswerAccountInvite;
