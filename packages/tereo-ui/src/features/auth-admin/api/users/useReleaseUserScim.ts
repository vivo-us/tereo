import { identityErrorMessage } from "@/features/auth-admin/api/identity-providers/errors";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ifMatch, isConflict } from "@/lib/etag";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

/** Ends an unlinked user's exclusion from SCIM; core needs a global admin. */
const useReleaseUserScim = () => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  return useMutation({
    /** `etag` is the user's, as shown when the admin chose to release. */
    mutationFn: async ({
      userId,
      etag,
    }: {
      userId: string;
      etag: string | undefined;
    }) => {
      await axios.put(
        `/v1/admin/users/${userId}/scim/release`,
        undefined,
        ifMatch(etag)
      );
    },
    onSuccess: async (_, { userId }) => {
      await queryClient.invalidateQueries({ queryKey: ["users", userId] });
      await queryClient.invalidateQueries({ queryKey: ["users"] });
      await queryClient.invalidateQueries({
        queryKey: ["identity-providers"],
      });
      toast.success("SCIM allowed again for this user");
    },
    onError: (error) => {
      if (isConflict(error)) return;
      toast.error(identityErrorMessage(error, "Failed to allow SCIM again"));
    },
  });
};

export default useReleaseUserScim;
