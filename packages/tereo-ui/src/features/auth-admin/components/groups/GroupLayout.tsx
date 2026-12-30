import ArchiveRestoreGroupButton from "./buttons/ArchiveRestoreGroupButton";
import type { Group } from "@/features/auth-admin/api/groups/types";
import UnlinkGroupScimButton from "./buttons/UnlinkGroupScimButton";
import { Outlet, useOutletContext, useParams } from "react-router";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { ProvisionedBadge } from "@/components/ProvisionedBadge";
import useGroup from "@/features/auth-admin/api/groups/useGroup";
import { faLock } from "@fortawesome/free-solid-svg-icons";
import { useGroupAuthority } from "./useGroupAuthority";
import { errorDescriptionOf } from "@/utils/apiErrors";
import EditGroupModal from "./modals/EditGroupModal";
import { PageHeader } from "@/components/PageHeader";
import type { CoreError } from "@/utils/apiErrors";
import { SubNav } from "@/components/SubNav";
import { useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Centered,
  EmptyState,
  Page,
  Spinner,
} from "@kosmeo-ui/react";

/** The group, for the sub-routes of its page. */
export const useGroupContext = () => useOutletContext<Group>();

/** The header and sub-route links every page of a group shares. */
export const GroupLayout = () => {
  const { groupId } = useParams<{ groupId: string }>();
  const id = groupId ?? "";

  const { data: group, isLoading, error } = useGroup(id);
  const { canWrite } = useGroupAuthority(group);
  const [showEdit, setShowEdit] = useState(false);

  if (isLoading) {
    return (
      <Page padded fillHeight>
        <Centered>
          <Spinner size="lg" />
        </Centered>
      </Page>
    );
  }

  if (!group) {
    return (
      <Page padded fillHeight>
        {!error || (error as CoreError).response?.status === 404 ? (
          <EmptyState layout="block">Group not found</EmptyState>
        ) : (
          <Alert variant="danger">
            {errorDescriptionOf(error, "Could not load the group")}
          </Alert>
        )}
      </Page>
    );
  }

  const provisioned = group.definitionSource === "provisioned";
  const managedBy = group.managedBy ?? null;
  const archived = !!group.archivedAt;

  return (
    <Page padded fillHeight>
      <PageHeader
        title={group.name}
        subtitle={`Group: ${group.slug}`}
        badges={
          <>
            {provisioned && (
              <>
                <FontAwesomeIcon icon={faLock} title="Locked" />
                <ProvisionedBadge />
              </>
            )}
            {managedBy && (
              <Badge size="sm" subtle variant="primary">
                Directory
              </Badge>
            )}
            {group.archivedAt && <Badge variant="warning">Archived</Badge>}
          </>
        }
        actions={[
          ...(canWrite && managedBy
            ? [
                <UnlinkGroupScimButton
                  key="unlink"
                  groupId={id}
                  providerName={managedBy.providerName}
                />,
              ]
            : []),
          ...(canWrite
            ? [
                <Button
                  key="edit"
                  size="sm"
                  variant="secondary"
                  disabled={provisioned || archived}
                  onClick={() => setShowEdit(true)}
                >
                  Edit
                </Button>,
              ]
            : []),
          provisioned ? (
            <Button key="archive" size="sm" variant="secondary" disabled>
              Archive
            </Button>
          ) : (
            <ArchiveRestoreGroupButton key="archive" group={group} />
          ),
        ]}
      />
      {group.unprovisionedAt && (
        <div className="t-page-notices">
          <Alert variant="warning">
            No provisioning document declares this group any more; it retires
            soon.
          </Alert>
        </div>
      )}
      <SubNav
        label="Group pages"
        items={[
          { label: "Details", to: "." },
          { label: "Members", to: "members" },
          { label: "Roles", to: "roles" },
        ]}
      />
      <Outlet context={group} />
      <EditGroupModal
        group={group}
        show={showEdit}
        onClose={() => setShowEdit(false)}
      />
    </Page>
  );
};
