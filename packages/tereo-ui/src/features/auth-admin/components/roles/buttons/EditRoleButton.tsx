import useUpdateRole from "@/features/auth-admin/api/roles/useUpdateRole";
import { Button, IconButton, Modal, Spinner } from "@kosmeo-ui/react";
import useRole from "@/features/auth-admin/api/roles/useRole";
import { faEdit } from "@fortawesome/free-solid-svg-icons";
import { useEditVersion } from "@/hooks/useEditVersion";
import { useState } from "react";
import {
  RoleForm,
  roleFormErrors,
} from "@/features/auth-admin/components/roles/forms/RoleForm";
import type {
  UpdateRoleInput,
  Role,
} from "@/features/auth-admin/api/roles/types";

interface EditRoleButtonProps {
  role: Role;
}

const EditRoleButton = ({ role }: EditRoleButtonProps) => {
  const [showEditModal, setShowEditModal] = useState(false);

  const updateMutation = useUpdateRole();
  // The form edits the role as read when the modal opened, until a conflict.
  const version = useEditVersion(
    useRole(role.id, showEditModal),
    showEditModal
  );

  const { issues, error } = roleFormErrors(
    updateMutation.error,
    "Failed to update role"
  );

  const close = () => {
    updateMutation.reset();
    setShowEditModal(false);
  };

  const handleUpdate = (updateData: UpdateRoleInput) => {
    updateMutation.mutate(
      { id: role.id, etag: version.etag, updateData },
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
        onClose={close}
        title="Edit Role"
        footerButtons={[
          <Button key="cancel" variant="secondary" onClick={close}>
            Cancel
          </Button>,
          <Button
            key="submit"
            type="submit"
            form="edit-role-form"
            isLoading={updateMutation.isPending}
            disabled={!version.data}
          >
            Update Role
          </Button>,
        ]}
      >
        {version.data ? (
          <RoleForm
            key={version.key}
            formId="edit-role-form"
            role={version.data}
            onSubmit={(data) => handleUpdate(data as UpdateRoleInput)}
            issues={issues}
            error={error}
          />
        ) : (
          <Spinner size="md" />
        )}
      </Modal>
    </>
  );
};

export default EditRoleButton;
