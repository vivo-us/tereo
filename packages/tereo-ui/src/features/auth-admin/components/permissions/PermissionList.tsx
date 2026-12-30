import useInfinitePermissions from "@/features/auth-admin/api/permissions/useInfinitePermissions";
import type { Permission } from "@/features/auth-admin/api/permissions/types";
import type { TableColumn, InfiniteScrollMenu } from "@kosmeo-ui/react";
import { Page, TableCellButton } from "@kosmeo-ui/react";
import { InfiniteList } from "@/components/InfiniteList";
import { ListEmpty } from "@/components/ListEmpty";
import useServices from "@/hooks/useServices";
import { useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import PermissionDetailModal, {
  OrgAssignableBadge,
  PermissionStatusBadge,
} from "./modals/PermissionDetailModal";

// Read-only: permissions are declared in code by the service that owns them
// and applied from their provisioning documents. Admins compose custom roles from them.
export const PermissionList = () => {
  const { hasPermission } = useAuth();
  const {
    data,
    hasMore,
    isLoading,
    isLoadingMore,
    onQueryChange,
    loadMore,
    reload,
  } = useInfinitePermissions();
  const { data: services } = useServices();
  const [permission, setPermission] = useState<Permission | null>(null);

  const columns: TableColumn<Permission>[] = useMemo(
    () => [
      {
        title: "Name",
        dataKey: "name",
        cellElement: (p) => (
          <TableCellButton onClick={() => setPermission(p)}>
            <span className="k-mono">{p.name}</span>
          </TableCellButton>
        ),
      },
      { title: "Display Name", dataKey: "displayName" },
      {
        title: "Service",
        dataKey: "serviceId",
        cellElement: (p) => p.serviceName,
      },
      {
        title: "Org-assignable",
        dataKey: "orgAssignable",
        width: "9rem",
        align: "center",
        cellElement: (p) => <OrgAssignableBadge permission={p} />,
      },
      {
        title: "Status",
        dataKey: "retiredAt",
        width: "7rem",
        align: "center",
        cellElement: (p) => <PermissionStatusBadge permission={p} />,
      },
    ],
    []
  );

  const menu: InfiniteScrollMenu = useMemo(
    () => ({
      title: "Permissions",
      titleAs: "h1",
      filters: [
        {
          type: "SEARCH",
          title: "Name",
          dataKey: "name",
        },
        {
          type: "SEARCH",
          title: "Display Name",
          dataKey: "displayName",
        },
        ...(services && services.length > 0
          ? [
              {
                type: "SELECT" as const,
                title: "Service",
                dataKey: "serviceId",
                options: services.map((s) => ({
                  id: s.id,
                  name: s.name,
                  selected: false,
                })),
              },
            ]
          : []),
        {
          type: "SELECT",
          title: "Org-assignable",
          dataKey: "orgAssignable",
          options: [
            { id: "true", name: "Org-assignable", selected: false },
            { id: "false", name: "Global only", selected: false },
          ],
        },
        {
          type: "SELECT",
          title: "Retired",
          dataKey: "includeRetired",
          options: [{ id: "true", name: "Include retired", selected: false }],
        },
      ],
      sort: {
        sortDataKeys: [
          { dataKey: "id", displayName: "ID", selected: false },
          { dataKey: "name", displayName: "Name", selected: true },
          {
            dataKey: "displayName",
            displayName: "Display Name",
            selected: false,
          },
          { dataKey: "createdAt", displayName: "Registered", selected: false },
        ],
        sortDirection: "asc",
      },
    }),
    [services]
  );

  if (!hasPermission("tereo.permissions.read")) return null;

  return (
    <Page fillHeight maxWidth="none">
      <InfiniteList<Permission>
        menu={menu}
        data={data}
        hasMore={hasMore}
        isLoading={isLoading}
        isLoadingMore={isLoadingMore}
        onQueryChange={onQueryChange}
        onLoadMore={loadMore}
        columns={columns}
        onReload={reload}
        onRowClick={setPermission}
        emptyMessage={<ListEmpty>No permissions found</ListEmpty>}
        hideSelectColumn
      />
      <PermissionDetailModal
        permission={permission}
        show={permission !== null}
        onClose={() => setPermission(null)}
      />
    </Page>
  );
};
