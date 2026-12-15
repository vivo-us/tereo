import type { DeviceScope } from "@/features/auth-admin/api/devices/useDeviceActions";
import useDeviceActions from "@/features/auth-admin/api/devices/useDeviceActions";
import { Button, Form, Input, Modal } from "@kosmeo-ui/react";
import type { Device } from "@/lib/types/device";
import { useState } from "react";

const FORM_ID = "rename-device-form";

/** Only the name changes; what the device reports about itself stays. */
export const RenameDeviceButton = ({
  device,
  scope,
}: {
  device: Device;
  scope: DeviceScope;
}) => {
  const [show, setShow] = useState(false);
  const [name, setName] = useState(device.name);
  const { rename } = useDeviceActions(scope);

  const open = () => {
    setName(device.name);
    setShow(true);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || trimmed === device.name) {
      setShow(false);
      return;
    }
    rename.mutate(
      { id: device.id, name: trimmed },
      { onSuccess: () => setShow(false) }
    );
  };

  return (
    <>
      <Button variant="secondary" size="sm" onClick={open}>
        Rename
      </Button>
      <Modal
        show={show}
        onClose={() => setShow(false)}
        title="Rename Device"
        size="sm"
        footerButtons={[
          <Button
            key="cancel"
            variant="secondary"
            onClick={() => setShow(false)}
          >
            Cancel
          </Button>,
          <Button
            key="save"
            type="submit"
            form={FORM_ID}
            isLoading={rename.isPending}
          >
            Save
          </Button>,
        ]}
      >
        <Form id={FORM_ID} onSubmit={submit}>
          <Input
            label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoFocus
          />
        </Form>
      </Modal>
    </>
  );
};
