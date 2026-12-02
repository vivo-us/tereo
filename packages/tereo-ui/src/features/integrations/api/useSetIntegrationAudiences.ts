import { useMutation, useQueryClient } from "@tanstack/react-query";
import invalidateIntegrations from "./invalidateIntegrations";
import type { ApiErrorBody, Integration } from "./types";
import { ifMatch, isConflict } from "@/lib/etag";
import type { AxiosError } from "axios";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

interface Variables {
  id: string;
  /** The integration's ETag (its audiences are part of it). */
  etag: string | undefined;
  slugs: string[];
}

const useSetIntegrationAudiences = () => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  const mutationFn = async ({
    id,
    etag,
    slugs,
  }: Variables): Promise<Integration> => {
    const res = await axios.put(
      `/v1/admin/integrations/${id}/audiences`,
      { slugs },
      ifMatch(etag)
    );
    return res.data;
  };

  return useMutation({
    mutationFn,
    onSuccess: () => invalidateIntegrations(queryClient),
    onError: (error: AxiosError<ApiErrorBody>) => {
      if (isConflict(error)) return;
      toast.error(
        error.response?.data?.error_description || "Failed to save audiences"
      );
    },
  });
};

export default useSetIntegrationAudiences;
