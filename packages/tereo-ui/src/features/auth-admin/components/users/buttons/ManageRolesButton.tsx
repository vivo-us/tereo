import useUserRoles from "@/features/auth-admin/api/users/useUserRoles";
import useUser from "@/features/auth-admin/api/users/useUser";
import type { UserRolesEditorRef } from "./UserRolesEditor";
import { Button, Modal, Spinner } from "@kosmeo-ui/react";
import { useEditVersion } from "@/hooks/useEditVersion";
import { UserRolesEditor } from "./UserRolesEditor";
import { useState, useRef } from "react";
import { isConflict } from "@/lib/etag";

interface ManageRolesButtonProps {
  userId: string;
}

const ManageRolesButton = ({ userId }: ManageRolesButtonProps) => {
  const [showRolesModal, setShowRolesModal] = useState(false);
  const rolesEditorRef = useRef<UserRolesEditorRef>(null);

  const rolesQuery = useUserRoles(userId);
  const rolesData = rolesQuery.data;
  // Core checks a user's roles against the user's ETag: the one read when the
  // modal opened. A conflict reloads both and starts the editor again.
  const version = useEditVersion(
    useUser(userId, showRolesModal),
    showRolesModal
  );
  const onError = async (error: unknown) => {
    if (!isConflict(error)) return;
    await rolesQuery.refetch();
    await version.reload();
  };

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
        {version.data && rolesData ? (
          <UserRolesEditor
            key={version.key}
            ref={rolesEditorRef}
            userId={userId}
            etag={version.etag}
            currentRoles={rolesData.roles}
            onSuccess={() => setShowRolesModal(false)}
            onError={(error) => void onError(error)}
          />
        ) : (
          <Spinner size="md" />
        )}
      </Modal>
    </>
  );
};

export default ManageRolesButton;
