import { DEVICE_STATUS_LABELS } from "@/lib/types/device";
import type { Device } from "@/lib/types/device";
import { Badge } from "@kosmeo-ui/react";

export const DeviceStatusBadge = ({ status }: { status: Device["status"] }) => (
  <Badge
    size="sm"
    subtle={true}
    variant={
      status === "active"
        ? "success"
        : status === "reenrolment_required"
          ? "warning"
          : "danger"
    }
  >
    {DEVICE_STATUS_LABELS[status]}
  </Badge>
);
