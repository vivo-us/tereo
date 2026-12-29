import { RolesReadRequired } from "@/features/auth-admin/components/roles/RolesReadRequired";
import useSetUserRoles from "@/features/auth-admin/api/users/useSetUserRoles";
import useUserRoles from "@/features/auth-admin/api/users/useUserRoles";
import { EditFieldset } from "@/components/EditFieldset";
import { useEditVersion } from "@/hooks/useEditVersion";
import useAllRoles from "@/hooks/useAllRoles";
import { useAuth } from "@/lib/auth";
import { useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
  CheckboxGroup,
  Modal,
  Spinner,
} from "@kosmeo-ui/react";

interface ManageRolesButtonProps {
  userId: string;
}

const ManageRolesButton = ({ userId }: ManageRolesButtonProps) => {
  const { hasPermission } = useAuth();
  const mayListRoles = hasPermission("tereo.roles.read");
  const [show, setShow] = useState(false);
  const [edited, setEdited] = useState<{ key: number; ids: string[] }>();

  const allRoles = useAllRoles(show && mayListRoles);
  const mutation = useSetUserRoles();
  // The roles come with the user's ETag, which core checks them against:
  // the editor starts from the roles and ETag read together, and a conflict
  // reloads them and starts it again.
  const userRoles = useUserRoles(userId);
  const version = useEditVersion(userRoles, show);

  const held = version.data?.roles ?? [];
  const selected =
    edited?.key === version.key ? edited.ids : held.map((r) => r.id);

  // Core lists only unarchived, unretired roles. The PUT replaces the whole
  // set, so a held role outside that list is sent back rather than removed.
  const assignable = (allRoles.data ?? []).filter((role) => role.isActive);
  const assignableIds = new Set(assignable.map((r) => r.id));
  const locked = held.filter((r) => !assignableIds.has(r.id));

  const error = allRoles.error ?? (version.ready ? null : userRoles.error);
  const ready = !!allRoles.data && version.ready && !error;

  const close = () => {
    setShow(false);
    setEdited(undefined);
  };

  const save = () => {
    mutation.mutate(
      {
        userId,
        etag: version.etag,
        roleIds: [
          ...selected.filter((id) => assignableIds.has(id)),
          ...locked.map((r) => r.id),
        ],
      },
      { onSuccess: close, onError: version.onError }
    );
  };

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setShow(true)}>
        Manage Roles
      </Button>
      <Modal
        show={show}
        onClose={close}
        title="Manage User Roles"
        size="lg"
        footerButtons={[
          <Button key="cancel" variant="secondary" onClick={close}>
            Cancel
          </Button>,
          <Button
            key="save"
            onClick={save}
            isLoading={mutation.isPending}
            disabled={!ready}
          >
            Save Roles
          </Button>,
        ]}
      >
        {!mayListRoles ? (
          <RolesReadRequired />
        ) : error ? (
          <Alert variant="danger">
            Could not load the roles, so they can&apos;t be changed right now.
            Close this and try again.
          </Alert>
        ) : !ready ? (
          <Spinner size="md" />
        ) : (
          <EditFieldset ready={!mutation.isPending}>
            <CheckboxGroup
              name="user-roles"
              options={assignable.map((role) => ({
                value: role.id,
                label: role.isSystem
                  ? `${role.displayName} (system)`
                  : role.displayName,
              }))}
              values={selected.filter((id) => assignableIds.has(id))}
              onChange={(ids) => setEdited({ key: version.key, ids })}
            />
            {locked.map((role) => (
              <Checkbox
                key={role.id}
                labelLocation="right"
                label={`${role.displayName} (archived or inactive)`}
                checked
                disabled
                onChange={() => undefined}
              />
            ))}
          </EditFieldset>
        )}
      </Modal>
    </>
  );
};

export default ManageRolesButton;
