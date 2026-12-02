import { RolesReadRequired } from "@/features/auth-admin/components/roles/RolesReadRequired";
import { orgAssignableRoles } from "@/features/auth-admin/api/roles/orgAssignable";
import useSetGroupRoles from "@/features/auth-admin/api/groups/useSetGroupRoles";
import useGroupRoles from "@/features/auth-admin/api/groups/useGroupRoles";
import useAllRoles from "@/features/auth-admin/api/roles/useAllRoles";
import { EditFieldset } from "@/components/EditFieldset";
import { useEditVersion } from "@/hooks/useEditVersion";
import { errorDescriptionOf } from "@/utils/apiErrors";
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

interface GroupRolesModalProps {
  groupId: string;
  /** An organization's group holds custom, org-assignable roles only. */
  organizational: boolean;
  /** Set for a group a directory pushes: it decides who holds these roles. */
  providerName?: string;
  show: boolean;
  onClose: () => void;
}

const GroupRolesModal = ({
  groupId,
  organizational,
  providerName,
  show,
  onClose,
}: GroupRolesModalProps) => {
  const { hasPermission } = useAuth();
  const mayListRoles = hasPermission("tereo.roles.read");
  const { data, isLoading, isError, error } = useAllRoles(mayListRoles);
  const mutation = useSetGroupRoles(groupId);
  // The roles come with the group's ETag, which core checks them against:
  // the modal edits the roles and ETag read together. Someone else changed
  // the group: a conflict reloads both and starts again from its roles.
  const version = useEditVersion(useGroupRoles(groupId));
  const currentRoles = version.data ?? [];
  const [edited, setEdited] = useState<{ key: number; ids: string[] }>();
  const selected =
    edited?.key === version.key ? edited.ids : currentRoles.map((r) => r.id);
  const setSelected = (ids: string[]) => setEdited({ key: version.key, ids });

  // Core lists only unarchived, unretired roles. A held role outside that
  // set can't be picked again, but the PUT replaces the whole set, so it is
  // sent back as it is (shown checked and locked) rather than removed.
  const assignable = organizational
    ? orgAssignableRoles(data ?? [], new Set(currentRoles.map((r) => r.id)))
    : (data ?? []).filter((role) => role.isActive);
  const assignableIds = new Set(assignable.map((r) => r.id));
  const locked = currentRoles.filter((r) => !assignableIds.has(r.id));

  const save = () => {
    mutation.mutate(
      {
        roleIds: [
          ...selected.filter((id) => assignableIds.has(id)),
          ...locked.map((r) => r.id),
        ],
        etag: version.etag,
      },
      { onSuccess: onClose, onError: version.onError }
    );
  };

  return (
    <Modal
      show={show}
      onClose={onClose}
      title="Edit Group Roles"
      size="lg"
      footerButtons={[
        <Button key="cancel" variant="secondary" onClick={onClose}>
          Cancel
        </Button>,
        <Button
          key="save"
          onClick={save}
          isLoading={mutation.isPending}
          disabled={!mayListRoles || isLoading || isError || !version.ready}
        >
          Save Roles
        </Button>,
      ]}
    >
      {!mayListRoles ? (
        <RolesReadRequired />
      ) : isLoading ? (
        <Spinner size="md" />
      ) : isError ? (
        <Alert variant="danger">
          {errorDescriptionOf(error, "Could not load the roles")}
        </Alert>
      ) : (
        <>
          {providerName && (
            <Alert variant="primary">
              {providerName} decides who is in this group. Anyone it adds will
              hold these roles.
            </Alert>
          )}
          <EditFieldset ready={version.ready}>
            <CheckboxGroup
              name="group-roles"
              options={assignable.map((role) => ({
                value: role.id,
                label: role.isSystem
                  ? `${role.displayName} (system)`
                  : role.displayName,
              }))}
              values={selected.filter((id) => assignableIds.has(id))}
              onChange={setSelected}
            />
          </EditFieldset>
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
        </>
      )}
    </Modal>
  );
};

export default GroupRolesModal;
