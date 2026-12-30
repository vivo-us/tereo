import { GroupList } from "@/features/auth-admin/components/groups/GroupList";
import { useOrganizationAuthority } from "./useOrganizationAuthority";
import { useOrganizationContext } from "./OrganizationLayout";
import useDocumentTitle from "@/hooks/useDocumentTitle";
import { Card } from "@kosmeo-ui/react";
import { Navigate } from "react-router";

export const OrganizationGroups = () => {
  const { id, name, archivedAt } = useOrganizationContext();
  const { canSeeGroups, canCreateGroups } = useOrganizationAuthority(id);
  useDocumentTitle(`Groups · ${name}`);

  if (!canSeeGroups) {
    return <Navigate to={`/auth-admin/organizations/${id}`} replace />;
  }

  return (
    <Card>
      <GroupList
        organizationId={id}
        canCreate={!archivedAt && canCreateGroups}
      />
    </Card>
  );
};
