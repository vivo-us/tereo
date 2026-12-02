import { useMutation, useQueryClient } from "@tanstack/react-query";
import { errorDescriptionOf } from "@/utils/apiErrors";
import { ifMatch, isConflict } from "@/lib/etag";
import { invalidateGroups } from "./invalidate";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

const useSetGroupRoles = (groupId: string) => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  /** `etag` is the group's (core checks a group's roles against it). */
  const mutationFn = async ({
    roleIds,
    etag,
  }: {
    roleIds: string[];
    etag: string | undefined;
  }): Promise<void> => {
    await axios.put(
      `/v1/admin/groups/${groupId}/roles`,
      { roleIds },
      ifMatch(etag)
    );
  };

  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await invalidateGroups(queryClient, groupId);
      toast.success("Group roles updated successfully");
    },
    onError: (error) => {
      if (isConflict(error)) return;
      toast.error(errorDescriptionOf(error, "Failed to update group roles"));
    },
  });
};

export default useSetGroupRoles;
