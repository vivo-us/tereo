import type { DeviceScope } from "@/features/auth-admin/api/devices/useDeviceActions";
import { useDeviceList } from "@/features/auth-admin/api/devices/useDevices";
import { Button, SectionHeader, Table } from "@kosmeo-ui/react";
import { DeviceDetailModal } from "./DeviceDetailModal";
import { TableScroll } from "@/components/TableScroll";
import { deviceColumns } from "./deviceColumns";
import { useMemo, useState } from "react";

/**
 * A short list of devices under a heading, a page at a time: an account's
 * own (`scope="account"`) or those an admin filter picks, as on a user's or
 * an organization's page. A row opens the device.
 */
export const DevicesPanel = ({
  scope,
  filter,
  showOrganization,
  showOwner,
}: {
  scope: DeviceScope;
  /** List filters, e.g. `{ "filter[ownerUserId]": id }`. */
  filter?: Record<string, string>;
  showOrganization?: boolean;
  showOwner?: boolean;
}) => {
  const list = useDeviceList({ scope, filter });
  const [openId, setOpenId] = useState<string | null>(null);
  const columns = useMemo(
    () =>
      deviceColumns({
        onOpen: (device) => setOpenId(device.id),
        showOrganization,
        showOwner,
      }),
    [showOrganization, showOwner]
  );

  return (
    <>
      <SectionHeader title={`Devices (${list.total ?? list.rows.length})`} />
      <TableScroll>
        <Table
          rows={list.rows}
          columns={columns}
          emptyMessage="No devices"
          maxHeight="30rem"
          onRowClick={(device) => setOpenId(device.id)}
        />
      </TableScroll>
      {list.hasNextPage && (
        <Button
          variant="secondary"
          size="sm"
          isLoading={list.isFetchingNextPage}
          onClick={() => list.fetchNextPage()}
        >
          Load more
        </Button>
      )}
      <DeviceDetailModal
        device={list.rows.find((d) => d.id === openId) ?? null}
        scope={scope}
        onClose={() => setOpenId(null)}
      />
    </>
  );
};
