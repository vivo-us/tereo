import { IdentityProviderForm } from "@/features/auth-admin/components/identity-providers/forms/IdentityProviderForm";
import useUpdateIdentityProvider from "@/features/auth-admin/api/identity-providers/useUpdateIdentityProvider";
import useIdentityProvider from "@/features/auth-admin/api/identity-providers/useIdentityProvider";
import { identityErrorMessage } from "@/features/auth-admin/api/identity-providers/errors";
import { Button, IconButton, Modal, Spinner } from "@kosmeo-ui/react";
import { faEdit } from "@fortawesome/free-solid-svg-icons";
import { useEditVersion } from "@/hooks/useEditVersion";
import { isConflict } from "@/lib/etag";
import { useState } from "react";
import type {
  IdentityProvider,
  UpdateIdentityProviderInput,
} from "@/features/auth-admin/api/identity-providers/types";

interface EditIdentityProviderButtonProps {
  provider: IdentityProvider;
}

const EditIdentityProviderButton = ({
  provider,
}: EditIdentityProviderButtonProps) => {
  const [showModal, setShowModal] = useState(false);
  const updateMutation = useUpdateIdentityProvider();
  // The form edits the provider as read when the modal opened, until a
  // conflict.
  const version = useEditVersion(
    useIdentityProvider(provider.id, showModal),
    showModal
  );

  const handleClose = () => {
    updateMutation.reset();
    setShowModal(false);
  };

  return (
    <>
      <IconButton
        icon={faEdit}
        title="Edit"
        aria-label="Edit"
        variant="secondary"
        size="sm"
        onClick={() => setShowModal(true)}
      />
      <Modal
        show={showModal}
        onClose={handleClose}
        title="Edit Identity Provider"
        size="lg"
        footerButtons={[
          <Button key="cancel" variant="secondary" onClick={handleClose}>
            Cancel
          </Button>,
          <Button
            key="submit"
            type="submit"
            form="edit-identity-provider-form"
            isLoading={updateMutation.isPending}
            disabled={!version.data}
          >
            Update Provider
          </Button>,
        ]}
      >
        {version.data ? (
          <IdentityProviderForm
            key={version.key}
            formId="edit-identity-provider-form"
            provider={version.data}
            // A conflict reloads the form and has a message of its own.
            error={
              updateMutation.error && !isConflict(updateMutation.error)
                ? identityErrorMessage(
                    updateMutation.error,
                    "Failed to update provider"
                  )
                : null
            }
            onSubmit={(data) =>
              updateMutation.mutate(
                {
                  id: provider.id,
                  etag: version.etag,
                  updateData: data as UpdateIdentityProviderInput,
                },
                {
                  onSuccess: () => setShowModal(false),
                  onError: version.onError,
                }
              )
            }
          />
        ) : (
          <Spinner size="md" />
        )}
      </Modal>
    </>
  );
};

export default EditIdentityProviderButton;
