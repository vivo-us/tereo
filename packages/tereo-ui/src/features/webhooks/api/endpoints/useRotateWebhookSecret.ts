import useWebhooksAxios from "@/features/webhooks/api/useWebhooksAxios";
import type { WebhookEndpoint } from "@/features/webhooks/api/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "react-toastify";
import {
  errorMessage,
  type CoreError,
} from "@/features/webhooks/api/errorMessage";

/**
 * `POST /webhooks/:id/rotate-secret` (`tereo.webhooks.admin`) — returns the
 * endpoint with its new, full signing secret. The old one keeps signing
 * until `previousSecretExpiresAt`.
 */
const useRotateWebhookSecret = () => {
  const queryClient = useQueryClient();
  const axios = useWebhooksAxios();

  const mutationFn = async (id: string): Promise<WebhookEndpoint> => {
    const res = await axios.post(`/webhooks/${id}/rotate-secret`);
    return res.data;
  };

  return useMutation({
    mutationFn,
    onSuccess: async (_, id) => {
      await queryClient.invalidateQueries({
        queryKey: ["webhook-endpoints", id],
      });
    },
    onError: (error: CoreError) => {
      toast.error(errorMessage(error, "Failed to rotate signing secret"));
    },
  });
};

export default useRotateWebhookSecret;
