import useInfiniteUsers from "@/features/auth-admin/api/users/useInfiniteUsers";
import { Badge, InfiniteScroll, Page, TableCellLink } from "@kosmeo-ui/react";
import type { TableColumn, InfiniteScrollMenu } from "@kosmeo-ui/react";
import { UserStatusBadge, userTypeLabel } from "./UserStatusBadge";
import { ListEmpty, asEmptyMessage } from "@/components/ListEmpty";
import type { User } from "@/features/auth-admin/api/users/types";
import CreateUserModal from "./modals/CreateUserModal";
import { Link, useNavigate } from "react-router";
import { formatDate } from "@/utils/formatDate";
import { useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";

export const UserList = () => {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const { data, hasMore, isLoading, onQueryChange, reload } =
    useInfiniteUsers();
  const [showCreateModal, setShowCreateModal] = useState(false);

  const columns: TableColumn<User>[] = useMemo(
    () => [
      {
        title: "Email",
        dataKey: "email",
        cellElement: (user) => (
          <TableCellLink as={Link} to={`/auth-admin/users/${user.id}`}>
            {user.email}
          </TableCellLink>
        ),
      },
      {
        title: "Name",
        dataKey: "name",
        cellElement: (user) => user.name || "-",
      },
      {
        title: "User Type",
        dataKey: "userType",
        width: "9rem",
        align: "center",
        cellElement: (user) => (
          <Badge
            size="sm"
            subtle={true}
            variant={user.userType === "human" ? "primary" : "secondary"}
          >
            {userTypeLabel(user.userType)}
          </Badge>
        ),
      },
      {
        title: "Expires",
        dataKey: "expiresAt",
        cellElement: (user) =>
          user.expiresAt ? formatDate(user.expiresAt) : "-",
      },
      {
        title: "Created",
        dataKey: "createdAt",
        cellElement: (user) => formatDate(user.createdAt),
      },
      {
        title: "Status",
        dataKey: "isActive",
        width: "7rem",
        align: "center",
        cellElement: (user) => <UserStatusBadge user={user} />,
      },
    ],
    []
  );

  const menu: InfiniteScrollMenu = useMemo(
    () => ({
      title: "Users",
      titleAs: "h1",
      filters: [
        {
          type: "SEARCH",
          title: "Email",
          dataKey: "email",
        },
        {
          type: "SEARCH",
          title: "Name",
          dataKey: "name",
        },
        {
          type: "SELECT",
          title: "Type",
          dataKey: "userType",
          options: [
            { id: "human", name: "Human", selected: false },
            { id: "service_account", name: "Service Account", selected: false },
            { id: "guest", name: "Guest", selected: false },
          ],
        },
        {
          type: "SELECT",
          title: "Status",
          dataKey: "isActive",
          options: [
            { id: "true", name: "Active", selected: false },
            { id: "false", name: "Inactive", selected: false },
          ],
        },
      ],
      sort: {
        sortDataKeys: [
          { dataKey: "id", displayName: "ID", selected: false },
          { dataKey: "email", displayName: "Email", selected: true },
          { dataKey: "name", displayName: "Name", selected: false },
          { dataKey: "createdAt", displayName: "Created", selected: false },
        ],
        sortDirection: "asc",
      },
    }),
    []
  );

  if (!hasPermission("tereo.users.read")) return null;

  return (
    <Page fillHeight maxWidth="none">
      <InfiniteScroll<User>
        menu={menu}
        data={data}
        hasMore={hasMore}
        isLoading={isLoading}
        onQueryChange={onQueryChange}
        columns={columns}
        onReload={reload}
        onAddNew={
          hasPermission("tereo.users.write")
            ? () => setShowCreateModal(true)
            : undefined
        }
        emptyMessage={asEmptyMessage(
          <ListEmpty
            onCreate={
              hasPermission("tereo.users.write")
                ? () => setShowCreateModal(true)
                : undefined
            }
            createLabel="Create user"
          >
            No users found
          </ListEmpty>
        )}
        onRowClick={(u) => navigate(`/auth-admin/users/${u.id}`)}
        hideSelectColumn
      />
      <CreateUserModal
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
