import useUserRoles from "@/features/auth-admin/api/users/useUserRoles";
import type { UserRolesEditorRef } from "./UserRolesEditor";
import { Button, Modal, Spinner } from "@kosmeo-ui/react";
import { useEditVersion } from "@/hooks/useEditVersion";
import { UserRolesEditor } from "./UserRolesEditor";
import { useState, useRef } from "react";

interface ManageRolesButtonProps {
  userId: string;
}

const ManageRolesButton = ({ userId }: ManageRolesButtonProps) => {
  const [showRolesModal, setShowRolesModal] = useState(false);
  const rolesEditorRef = useRef<UserRolesEditorRef>(null);

  // The roles come with the user's ETag, which core checks them against:
  // the editor starts from the roles and ETag read together, and a conflict
  // reloads them and starts it again.
  const version = useEditVersion(useUserRoles(userId), showRolesModal);

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setShowRolesModal(true)}
      >
        Manage Roles
      </Button>
      <Modal
        show={showRolesModal}
        onClose={() => setShowRolesModal(false)}
        title="Manage User Roles"
        size="lg"
        footerButtons={[
          <Button
            key="cancel"
            variant="secondary"
            onClick={() => setShowRolesModal(false)}
          >
            Cancel
          </Button>,
          <Button key="save" onClick={() => rolesEditorRef.current?.save()}>
            Save Roles
          </Button>,
        ]}
      >
        {version.data ? (
          <UserRolesEditor
            key={version.key}
            ref={rolesEditorRef}
            userId={userId}
            etag={version.etag}
            currentRoles={version.data.roles}
            onSuccess={() => setShowRolesModal(false)}
            onError={version.onError}
          />
        ) : (
          <Spinner size="md" />
        )}
      </Modal>
    </>
  );
};

export default ManageRolesButton;
