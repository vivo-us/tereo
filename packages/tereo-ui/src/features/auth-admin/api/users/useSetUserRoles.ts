import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { UserRolesResponse } from "./types";
import { ifMatch, isConflict } from "@/lib/etag";
import type { AxiosError } from "axios";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

const useSetUserRoles = () => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  const mutationFn = async (data: {
    userId: string;
    /** The user's ETag (core checks a user's roles against it). */
    etag: string | undefined;
    roleIds: string[];
  }): Promise<UserRolesResponse> => {
    const res = await axios.put(
      `/v1/admin/users/${data.userId}/roles`,
      { roleIds: data.roleIds },
      ifMatch(data.etag)
    );
    return res.data;
  };

  return useMutation({
    mutationFn,
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({
        queryKey: ["users", variables.userId, "roles"],
      });
      await queryClient.invalidateQueries({
        queryKey: ["users", variables.userId, "permissions"],
      });
      await queryClient.invalidateQueries({ queryKey: ["roles"] });
      toast.success("User roles updated successfully");
    },
    onError: (error: AxiosError<{ error_description?: string }>) => {
      if (isConflict(error)) return;
      toast.error(
        error.response?.data?.error_description || "Failed to update user roles"
      );
    },
  });
};

export default useSetUserRoles;
