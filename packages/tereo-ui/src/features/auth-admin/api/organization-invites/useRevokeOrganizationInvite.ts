import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { AxiosError } from "axios";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

const useRevokeOrganizationInvite = (orgId: string) => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  return useMutation({
    mutationFn: async (inviteId: string): Promise<void> => {
      await axios.post(
        `/v1/admin/organizations/${orgId}/invites/${inviteId}/revoke`
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["organizations", orgId, "invites"],
      });
      toast.success("Invite revoked");
    },
    onError: (error: AxiosError<{ error_description?: string }>) => {
      toast.error(
        error.response?.data?.error_description || "Failed to revoke invite"
      );
    },
  });
};

export default useRevokeOrganizationInvite;
