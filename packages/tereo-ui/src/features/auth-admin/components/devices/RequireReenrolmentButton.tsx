import useDeviceActions from "@/features/auth-admin/api/devices/useDeviceActions";
import { Button, ConfirmationModal } from "@kosmeo-ui/react";
import type { Device } from "@/lib/types/device";
import { useState } from "react";

export const RequireReenrolmentButton = ({ device }: { device: Device }) => {
  const [show, setShow] = useState(false);
  const { requireReenrolment } = useDeviceActions("admin");

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setShow(true)}>
        Require re-enrollment
      </Button>
      <ConfirmationModal
        show={show}
        handleHide={() => setShow(false)}
        handleConfirm={() =>
          requireReenrolment.mutate(device.id, {
            onSuccess: () => setShow(false),
          })
        }
        title="Require Re-enrollment"
        body={`Send "${device.name}" back to enrollment? Its tokens end and its keys are dropped at once; it works again only after a person approves it at the device sign-in page.`}
        confirmButtonText="Require re-enrollment"
        isLoading={requireReenrolment.isPending}
      />
    </>
  );
};
