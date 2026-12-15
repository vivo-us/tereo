import type { DeviceScope } from "@/features/auth-admin/api/devices/useDeviceActions";
import useDeviceActions from "@/features/auth-admin/api/devices/useDeviceActions";
import { DEVICE_REASON_LABELS, deviceOwnerLabel } from "@/lib/types/device";
import { Button, ListCard, Modal, Row } from "@kosmeo-ui/react";
import { RevokeDeviceButton } from "./RevokeDeviceButton";
import { RenameDeviceButton } from "./RenameDeviceButton";
import { DeviceStatusBadge } from "./DeviceStatusBadge";
import { MoveDeviceButton } from "./MoveDeviceButton";
import { formatDateTime } from "@/utils/formatDate";
import type { Device } from "@/lib/types/device";
import { Link } from "react-router";

/**
 * One device: what it is, who owns it and its keys. Administrators also
 * move it or make it enrol again; its owner may only rename and revoke it.
 */
export const DeviceDetailModal = ({
  device,
  scope,
  canWrite,
  onClose,
}: {
  device: Device | null;
  scope: DeviceScope;
  canWrite: boolean;
  onClose: () => void;
}) => {
  const { requireReenrolment } = useDeviceActions("admin");
  if (!device) return null;

  const live = device.status !== "revoked";
  const admin = scope === "admin";

  return (
    <Modal
      show
      onClose={onClose}
      title={device.name}
      size="lg"
      footerButtons={[
        <Button key="close" variant="secondary" onClick={onClose}>
          Close
        </Button>,
      ]}
    >
      <ListCard
        listTitle="Device"
        items={[
          {
            label: "Status",
            value: (
              <>
                <DeviceStatusBadge status={device.status} />
                {device.statusReason &&
                  ` ${DEVICE_REASON_LABELS[device.statusReason]}`}
              </>
            ),
          },
          { label: "App", value: device.service.name },
          {
            label: "Organization",
            value: admin ? (
              <Link
                to={`/auth-admin/organizations/${device.organization.id}`}
                className="k-link"
              >
                {device.organization.name}
              </Link>
            ) : (
              device.organization.name
            ),
          },
          {
            label: "Owner",
            value:
              device.owner.type === "user" && admin ? (
                <Link
                  to={`/auth-admin/users/${device.owner.id}`}
                  className="k-link"
                >
                  {deviceOwnerLabel(device.owner)}
                </Link>
              ) : (
                deviceOwnerLabel(device.owner)
              ),
          },
          {
            label: "Enrolled by",
            value: device.enrolledBy
              ? device.enrolledBy.name || device.enrolledBy.email
              : "-",
          },
          {
            label: "Description (reported by the device)",
            value: device.description || "-",
          },
          ...(device.softwareId || device.softwareVersion
            ? [
                {
                  label: "Software (reported by the device)",
                  value: [device.softwareId, device.softwareVersion]
                    .filter(Boolean)
                    .join(" "),
                },
              ]
            : []),
          {
            label: "Last seen",
            value: device.lastSeenAt
              ? formatDateTime(device.lastSeenAt)
              : "Never",
          },
          { label: "Enrolled", value: formatDateTime(device.createdAt) },
        ]}
      />
      <ListCard
        listTitle="Keys"
        items={
          device.keys.length
            ? device.keys.map((key) => ({
                label: key.alg,
                value: <code title={key.thumbprint}>{key.kid}</code>,
              }))
            : [{ label: "Keys", value: "None" }]
        }
      />
      {canWrite && live && (
        <Row size="sm">
          <RenameDeviceButton device={device} scope={scope} />
          {admin && <MoveDeviceButton device={device} />}
          {admin && device.status === "active" && (
            <Button
              variant="secondary"
              size="sm"
              isLoading={requireReenrolment.isPending}
              onClick={() => requireReenrolment.mutate(device.id)}
            >
              Require re-enrolment
            </Button>
          )}
          <RevokeDeviceButton device={device} scope={scope} />
        </Row>
      )}
      {admin && (
        <p className="k-muted-text">
          Roles are set on the organization&apos;s members tab (turn on Show
          devices).
        </p>
      )}
    </Modal>
  );
};
