import useOrganizationMembers from "@/features/auth-admin/api/organizations/useOrganizationMembers";
import ArchiveRestoreOrganizationButton from "./buttons/ArchiveRestoreOrganizationButton";
import { inviteRoles } from "@/features/auth-admin/api/organization-invites/inviteRoles";
import type { OrganizationMember } from "@/features/auth-admin/api/organizations/types";
import useOrganization from "@/features/auth-admin/api/organizations/useOrganization";
import { DevicesPanel } from "@/features/auth-admin/components/devices/DevicesPanel";
import ManageMemberOrgRolesButton from "./buttons/ManageMemberOrgRolesButton";
import { GroupList } from "@/features/auth-admin/components/groups/GroupList";
import EditOrganizationButton from "./buttons/EditOrganizationButton";
import UpdateMemberRoleButton from "./buttons/UpdateMemberRoleButton";
import RemoveMemberButton from "./buttons/RemoveMemberButton";
import InviteMemberModal from "./modals/InviteMemberModal";
import InviteGuestModal from "./modals/InviteGuestModal";
import useDocumentTitle from "@/hooks/useDocumentTitle";
import { TableScroll } from "@/components/TableScroll";
import AddMemberModal from "./modals/AddMemberModal";
import { PageHeader } from "@/components/PageHeader";
import { formatDateTime } from "@/utils/formatDate";
import type { TableColumn } from "@kosmeo-ui/react";
import { PendingInvites } from "./PendingInvites";
import { useParams, Link } from "react-router";
import { useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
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
  SectionHeader,
  Spinner,
  Switch,
  Table,
  Tabs,
} from "@kosmeo-ui/react";

export const OrganizationDetail = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const id = organizationId ?? "";

  const { data: organization, isLoading: orgLoading } = useOrganization(id);
  const [showDevices, setShowDevices] = useState(false);
  const membersQuery = useOrganizationMembers(id, true, showDevices);
  const [showAddMember, setShowAddMember] = useState(false);
  const [showInviteGuest, setShowInviteGuest] = useState(false);
  const [showInviteMember, setShowInviteMember] = useState(false);
  const [tab, setTab] = useState("members");
  const { hasPermission, organizations } = useAuth();

  useDocumentTitle(organization?.name);

  const isArchived = Boolean(organization?.archivedAt);

  // Core lets tereo.organizations.write, or the caller's role in this
  // organization, through: an owner may edit it, an admin or owner may
  // manage its members. Adding a member is tereo.organizations.write alone, and
  // inviting a guest needs tereo.organizations.write or any membership here.
  const myRole = organizations.find((o) => o.id === id)?.memberRole;
  const canWrite = hasPermission("tereo.organizations.write");
  const canInviteGuests =
    hasPermission("tereo.users.guests.write") &&
    (canWrite || myRole !== undefined);
  // Inviting follows member management; the roles offered stop at the caller's own.
  const invitableRoles = inviteRoles(canWrite, myRole);
  const canEdit = canWrite || myRole === "owner";
  const canManageMembers = canWrite || myRole === "owner" || myRole === "admin";
  // Core lists an organization's groups to tereo.groups.read, or to its admins.
  const canInvite = invitableRoles.length > 0;
  // Core lists an organization's devices to tereo.devices.read, or to its admins.
  const canSeeDevices = hasPermission("tereo.devices.read") || canManageMembers;
  const canSeeGroups = hasPermission("tereo.groups.read") || canManageMembers;

  const memberColumns: TableColumn<OrganizationMember>[] = useMemo(
    () => [
      {
        title: "Email",
        dataKey: "user",
        cellElement: (member) => (
          <span className="t-truncate" title={member.user.email}>
            <Link to={`/auth-admin/users/${member.user.id}`} className="k-link">
              {member.user.email}
            </Link>
          </span>
        ),
      },
      {
        title: "Name",
        dataKey: "user",
        cellElement: (member) => (
          <span className="t-truncate" title={member.user.name ?? undefined}>
            {member.user.name || "-"}
          </span>
        ),
      },
      {
        title: "Role",
        dataKey: "memberRole",
        cellElement: (member) => (
          <Badge
            size="sm"
            subtle={true}
            variant={
              member.memberRole === "owner"
                ? "primary"
                : member.memberRole === "admin"
                  ? "warning"
                  : "secondary"
            }
          >
            {member.memberRole.charAt(0).toUpperCase() +
              member.memberRole.slice(1)}
          </Badge>
        ),
      },
      {
        title: "Status",
        dataKey: "user",
        cellElement: (member) => (
          <Badge
            size="sm"
            subtle={true}
            variant={member.user.isActive ? "success" : "danger"}
          >
            {member.user.isActive ? "Active" : "Inactive"}
          </Badge>
        ),
      },
      // Archived organizations are read-only: core 409s member mutations.
      ...(isArchived || !canManageMembers
        ? []
        : [
            {
              title: "Actions",
              width: "10rem",
              cellElement: (member: OrganizationMember) => (
                <Row size="sm">
                  {member.user.userType !== "device" && (
                    <UpdateMemberRoleButton orgId={id} member={member} />
                  )}
                  <ManageMemberOrgRolesButton orgId={id} member={member} />
                  {member.user.userType !== "device" && (
                    <RemoveMemberButton orgId={id} member={member} />
                  )}
                </Row>
              ),
            },
          ]),
    ],
    [id, isArchived, canManageMembers]
  );

  if (orgLoading) {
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
        subtitle={organization.slug}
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
      <Row>
        <Col>
          <ListCard
            listTitle="Organization Details"
            items={[
              { label: "ID", value: organization.id },
              { label: "Name", value: organization.name },
              { label: "Slug", value: organization.slug },
              { label: "Code", value: organization.code },
              {
                label: "Default",
                value: organization.isDefault ? "Yes" : "No",
              },
              {
                label: "Status",
                value: (
                  <Badge
                    size="sm"
                    subtle={true}
                    variant={organization.isActive ? "success" : "danger"}
                  >
                    {organization.isActive ? "Active" : "Inactive"}
                  </Badge>
                ),
              },
              {
                label: "Members",
                value: String(organization.memberCount),
              },
              {
                label: "Created",
                value: formatDateTime(organization.createdAt),
              },
              {
                label: "Updated",
                value: formatDateTime(organization.updatedAt),
              },
            ]}
          />
        </Col>
        <Col>
          <Tabs
            active={tab}
            onChange={setTab}
            tabs={[
              {
                key: "members",
                label: "Members",
                content: (
                  <Card>
                    <Col>
                      <SectionHeader
                        title={`Members (${membersQuery.total ?? membersQuery.rows.length})`}
                        actions={
                          isArchived ||
                          !(
                            canWrite ||
                            canInviteGuests ||
                            canInvite
                          ) ? undefined : (
                            <>
                              {canInvite && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => setShowInviteMember(true)}
                                >
                                  Invite
                                </Button>
                              )}
                              {canInviteGuests && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => setShowInviteGuest(true)}
                                >
                                  Invite Guest
                                </Button>
                              )}
                              {canWrite && (
                                <Button
                                  size="sm"
                                  onClick={() => setShowAddMember(true)}
                                >
                                  Add Member
                                </Button>
                              )}
                            </>
                          )
                        }
                      />
                      {canSeeDevices && (
                        <Switch
                          checked={showDevices}
                          onChange={(e) => setShowDevices(e.target.checked)}
                          label="Show devices (to set their roles)"
                        />
                      )}
                      <TableScroll>
                        <Table<OrganizationMember>
                          rows={membersQuery.rows}
                          columns={memberColumns}
                          emptyMessage="No members in this organization"
                          maxHeight="30rem"
                        />
                      </TableScroll>
                      {membersQuery.hasNextPage && (
                        <Button
                          variant="secondary"
                          size="sm"
                          isLoading={membersQuery.isFetchingNextPage}
                          onClick={() => membersQuery.fetchNextPage()}
                        >
                          Load more
                        </Button>
                      )}
                      {canInvite && (
                        <PendingInvites orgId={id} canRevoke={!isArchived} />
                      )}
                    </Col>
                  </Card>
                ),
              },
              ...(canSeeDevices
                ? [
                    {
                      key: "devices",
                      label: "Devices",
                      content: (
                        <Card>
                          <DevicesPanel
                            scope="admin"
                            filter={{ "filter[organizationId]": id }}
                            showOrganization={false}
                            canWrite={
                              hasPermission("tereo.devices.write") ||
                              canManageMembers
                            }
                          />
                        </Card>
                      ),
                    },
                  ]
                : []),
              ...(canSeeGroups
                ? [
                    {
                      key: "groups",
                      label: "Groups",
                      content: (
                        <Card>
                          <GroupList
                            organizationId={id}
                            canCreate={
                              !isArchived &&
                              (hasPermission("tereo.groups.write") ||
                                canManageMembers)
                            }
                          />
                        </Card>
                      ),
                    },
                  ]
                : []),
            ]}
          />
          {canInvite && (
            <InviteMemberModal
              orgId={id}
              roles={invitableRoles}
              show={showInviteMember}
              onClose={() => setShowInviteMember(false)}
            />
          )}
          <InviteGuestModal
            orgId={id}
            show={showInviteGuest}
            onClose={() => setShowInviteGuest(false)}
          />
          <AddMemberModal
            orgId={id}
            show={showAddMember}
            onAdd={() => setShowAddMember(false)}
            onClose={() => setShowAddMember(false)}
          />
        </Col>
      </Row>
    </Page>
  );
};
