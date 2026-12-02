import useSaveProviderDomain from "@/features/auth-admin/api/identity-providers/useSaveProviderDomain";
import { DomainForm } from "@/features/auth-admin/components/identity-providers/forms/DomainForm";
import useProviderDomain from "@/features/auth-admin/api/identity-providers/useProviderDomain";
import type { ProviderDomain } from "@/features/auth-admin/api/identity-providers/types";
import { Button, Modal, Spinner } from "@kosmeo-ui/react";
import { useEditVersion } from "@/hooks/useEditVersion";

interface DomainModalProps {
  providerId: string;
  /** Set to edit this domain; unset to add one. */
  domain?: ProviderDomain;
  show: boolean;
  onClose: () => void;
}

const DomainModal = ({
  providerId,
  domain,
  show,
  onClose,
}: DomainModalProps) => {
  const saveMutation = useSaveProviderDomain();
  // Editing: the list's row has no ETag, so the form edits the domain as read
  // when the modal opened, until a conflict.
  const editing = !!domain;
  const version = useEditVersion(
    useProviderDomain(providerId, domain?.id, show && editing),
    show && editing
  );
  const ready = !editing || !!version.data;
  const formId = domain ? "edit-domain-form" : "add-domain-form";

  return (
    <Modal
      show={show}
      onClose={onClose}
      title={domain ? "Edit Domain" : "Add Domain"}
      size="lg"
      footerButtons={[
        <Button key="cancel" variant="secondary" onClick={onClose}>
          Cancel
        </Button>,
        <Button
          key="submit"
          type="submit"
          form={formId}
          isLoading={saveMutation.isPending}
          disabled={!ready}
        >
          {domain ? "Update Domain" : "Add Domain"}
        </Button>,
      ]}
    >
      {ready ? (
        <DomainForm
          key={version.key}
          formId={formId}
          domain={version.data}
          onSubmit={(data) =>
            saveMutation.mutate(
              { providerId, domainId: domain?.id, etag: version.etag, data },
              { onSuccess: onClose, onError: version.onError }
            )
          }
        />
      ) : (
        <Spinner size="md" />
      )}
    </Modal>
  );
};

export default DomainModal;
