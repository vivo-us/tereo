import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ifMatch, isConflict } from "@/lib/etag";
import type { ScimGroupsTarget } from "./types";
import { identityErrorMessage } from "./errors";
import type { IF_ABSENT } from "@/lib/etag";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

const useSetScimConnection = () => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  return useMutation({
    mutationFn: async (data: {
      providerId: string;
      /**
       * The ETag of the connection as shown, or `IF_ABSENT` when the
       * provider has none (sent as `If-None-Match: *`).
       */
      etag: string | typeof IF_ABSENT | undefined;
      isActive?: boolean;
      groupsTarget?: ScimGroupsTarget;
    }) => {
      await axios.put(
        `/v1/admin/identity-providers/${data.providerId}/scim`,
        {
          ...(data.isActive === undefined ? {} : { isActive: data.isActive }),
          ...(data.groupsTarget ? { groupsTarget: data.groupsTarget } : {}),
        },
        ifMatch(data.etag)
      );
    },
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({
        queryKey: ["identity-providers", variables.providerId, "scim"],
      });
      toast.success(
        variables.groupsTarget
          ? "SCIM groups target saved"
          : variables.isActive
            ? "SCIM enabled"
            : "SCIM disabled"
      );
    },
    onError: (error) => {
      if (isConflict(error)) return;
      toast.error(identityErrorMessage(error, "Failed to change SCIM"));
    },
  });
};

export default useSetScimConnection;
