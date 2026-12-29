import useDeviceWriteAccess from "@/features/auth-admin/api/devices/useDeviceWriteAccess";
import type { DeviceScope } from "@/features/auth-admin/api/devices/useDeviceActions";
import { DEVICE_REASON_LABELS, deviceOwnerLabel } from "@/lib/types/device";
import { RequireReenrolmentButton } from "./RequireReenrolmentButton";
import { Button, ListCard, Modal, Row } from "@kosmeo-ui/react";
import { RevokeDeviceButton } from "./RevokeDeviceButton";
import { RenameDeviceButton } from "./RenameDeviceButton";
import { DeviceStatusBadge } from "./DeviceStatusBadge";
import { MoveDeviceButton } from "./MoveDeviceButton";
import { formatDateTime } from "@/utils/formatDate";
import type { Device } from "@/lib/types/device";
import { Link } from "react-router";

/**
 * One device: what it is, who owns it and its keys. Administrators (and its
 * organization's owners and admins) also move it or make it enroll again;
 * its owner may only rename and revoke it.
 */
export const DeviceDetailModal = ({
  device,
  scope,
  onClose,
}: {
  device: Device | null;
  scope: DeviceScope;
  onClose: () => void;
}) => {
  const mayWrite = useDeviceWriteAccess();
  if (!device) return null;

  const live = device.status !== "revoked";
  const admin = scope === "admin";
  // The account endpoints are the owner's own: every listed device is theirs.
  const canWrite = !admin || mayWrite(device);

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
                label: `${key.alg} thumbprint`,
                value: (
                  <>
                    <code>{key.thumbprint}</code>
                    {key.kid !== key.thumbprint && (
                      <>
                        {" "}
                        (key ID <code>{key.kid}</code>)
                      </>
                    )}
                  </>
                ),
              }))
            : [{ label: "Keys", value: "None" }]
        }
      />
      {live && canWrite && (
        <Row size="sm">
          <RenameDeviceButton device={device} scope={scope} />
          {admin && <MoveDeviceButton device={device} />}
          {admin && device.status === "active" && (
            <RequireReenrolmentButton device={device} />
          )}
          <RevokeDeviceButton device={device} scope={scope} />
        </Row>
      )}
      {live && !canWrite && (
        <p className="k-muted-text">
          Only an administrator with the devices write permission, or an owner
          or admin of {device.organization.name}, can change this device.
        </p>
      )}
      {admin && live && (
        <p className="k-muted-text">
          A device acts with the roles it holds in its organization. To change
          them, open{" "}
          <Link
            to={`/auth-admin/organizations/${device.organization.id}`}
            className="k-link"
          >
            {device.organization.name}
          </Link>
          , turn on Show devices on its Members tab, and manage this
          device&apos;s roles there.
        </p>
      )}
    </Modal>
  );
};
