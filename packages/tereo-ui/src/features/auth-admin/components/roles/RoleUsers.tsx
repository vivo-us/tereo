import RemoveUserFromRoleButton from "./buttons/RemoveUserFromRoleButton";
import useRoleUsers from "@/features/auth-admin/api/roles/useRoleUsers";
import type { RoleUser } from "@/features/auth-admin/api/roles/types";
import { Badge, Button, Card, Col, Table } from "@kosmeo-ui/react";
import useDocumentTitle from "@/hooks/useDocumentTitle";
import { TableScroll } from "@/components/TableScroll";
import type { TableColumn } from "@kosmeo-ui/react";
import { formatDate } from "@/utils/formatDate";
import { useRoleContext } from "./RoleLayout";
import { useAuth } from "@/lib/auth";
import { Link } from "react-router";
import { useMemo } from "react";

export const RoleUsers = () => {
  const { id, name, displayName } = useRoleContext();
  const usersQuery = useRoleUsers(id);
  const canRemoveUsers = useAuth().hasPermission("tereo.roles.delete");

  useDocumentTitle(`Users · ${displayName || name}`);

  const userColumns: TableColumn<RoleUser>[] = useMemo(
    () => [
      {
        title: "Email",
        dataKey: "email",
        cellElement: (user) => (
          <Link to={`/auth-admin/users/${user.userId}`} className="k-link">
            {user.email}
          </Link>
        ),
      },
      {
        title: "Name",
        dataKey: "name",
        cellElement: (user) => user.name || "-",
      },
      {
        title: "Status",
        dataKey: "isActive",
        cellElement: (user) => (
          <Badge
            size="sm"
            subtle={true}
            variant={user.isActive ? "success" : "danger"}
          >
            {user.isActive ? "Active" : "Inactive"}
          </Badge>
        ),
      },
      {
        title: "Scope",
        dataKey: "organizationId",
        cellElement: (user) =>
          user.organizationId ? (
            <Link
              to={`/auth-admin/organizations/${user.organizationId}`}
              className="k-link"
            >
              {user.organization?.name ?? user.organizationId}
            </Link>
          ) : (
            "Global"
          ),
      },
      {
        title: "Expires",
        dataKey: "expiresAt",
        cellElement: (user) =>
          user.expiresAt ? formatDate(user.expiresAt) : "-",
      },
      ...(canRemoveUsers
        ? [
            {
              title: "Actions",
              cellElement: (user: RoleUser) => (
                <RemoveUserFromRoleButton
                  roleId={id}
                  roleDisplayName={displayName}
                  user={user}
                />
              ),
            },
          ]
        : []),
    ],
    [id, displayName, canRemoveUsers]
  );

  return (
    <Card>
      <Col>
        <h3>
          Users with this Role ({usersQuery.total ?? usersQuery.rows.length})
        </h3>
        <TableScroll>
          <Table<RoleUser>
            rows={usersQuery.rows}
            columns={userColumns}
            rowKey={(u) => u.id}
            emptyMessage="No users assigned to this role"
            maxHeight="25rem"
          />
        </TableScroll>
        {usersQuery.hasNextPage && (
          <Button
            variant="secondary"
            size="sm"
            isLoading={usersQuery.isFetchingNextPage}
            onClick={() => usersQuery.fetchNextPage()}
          >
            Load more
          </Button>
        )}
      </Col>
    </Card>
  );
};
