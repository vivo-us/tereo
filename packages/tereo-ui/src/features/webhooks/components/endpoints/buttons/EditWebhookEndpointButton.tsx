import { WebhookEndpointForm } from "@/features/webhooks/components/endpoints/forms/WebhookEndpointForm";
import useUpdateWebhookEndpoint from "@/features/webhooks/api/endpoints/useUpdateWebhookEndpoint";
import useWebhookEndpoint from "@/features/webhooks/api/endpoints/useWebhookEndpoint";
import { Button, IconButton, Modal, Spinner } from "@kosmeo-ui/react";
import { faEdit } from "@fortawesome/free-solid-svg-icons";
import { useEditVersion } from "@/hooks/useEditVersion";
import { useAuth } from "@/lib/auth";
import { useState } from "react";
import type {
  UpdateWebhookEndpointInput,
  WebhookEndpoint,
} from "@/features/webhooks/api/types";

interface EditWebhookEndpointButtonProps {
  endpoint: WebhookEndpoint;
}

// Archived endpoints are read-only in core (PATCH 409s) until restored.
const EditWebhookEndpointButton = ({
  endpoint,
}: EditWebhookEndpointButtonProps) => {
  const { hasPermission } = useAuth();
  const [showEditModal, setShowEditModal] = useState(false);

  const updateMutation = useUpdateWebhookEndpoint();
  // The form edits the endpoint as read when the modal opened, until a
  // conflict.
  const version = useEditVersion(
    useWebhookEndpoint(endpoint.id, showEditModal),
    showEditModal
  );

  if (!hasPermission("tereo.webhooks.write") || endpoint.archivedAt)
    return null;

  const handleUpdate = (updateData: UpdateWebhookEndpointInput) => {
    if (Object.keys(updateData).length === 0) {
      setShowEditModal(false);
      return;
    }
    updateMutation.mutate(
      { id: endpoint.id, etag: version.etag, updateData },
      { onSuccess: () => setShowEditModal(false), onError: version.onError }
    );
  };

  return (
    <>
      <IconButton
        icon={faEdit}
        title="Edit"
        aria-label="Edit"
        variant="secondary"
        size="sm"
        onClick={() => setShowEditModal(true)}
      />
      <Modal
        show={showEditModal}
        onClose={() => setShowEditModal(false)}
        title="Edit Webhook Endpoint"
        size="lg"
        footerButtons={[
          <Button
            key="cancel"
            variant="secondary"
            onClick={() => setShowEditModal(false)}
          >
            Cancel
          </Button>,
          <Button
            key="submit"
            type="submit"
            form="edit-webhook-endpoint-form"
            isLoading={updateMutation.isPending}
            disabled={!version.data}
          >
            Update Endpoint
          </Button>,
        ]}
      >
        {showEditModal &&
          (version.data ? (
            <WebhookEndpointForm
              key={version.key}
              formId="edit-webhook-endpoint-form"
              endpoint={version.data}
              onSubmit={(data) =>
                handleUpdate(data as UpdateWebhookEndpointInput)
              }
            />
          ) : (
            <Spinner size="md" />
          ))}
      </Modal>
    </>
  );
};

export default EditWebhookEndpointButton;
