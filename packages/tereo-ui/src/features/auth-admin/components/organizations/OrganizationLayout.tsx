import ArchiveRestoreOrganizationButton from "./buttons/ArchiveRestoreOrganizationButton";
import useOrganization from "@/features/auth-admin/api/organizations/useOrganization";
import type { Organization } from "@/features/auth-admin/api/organizations/types";
import { Badge, Centered, EmptyState, Page, Spinner } from "@kosmeo-ui/react";
import EditOrganizationButton from "./buttons/EditOrganizationButton";
import { useOrganizationAuthority } from "./useOrganizationAuthority";
import { Outlet, useOutletContext, useParams } from "react-router";
import { PageHeader } from "@/components/PageHeader";
import { SubNav } from "@/components/SubNav";

/** The organization, for the sub-routes of its page. */
export const useOrganizationContext = () => useOutletContext<Organization>();

/** The header and sub-route links every page of an organization shares. */
export const OrganizationLayout = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const id = organizationId ?? "";

  const { data: organization, isLoading } = useOrganization(id);
  const { canEdit, canSeeGroups } = useOrganizationAuthority(id);

  if (isLoading) {
    return (
      <Page padded fillHeight>
        <Centered>
          <Spinner size="lg" />
        </Centered>
      </Page>
    );
  }

  if (!organization) {
    return (
      <Page padded fillHeight>
        <EmptyState layout="block">Organization not found</EmptyState>
      </Page>
    );
  }

  return (
    <Page padded fillHeight>
      <PageHeader
        title={organization.name}
        badges={
          organization.archivedAt ? (
            <Badge variant="warning">Archived</Badge>
          ) : undefined
        }
        actions={[
          ...(organization.archivedAt || !canEdit
            ? []
            : [
                <EditOrganizationButton
                  key="edit"
                  organization={organization}
                />,
              ]),
          <ArchiveRestoreOrganizationButton
            key="archive"
            organization={organization}
          />,
        ]}
      />
      <SubNav
        label="Organization pages"
        items={[
          { label: "Details", to: "." },
          { label: "Members", to: "members" },
          ...(canSeeGroups ? [{ label: "Groups", to: "groups" }] : []),
        ]}
      />
      <Outlet context={organization} />
    </Page>
  );
};
