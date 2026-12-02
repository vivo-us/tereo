import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { RevealedShare, UpdateShareInput } from "./types";
import { ifMatch, isConflict } from "@/lib/etag";
import type { AxiosError } from "axios";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

interface UseUpdateShareParams {
  id: string;
  /** The ETag of the share the change was made to. */
  etag: string | undefined;
  data: UpdateShareInput;
}

const useUpdateShare = (bucketName: string) => {
  const axios = useAxios("fileService");
  const queryClient = useQueryClient();

  return useMutation<
    RevealedShare,
    AxiosError<{ error_description?: string }>,
    UseUpdateShareParams
  >({
    mutationFn: async ({ id, etag, data }) => {
      const res = await axios.patch<RevealedShare>(
        `/buckets/${bucketName}/shares/by-id/${id}`,
        data,
        ifMatch(etag)
      );
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: [`shares-${bucketName}-infinite`],
      });
      queryClient.invalidateQueries({
        queryKey: ["share", bucketName, variables.id],
      });
      toast.success("Share updated");
    },
    onError: (error) => {
      if (isConflict(error)) return;
      toast.error(
        error.response?.data?.error_description || "Failed to update share"
      );
    },
  });
};

export default useUpdateShare;
