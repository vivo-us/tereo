import UserTypeahead from "@/features/auth-admin/components/users/UserTypeahead";
import useAddMember from "@/features/auth-admin/api/organizations/useAddMember";
import { Button, Col, FormError, Input, Modal, Select } from "@kosmeo-ui/react";
import type { MemberRole } from "@/features/auth-admin/api/organizations/types";
import type { UserListItem } from "@/features/auth-admin/types/user";
import type { AxiosError } from "axios";
import { useAuth } from "@/lib/auth";
import { useState } from "react";

interface AddMemberModalProps {
  orgId: string;
  show: boolean;
  onAdd: () => void;
  onClose: () => void;
}

const AddMemberModal = ({
  orgId,
  show,
  onAdd,
  onClose,
}: AddMemberModalProps) => {
  const { hasPermission } = useAuth();
  const { mutate: addMember, isPending } = useAddMember(orgId);
  // Searching users is `/v1/admin/users`, which needs tereo.users.read. An
  // organization admin without it enters the user's id; core checks it.
  const canSearchUsers = hasPermission("tereo.users.read");
  const [selectedUser, setSelectedUser] = useState<UserListItem | null>(null);
  const [manualUserId, setManualUserId] = useState("");
  const [memberRole, setMemberRole] = useState<MemberRole>("member");
  const [userError, setUserError] = useState("");

  const reset = () => {
    setSelectedUser(null);
    setManualUserId("");
    setMemberRole("member");
    setUserError("");
  };

  const handleSubmit = () => {
    const userId = canSearchUsers ? selectedUser?.id : manualUserId.trim();
    if (!userId) {
      setUserError(
        canSearchUsers ? "Please select a user" : "Please enter a user ID"
      );
      return;
    }
    // Members are paged, so whether the user is one already is core's to
    // say: a 409 that shows on the form.
    addMember(
      { userId, memberRole },
      {
        onSuccess: () => {
          reset();
          onAdd();
        },
        onError: (error: AxiosError<{ error_description?: string }>) => {
          if (error.response?.status === 409) {
            setUserError(
              error.response.data?.error_description ??
                "Already a member of this organization"
            );
          }
        },
      }
    );
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  return (
    <Modal
      show={show}
      onClose={handleClose}
      title="Add Member"
      footerButtons={[
        <Button
          key="add"
          onClick={handleSubmit}
          isLoading={isPending}
          disabled={isPending}
        >
          Add Member
        </Button>,
        <Button
          key="cancel"
          variant="secondary"
          onClick={handleClose}
          disabled={isPending}
        >
          Cancel
        </Button>,
      ]}
    >
      <Col size="md">
        {canSearchUsers ? (
          <UserTypeahead
            value={selectedUser}
            onSelect={(user) => {
              setSelectedUser(user);
              if (user) setUserError("");
            }}
            required
          />
        ) : (
          <Input
            label="User ID"
            value={manualUserId}
            onChange={(e) => {
              setManualUserId(e.target.value);
              setUserError("");
            }}
            placeholder="User UUID"
            required
          />
        )}
        {userError && <FormError>{userError}</FormError>}
        <Select
          label="Role"
          value={memberRole}
          options={[
            { value: "owner", label: "Owner" },
            { value: "admin", label: "Admin" },
            { value: "member", label: "Member" },
          ]}
          onChange={(value) => setMemberRole(value as MemberRole)}
        />
      </Col>
    </Modal>
  );
};

export default AddMemberModal;
