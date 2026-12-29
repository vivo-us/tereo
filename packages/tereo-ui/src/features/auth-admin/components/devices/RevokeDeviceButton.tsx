import type { DeviceScope } from "@/features/auth-admin/api/devices/useDeviceActions";
import useDeviceActions from "@/features/auth-admin/api/devices/useDeviceActions";
import { Button, ConfirmationModal } from "@kosmeo-ui/react";
import type { Device } from "@/lib/types/device";
import { useState } from "react";

export const RevokeDeviceButton = ({
  device,
  scope,
}: {
  device: Device;
  scope: DeviceScope;
}) => {
  const [show, setShow] = useState(false);
  const { revoke } = useDeviceActions(scope);

  return (
    <>
      <Button variant="danger" size="sm" onClick={() => setShow(true)}>
        Revoke
      </Button>
      <ConfirmationModal
        show={show}
        handleHide={() => setShow(false)}
        handleConfirm={() =>
          revoke.mutate(device.id, { onSuccess: () => setShow(false) })
        }
        title="Revoke Device"
        body={`Revoke "${device.name}"? It stops working at once and cannot be used again; the machine can only enroll as a new device.`}
        confirmButtonText={revoke.isPending ? "Revoking..." : "Revoke"}
      />
    </>
  );
};
