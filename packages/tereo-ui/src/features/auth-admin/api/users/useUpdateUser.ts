import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { User, UpdateUserInput } from "./types";
import { ifMatch, isConflict } from "@/lib/etag";
import type { AxiosError } from "axios";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

const useUpdateUser = () => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  const mutationFn = async (data: {
    id: string;
    /** The ETag of the user the change was made to. */
    etag: string | undefined;
    updateData: UpdateUserInput;
  }): Promise<User> => {
    const res = await axios.patch(
      `/v1/admin/users/${data.id}`,
      data.updateData,
      ifMatch(data.etag)
    );
    return res.data;
  };

  return useMutation({
    mutationFn,
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({
        queryKey: ["users", variables.id],
      });
      await queryClient.invalidateQueries({ queryKey: ["users"] });
      toast.success("User updated successfully");
    },
    onError: (error: AxiosError<{ error_description?: string }>) => {
      if (isConflict(error)) return;
      toast.error(
        error.response?.data?.error_description || "Failed to update user"
      );
    },
  });
};

export default useUpdateUser;
