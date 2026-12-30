import useInfiniteClients from "@/features/auth-admin/api/oauth-clients/useInfiniteClients";
import type { OAuthClient } from "@/features/auth-admin/api/oauth-clients/types";
import type { TableColumn, InfiniteScrollMenu } from "@kosmeo-ui/react";
import DeleteClientListButton from "./buttons/DeleteClientListButton";
import { faLock, faUnlock } from "@fortawesome/free-solid-svg-icons";
import { ProvisionedBadge } from "@/components/ProvisionedBadge";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { Badge, Page, TableCellLink } from "@kosmeo-ui/react";
import CreateClientModal from "./modals/CreateClientModal";
import { InfiniteList } from "@/components/InfiniteList";
import { ListEmpty } from "@/components/ListEmpty";
import { Link, useNavigate } from "react-router";
import { useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import "./styles.css";

export const ClientList = () => {
  const navigate = useNavigate();
  const { hasPermission, user } = useAuth();
  const {
    data,
    hasMore,
    isLoading,
    isLoadingMore,
    onQueryChange,
    loadMore,
    reload,
  } = useInfiniteClients();
  // Core deletes a client for its owner or a tereo.clients.admin holder, with
  // tereo.clients.delete.
  const mayDelete = hasPermission("tereo.clients.delete");
  const isClientsAdmin = hasPermission("tereo.clients.admin");
  const me = user?.sub;
  const [showCreateModal, setShowCreateModal] = useState(false);

  const columns: TableColumn<OAuthClient>[] = useMemo(
    () => [
      { title: "Client ID", dataKey: "clientId" },
      {
        title: "Name",
        dataKey: "name",
        cellElement: (client) => (
          <>
            <TableCellLink
              as={Link}
              to={`/auth-admin/oauth-clients/${client.id}`}
            >
              {client.name}
            </TableCellLink>{" "}
            {client.service && (
              <Badge variant="primary">service: {client.service.name}</Badge>
            )}
            {client.provisioned && <ProvisionedBadge />}
          </>
        ),
      },
      {
        title: "Owner",
        dataKey: "ownerId",
        cellElement: (client) => {
          if (!client.owner) return <span className="k-muted-text">—</span>;
          return <span>{client.owner.name || client.owner.email}</span>;
        },
      },
      {
        title: "Grant Types",
        dataKey: "grantTypes",
        cellElement: (client) => client.grantTypes.length,
        width: "8rem",
      },
      {
        title: "Type",
        dataKey: "clientType",
        width: "10rem",
        cellElement: (client) => (
          <span className="t-client-type">
            <FontAwesomeIcon
              icon={client.clientType === "confidential" ? faLock : faUnlock}
            />
            <span>{client.clientType}</span>
          </span>
        ),
      },
      {
        title: "Service Acct",
        dataKey: "id",
        width: "8rem",
        align: "center",
        cellElement: (client) =>
          client.serviceAccountUser ? (
            <span className="k-muted-text">✓</span>
          ) : (
            <span className="k-muted-text">—</span>
          ),
      },
      {
        title: "Actions",
        disableRowClick: true,
        width: "7rem",
        align: "center",
        cellElement: (client) =>
          !client.service &&
          !client.provisioned &&
          mayDelete &&
          (client.ownerId === me || isClientsAdmin) ? (
            <DeleteClientListButton client={client} />
          ) : null,
      },
    ],
    [mayDelete, isClientsAdmin, me]
  );

  // Without tereo.clients.admin, core lists only the clients the caller owns.
  const menu: InfiniteScrollMenu = useMemo(
    () => ({
      title: isClientsAdmin ? "OAuth Clients" : "Your OAuth Clients",
      titleAs: "h1",
      filters: [
        {
          type: "SEARCH",
          title: "Name",
          dataKey: "name",
        },
        {
          type: "SEARCH",
          title: "Client ID",
          dataKey: "clientId",
        },
        {
          type: "SELECT",
          title: "Type",
          dataKey: "clientType",
          options: [
            { id: "confidential", name: "Confidential", selected: false },
            { id: "public", name: "Public", selected: false },
          ],
        },
      ],
      sort: {
        sortDataKeys: [
          { dataKey: "id", displayName: "ID", selected: false },
          { dataKey: "name", displayName: "Name", selected: true },
          { dataKey: "clientId", displayName: "Client ID", selected: false },
          { dataKey: "createdAt", displayName: "Created", selected: false },
        ],
        sortDirection: "asc",
      },
    }),
    [isClientsAdmin]
  );

  if (!hasPermission("tereo.clients.read")) return null;

  return (
    <Page fillHeight maxWidth="none">
      <InfiniteList<OAuthClient>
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
          hasPermission("tereo.clients.write")
            ? () => setShowCreateModal(true)
            : undefined
        }
        emptyMessage={
          <ListEmpty
            onCreate={
              hasPermission("tereo.clients.write")
                ? () => setShowCreateModal(true)
                : undefined
            }
            createLabel="Create client"
          >
            No clients found
          </ListEmpty>
        }
        onRowClick={(client) =>
          navigate(`/auth-admin/oauth-clients/${client.id}`)
        }
        hideSelectColumn
      />
      <CreateClientModal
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
