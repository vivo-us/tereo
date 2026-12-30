import { Badge, Centered, EmptyState, Page, Spinner } from "@kosmeo-ui/react";
import ArchiveRestoreRoleButton from "./buttons/ArchiveRestoreRoleButton";
import ManagePermissionsButton from "./buttons/ManagePermissionsButton";
import { Outlet, useOutletContext, useParams } from "react-router";
import type { Role } from "@/features/auth-admin/api/roles/types";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { ProvisionedBadge } from "@/components/ProvisionedBadge";
import DuplicateRoleButton from "./buttons/DuplicateRoleButton";
import useRole from "@/features/auth-admin/api/roles/useRole";
import { faLock } from "@fortawesome/free-solid-svg-icons";
import DeleteRoleButton from "./buttons/DeleteRoleButton";
import EditRoleButton from "./buttons/EditRoleButton";
import { PageHeader } from "@/components/PageHeader";
import { SubNav } from "@/components/SubNav";
import { useAuth } from "@/lib/auth";
import "./styles.css";

/** The role, for the sub-routes of its page. */
export const useRoleContext = () => useOutletContext<Role>();

/** The header and sub-route links every page of a role shares. */
export const RoleLayout = () => {
  const { roleId } = useParams<{ roleId: string }>();
  const { hasPermission } = useAuth();
  // PATCH and PUT permissions need tereo.roles.write. Duplicate, archive and
  // delete check their own.
  const canWrite = hasPermission("tereo.roles.write");

  const { data: role, isLoading } = useRole(roleId ?? "");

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
                <DeleteRoleButton key="delete" role={role} />,
              ]
        }
      />
      <SubNav
        label="Role pages"
        items={[
          { label: "Details", to: "." },
          { label: "Users", to: "users" },
          { label: "Groups", to: "groups" },
        ]}
      />
      <Outlet context={role} />
    </Page>
  );
};
