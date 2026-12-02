import useClearReportsTo from "@/features/auth-admin/api/users/useClearReportsTo";
import type { UserDetail } from "@/features/auth-admin/api/users/types";
import { Button, ConfirmationModal } from "@kosmeo-ui/react";
import { useState } from "react";

interface ClearReportsToButtonProps {
  user: UserDetail;
}

const ClearReportsToButton = ({ user }: ClearReportsToButtonProps) => {
  const [confirming, setConfirming] = useState(false);
  const clear = useClearReportsTo();

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
        Clear
      </Button>
      <ConfirmationModal
        show={confirming}
        handleHide={() => setConfirming(false)}
        handleConfirm={() =>
          clear.mutate(
            { id: user.id, previousManagerId: user.reportsTo?.id },
            { onSettled: () => setConfirming(false) }
          )
        }
        title="Clear reporting line"
        body={`Remove ${user.email}'s reporting line?`}
        confirmButtonText={clear.isPending ? "Removing..." : "Remove"}
      />
    </>
  );
};

export default ClearReportsToButton;
