import useRevokeAllSessions from "@/features/auth-admin/api/users/useRevokeAllSessions";
import useUserSessions from "@/features/auth-admin/api/users/useUserSessions";
import { Button, Checkbox, Modal } from "@kosmeo-ui/react";
import { useLogout } from "@/lib/auth";
import { useState } from "react";

interface RevokeAllSessionsButtonProps {
  userId: string;
}

const RevokeAllSessionsButton = ({ userId }: RevokeAllSessionsButtonProps) => {
  const { mutate } = useLogout();
  const [showRevokeAllModal, setShowRevokeAllModal] = useState(false);
  const [includeCurrentSession, setIncludeCurrentSession] = useState(false);

  const { rows: sessions, total } = useUserSessions(userId);
  const revokeAllMutation = useRevokeAllSessions();

  // Sessions are paged; the total counts every one, the current one included.
  const otherSessionsCount =
    (total ?? sessions.length) - (sessions.some((s) => s.isCurrent) ? 1 : 0);

  const handleRevokeAllSessions = () => {
    revokeAllMutation.mutate(
      { userId, includeCurrentSession },
      {
        onSuccess: (data) => {
          setShowRevokeAllModal(false);
          setIncludeCurrentSession(false);
          if (data.currentSessionRevoked) mutate();
        },
      }
    );
  };

  const handleCloseRevokeAllModal = () => {
    setShowRevokeAllModal(false);
    setIncludeCurrentSession(false);
  };

  if (otherSessionsCount === 0) return null;

  return (
    <>
      <Button
        variant="danger"
        size="sm"
        onClick={() => setShowRevokeAllModal(true)}
      >
        Revoke All
      </Button>
      <Modal
        show={showRevokeAllModal}
        onClose={handleCloseRevokeAllModal}
        title="Revoke All Other Sessions"
        footerButtons={[
          <Button
            key="cancel"
            variant="secondary"
            onClick={handleCloseRevokeAllModal}
          >
            Cancel
          </Button>,
          <Button
            key="confirm"
            variant="danger"
            onClick={handleRevokeAllSessions}
            isLoading={revokeAllMutation.isPending}
          >
            Revoke All
          </Button>,
        ]}
      >
        <p>
          Are you sure you want to revoke {otherSessionsCount} other session(s)?
          The user will be logged out of all other devices and applications.
        </p>
        <Checkbox
          label="Also revoke current session (will log you out)"
          labelLocation="right"
          checked={includeCurrentSession}
          onChange={(e) => setIncludeCurrentSession(e.target.checked)}
        />
      </Modal>
    </>
  );
};

export default RevokeAllSessionsButton;
