import { OrganizationForm } from "@/features/auth-admin/components/organizations/forms/OrganizationForm";
import useUpdateOrganization from "@/features/auth-admin/api/organizations/useUpdateOrganization";
import useOrganization from "@/features/auth-admin/api/organizations/useOrganization";
import { Button, IconButton, Modal, Spinner } from "@kosmeo-ui/react";
import { faEdit } from "@fortawesome/free-solid-svg-icons";
import { useEditVersion } from "@/hooks/useEditVersion";
import { useState } from "react";
import type {
  UpdateOrganizationInput,
  Organization,
} from "@/features/auth-admin/api/organizations/types";

interface EditOrganizationButtonProps {
  organization: Organization;
}

const EditOrganizationButton = ({
  organization,
}: EditOrganizationButtonProps) => {
  const [showEditModal, setShowEditModal] = useState(false);

  const updateMutation = useUpdateOrganization();
  // The form edits the organization as read when the modal opened, until a
  // conflict.
  const version = useEditVersion(
    useOrganization(organization.id, showEditModal),
    showEditModal
  );

  const handleUpdate = (updateData: UpdateOrganizationInput) => {
    updateMutation.mutate(
      { id: organization.id, etag: version.etag, updateData },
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
        title="Edit Organization"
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
            form="edit-organization-form"
            isLoading={updateMutation.isPending}
            disabled={!version.data}
          >
            Update Organization
          </Button>,
        ]}
      >
        {version.data ? (
          <OrganizationForm
            key={version.key}
            formId="edit-organization-form"
            organization={version.data}
            onSubmit={(data) => handleUpdate(data as UpdateOrganizationInput)}
          />
        ) : (
          <Spinner size="md" />
        )}
      </Modal>
    </>
  );
};

export default EditOrganizationButton;
