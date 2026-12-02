import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Bucket, UpdateBucketInput } from "./types";
import { ifMatch, isConflict } from "@/lib/etag";
import type { AxiosError } from "axios";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

interface UseUpdateBucketParams {
  bucketName: string;
  /** The ETag of the bucket the change was made to. */
  etag: string | undefined;
  data: UpdateBucketInput;
}

const useUpdateBucket = () => {
  const axios = useAxios("fileService");
  const queryClient = useQueryClient();

  const mutationFn = async ({
    bucketName,
    etag,
    data,
  }: UseUpdateBucketParams): Promise<Bucket> => {
    const res = await axios.put(`/buckets/${bucketName}`, data, ifMatch(etag));
    return res.data;
  };

  return useMutation({
    mutationFn,
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["buckets"] });
      queryClient.invalidateQueries({ queryKey: ["buckets-infinite"] });
      queryClient.invalidateQueries({
        queryKey: ["bucket", variables.bucketName],
      });
      toast.success("Bucket updated successfully");
    },
    onError: (error: AxiosError<{ error_description?: string }>) => {
      if (isConflict(error)) return;
      toast.error(
        error.response?.data?.error_description || "Failed to update bucket"
      );
    },
  });
};

export default useUpdateBucket;
