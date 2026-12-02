import useWebhooksOrganization from "@/features/webhooks/hooks/useWebhooksOrganization";
import useWebhooksAxios from "@/features/webhooks/api/useWebhooksAxios";
import type { WebhookEndpoint } from "@/features/webhooks/api/types";
import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";

/** `GET /webhooks/:id` — the signing secret comes back masked. */
const useWebhookEndpoint = (id: string, enabled = true) => {
  const axios = useWebhooksAxios();
  const { organizationId } = useWebhooksOrganization();

  const queryFn = async (): Promise<WebhookEndpoint> => {
    const res = await axios.get(`/webhooks/${id}`);
    return versioned(res);
  };

  return useQuery({
    queryKey: ["webhook-endpoints", id, organizationId],
    queryFn,
    ...VERSIONED,
    enabled: !!id && enabled,
  });
};

export default useWebhookEndpoint;
