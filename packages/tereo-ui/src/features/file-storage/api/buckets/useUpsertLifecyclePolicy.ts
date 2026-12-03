import type { LifecyclePolicy, UpsertLifecyclePolicyInput } from "./types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ifMatch, isConflict } from "@/lib/etag";
import type { IF_ABSENT } from "@/lib/etag";
import type { AxiosError } from "axios";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

const useUpsertLifecyclePolicy = (bucketName: string | undefined) => {
  const axios = useAxios("fileService");
  const queryClient = useQueryClient();

  return useMutation({
    /**
     * `etag` is the ETag of the policy the change was made to, or
     * `IF_ABSENT` when the bucket had none (sent as `If-None-Match: *`).
     */
    mutationFn: async ({
      etag,
      input,
    }: {
      etag: string | typeof IF_ABSENT | undefined;
      input: UpsertLifecyclePolicyInput;
    }) => {
      const response = await axios.put<LifecyclePolicy>(
        `/buckets/${bucketName}/lifecycle`,
        input,
        ifMatch(etag)
      );
      return response.data;
    },
    onSuccess: () => {
      toast.success("Lifecycle policy saved");
      queryClient.invalidateQueries({
        queryKey: ["lifecycle-policy", bucketName],
      });
      queryClient.invalidateQueries({
        queryKey: ["bucket", bucketName],
      });
    },
    onError: (error: AxiosError<{ error_description?: string }>) => {
      if (isConflict(error)) return;
      toast.error(
        error.response?.data?.error_description || "Failed to save policy"
      );
    },
  });
};

export default useUpsertLifecyclePolicy;
