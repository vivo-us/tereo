import useOrganizationMembers from "@/features/auth-admin/api/organizations/useOrganizationMembers";
import useDeviceActions from "@/features/auth-admin/api/devices/useDeviceActions";
import type { Device } from "@/lib/types/device";
import { useState } from "react";
import {
  Alert,
  Button,
  Col,
  Form,
  Modal,
  RadioGroup,
  Select,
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
  const [target, setTarget] = useState<Target>("user");
  const [userId, setUserId] = useState<string | undefined>();
  const [history, setHistory] = useState<"keep" | "purge">("keep");
  const [keepKey, setKeepKey] = useState(false);
  const { move } = useDeviceActions("admin");
  const members = useOrganizationMembers(device.organization.id, show);

  const fromUser = device.owner.type === "user";
  const toOrganization = target === "organization";
  // Moving to the owner it already has is no move.
  const candidates = members.rows.filter(
    (m) => !(device.owner.type === "user" && m.user.id === device.owner.id)
  );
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

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    move.mutate(
      {
        id: device.id,
        owner: toOrganization
          ? { type: "organization" }
          : { type: "user", userId: userId! },
        history,
        ...(fromUser && toOrganization && keepKey ? { keepKey: true } : {}),
      },
      { onSuccess: () => setShow(false) }
    );
  };

  return (
    <>
      <Button variant="secondary" size="sm" onClick={open}>
        Move
      </Button>
      <Modal
        show={show}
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
            {!toOrganization && (
              <Select
                label="Member"
                placeholder="Choose a member"
                value={userId}
                onChange={setUserId}
                options={candidates.map((m) => ({
                  value: m.user.id,
                  label: m.user.name
                    ? `${m.user.name} (${m.user.email})`
                    : m.user.email,
                }))}
                required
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
            {fromUser && toOrganization && (
              <Switch
                checked={keepKey}
                onChange={(e) => setKeepKey(e.target.checked)}
                label="Keep the device's key (it does not have to enrol again)"
              />
            )}
            {!(fromUser && toOrganization && keepKey) && (
              <Alert variant="secondary">
                The device must enrol again with its new owner before it works.
              </Alert>
            )}
          </Col>
        </Form>
      </Modal>
    </>
  );
};
