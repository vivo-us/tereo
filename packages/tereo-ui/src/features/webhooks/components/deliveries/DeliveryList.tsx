import useInfiniteDeliveries from "@/features/webhooks/api/deliveries/useInfiniteDeliveries";
import { DeliveryStatusBadge } from "@/features/webhooks/components/badges";
import BulkRetryDeliveriesModal from "./modals/BulkRetryDeliveriesModal";
import type { InfiniteScrollMenu, TableColumn } from "@kosmeo-ui/react";
import RetryDeliveryButton from "./buttons/RetryDeliveryButton";
import DeliveryDetailModal from "./modals/DeliveryDetailModal";
import { Button, TableCellButton } from "@kosmeo-ui/react";
import { InfiniteList } from "@/components/InfiniteList";
import { formatDateTime } from "@/utils/formatDate";
import { ListEmpty } from "@/components/ListEmpty";
import "@/features/webhooks/components/styles.css";
import { useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import type {
  WebhookDelivery,
  WebhookEndpoint,
} from "@/features/webhooks/api/types";

interface DeliveryListProps {
  endpoint: WebhookEndpoint;
}

const dash = <span className="k-muted-text">—</span>;

/** The Deliveries tab of an endpoint: history, detail, and retries. */
export const DeliveryList = ({ endpoint }: DeliveryListProps) => {
  const { hasPermission } = useAuth();
  const {
    data,
    hasMore,
    isLoading,
    isLoadingMore,
    onQueryChange,
    loadMore,
    reload,
  } = useInfiniteDeliveries(endpoint.id);
  const [openDeliveryId, setOpenDeliveryId] = useState<string | null>(null);
  const [showBulkRetry, setShowBulkRetry] = useState(false);

  const canRetry =
    hasPermission("tereo.webhooks.write") &&
    !endpoint.archivedAt &&
    endpoint.status === "active";

  const columns: TableColumn<WebhookDelivery>[] = useMemo(
    () => [
      {
        title: "Status",
        dataKey: "status",
        width: "7rem",
        cellElement: (d) => <DeliveryStatusBadge status={d.status} />,
      },
      {
        title: "Event Type",
        dataKey: "eventType",
        cellElement: (d) => (
          <TableCellButton onClick={() => setOpenDeliveryId(d.id)}>
            <span className="k-mono">{d.eventType}</span>
          </TableCellButton>
        ),
      },
      {
        title: "Attempts",
        dataKey: "attempts",
        width: "6rem",
        align: "center",
      },
      {
        title: "Response",
        dataKey: "httpStatus",
        width: "7rem",
        align: "center",
        cellElement: (d) => d.httpStatus ?? dash,
      },
      {
        title: "Created",
        dataKey: "createdAt",
        width: "12rem",
        cellElement: (d) => formatDateTime(d.createdAt),
      },
      {
        title: "Last Attempt",
        dataKey: "lastAttemptAt",
        width: "12rem",
        cellElement: (d) =>
          d.lastAttemptAt ? formatDateTime(d.lastAttemptAt) : dash,
      },
      {
        title: "Completed",
        dataKey: "completedAt",
        width: "12rem",
        cellElement: (d) =>
          d.completedAt ? formatDateTime(d.completedAt) : dash,
      },
      {
        title: "Actions",
        disableRowClick: true,
        width: "6rem",
        align: "center",
        cellElement: (d) => (
          <RetryDeliveryButton endpoint={endpoint} delivery={d} compact />
        ),
      },
    ],
    [endpoint]
  );

  const menu: InfiniteScrollMenu = useMemo(
    () => ({
      title: "Deliveries",
      filters: [
        {
          type: "SELECT",
          title: "Status",
          dataKey: "status",
          multiSelect: true,
          options: [
            { id: "pending", name: "Pending", selected: false },
            { id: "success", name: "Success", selected: false },
            { id: "failed", name: "Failed", selected: false },
          ],
        },
        {
          // Core filters eventType by equality only, so offer a picker of
          // this endpoint's subscriptions (plus test deliveries).
          type: "SELECT",
          title: "Event Type",
          dataKey: "eventType",
          options: [...endpoint.eventTypes, "tereo.webhooks.test"].map(
            (et) => ({
              id: et,
              name: et,
              selected: false,
            })
          ),
        },
        {
          type: "RANGE",
          title: "Created",
          dataKey: "createdAt",
          rangeType: "DATETIME",
        },
      ],
      sort: {
        sortDataKeys: [
          { dataKey: "createdAt", displayName: "Created", selected: true },
        ],
        sortDirection: "desc",
      },
    }),
    [endpoint.eventTypes]
  );

  return (
    <>
      {canRetry && (
        <div className="t-webhook-deliveries-actions">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowBulkRetry(true)}
          >
            Retry Failed Deliveries
          </Button>
        </div>
      )}
      <InfiniteList<WebhookDelivery>
        menu={menu}
        data={data}
        hasMore={hasMore}
        isLoading={isLoading}
        isLoadingMore={isLoadingMore}
        onQueryChange={onQueryChange}
        onLoadMore={loadMore}
        columns={columns}
        onReload={reload}
        onRowClick={(d) => setOpenDeliveryId(d.id)}
        emptyMessage={<ListEmpty>No deliveries found</ListEmpty>}
        hideSelectColumn
      />
      <DeliveryDetailModal
        endpoint={endpoint}
        deliveryId={openDeliveryId}
        onClose={() => setOpenDeliveryId(null)}
      />
      {canRetry && (
        <BulkRetryDeliveriesModal
          endpoint={endpoint}
          show={showBulkRetry}
          onClose={() => setShowBulkRetry(false)}
        />
      )}
    </>
  );
};
