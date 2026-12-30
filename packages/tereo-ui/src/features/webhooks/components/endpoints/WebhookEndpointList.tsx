import useInfiniteWebhookEndpoints from "@/features/webhooks/api/endpoints/useInfiniteWebhookEndpoints";
import useWebhooksOrganization from "@/features/webhooks/hooks/useWebhooksOrganization";
import CreateWebhookEndpointModal from "./modals/CreateWebhookEndpointModal";
import { EndpointStatusBadges } from "@/features/webhooks/components/badges";
import type { TableColumn, InfiniteScrollMenu } from "@kosmeo-ui/react";
import type { WebhookEndpoint } from "@/features/webhooks/api/types";
import { ProvisionedBadge } from "@/components/ProvisionedBadge";
import { InfiniteList } from "@/components/InfiniteList";
import { Page, TableCellLink } from "@kosmeo-ui/react";
import { ListEmpty } from "@/components/ListEmpty";
import "@/features/webhooks/components/styles.css";
import { Link, useNavigate } from "react-router";
import { formatDate } from "@/utils/formatDate";
import { useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";

const summarizeEventTypes = (eventTypes: string[]) => {
  if (eventTypes.length <= 2) return eventTypes.join(", ");
  return `${eventTypes.slice(0, 2).join(", ")} +${eventTypes.length - 2} more`;
};

export const WebhookEndpointList = () => {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const { search } = useWebhooksOrganization();
  const {
    data,
    hasMore,
    isLoading,
    isLoadingMore,
    onQueryChange,
    loadMore,
    reload,
  } = useInfiniteWebhookEndpoints();
  const [showCreateModal, setShowCreateModal] = useState(false);

  const columns: TableColumn<WebhookEndpoint>[] = useMemo(
    () => [
      {
        title: "URL",
        dataKey: "url",
        minWidth: "16rem",
        cellElement: (ep) => (
          <span className="t-webhook-url">
            <TableCellLink
              as={Link}
              to={{ pathname: `/webhooks/endpoints/${ep.id}`, search }}
            >
              {ep.url}
            </TableCellLink>{" "}
            {ep.provisioned && <ProvisionedBadge />}
          </span>
        ),
      },
      {
        title: "Description",
        dataKey: "description",
        cellElement: (ep) =>
          ep.description ? (
            <span className="t-clamp t-clamp-2" title={ep.description}>
              {ep.description}
            </span>
          ) : (
            <span className="k-muted-text">—</span>
          ),
      },
      {
        title: "Event Types",
        dataKey: "eventTypes",
        cellElement: (ep) => (
          <span title={ep.eventTypes.join("\n")}>
            {summarizeEventTypes(ep.eventTypes)}
          </span>
        ),
      },
      {
        title: "Status",
        dataKey: "status",
        width: "11rem",
        cellElement: (ep) => <EndpointStatusBadges endpoint={ep} />,
      },
      {
        title: "Created",
        dataKey: "createdAt",
        width: "9rem",
        cellElement: (ep) => formatDate(ep.createdAt),
      },
    ],
    [search]
  );

  const menu: InfiniteScrollMenu = useMemo(
    () => ({
      title: "Webhook Endpoints",
      titleAs: "h1",
      filters: [
        { type: "SEARCH", title: "URL", dataKey: "url" },
        { type: "SEARCH", title: "Description", dataKey: "description" },
        { type: "SEARCH", title: "Event Type", dataKey: "eventType" },
        {
          type: "SELECT",
          title: "Status",
          dataKey: "status",
          multiSelect: true,
          options: [
            { id: "active", name: "Active", selected: false },
            { id: "paused", name: "Paused", selected: false },
            { id: "disabled", name: "Disabled", selected: false },
          ],
        },
        {
          type: "SELECT",
          title: "Archived",
          dataKey: "includeArchived",
          options: [{ id: "true", name: "Include archived", selected: false }],
        },
      ],
      sort: {
        sortDataKeys: [
          { dataKey: "createdAt", displayName: "Created", selected: true },
          { dataKey: "updatedAt", displayName: "Updated", selected: false },
        ],
        sortDirection: "desc",
      },
    }),
    []
  );

  if (!hasPermission("tereo.webhooks.read")) return null;

  return (
    <Page fillHeight maxWidth="none">
      <InfiniteList<WebhookEndpoint>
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
          hasPermission("tereo.webhooks.write")
            ? () => setShowCreateModal(true)
            : undefined
        }
        emptyMessage={
          <ListEmpty
            onCreate={
              hasPermission("tereo.webhooks.write")
                ? () => setShowCreateModal(true)
                : undefined
            }
            createLabel="Create endpoint"
          >
            No webhook endpoints found
          </ListEmpty>
        }
        onRowClick={(ep) =>
          navigate({ pathname: `/webhooks/endpoints/${ep.id}`, search })
        }
        hideSelectColumn
      />
      <CreateWebhookEndpointModal
        show={showCreateModal}
        onCreate={() => {
          setShowCreateModal(false);
          reload();
        }}
        onClose={() => setShowCreateModal(false)}
      />
    </Page>
  );
};
