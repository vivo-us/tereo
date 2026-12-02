import type { IdentityProvider, UpdateIdentityProviderInput } from "./types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ifMatch, isConflict } from "@/lib/etag";
import { identityErrorMessage } from "./errors";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

const useUpdateIdentityProvider = () => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  return useMutation({
    mutationFn: async (data: {
      id: string;
      /** The ETag of the provider the change was made to. */
      etag: string | undefined;
      updateData: UpdateIdentityProviderInput;
    }): Promise<IdentityProvider> => {
      const res = await axios.patch(
        `/v1/admin/identity-providers/${data.id}`,
        data.updateData,
        ifMatch(data.etag)
      );
      return res.data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["identity-providers"] });
      toast.success("Identity provider updated");
    },
    onError: (error) => {
      if (isConflict(error)) return;
      toast.error(identityErrorMessage(error, "Failed to update provider"));
    },
  });
};

export default useUpdateIdentityProvider;
