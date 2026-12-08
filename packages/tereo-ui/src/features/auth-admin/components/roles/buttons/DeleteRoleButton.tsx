import useDeleteRole from "@/features/auth-admin/api/roles/useDeleteRole";
import type { Role } from "@/features/auth-admin/api/roles/types";
import { ConfirmationModal, IconButton } from "@kosmeo-ui/react";
import { faTrash } from "@fortawesome/free-solid-svg-icons";
import { useNavigate } from "react-router";
import { useAuth } from "@/lib/auth";
import { useState } from "react";

interface DeleteRoleButtonProps {
  role: Role;
  /** The role's direct assignments, every page counted. */
  userCount: number;
  /** The groups holding the role, every page counted; their members hold it too. */
  groupCount: number;
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

const DeleteRoleButton = ({
  role,
  userCount,
  groupCount,
}: DeleteRoleButtonProps) => {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const [showModal, setShowModal] = useState(false);

  const deleteMutation = useDeleteRole();

  // System roles belong to the service that declares them; core refuses.
  if (role.isSystem) return null;
  if (!hasPermission("tereo.roles.delete")) return null;

  const handleConfirm = () => {
    deleteMutation.mutate(role.id, {
      onSuccess: () => navigate("/auth-admin/roles"),
      onSettled: () => setShowModal(false),
    });
  };

  // A user can hold the role directly and through groups, so the holders
  // are named by kind rather than summed into one count.
  const held = [
    ...(userCount > 0 ? [plural(userCount, "user", "users")] : []),
    ...(groupCount > 0 ? [plural(groupCount, "group", "groups")] : []),
  ];
  const holders =
    held.length === 0
      ? "No user or group holds it."
      : `${held.join(" and ")} hold it: every user who holds it, directly or through a group, loses it and must sign in again.`;

  return (
    <>
      <IconButton
        icon={faTrash}
        title="Delete"
        aria-label="Delete"
        variant="danger"
        size="sm"
        onClick={() => setShowModal(true)}
      />
      <ConfirmationModal
        show={showModal}
        handleHide={() => setShowModal(false)}
        handleConfirm={handleConfirm}
        title="Delete Role"
        body={`Permanently delete the role "${role.displayName}"? ${holders} This cannot be undone — archive the role instead to keep it restorable.`}
        confirmButtonText="Delete"
        isLoading={deleteMutation.isPending}
      />
    </>
  );
};

export default DeleteRoleButton;
