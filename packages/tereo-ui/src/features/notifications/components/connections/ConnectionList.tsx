import useSetDefaultConnection from "@/features/notifications/api/connections/useSetDefaultConnection";
import useDeleteConnection from "@/features/notifications/api/connections/useDeleteConnection";
import useConnections from "@/features/notifications/api/connections/useConnections";
import type { NotificationConnection } from "@/features/notifications/api/types";
import { ConnectionFormModal } from "./ConnectionFormModal";
import { TestConnectionModal } from "./TestConnectionModal";
import "@/features/notifications/components/styles.css";
import { TableScroll } from "@/components/TableScroll";
import { PageHeader } from "@/components/PageHeader";
import { formatDateTime } from "@/utils/formatDate";
import type { TableColumn } from "@kosmeo-ui/react";
import { ListEmpty } from "@/components/ListEmpty";
import { useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import {
  faCheck,
  faPaperPlane,
  faPen,
  faPlus,
  faTrash,
} from "@fortawesome/free-solid-svg-icons";
import {
  Alert,
  Badge,
  Button,
  ConfirmationModal,
  IconButton,
  Page,
  Row,
  RowActions,
  Spinner,
  Table,
} from "@kosmeo-ui/react";

const endpointOf = (c: NotificationConnection) => {
  const { host, port } = c.settings as { host?: string; port?: number };
  return host ? `${host}${port ? `:${port}` : ""}` : "";
};

const DISABLED_DEFAULT_NOTE =
  "This is the default connection, but it is disabled: core does not send through it until it is enabled.";

export const ConnectionList = () => {
  const { hasPermission } = useAuth();
  const canAdmin = hasPermission("tereo.notifications.admin");
  const {
    rows: data,
    isLoading,
    error,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useConnections();
  const setDefault = useSetDefaultConnection();
  const remove = useDeleteConnection();

  const [editing, setEditing] = useState<NotificationConnection | null>(null);
  const [creating, setCreating] = useState(false);
  const [testing, setTesting] = useState<NotificationConnection | null>(null);
  const [deleting, setDeleting] = useState<NotificationConnection | null>(null);

  const columns: TableColumn<NotificationConnection>[] = useMemo(
    () => [
      {
        title: "Name",
        dataKey: "displayName",
        cellElement: (c) => (
          <div>
            <span className="t-truncate" title={c.displayName}>
              {c.displayName}
            </span>
            <span
              className="k-muted-text t-notif-mono t-truncate"
              title={c.slug}
            >
              {c.slug}
            </span>
          </div>
        ),
      },
      { title: "Channel", dataKey: "channel", width: "7rem" },
      {
        title: "Server",
        dataKey: "settings",
        cellElement: (c) => (
          <div>
            <span className="t-notif-mono t-truncate" title={endpointOf(c)}>
              {endpointOf(c)}
            </span>
            {c.lastDeliveryError && (
              <div
                className="t-notif-last-error"
                title={c.lastDeliveryError.message}
              >
                Last send failed {formatDateTime(c.lastDeliveryError.at)}:{" "}
                {c.lastDeliveryError.message}
              </div>
            )}
          </div>
        ),
      },
      {
        title: "Status",
        dataKey: "isEnabled",
        width: "12rem",
        cellElement: (c) => (
          <Row size="sm" align="center" wrap inline>
            {c.isDefault && (
              <Badge size="sm" subtle variant="primary">
                Default
              </Badge>
            )}
            {c.isEnabled ? (
              <Badge size="sm" subtle variant="success">
                Enabled
              </Badge>
            ) : (
              <Badge size="sm" subtle variant="warning">
                Disabled
              </Badge>
            )}
            {c.isDefault && !c.isEnabled && (
              <div className="k-muted-text" title={DISABLED_DEFAULT_NOTE}>
                Not used while disabled
              </div>
            )}
          </Row>
        ),
      },
      {
        title: "Limit",
        dataKey: "maxPerMinute",
        width: "8rem",
        cellElement: (c) =>
          c.maxPerMinute ? (
            `${c.maxPerMinute} / min`
          ) : (
            <span className="k-muted-text">None</span>
          ),
      },
      ...(canAdmin
        ? [
            {
              title: "",
              dataKey: "id",
              width: "11rem",
              cellElement: (c: NotificationConnection) => (
                <RowActions align="end">
                  <IconButton
                    icon={faPaperPlane}
                    title="Send test"
                    aria-label="Send test"
                    variant="secondary"
                    size="sm"
                    onClick={() => setTesting(c)}
                  />
                  {!c.isDefault && (
                    <IconButton
                      icon={faCheck}
                      title="Make default"
                      aria-label="Make default"
                      variant="secondary"
                      size="sm"
                      onClick={() => setDefault.mutate(c.id)}
                    />
                  )}
                  <IconButton
                    icon={faPen}
                    title="Edit"
                    aria-label="Edit"
                    variant="secondary"
                    size="sm"
                    onClick={() => setEditing(c)}
                  />
                  <IconButton
                    icon={faTrash}
                    title="Delete"
                    aria-label="Delete"
                    variant="danger"
                    size="sm"
                    onClick={() => setDeleting(c)}
                  />
                </RowActions>
              ),
            } satisfies TableColumn<NotificationConnection>,
          ]
        : []),
    ],
    [canAdmin, setDefault]
  );

  if (!hasPermission("tereo.notifications.deliveries.read")) return null;

  return (
    <Page padded fillHeight>
      <PageHeader
        title="Notification Connections"
        actions={
          canAdmin
            ? [
                <IconButton
                  key="new"
                  icon={faPlus}
                  size="sm"
                  onClick={() => setCreating(true)}
                >
                  New connection
                </IconButton>,
              ]
            : undefined
        }
      />
      {error && <Alert variant="danger">Failed to load the connections.</Alert>}
      {isLoading ? (
        <Spinner size="lg" />
      ) : (
        <TableScroll>
          <Table<NotificationConnection>
            columns={columns}
            rows={data}
            rowKey={(c) => c.id}
            emptyMessage={
              <ListEmpty
                onCreate={canAdmin ? () => setCreating(true) : undefined}
                createLabel="New connection"
              >
                No connections yet. A connection is how core reaches a mail
                server; sends fail until one exists.
              </ListEmpty>
            }
          />
        </TableScroll>
      )}
      {hasNextPage && (
        <Button
          variant="secondary"
          size="sm"
          isLoading={isFetchingNextPage}
          onClick={() => fetchNextPage()}
        >
          Load more
        </Button>
      )}

      <ConnectionFormModal show={creating} onClose={() => setCreating(false)} />
      <ConnectionFormModal
        show={!!editing}
        connection={editing ?? undefined}
        onClose={() => setEditing(null)}
      />
      <TestConnectionModal
        show={!!testing}
        connection={testing}
        onClose={() => setTesting(null)}
      />
      <ConfirmationModal
        show={!!deleting}
        handleHide={() => setDeleting(null)}
        handleConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, { onSettled: () => setDeleting(null) })
        }
        title="Delete connection"
        body={`Delete ${deleting?.displayName ?? "this connection"}? Once a notification has used it, delete is refused and disabling it is the way to retire it.`}
        confirmButtonText={remove.isPending ? "Deleting..." : "Delete"}
        isLoading={remove.isPending}
      />
    </Page>
  );
};
