import useGroupSkippedMembers from "@/features/auth-admin/api/groups/useGroupSkippedMembers";
import useGroupMembers from "@/features/auth-admin/api/groups/useGroupMembers";
import RemoveGroupMemberButton from "./buttons/RemoveGroupMemberButton";
import useDocumentTitle from "@/hooks/useDocumentTitle";
import { useGroupAuthority } from "./useGroupAuthority";
import { TableScroll } from "@/components/TableScroll";
import { errorDescriptionOf } from "@/utils/apiErrors";
import AddMembersModal from "./modals/AddMembersModal";
import type { TableColumn } from "@kosmeo-ui/react";
import { useGroupContext } from "./GroupLayout";
import { formatDate } from "@/utils/formatDate";
import { useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import { Link } from "react-router";
import type {
  GroupMember,
  GroupSkippedMember,
} from "@/features/auth-admin/api/groups/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  SectionHeader,
  Table,
} from "@kosmeo-ui/react";

export const GroupMembers = () => {
  const group = useGroupContext();
  const { id, name: groupName } = group;
  const managedBy = group.managedBy ?? null;
  const archived = !!group.archivedAt;
  const hasSkipped = (group.skippedMemberCount ?? 0) > 0;

  const membersQuery = useGroupMembers(id);
  const skippedQuery = useGroupSkippedMembers(id, !!managedBy && hasSkipped);
  const { canWrite } = useGroupAuthority(group);
  // An organization's admins reach this page without it.
  const canReadUsers = useAuth().hasPermission("tereo.users.read");
  const [showAdd, setShowAdd] = useState(false);

  useDocumentTitle(`Members · ${groupName}`);

  const members = useMemo(
    () => membersQuery.data?.pages.flatMap((p) => p.data) ?? [],
    [membersQuery.data]
  );

  const skippedMembers = useMemo(
    () => skippedQuery.data?.pages.flatMap((p) => p.data) ?? [],
    [skippedQuery.data]
  );

  const memberColumns: TableColumn<GroupMember>[] = useMemo(
    () => [
      {
        title: "Email",
        dataKey: "email",
        cellElement: (member) =>
          canReadUsers ? (
            <Link to={`/auth-admin/users/${member.userId}`} className="k-link">
              {member.email}
            </Link>
          ) : (
            member.email
          ),
      },
      {
        title: "Name",
        dataKey: "name",
        cellElement: (member) => member.name || "-",
      },
      {
        title: "Status",
        dataKey: "isActive",
        cellElement: (member) => (
          <Badge
            size="sm"
            subtle={true}
            variant={member.isActive ? "success" : "danger"}
          >
            {member.isActive ? "Active" : "Inactive"}
          </Badge>
        ),
      },
      {
        title: "Added",
        dataKey: "addedAt",
        cellElement: (member) => formatDate(member.addedAt),
      },
      // Members stay editable on a provisioned group (and removable from an
      // archived one); a pushed group's change in the directory.
      ...(canWrite && !managedBy
        ? [
            {
              title: "Actions",
              width: "7rem",
              cellElement: (member: GroupMember) => (
                <RemoveGroupMemberButton
                  groupId={id}
                  groupName={groupName}
                  member={member}
                />
              ),
            },
          ]
        : []),
    ],
    [id, groupName, canWrite, managedBy, canReadUsers]
  );

  const skippedColumns: TableColumn<GroupSkippedMember>[] = useMemo(
    () => [
      { title: "Name", dataKey: "name", cellElement: (m) => m.name || "-" },
      { title: "Email", dataKey: "email" },
      {
        title: "Reason",
        dataKey: "reason",
        cellElement: (m) =>
          m.reason === "not_org_member"
            ? "Not a member of this organization"
            : m.reason,
      },
    ],
    []
  );

  return (
    <>
      <Card>
        <Col>
          <SectionHeader
            title={`Members (${group.memberCount})`}
            actions={
              managedBy ? (
                <span className="k-muted-text">
                  Members are managed by {managedBy.providerName}.
                </span>
              ) : canWrite ? (
                <Button
                  size="sm"
                  disabled={archived}
                  onClick={() => setShowAdd(true)}
                >
                  Add members
                </Button>
              ) : undefined
            }
          />
          {membersQuery.isError && members.length === 0 ? (
            <Alert variant="danger">
              {errorDescriptionOf(
                membersQuery.error,
                "Could not load the members"
              )}
            </Alert>
          ) : (
            <TableScroll>
              <Table<GroupMember>
                rows={members}
                columns={memberColumns}
                rowKey={(m) => m.userId}
                emptyMessage="No members in this group"
                maxHeight="30rem"
              />
            </TableScroll>
          )}
          {membersQuery.hasNextPage && (
            <Button
              size="sm"
              variant="secondary"
              isLoading={membersQuery.isFetchingNextPage}
              onClick={() => membersQuery.fetchNextPage()}
            >
              Load more
            </Button>
          )}
          {managedBy && hasSkipped && (
            <>
              <SectionHeader title="Skipped members" />
              <p className="k-muted-text">
                Add them to the organization, then push the group again from the
                directory.
              </p>
              {skippedQuery.isError && skippedMembers.length === 0 ? (
                <Alert variant="danger">
                  {errorDescriptionOf(
                    skippedQuery.error,
                    "Could not load the skipped members"
                  )}
                </Alert>
              ) : (
                <TableScroll>
                  <Table<GroupSkippedMember>
                    rows={skippedMembers}
                    columns={skippedColumns}
                    rowKey={(m) => m.userId}
                    maxHeight="20rem"
                  />
                </TableScroll>
              )}
              {skippedQuery.hasNextPage && (
                <Button
                  size="sm"
                  variant="secondary"
                  isLoading={skippedQuery.isFetchingNextPage}
                  onClick={() => skippedQuery.fetchNextPage()}
                >
                  Load more
                </Button>
              )}
            </>
          )}
        </Col>
      </Card>
      <AddMembersModal
        groupId={id}
        memberIds={members.map((m) => m.userId)}
        show={showAdd}
        onAdd={() => setShowAdd(false)}
        onClose={() => setShowAdd(false)}
      />
    </>
  );
};
