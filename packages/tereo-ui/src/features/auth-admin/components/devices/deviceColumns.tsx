import { DeviceStatusBadge } from "./DeviceStatusBadge";
import { deviceOwnerLabel } from "@/lib/types/device";
import { formatDateTime } from "@/utils/formatDate";
import type { TableColumn } from "@kosmeo-ui/react";
import { TableCellButton } from "@kosmeo-ui/react";
import type { Device } from "@/lib/types/device";

/** The columns of every device list; the organization and owner drop out where the list is already about one. */
export const deviceColumns = ({
  onOpen,
  showOrganization = true,
  showOwner = true,
}: {
  /** The name is a button, so a keyboard reaches the device too. */
  onOpen: (device: Device) => void;
  showOrganization?: boolean;
  showOwner?: boolean;
}): TableColumn<Device>[] => [
  {
    title: "Name",
    dataKey: "name",
    cellElement: (device) => (
      <TableCellButton
        className="t-truncate"
        title={device.name}
        onClick={() => onOpen(device)}
      >
        {device.name}
      </TableCellButton>
    ),
  },
  {
    title: "App",
    dataKey: "serviceId",
    cellElement: (device) => device.service.name,
  },
  ...(showOrganization
    ? [
        {
          title: "Organization",
          dataKey: "organizationId",
          cellElement: (device: Device) => device.organization.name,
        },
      ]
    : []),
  ...(showOwner
    ? [
        {
          title: "Owner",
          dataKey: "ownerUserId",
          cellElement: (device: Device) => deviceOwnerLabel(device.owner),
        },
      ]
    : []),
  {
    title: "Status",
    dataKey: "status",
    width: "11rem",
    cellElement: (device) => <DeviceStatusBadge status={device.status} />,
  },
  {
    title: "Last seen",
    dataKey: "lastSeenAt",
    cellElement: (device) =>
      device.lastSeenAt ? formatDateTime(device.lastSeenAt) : "Never",
  },
];
