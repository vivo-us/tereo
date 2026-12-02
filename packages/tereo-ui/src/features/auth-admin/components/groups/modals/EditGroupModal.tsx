import useUpdateGroup from "@/features/auth-admin/api/groups/useUpdateGroup";
import useGroup from "@/features/auth-admin/api/groups/useGroup";
import { Button, Modal, Spinner } from "@kosmeo-ui/react";
import { useEditVersion } from "@/hooks/useEditVersion";
import {
  GroupForm,
  groupFormErrors,
} from "@/features/auth-admin/components/groups/forms/GroupForm";
import type {
  Group,
  UpdateGroupInput,
} from "@/features/auth-admin/api/groups/types";

interface EditGroupModalProps {
  group: Group;
  show: boolean;
  onClose: () => void;
}

const EditGroupModal = ({ group, show, onClose }: EditGroupModalProps) => {
  const updateMutation = useUpdateGroup();
  // The form edits the group as read when the modal opened, until a conflict.
  const version = useEditVersion(useGroup(group.id, show), show);
  const edited = version.data;

  const { issues, error } = groupFormErrors(
    updateMutation.error,
    "Failed to update group"
  );

  const close = () => {
    updateMutation.reset();
    onClose();
  };

  return (
    <Modal
      show={show}
      onClose={close}
      title="Edit Group"
      footerButtons={[
        <Button key="cancel" variant="secondary" onClick={close}>
          Cancel
        </Button>,
        <Button
          key="submit"
          type="submit"
          form="edit-group-form"
          isLoading={updateMutation.isPending}
          disabled={!edited}
        >
          Save
        </Button>,
      ]}
    >
      {edited ? (
        <GroupForm
          key={version.key}
          formId="edit-group-form"
          group={edited}
          onSubmit={(updateData) => {
            if (Object.keys(updateData).length === 0) return close();
            updateMutation.mutate(
              {
                id: group.id,
                etag: version.etag,
                updateData: updateData as UpdateGroupInput,
              },
              { onSuccess: close, onError: version.onError }
            );
          }}
          issues={issues}
          error={error}
        />
      ) : (
        <Spinner size="md" />
      )}
    </Modal>
  );
};

export default EditGroupModal;
