import useWebhooksOrganization from "@/features/webhooks/hooks/useWebhooksOrganization";
import useWebhooksAxios from "@/features/webhooks/api/useWebhooksAxios";
import type { WebhookEndpoint } from "@/features/webhooks/api/types";
import { useInfiniteArchivableCursor } from "@kosmeo-ui/react";
import { useAuth } from "@/lib/auth";

/**
 * `GET /webhooks` — filters: `status` (equals/in), `url` and `description`
 * (contains) and `eventType` (equals/contains, over subscriptions); the
 * menu's `includeArchived` flag is sent as a plain parameter, and archived
 * endpoints are hidden without it.
 */
const useInfiniteWebhookEndpoints = () => {
  const { hasPermission } = useAuth();
  const { organizationId } = useWebhooksOrganization();
  const axios = useWebhooksAxios();

  return useInfiniteArchivableCursor<WebhookEndpoint>({
    axiosInstance: axios,
    endpoint: "/webhooks",
    queryKey: "webhook-endpoints",
    orgId: organizationId,
    initialLimit: 25,
    enabled: hasPermission("tereo.webhooks.read"),
  });
};

export default useInfiniteWebhookEndpoints;
