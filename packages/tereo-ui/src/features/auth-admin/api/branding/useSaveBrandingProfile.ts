import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { AdminProfileBody, BrandingTarget } from "./types";
import { brandingErrorMessage } from "./brandingErrors";
import { ifMatch, isConflict } from "@/lib/etag";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";
import { targetPath } from "./types";

const useSaveBrandingProfile = (target: BrandingTarget) => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  /** `etag` is the profile's as the form loaded it. */
  const mutationFn = async ({
    body,
    etag,
  }: {
    body: AdminProfileBody;
    etag: string | undefined;
  }): Promise<void> => {
    await axios.put(targetPath(target), body, ifMatch(etag));
  };

  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["branding"] });
      toast.success("Branding saved");
    },
    onError: (error) => {
      if (isConflict(error)) return;
      toast.error(brandingErrorMessage(error, "Failed to save branding"));
    },
  });
};

export default useSaveBrandingProfile;
