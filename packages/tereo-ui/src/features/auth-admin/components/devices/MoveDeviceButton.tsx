import type { MoveDeviceInput } from "@/features/auth-admin/api/devices/useDeviceActions";
import useDeviceActions from "@/features/auth-admin/api/devices/useDeviceActions";
import { OrganizationMemberPicker } from "@/components/OrganizationMemberPicker";
import type { Device } from "@/lib/types/device";
import { useState } from "react";
import {
  Alert,
  Button,
  Col,
  ConfirmationModal,
  Form,
  Modal,
  RadioGroup,
  Switch,
} from "@kosmeo-ui/react";

const FORM_ID = "move-device-form";

type Target = "user" | "organization";

/**
 * Hands the device to another owner: a member of its organization, or the
 * organization itself. The old owner's history is kept or purged; a device
 * going from a user to the organization may keep its key.
 */
export const MoveDeviceButton = ({ device }: { device: Device }) => {
  const [show, setShow] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [target, setTarget] = useState<Target>("user");
  const [userId, setUserId] = useState<string | undefined>();
  const [history, setHistory] = useState<"keep" | "purge">("keep");
  const [keepKey, setKeepKey] = useState(false);
  const { move } = useDeviceActions("admin");

  const fromUser = device.owner.type === "user";
  const toOrganization = target === "organization";
  const ready = toOrganization
    ? device.owner.type !== "organization"
    : !!userId;

  const open = () => {
    setTarget(device.owner.type === "user" ? "organization" : "user");
    setUserId(undefined);
    setHistory("keep");
    setKeepKey(false);
    setShow(true);
  };

  const input = (): MoveDeviceInput & { id: string } => ({
    id: device.id,
    owner: toOrganization
      ? { type: "organization" }
      : { type: "user", userId: userId! },
    history,
    ...(fromUser && toOrganization && keepKey ? { keepKey: true } : {}),
  });

  const send = () =>
    move.mutate(input(), {
      onSuccess: () => {
        setConfirmPurge(false);
        setShow(false);
      },
    });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    if (history === "purge") setConfirmPurge(true);
    else send();
  };

  return (
    <>
      <Button variant="secondary" size="sm" onClick={open}>
        Move
      </Button>
      <Modal
        show={show && !confirmPurge}
        onClose={() => setShow(false)}
        title="Move Device"
        size="md"
        footerButtons={[
          <Button
            key="cancel"
            variant="secondary"
            onClick={() => setShow(false)}
          >
            Cancel
          </Button>,
          <Button
            key="move"
            type="submit"
            form={FORM_ID}
            isLoading={move.isPending}
            disabled={!ready}
          >
            Move
          </Button>,
        ]}
      >
        <Form id={FORM_ID} onSubmit={submit}>
          <Col>
            <RadioGroup<Target>
              label="New owner"
              name="device-move-target"
              value={target}
              onChange={setTarget}
              options={[
                { value: "user", label: "A member of the organization" },
                {
                  value: "organization",
                  label: `The organization (${device.organization.name})`,
                },
              ]}
            />
            {!toOrganization && show && (
              <OrganizationMemberPicker
                organizationId={device.organization.id}
                value={userId}
                onChange={setUserId}
                exclude={device.owner.type === "user" ? [device.owner.id] : []}
              />
            )}
            <RadioGroup<"keep" | "purge">
              label="The previous owner's history"
              name="device-move-history"
              value={history}
              onChange={setHistory}
              options={[
                { value: "keep", label: "Keep it with the device" },
                { value: "purge", label: "Purge it" },
              ]}
            />
            {history === "purge" && (
              <Alert variant="danger">
                Purging cannot be undone: the app is told to delete what the
                device did for its previous owner.
              </Alert>
            )}
            {fromUser && toOrganization && (
              <Switch
                checked={keepKey}
                onChange={(e) => setKeepKey(e.target.checked)}
                label="Keep the device's key (it does not have to enroll again)"
              />
            )}
            {!(fromUser && toOrganization && keepKey) && (
              <Alert variant="secondary">
                The device must enroll again with its new owner before it works.
              </Alert>
            )}
          </Col>
        </Form>
      </Modal>
      <ConfirmationModal
        show={confirmPurge}
        handleHide={() => setConfirmPurge(false)}
        handleConfirm={send}
        title="Purge Device History"
        body={`Move "${device.name}" and purge its previous owner's history? This cannot be undone.`}
        confirmButtonText="Move and purge"
        isLoading={move.isPending}
      />
    </>
  );
};
