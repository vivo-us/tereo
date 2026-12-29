import type { Device } from "@/lib/types/device";
import { useAuth } from "@/lib/auth";
import { useCallback } from "react";

/**
 * Whether the viewer may change a device through the admin endpoints: with
 * `tereo.devices.write`, or as an owner or admin of the device's
 * organization, as core allows.
 */
const useDeviceWriteAccess = () => {
  const { hasPermission, organizations } = useAuth();
  const global = hasPermission("tereo.devices.write");
  return useCallback(
    (device: Pick<Device, "organization">) =>
      global ||
      organizations.some(
        (o) =>
          String(o.id) === device.organization.id &&
          (o.memberRole === "owner" || o.memberRole === "admin")
      ),
    [global, organizations]
  );
};

export default useDeviceWriteAccess;
