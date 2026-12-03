import useWebhooksAxios from "@/features/webhooks/api/useWebhooksAxios";
import type { CoreError } from "@/features/webhooks/api/errorMessage";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { errorMessage } from "@/features/webhooks/api/errorMessage";
import { toast } from "react-toastify";
import type {
  CreateWebhookEndpointInput,
  WebhookEndpoint,
} from "@/features/webhooks/api/types";

/** `POST /webhooks` — the response carries the full signing secret, once. */
const useCreateWebhookEndpoint = () => {
  const queryClient = useQueryClient();
  const axios = useWebhooksAxios();

  const mutationFn = async (
    data: CreateWebhookEndpointInput
  ): Promise<WebhookEndpoint> => {
    const res = await axios.post("/webhooks", data);
    return res.data;
  };

  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["webhook-endpoints"] });
      await queryClient.invalidateQueries({
        queryKey: ["webhook-endpoints-infinite"],
      });
    },
    onError: (error: CoreError) => {
      toast.error(errorMessage(error, "Failed to create webhook endpoint"));
    },
  });
};

export default useCreateWebhookEndpoint;
