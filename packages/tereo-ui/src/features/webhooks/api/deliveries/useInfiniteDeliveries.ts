import useWebhooksOrganization from "@/features/webhooks/hooks/useWebhooksOrganization";
import useWebhooksAxios from "@/features/webhooks/api/useWebhooksAxios";
import type { WebhookDelivery } from "@/features/webhooks/api/types";
import { useInfiniteCursor } from "@kosmeo-ui/react";
import { useAuth } from "@/lib/auth";

/** The list's React Query key stem (`useInfiniteCursor` appends `-infinite`). */
export const deliveriesListKey = (endpointId: string) =>
  `webhook-deliveries:${endpointId}`;

/**
 * `GET /webhooks/:id/deliveries` — filters: `status` (equals/in),
 * `eventType` (equals) and a `createdAt` range (`_gte`/`_lte`); sortable by
 * `createdAt` only.
 */
const useInfiniteDeliveries = (endpointId: string) => {
  const { hasPermission } = useAuth();
  const { organizationId } = useWebhooksOrganization();
  const axios = useWebhooksAxios();

  return useInfiniteCursor<WebhookDelivery>({
    axiosInstance: axios,
    endpoint: `/webhooks/${endpointId}/deliveries`,
    queryKey: deliveriesListKey(endpointId),
    orgId: organizationId,
    initialLimit: 25,
    enabled: !!endpointId && hasPermission("tereo.webhooks.read"),
  });
};

export default useInfiniteDeliveries;
