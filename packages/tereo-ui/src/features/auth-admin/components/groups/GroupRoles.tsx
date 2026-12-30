import useGroupRoles from "@/features/auth-admin/api/groups/useGroupRoles";
import type { GroupRole } from "@/features/auth-admin/api/groups/types";
import useDocumentTitle from "@/hooks/useDocumentTitle";
import { useGroupAuthority } from "./useGroupAuthority";
import { TableScroll } from "@/components/TableScroll";
import { errorDescriptionOf } from "@/utils/apiErrors";
import GroupRolesModal from "./modals/GroupRolesModal";
import type { TableColumn } from "@kosmeo-ui/react";
import { useGroupContext } from "./GroupLayout";
import { useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import { Link } from "react-router";
import {
  Alert,
  Button,
  Card,
  Col,
  SectionHeader,
  Table,
} from "@kosmeo-ui/react";

export const GroupRoles = () => {
  const group = useGroupContext();
  const { id } = group;
  const locked = group.definitionSource === "provisioned" || !!group.archivedAt;

  const {
    data: roles,
    isSuccess: rolesLoaded,
    error: rolesError,
  } = useGroupRoles(id);
  const { canWrite } = useGroupAuthority(group);
  // An organization's admins reach this page without it.
  const canReadRoles = useAuth().hasPermission("tereo.roles.read");
  const [showRoles, setShowRoles] = useState(false);

  useDocumentTitle(`Roles · ${group.name}`);

  const roleColumns: TableColumn<GroupRole>[] = useMemo(
    () => [
      {
        title: "Role",
        dataKey: "displayName",
        cellElement: (role) =>
          canReadRoles ? (
            <Link to={`/auth-admin/roles/${role.id}`} className="k-link">
              {role.displayName}
            </Link>
          ) : (
            role.displayName
          ),
      },
      { title: "Name", dataKey: "name" },
      {
        title: "Type",
        dataKey: "serviceId",
        cellElement: (role) => (role.serviceId ? "System" : "Custom"),
      },
    ],
    [canReadRoles]
  );

  return (
    <>
      <Card>
        <Col>
          <SectionHeader
            title={roles ? `Roles (${roles.length})` : "Roles"}
            actions={
              canWrite ? (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={locked || !rolesLoaded}
                  onClick={() => setShowRoles(true)}
                >
                  Edit roles
                </Button>
              ) : undefined
            }
          />
          {rolesError ? (
            <Alert variant="danger">
              {errorDescriptionOf(rolesError, "Could not load the roles")}
            </Alert>
          ) : (
            <TableScroll>
              <Table<GroupRole>
                rows={roles ?? []}
                columns={roleColumns}
                rowKey={(r) => r.id}
                emptyMessage="This group holds no roles"
                maxHeight="30rem"
              />
            </TableScroll>
          )}
        </Col>
      </Card>
      {showRoles && roles && (
        <GroupRolesModal
          groupId={id}
          organizational={!!group.organizationId}
          providerName={group.managedBy?.providerName}
          show
          onClose={() => setShowRoles(false)}
        />
      )}
    </>
  );
};
