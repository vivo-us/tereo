import { UserForm } from "@/features/auth-admin/components/users/forms/UserForm";
import useUpdateUser from "@/features/auth-admin/api/users/useUpdateUser";
import { Button, IconButton, Modal, Spinner } from "@kosmeo-ui/react";
import useUser from "@/features/auth-admin/api/users/useUser";
import { faEdit } from "@fortawesome/free-solid-svg-icons";
import { useEditVersion } from "@/hooks/useEditVersion";
import { useState } from "react";
import type {
  UpdateUserInput,
  User,
  UserManager,
} from "@/features/auth-admin/api/users/types";

interface EditUserButtonProps {
  user: User & { managedBy?: UserManager | null };
}

const EditUserButton = ({ user }: EditUserButtonProps) => {
  const [showEditModal, setShowEditModal] = useState(false);

  const updateMutation = useUpdateUser();
  // The form edits the user as read when the modal opened, until a conflict.
  const version = useEditVersion(
    useUser(user.id, showEditModal),
    showEditModal
  );

  const handleUpdate = (updateData: UpdateUserInput) => {
    updateMutation.mutate(
      { id: user.id, etag: version.etag, updateData },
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
        title="Edit User"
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
            form="edit-user-form"
            isLoading={updateMutation.isPending}
            disabled={!version.data}
          >
            Update User
          </Button>,
        ]}
      >
        {version.data ? (
          <UserForm
            key={version.key}
            formId="edit-user-form"
            user={{ ...version.data, managedBy: user.managedBy }}
            onSubmit={(data) => handleUpdate(data as UpdateUserInput)}
          />
        ) : (
          <Spinner size="md" />
        )}
      </Modal>
    </>
  );
};

export default EditUserButton;
