import useInfiniteIntegrations from "@/features/integrations/api/useInfiniteIntegrations";
import type { InfiniteScrollMenu, TableColumn } from "@kosmeo-ui/react";
import CreateIntegrationModal from "./modals/CreateIntegrationModal";
import type { Integration } from "@/features/integrations/api/types";
import { IntegrationStatusBadge, ScopeBadge } from "./StatusBadges";
import { ProvisionedBadge } from "@/components/ProvisionedBadge";
import { InfiniteList } from "@/components/InfiniteList";
import { Page, TableCellLink } from "@kosmeo-ui/react";
import { ListEmpty } from "@/components/ListEmpty";
import { Link, useNavigate } from "react-router";
import { useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";

export const IntegrationList = () => {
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
  } = useInfiniteIntegrations();
  const [showCreateModal, setShowCreateModal] = useState(false);

  const columns: TableColumn<Integration>[] = useMemo(
    () => [
      {
        title: "Name",
        dataKey: "name",
        cellElement: (i) => (
          <span>
            <TableCellLink as={Link} to={`/integrations/${i.id}`}>
              {i.name}
            </TableCellLink>
            {i.provisioned && (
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
        cellElement: (i) => <span className="k-mono">{i.slug}</span>,
      },
      {
        title: "Organization",
        dataKey: "organizationId",
        cellElement: (i) =>
          i.organization ? (
            <span>
              {i.organization.name} <ScopeBadge bound />
            </span>
          ) : (
            <ScopeBadge bound={false} />
          ),
      },
      {
        title: "Status",
        dataKey: "isActive",
        width: "7rem",
        align: "center",
        cellElement: (i) => <IntegrationStatusBadge isActive={i.isActive} />,
      },
    ],
    []
  );

  const menu: InfiniteScrollMenu = useMemo(
    () => ({
      title: "Integrations",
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
      <InfiniteList<Integration>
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
          hasPermission("tereo.integrations.write")
            ? () => setShowCreateModal(true)
            : undefined
        }
        emptyMessage={
          <ListEmpty
            onCreate={
              hasPermission("tereo.integrations.write")
                ? () => setShowCreateModal(true)
                : undefined
            }
            createLabel="Create integration"
          >
            No integrations found
          </ListEmpty>
        }
        onRowClick={(i) => navigate(`/integrations/${i.id}`)}
        hideSelectColumn
      />
      <CreateIntegrationModal
        show={showCreateModal}
        onClose={() => setShowCreateModal(false)}
      />
    </Page>
  );
};
