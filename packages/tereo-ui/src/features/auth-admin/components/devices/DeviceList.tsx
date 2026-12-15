import { useInfiniteDevices } from "@/features/auth-admin/api/devices/useDevices";
import type { InfiniteScrollMenu, TableColumn } from "@kosmeo-ui/react";
import useAllOrganizations from "@/hooks/useAllOrganizations";
import { DEVICE_STATUS_LABELS } from "@/lib/types/device";
import { InfiniteList } from "@/components/InfiniteList";
import { DeviceDetailModal } from "./DeviceDetailModal";
import { ListEmpty } from "@/components/ListEmpty";
import type { Device } from "@/lib/types/device";
import { deviceColumns } from "./deviceColumns";
import useServices from "@/hooks/useServices";
import { useMemo, useState } from "react";
import { Page } from "@kosmeo-ui/react";
import { useAuth } from "@/lib/auth";

/**
 * Every device the viewer may see, with filters on organization, app and
 * status. An organization's owners and admins reach their own devices here
 * without the global permission; core narrows the list to them.
 */
export const DeviceList = () => {
  const { hasPermission, organizations } = useAuth();
  const { data, hasMore, isLoading, onQueryChange, reload } =
    useInfiniteDevices();
  const [openId, setOpenId] = useState<string | null>(null);

  const canWrite = hasPermission("tereo.devices.write");
  const canReadOrganizations = hasPermission("tereo.organizations.read");
  const { data: allOrganizations } = useAllOrganizations({
    enabled: canReadOrganizations,
  });
  const { data: services } = useServices();
  const organizationOptions = canReadOrganizations
    ? (allOrganizations ?? [])
    : organizations.map(({ id, name }) => ({ id, name }));

  const columns: TableColumn<Device>[] = useMemo(() => deviceColumns(), []);

  const menu: InfiniteScrollMenu = useMemo(
    () => ({
      title: "Devices",
      titleAs: "h1",
      filters: [
        {
          type: "SELECT",
          title: "Status",
          dataKey: "status",
          options: Object.entries(DEVICE_STATUS_LABELS).map(([id, name]) => ({
            id,
            name,
            selected: false,
          })),
        },
        ...(organizationOptions.length
          ? [
              {
                type: "SELECT" as const,
                title: "Organization",
                dataKey: "organizationId",
                options: organizationOptions.map(({ id, name }) => ({
                  id,
                  name,
                  selected: false,
                })),
              },
            ]
          : []),
        ...(services?.length
          ? [
              {
                type: "SELECT" as const,
                title: "App",
                dataKey: "serviceId",
                options: services.map(({ id, name }) => ({
                  id,
                  name,
                  selected: false,
                })),
              },
            ]
          : []),
      ],
      sort: {
        sortDataKeys: [
          { dataKey: "createdAt", displayName: "Enrolled", selected: true },
          { dataKey: "name", displayName: "Name", selected: false },
          { dataKey: "lastSeenAt", displayName: "Last seen", selected: false },
        ],
        sortDirection: "desc",
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [organizationOptions.length, services?.length]
  );

  return (
    <Page fillHeight maxWidth="none">
      <InfiniteList<Device>
        menu={menu}
        data={data}
        hasMore={hasMore}
        isLoading={isLoading}
        onQueryChange={onQueryChange}
        columns={columns}
        onReload={reload}
        emptyMessage={
          <ListEmpty>
            No devices yet. An app that declares devices enrols them through the
            device sign-in page.
          </ListEmpty>
        }
        onRowClick={(device) => setOpenId(device.id)}
        hideSelectColumn
      />
      <DeviceDetailModal
        device={data.find((d) => d.id === openId) ?? null}
        scope="admin"
        canWrite={canWrite}
        onClose={() => setOpenId(null)}
      />
    </Page>
  );
};
