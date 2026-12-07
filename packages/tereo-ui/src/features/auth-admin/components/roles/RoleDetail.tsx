import { useGroupAccess } from "@/features/auth-admin/components/groups/useGroupAuthority";
import RemoveUserFromRoleButton from "./buttons/RemoveUserFromRoleButton";
import ArchiveRestoreRoleButton from "./buttons/ArchiveRestoreRoleButton";
import useRoleGroups from "@/features/auth-admin/api/roles/useRoleGroups";
import ManagePermissionsButton from "./buttons/ManagePermissionsButton";
import useRoleUsers from "@/features/auth-admin/api/roles/useRoleUsers";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { ProvisionedBadge } from "@/components/ProvisionedBadge";
import { formatDate, formatDateTime } from "@/utils/formatDate";
import DuplicateRoleButton from "./buttons/DuplicateRoleButton";
import useRole from "@/features/auth-admin/api/roles/useRole";
import { faLock } from "@fortawesome/free-solid-svg-icons";
import DeleteRoleButton from "./buttons/DeleteRoleButton";
import useDocumentTitle from "@/hooks/useDocumentTitle";
import { TableScroll } from "@/components/TableScroll";
import EditRoleButton from "./buttons/EditRoleButton";
import { PageHeader } from "@/components/PageHeader";
import type { TableColumn } from "@kosmeo-ui/react";
import { useParams, Link } from "react-router";
import { useAuth } from "@/lib/auth";
import { useMemo } from "react";
import "./styles.css";
import type {
  RoleGroup,
  RoleUser,
} from "@/features/auth-admin/api/roles/types";
import {
  Badge,
  Button,
  Card,
  Centered,
  Col,
  EmptyState,
  ListCard,
  Page,
  Row,
  Spinner,
  Table,
  TagCard,
} from "@kosmeo-ui/react";

export const RoleDetail = () => {
  const { roleId } = useParams<{ roleId: string }>();

  const id = roleId ?? "";
  const { hasPermission } = useAuth();
  // PATCH and PUT permissions need tereo.roles.write; removing a user needs
  // tereo.roles.delete. Duplicate, archive and delete check their own.
  const canWrite = hasPermission("tereo.roles.write");
  const canRemoveUsers = hasPermission("tereo.roles.delete");

  const { data: role, isLoading } = useRole(id);
  const usersQuery = useRoleUsers(id);
  const groupsQuery = useRoleGroups(id);
  const { canRead: canReadGroup } = useGroupAccess();

  useDocumentTitle(role?.displayName || role?.name);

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
                  roleDisplayName={role?.displayName || ""}
                  user={user}
                />
              ),
            },
          ]
        : []),
    ],
    [id, role?.displayName, canRemoveUsers]
  );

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

  if (isLoading) {
    return (
      <Page padded fillHeight>
        <Centered>
          <Spinner size="lg" />
        </Centered>
      </Page>
    );
  }

  if (!role) {
    return (
      <Page padded fillHeight>
        <EmptyState layout="block">Role not found</EmptyState>
      </Page>
    );
  }

  return (
    <Page padded fillHeight>
      <PageHeader
        title={role.displayName}
        subtitle={`Role: ${role.name}`}
        badges={
          <>
            {role.isSystem && (
              <Badge variant="secondary">
                <FontAwesomeIcon icon={faLock} /> System
              </Badge>
            )}
            {role.provisioned && <ProvisionedBadge />}
            {role.retiredAt && <Badge variant="danger">Retired</Badge>}
            {role.archivedAt && <Badge variant="warning">Archived</Badge>}
          </>
        }
        actions={
          role.provisioned
            ? [<DuplicateRoleButton key="duplicate" role={role} />]
            : [
                // A system role is code-owned: only its 2FA policy is editable
                // (EditRoleButton limits the form), its permissions are not, and it
                // can't be archived or deleted (those buttons hide themselves).
                ...(!canWrite || role.archivedAt || role.retiredAt
                  ? []
                  : [<EditRoleButton key="edit" role={role} />]),
                ...(!canWrite || role.archivedAt || role.isSystem
                  ? []
                  : [
                      <ManagePermissionsButton key="permissions" role={role} />,
                    ]),
                ...(role.archivedAt
                  ? []
                  : [<DuplicateRoleButton key="duplicate" role={role} />]),
                <ArchiveRestoreRoleButton key="archive" role={role} />,
                <DeleteRoleButton
                  key="delete"
                  role={role}
                  userCount={usersQuery.total ?? usersQuery.rows.length}
                  groupCount={groupsQuery.total ?? groupsQuery.rows.length}
                />,
              ]
        }
      />
      <Row>
        <Col>
          <ListCard
            listTitle="Role Details"
            items={[
              { label: "Name", value: role.name },
              { label: "Display Name", value: role.displayName },
              { label: "Description", value: role.description || "-" },
              {
                label: "Type",
                value: role.isSystem ? (
                  <span>
                    <FontAwesomeIcon icon={faLock} /> System — declared by{" "}
                    {role.service ? (
                      <Link
                        to={`/services/${role.service.id}`}
                        className="k-link"
                      >
                        {role.service.name}
                      </Link>
                    ) : (
                      role.serviceId
                    )}
                  </span>
                ) : (
                  "Custom"
                ),
              },
              ...(role.retiredAt
                ? [
                    {
                      label: "Retired",
                      value: formatDateTime(role.retiredAt),
                    },
                  ]
                : []),
              {
                label: "Status",
                value: (
                  <Badge
                    size="sm"
                    subtle={true}
                    variant={role.isActive ? "success" : "danger"}
                  >
                    {role.isActive ? "Active" : "Inactive"}
                  </Badge>
                ),
              },
              {
                label: "Requires 2FA",
                value: role.requires2fa ? (
                  <Badge variant="primary" pill>
                    Yes
                  </Badge>
                ) : (
                  "No"
                ),
              },
              ...(role.isSystem
                ? []
                : [
                    {
                      label: "Guest-assignable",
                      value: role.guestAssignable ? "Yes" : "No",
                    },
                  ]),
              {
                label: "Created",
                value: formatDateTime(role.createdAt),
              },
              {
                label: "Updated",
                value: formatDateTime(role.updatedAt),
              },
            ]}
          />
          <TagCard
            title={`Permissions (${role.permissions?.length || 0})`}
            emptyText="No permissions assigned"
            tags={
              role.permissions?.map((p) =>
                p.retired ? `${p.displayName} (retired)` : p.displayName
              ) || []
            }
            color="secondary"
          />
        </Col>
        <Col>
          <Card>
            <Col>
              <h3>
                Users with this Role (
                {usersQuery.total ?? usersQuery.rows.length})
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
          <Card>
            <Col>
              <h3>
                Groups with this Role (
                {groupsQuery.total ?? groupsQuery.rows.length})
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
        </Col>
      </Row>
    </Page>
  );
};
