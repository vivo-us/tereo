import useInfiniteServices from "@/features/services/api/useInfiniteServices";
import type { InfiniteScrollMenu, TableColumn } from "@kosmeo-ui/react";
import type { ServiceListItem } from "@/features/services/api/types";
import { ProvisionedBadge } from "@/components/ProvisionedBadge";
import { Badge, Page, TableCellLink } from "@kosmeo-ui/react";
import CreateServiceModal from "./modals/CreateServiceModal";
import { InfiniteList } from "@/components/InfiniteList";
import { CORE_SERVICE_ID } from "@/lib/coreService";
import { formatDateTime } from "@/utils/formatDate";
import { ServiceStatusBadge } from "./StatusBadges";
import { ListEmpty } from "@/components/ListEmpty";
import { Link, useNavigate } from "react-router";
import { useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";

export const ServiceList = () => {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const {
    data,
    hasMore,
    isLoading,
    isLoadingMore,
    onQueryChange,
    loadMore,
    reload,
  } = useInfiniteServices();
  const [showCreateModal, setShowCreateModal] = useState(false);

  const columns: TableColumn<ServiceListItem>[] = useMemo(
    () => [
      {
        title: "Name",
        dataKey: "name",
        cellElement: (s) => (
          <span>
            <TableCellLink as={Link} to={`/services/${s.id}`}>
              {s.name}
            </TableCellLink>
            {s.id === CORE_SERVICE_ID && (
              <>
                {" "}
                <Badge size="sm" subtle variant="secondary">
                  core
                </Badge>
              </>
            )}
            {s.provisioned && (
              <>
                {" "}
                <ProvisionedBadge />
              </>
            )}
          </span>
        ),
      },
      {
        title: "Slug",
        dataKey: "slug",
        cellElement: (s) => <span className="k-mono">{s.slug}</span>,
      },
      {
        title: "Namespace",
        dataKey: "namespace",
        cellElement: (s) => <span className="k-mono">{s.namespace}</span>,
      },
      {
        title: "Last Applied",
        dataKey: "declaredAt",
        cellElement: (s) =>
          s.declaredAt ? (
            formatDateTime(s.declaredAt)
          ) : (
            <span className="k-muted-text">Never</span>
          ),
      },
      {
        title: "Status",
        dataKey: "isActive",
        width: "7rem",
        align: "center",
        cellElement: (s) => <ServiceStatusBadge isActive={s.isActive} />,
      },
    ],
    []
  );

  const menu: InfiniteScrollMenu = useMemo(
    () => ({
      title: "Services",
      titleAs: "h1",
      filters: [
        { type: "SEARCH", title: "Name", dataKey: "name" },
        { type: "SEARCH", title: "Slug", dataKey: "slug" },
      ],
      sort: {
        sortDataKeys: [
          { dataKey: "name", displayName: "Name", selected: true },
          { dataKey: "slug", displayName: "Slug", selected: false },
          { dataKey: "createdAt", displayName: "Created", selected: false },
        ],
        sortDirection: "asc",
      },
    }),
    []
  );

  return (
    <Page fillHeight maxWidth="none">
      <InfiniteList<ServiceListItem>
        menu={menu}
        data={data}
        hasMore={hasMore}
        isLoading={isLoading}
        isLoadingMore={isLoadingMore}
        onQueryChange={onQueryChange}
        onLoadMore={loadMore}
        columns={columns}
        onReload={reload}
        onAddNew={
          hasPermission("tereo.services.write")
            ? () => setShowCreateModal(true)
            : undefined
        }
        emptyMessage={
          <ListEmpty
            onCreate={
              hasPermission("tereo.services.write")
                ? () => setShowCreateModal(true)
                : undefined
            }
            createLabel="Create service"
          >
            No services found
          </ListEmpty>
        }
        onRowClick={(s) => navigate(`/services/${s.id}`)}
        hideSelectColumn
      />
      <CreateServiceModal
        show={showCreateModal}
        onClose={() => setShowCreateModal(false)}
      />
    </Page>
  );
};
