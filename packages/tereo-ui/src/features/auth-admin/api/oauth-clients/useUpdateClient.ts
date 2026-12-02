import type { OAuthClientWithSecret, UpdateClientInput } from "./types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ifMatch, isConflict } from "@/lib/etag";
import type { AxiosError } from "axios";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

const useUpdateClient = () => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  const mutationFn = async (data: {
    id: string;
    /** The ETag of the client the change was made to. */
    etag: string | undefined;
    updateData: UpdateClientInput;
  }): Promise<OAuthClientWithSecret> => {
    const res = await axios.patch(
      `/v1/admin/clients/${data.id}`,
      data.updateData,
      ifMatch(data.etag)
    );
    return res.data;
  };

  return useMutation({
    mutationFn,
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({
        queryKey: ["clients", variables.id],
      });
      await queryClient.invalidateQueries({ queryKey: ["clients"] });
      toast.success("Client updated successfully");
    },
    onError: (error: AxiosError<{ error_description?: string }>) => {
      if (isConflict(error)) return;
      toast.error(
        error.response?.data?.error_description || "Failed to update client"
      );
    },
  });
};

export default useUpdateClient;
