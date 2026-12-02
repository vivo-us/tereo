import type { RolePermissionsEditorRef } from "./RolePermissionsEditor";
import type { Role } from "@/features/auth-admin/api/roles/types";
import { RolePermissionsEditor } from "./RolePermissionsEditor";
import useRole from "@/features/auth-admin/api/roles/useRole";
import { Button, Modal, Spinner } from "@kosmeo-ui/react";
import { useEditVersion } from "@/hooks/useEditVersion";
import { useState, useRef } from "react";

interface ManagePermissionsButtonProps {
  role: Role;
}

const ManagePermissionsButton = ({ role }: ManagePermissionsButtonProps) => {
  const [showPermissionsModal, setShowPermissionsModal] = useState(false);
  const permissionsEditorRef = useRef<RolePermissionsEditorRef>(null);
  // The editor starts from the role as read when the modal opened; a conflict
  // reloads it and starts the editor again.
  const version = useEditVersion(
    useRole(role.id, showPermissionsModal),
    showPermissionsModal
  );

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setShowPermissionsModal(true)}
      >
        Manage Permissions
      </Button>
      <Modal
        show={showPermissionsModal}
        onClose={() => setShowPermissionsModal(false)}
        title="Manage Role Permissions"
        size="lg"
        footerButtons={[
          <Button
            key="cancel"
            variant="secondary"
            onClick={() => setShowPermissionsModal(false)}
          >
            Cancel
          </Button>,
          <Button
            key="save"
            onClick={() => permissionsEditorRef.current?.save()}
          >
            Save Permissions
          </Button>,
        ]}
      >
        {version.data ? (
          <RolePermissionsEditor
            key={version.key}
            ref={permissionsEditorRef}
            roleId={role.id}
            etag={version.etag}
            currentPermissions={version.data.permissions || []}
            onSuccess={() => setShowPermissionsModal(false)}
            onError={version.onError}
          />
        ) : (
          <Spinner size="md" />
        )}
      </Modal>
    </>
  );
};

export default ManagePermissionsButton;
