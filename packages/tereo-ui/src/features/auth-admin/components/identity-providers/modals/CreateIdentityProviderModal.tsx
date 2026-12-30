import { IdentityProviderForm } from "@/features/auth-admin/components/identity-providers/forms/IdentityProviderForm";
import useCreateIdentityProvider from "@/features/auth-admin/api/identity-providers/useCreateIdentityProvider";
import { identityErrorMessage } from "@/features/auth-admin/api/identity-providers/errors";
import { Button, Modal } from "@kosmeo-ui/react";
import type {
  CreateIdentityProviderInput,
  IdentityProvider,
} from "@/features/auth-admin/api/identity-providers/types";

interface CreateIdentityProviderModalProps {
  show: boolean;
  onCreate: (provider: IdentityProvider) => void;
  onClose: () => void;
}

const CreateIdentityProviderModal = (
  props: CreateIdentityProviderModalProps
) => {
  const createMutation = useCreateIdentityProvider();

  const handleClose = () => {
    createMutation.reset();
    props.onClose();
  };

  return (
    <Modal
      show={props.show}
      onClose={handleClose}
      title="Add Identity Provider"
      size="lg"
      footerButtons={[
        <Button key="cancel" variant="secondary" onClick={handleClose}>
          Cancel
        </Button>,
        <Button
          key="submit"
          type="submit"
          form="create-identity-provider-form"
          isLoading={createMutation.isPending}
        >
          Add Provider
        </Button>,
      ]}
    >
      <IdentityProviderForm
        formId="create-identity-provider-form"
        error={
          createMutation.error &&
          identityErrorMessage(
            createMutation.error,
            "Failed to create provider"
          )
        }
        onSubmit={(data) =>
          createMutation.mutate(data as CreateIdentityProviderInput, {
            onSuccess: props.onCreate,
          })
        }
      />
    </Modal>
  );
};

export default CreateIdentityProviderModal;
