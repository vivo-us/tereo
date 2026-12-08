import { Badge, Row } from "@kosmeo-ui/react";
import type {
  WebhookDeliveryStatus,
  WebhookEndpoint,
} from "@/features/webhooks/api/types";

const ENDPOINT_STATUS = {
  active: { variant: "success", label: "Active" },
  paused: { variant: "warning", label: "Paused" },
  disabled: { variant: "danger", label: "Disabled" },
} as const;

/** Operational status plus the (independent) archived marker. */
export const EndpointStatusBadges = ({
  endpoint,
}: {
  endpoint: Pick<WebhookEndpoint, "status" | "archivedAt">;
}) => {
  const s = ENDPOINT_STATUS[endpoint.status];
  return (
    <Row size="sm" align="center" wrap inline>
      <Badge size="sm" subtle variant={s.variant}>
        {s.label}
      </Badge>
      {endpoint.archivedAt && (
        <Badge size="sm" variant="warning">
          Archived
        </Badge>
      )}
    </Row>
  );
};

const DELIVERY_STATUS = {
  pending: "warning",
  success: "success",
  failed: "danger",
} as const;

export const DeliveryStatusBadge = ({
  status,
}: {
  status: WebhookDeliveryStatus;
}) => (
  <Badge size="sm" subtle variant={DELIVERY_STATUS[status]}>
    {status.toLowerCase()}
  </Badge>
);
