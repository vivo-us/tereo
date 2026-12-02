import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { SystemSettings, UpdateSettingsInput } from "./types";
import { ifMatch, isConflict, versioned } from "@/lib/etag";
import type { AxiosError } from "axios";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

const useUpdateSettings = () => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  return useMutation({
    /** `etag` is the settings' as the form read them. */
    mutationFn: async ({
      etag,
      data,
    }: {
      etag: string | undefined;
      data: UpdateSettingsInput;
    }): Promise<SystemSettings> => {
      const res = await axios.patch("/v1/admin/settings", data, ifMatch(etag));
      return versioned(res);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["settings"], data);
      toast.success("Settings updated successfully");
    },
    onError: (error: AxiosError<{ error_description?: string }>) => {
      if (isConflict(error)) return;
      toast.error(
        error.response?.data?.error_description || "Failed to update settings"
      );
    },
  });
};

export default useUpdateSettings;
