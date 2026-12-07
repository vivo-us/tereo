import useRevokeOrganizationInvite from "@/features/auth-admin/api/organization-invites/useRevokeOrganizationInvite";
import useOrganizationInvites from "@/features/auth-admin/api/organization-invites/useOrganizationInvites";
import type { OrganizationInvite } from "@/features/auth-admin/api/organization-invites/types";
import { Badge, Button, Col, SectionHeader, Table } from "@kosmeo-ui/react";
import "@/features/auth-admin/components/invite-cell.css";
import { TableScroll } from "@/components/TableScroll";
import type { TableColumn } from "@kosmeo-ui/react";
import { formatDateTime } from "@/utils/formatDate";
import { useMemo } from "react";

interface PendingInvitesProps {
  orgId: string;
  /** Archived organizations are read-only. */
  canRevoke: boolean;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const PendingInvites = ({ orgId, canRevoke }: PendingInvitesProps) => {
  const invites = useOrganizationInvites(orgId);
  const revoke = useRevokeOrganizationInvite(orgId);

  const columns: TableColumn<OrganizationInvite>[] = useMemo(
    () => [
      {
        title: "Email",
        dataKey: "email",
        cellElement: (invite) => (
          <span className="t-invite-cell" title={invite.email}>
            {invite.email}
          </span>
        ),
      },
      {
        title: "Role",
        dataKey: "role",
        cellElement: (invite) => (
          <Badge size="sm" subtle={true} variant="secondary">
            {cap(invite.role)}
          </Badge>
        ),
      },
      {
        title: "Expires",
        dataKey: "expiresAt",
        cellElement: (invite) => formatDateTime(invite.expiresAt),
      },
      ...(canRevoke
        ? [
            {
              title: "Actions",
              width: "8rem",
              cellElement: (invite: OrganizationInvite) => (
                <Button
                  size="sm"
                  variant="danger"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(invite.id)}
                >
                  Revoke
                </Button>
              ),
            },
          ]
        : []),
    ],
    [canRevoke, revoke]
  );

  return (
    <Col>
      <SectionHeader
        title={`Pending invites (${invites.total ?? invites.rows.length})`}
      />
      <TableScroll>
        <Table<OrganizationInvite>
          rows={invites.rows}
          columns={columns}
          emptyMessage="No pending invites"
          maxHeight="20rem"
        />
      </TableScroll>
      {invites.hasNextPage && (
        <Button
          variant="secondary"
          size="sm"
          isLoading={invites.isFetchingNextPage}
          onClick={() => invites.fetchNextPage()}
        >
          Load more
        </Button>
      )}
    </Col>
  );
};
