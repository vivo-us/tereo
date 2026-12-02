import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ProviderDomain, ProviderDomainInput } from "./types";
import { ifMatch, isConflict } from "@/lib/etag";
import { identityErrorMessage } from "./errors";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

interface SaveDomainParams {
  providerId: string;
  /** Set to edit a domain; unset to add one. */
  domainId?: string;
  /** Editing: the ETag of the domain the change was made to. */
  etag?: string;
  data: Partial<ProviderDomainInput>;
}

const useSaveProviderDomain = () => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  return useMutation({
    mutationFn: async ({
      providerId,
      domainId,
      etag,
      data,
    }: SaveDomainParams): Promise<ProviderDomain> => {
      const base = `/v1/admin/identity-providers/${providerId}/domains`;
      const res = domainId
        ? await axios.patch(`${base}/${domainId}`, data, ifMatch(etag))
        : await axios.post(base, data);
      return res.data;
    },
    onSuccess: async (_, variables) => {
      // Also the edited domain's own query, under the same key.
      await queryClient.invalidateQueries({
        queryKey: ["identity-providers", variables.providerId, "domains"],
      });
      toast.success(variables.domainId ? "Domain updated" : "Domain added");
    },
    onError: (error) => {
      if (isConflict(error)) return;
      toast.error(identityErrorMessage(error, "Failed to save the domain"));
    },
  });
};

export default useSaveProviderDomain;
