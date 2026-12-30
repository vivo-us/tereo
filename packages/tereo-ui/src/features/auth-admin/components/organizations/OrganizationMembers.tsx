import useOrganizationMembers from "@/features/auth-admin/api/organizations/useOrganizationMembers";
import type { OrganizationMember } from "@/features/auth-admin/api/organizations/types";
import ManageMemberOrgRolesButton from "./buttons/ManageMemberOrgRolesButton";
import { useOrganizationAuthority } from "./useOrganizationAuthority";
import UpdateMemberRoleButton from "./buttons/UpdateMemberRoleButton";
import { useOrganizationContext } from "./OrganizationLayout";
import RemoveMemberButton from "./buttons/RemoveMemberButton";
import InviteMemberModal from "./modals/InviteMemberModal";
import InviteGuestModal from "./modals/InviteGuestModal";
import useDocumentTitle from "@/hooks/useDocumentTitle";
import { TableScroll } from "@/components/TableScroll";
import AddMemberModal from "./modals/AddMemberModal";
import type { TableColumn } from "@kosmeo-ui/react";
import { PendingInvites } from "./PendingInvites";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import {
  Badge,
  Button,
  Card,
  Col,
  Row,
  SectionHeader,
  Table,
} from "@kosmeo-ui/react";

export const OrganizationMembers = () => {
  const { id, name, archivedAt } = useOrganizationContext();
  const membersQuery = useOrganizationMembers(id);
  const { canAddMembers, canInviteGuests, canManageMembers, invitableRoles } =
    useOrganizationAuthority(id);
  const [showAddMember, setShowAddMember] = useState(false);
  const [showInviteGuest, setShowInviteGuest] = useState(false);
  const [showInviteMember, setShowInviteMember] = useState(false);

  useDocumentTitle(`Members · ${name}`);

  const isArchived = Boolean(archivedAt);
  const canInvite = invitableRoles.length > 0;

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
              minWidth: "12rem",
              cellElement: (member: OrganizationMember) => (
                <Row inline size="sm">
                  <UpdateMemberRoleButton orgId={id} member={member} />
                  <ManageMemberOrgRolesButton orgId={id} member={member} />
                  <RemoveMemberButton orgId={id} member={member} />
                </Row>
              ),
            },
          ]),
    ],
    [id, isArchived, canManageMembers]
  );

  return (
    <>
      <Card>
        <Col>
          <SectionHeader
            title={`Members (${membersQuery.total ?? membersQuery.rows.length})`}
            actions={
              isArchived ||
              !(canAddMembers || canInviteGuests || canInvite) ? undefined : (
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
                  {canAddMembers && (
                    <Button size="sm" onClick={() => setShowAddMember(true)}>
                      Add Member
                    </Button>
                  )}
                </>
              )
            }
          />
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
          {canInvite && <PendingInvites orgId={id} canRevoke={!isArchived} />}
        </Col>
      </Card>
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
    </>
  );
};
