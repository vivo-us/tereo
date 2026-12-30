import { useGroupAccess } from "@/features/auth-admin/components/groups/useGroupAuthority";
import useRoleGroups from "@/features/auth-admin/api/roles/useRoleGroups";
import type { RoleGroup } from "@/features/auth-admin/api/roles/types";
import { Button, Card, Col, Table } from "@kosmeo-ui/react";
import useDocumentTitle from "@/hooks/useDocumentTitle";
import { TableScroll } from "@/components/TableScroll";
import type { TableColumn } from "@kosmeo-ui/react";
import { useRoleContext } from "./RoleLayout";
import { Link } from "react-router";
import { useMemo } from "react";

export const RoleGroups = () => {
  const { id, name, displayName } = useRoleContext();
  const groupsQuery = useRoleGroups(id);
  const { canRead: canReadGroup } = useGroupAccess();

  useDocumentTitle(`Groups · ${displayName || name}`);

  const groupColumns: TableColumn<RoleGroup>[] = useMemo(
    () => [
      {
        title: "Group",
        dataKey: "name",
        cellElement: (group) =>
          canReadGroup(group) ? (
            <Link to={`/auth-admin/groups/${group.id}`} className="k-link">
              {group.name}
            </Link>
          ) : (
            group.name
          ),
      },
      {
        title: "Scope",
        dataKey: "organizationId",
        cellElement: (group) =>
          group.organizationId ? (
            <Link
              to={`/auth-admin/organizations/${group.organizationId}`}
              className="k-link"
            >
              {group.organization?.name ?? group.organizationId}
            </Link>
          ) : (
            "Global"
          ),
      },
      {
        title: "Members",
        dataKey: "memberCount",
        width: "7rem",
        align: "center",
      },
    ],
    [canReadGroup]
  );

  return (
    <Card>
      <Col>
        <h3>
          Groups with this Role ({groupsQuery.total ?? groupsQuery.rows.length})
        </h3>
        <TableScroll>
          <Table<RoleGroup>
            rows={groupsQuery.rows}
            columns={groupColumns}
            rowKey={(g) => g.id}
            emptyMessage="No group holds this role"
            maxHeight="25rem"
          />
        </TableScroll>
        {groupsQuery.hasNextPage && (
          <Button
            variant="secondary"
            size="sm"
            isLoading={groupsQuery.isFetchingNextPage}
            onClick={() => groupsQuery.fetchNextPage()}
          >
            Load more
          </Button>
        )}
      </Col>
    </Card>
  );
};
