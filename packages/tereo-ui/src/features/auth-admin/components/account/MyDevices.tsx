import { DevicesPanel } from "@/features/auth-admin/components/devices/DevicesPanel";
import { Card } from "@kosmeo-ui/react";

/** The devices the signed-in user owns; they can rename and revoke them. */
export const MyDevices = () => (
  <Card>
    <DevicesPanel scope="account" showOwner={false} canWrite />
  </Card>
);
