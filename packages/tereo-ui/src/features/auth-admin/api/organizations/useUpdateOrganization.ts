import type { Organization, UpdateOrganizationInput } from "./types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ifMatch, isConflict } from "@/lib/etag";
import type { AxiosError } from "axios";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

const useUpdateOrganization = () => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  const mutationFn = async (data: {
    id: string;
    /** The ETag of the organization the change was made to. */
    etag: string | undefined;
    updateData: UpdateOrganizationInput;
  }): Promise<Organization> => {
    const res = await axios.patch(
      `/v1/admin/organizations/${data.id}`,
      data.updateData,
      ifMatch(data.etag)
    );
    return res.data;
  };

  return useMutation({
    mutationFn,
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({
        queryKey: ["organizations", variables.id],
      });
      await queryClient.invalidateQueries({ queryKey: ["organizations"] });
      toast.success("Organization updated successfully");
    },
    onError: (error: AxiosError<{ error_description?: string }>) => {
      if (isConflict(error)) return;
      toast.error(
        error.response?.data?.error_description ||
          "Failed to update organization"
      );
    },
  });
};

export default useUpdateOrganization;
