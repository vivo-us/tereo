import useRetryDelivery from "@/features/webhooks/api/deliveries/useRetryDelivery";
import { faRotateRight } from "@fortawesome/free-solid-svg-icons";
import { Button, IconButton } from "@kosmeo-ui/react";
import { useAuth } from "@/lib/auth";
import type {
  WebhookDelivery,
  WebhookEndpoint,
} from "@/features/webhooks/api/types";

interface RetryDeliveryButtonProps {
  endpoint: WebhookEndpoint;
  delivery: WebhookDelivery;
  /** Icon-only for table rows; a labelled button elsewhere. */
  compact?: boolean;
  onRetried?: () => void;
}

/** Core retries failed deliveries only, and only on active endpoints. */
const RetryDeliveryButton = ({
  endpoint,
  delivery,
  compact = false,
  onRetried,
}: RetryDeliveryButtonProps) => {
  const { hasPermission } = useAuth();
  const retryMutation = useRetryDelivery();

  if (
    !hasPermission("tereo.webhooks.write") ||
    endpoint.archivedAt ||
    endpoint.status !== "active" ||
    delivery.status !== "failed"
  )
    return null;

  const retry = () =>
    retryMutation.mutate(
      { endpointId: endpoint.id, deliveryId: delivery.id },
      { onSuccess: () => onRetried?.() }
    );

  return compact ? (
    <IconButton
      icon={faRotateRight}
      title="Retry"
      aria-label="Retry"
      variant="secondary"
      size="sm"
      isLoading={retryMutation.isPending}
      onClick={retry}
    />
  ) : (
    <Button
      variant="secondary"
      isLoading={retryMutation.isPending}
      onClick={retry}
    >
      Retry Delivery
    </Button>
  );
};

export default RetryDeliveryButton;
