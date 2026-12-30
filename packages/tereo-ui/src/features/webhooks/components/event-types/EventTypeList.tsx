import useInfiniteEventTypes from "@/features/webhooks/api/event-types/useInfiniteEventTypes";
import type { InfiniteScrollMenu, TableColumn } from "@kosmeo-ui/react";
import type { EventTypeRow } from "@/features/webhooks/api/types";
import { formatDate, formatDateTime } from "@/utils/formatDate";
import { InfiniteList } from "@/components/InfiniteList";
import { ListEmpty } from "@/components/ListEmpty";
import "@/features/webhooks/components/styles.css";
import { Badge, Page } from "@kosmeo-ui/react";
import { useAuth } from "@/lib/auth";
import { useMemo } from "react";

/**
 * Read-only: event types are declared in their services' provisioning documents and retire a
 * day after a service stops declaring them (docs/registry.md).
 */
export const EventTypeList = () => {
  const { hasPermission } = useAuth();
  const {
    data,
    hasMore,
    isLoading,
    isLoadingMore,
    onQueryChange,
    loadMore,
    reload,
  } = useInfiniteEventTypes();

  const columns: TableColumn<EventTypeRow>[] = useMemo(
    () => [
      {
        title: "Event Type",
        dataKey: "eventType",
        cellElement: (et) => <span className="k-mono">{et.eventType}</span>,
      },
      {
        title: "Description",
        dataKey: "description",
        cellElement: (et) =>
          et.description || <span className="k-muted-text">—</span>,
      },
      {
        title: "Service",
        dataKey: "serviceName",
        width: "14rem",
        cellElement: (et) => (
          <span title={`Namespace: ${et.source}`}>{et.serviceName}</span>
        ),
      },
      {
        title: "State",
        dataKey: "retiredAt",
        width: "10rem",
        cellElement: (et) =>
          et.retiredAt ? (
            <Badge
              size="sm"
              variant="danger"
              subtle
              ariaLabel={`Retired ${formatDateTime(et.retiredAt)}`}
            >
              Retired
            </Badge>
          ) : et.missingSince ? (
            <Badge size="sm" variant="warning" subtle>
              Retiring
            </Badge>
          ) : (
            <Badge size="sm" variant="success" subtle>
              Active
            </Badge>
          ),
      },
      {
        title: "Registered",
        dataKey: "createdAt",
        width: "9rem",
        cellElement: (et) => formatDate(et.createdAt),
      },
    ],
    []
  );

  const menu: InfiniteScrollMenu = useMemo(
    () => ({
      title: "Event Types",
      titleAs: "h1",
      filters: [
        { type: "SEARCH", title: "Event Type", dataKey: "eventType" },
        {
          type: "SELECT",
          title: "Retired",
          dataKey: "retired",
          options: [
            { id: "false", name: "Not retired", selected: false },
            { id: "true", name: "Retired", selected: false },
          ],
        },
      ],
      sort: {
        sortDataKeys: [
          { dataKey: "eventType", displayName: "Event Type", selected: true },
          { dataKey: "createdAt", displayName: "Registered", selected: false },
        ],
        sortDirection: "asc",
      },
    }),
    []
  );

  if (!hasPermission("tereo.webhooks.event-types.read")) return null;

  return (
    <Page fillHeight maxWidth="none">
      <InfiniteList<EventTypeRow>
        menu={menu}
        data={data}
        hasMore={hasMore}
        isLoading={isLoading}
        isLoadingMore={isLoadingMore}
        onQueryChange={onQueryChange}
        onLoadMore={loadMore}
        columns={columns}
        onReload={reload}
        emptyMessage={<ListEmpty>No event types found</ListEmpty>}
        hideSelectColumn
      />
    </Page>
  );
};
