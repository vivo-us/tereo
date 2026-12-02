import UserTypeahead from "@/features/auth-admin/components/users/UserTypeahead";
import useSetReportsTo from "@/features/auth-admin/api/users/useSetReportsTo";
import type { UserDetail } from "@/features/auth-admin/api/users/types";
import type { UserListItem } from "@/features/auth-admin/types/user";
import useUser from "@/features/auth-admin/api/users/useUser";
import { useEditVersion } from "@/hooks/useEditVersion";
import { Button, Modal } from "@kosmeo-ui/react";
import { useState } from "react";

interface ChangeReportsToButtonProps {
  user: UserDetail;
}

const ChangeReportsToButton = ({ user }: ChangeReportsToButtonProps) => {
  const [show, setShow] = useState(false);
  const [manager, setManager] = useState<UserListItem | null>(null);
  const setReportsTo = useSetReportsTo();
  // The user as read when the modal opened, until a conflict.
  const version = useEditVersion(useUser(user.id, show), show);

  const close = () => {
    setShow(false);
    setManager(null);
  };

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setShow(true)}>
        Change
      </Button>
      <Modal
        show={show}
        onClose={close}
        title={`Who does ${user.email} report to?`}
        footerButtons={[
          <Button key="cancel" variant="secondary" onClick={close}>
            Cancel
          </Button>,
          <Button
            key="save"
            disabled={!manager || !version.data}
            isLoading={setReportsTo.isPending}
            onClick={() =>
              manager &&
              setReportsTo.mutate(
                {
                  id: user.id,
                  etag: version.etag,
                  managerId: manager.id,
                  previousManagerId: version.data?.reportsTo?.id,
                },
                { onSuccess: close, onError: version.onError }
              )
            }
          >
            Save
          </Button>,
        ]}
      >
        <UserTypeahead
          label="Reports to"
          value={manager}
          onSelect={setManager}
        />
      </Modal>
    </>
  );
};

export default ChangeReportsToButton;
