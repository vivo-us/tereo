import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAxios } from "@/lib/auth";
import type {
  CreateOrganizationInviteInput,
  CreatedOrganizationInvite,
} from "./types";

const useCreateOrganizationInvite = (orgId: string) => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  return useMutation({
    mutationFn: async (
      data: CreateOrganizationInviteInput
    ): Promise<CreatedOrganizationInvite> => {
      const res = await axios.post(
        `/v1/admin/organizations/${orgId}/invites`,
        data
      );
      return res.data;
    },
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ["organizations", orgId, "invites"],
      }),
  });
};

export default useCreateOrganizationInvite;
