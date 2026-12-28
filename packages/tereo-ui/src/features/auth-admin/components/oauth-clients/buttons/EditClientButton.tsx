import { ClientSecretDisplay } from "@/features/auth-admin/components/oauth-clients/ClientSecretDisplay";
import { ClientForm } from "@/features/auth-admin/components/oauth-clients/forms/ClientForm";
import useUpdateClient from "@/features/auth-admin/api/oauth-clients/useUpdateClient";
import useClient from "@/features/auth-admin/api/oauth-clients/useClient";
import { Button, IconButton, Modal, Spinner } from "@kosmeo-ui/react";
import { faEdit } from "@fortawesome/free-solid-svg-icons";
import { useEditVersion } from "@/hooks/useEditVersion";
import { useState } from "react";
import type {
  UpdateClientInput,
  OAuthClient,
} from "@/features/auth-admin/api/oauth-clients/types";

interface EditClientButtonProps {
  client: OAuthClient;
}

const EditClientButton = ({ client }: EditClientButtonProps) => {
  const [showEditModal, setShowEditModal] = useState(false);
  // Set when switching to confidential gave the client its first secret,
  // which the response carries once.
  const [newSecret, setNewSecret] = useState<string | null>(null);

  const updateMutation = useUpdateClient();
  // The form edits the client as read when the modal opened, until a conflict.
  const version = useEditVersion(
    useClient(client.id, showEditModal),
    showEditModal
  );

  const handleUpdate = (updateData: UpdateClientInput) => {
    updateMutation.mutate(
      { id: client.id, etag: version.etag, updateData },
      {
        onSuccess: (updated) => {
          setShowEditModal(false);
          if (updated.clientSecret) setNewSecret(updated.clientSecret);
        },
        onError: version.onError,
      }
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
        title="Edit Client"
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
            form="edit-client-form"
            isLoading={updateMutation.isPending}
            disabled={!version.data}
          >
            Update Client
          </Button>,
        ]}
      >
        {version.data ? (
          <ClientForm
            key={version.key}
            formId="edit-client-form"
            client={version.data}
            onSubmit={(data) => handleUpdate(data as UpdateClientInput)}
          />
        ) : (
          <Spinner size="md" />
        )}
      </Modal>
      <Modal
        show={!!newSecret}
        onClose={() => setNewSecret(null)}
        dismissible={false}
        title="Client Secret"
        footerButtons={[
          <Button key="close" onClick={() => setNewSecret(null)}>
            I have saved these credentials
          </Button>,
        ]}
      >
        {newSecret && (
          <ClientSecretDisplay
            clientId={client.clientId}
            clientSecret={newSecret}
          />
        )}
      </Modal>
    </>
  );
};

export default EditClientButton;
