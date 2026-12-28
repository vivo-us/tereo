import useRegenerateClientSecret from "@/features/auth-admin/api/oauth-clients/useRegenerateClientSecret";
import { ClientSecretDisplay } from "@/features/auth-admin/components/oauth-clients/ClientSecretDisplay";
import type { OAuthClient } from "@/features/auth-admin/api/oauth-clients/types";
import { Button, ConfirmationModal, Modal } from "@kosmeo-ui/react";
import { toast } from "react-toastify";
import { useState } from "react";

interface RegenerateSecretButtonProps {
  client: OAuthClient;
}

const RegenerateSecretButton = ({ client }: RegenerateSecretButtonProps) => {
  const [confirming, setConfirming] = useState(false);
  const [showSecretModal, setShowSecretModal] = useState(false);
  const [newSecret, setNewSecret] = useState<string | null>(null);

  const regenerateMutation = useRegenerateClientSecret();

  const handleRegenerateSecret = () => {
    regenerateMutation.mutate(client.id, {
      onSuccess: (data) => {
        setConfirming(false);
        if (data.clientSecret) {
          setNewSecret(data.clientSecret);
          setShowSecretModal(true);
        }
      },
    });
  };

  const handleCloseSecretModal = () => {
    setShowSecretModal(false);
    setNewSecret(null);
    toast.success("Client secret regenerated");
  };

  if (client.clientType !== "confidential") return null;

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
        Regenerate Secret
      </Button>
      <ConfirmationModal
        show={confirming}
        handleHide={() => setConfirming(false)}
        handleConfirm={handleRegenerateSecret}
        title="Regenerate Client Secret"
        body={`Generate a new secret for "${client.name}"? The current secret stops working immediately, and anything using it cannot get tokens until it has the new one.`}
        confirmButtonText="Regenerate"
        isLoading={regenerateMutation.isPending}
      />
      <Modal
        show={showSecretModal}
        onClose={handleCloseSecretModal}
        title="New Client Secret"
        footerButtons={[
          <Button key="close" onClick={handleCloseSecretModal}>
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

export default RegenerateSecretButton;
