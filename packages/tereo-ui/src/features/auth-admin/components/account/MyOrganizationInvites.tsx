import useAccountOrganizationInvites from "@/features/auth-admin/api/organization-invites/useAccountOrganizationInvites";
import useAnswerAccountInvite from "@/features/auth-admin/api/organization-invites/useAnswerAccountInvite";
import type { AccountOrganizationInvite } from "@/features/auth-admin/api/organization-invites/types";
import { Button, Card, Row, SectionHeader, Table } from "@kosmeo-ui/react";
import "@/features/auth-admin/components/invite-cell.css";
import { TableScroll } from "@/components/TableScroll";
import type { TableColumn } from "@kosmeo-ui/react";
import { formatDateTime } from "@/utils/formatDate";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Invitations to join an organization, addressed to the signed-in user. Nothing shows when there are none. */
export const MyOrganizationInvites = () => {
  const invites = useAccountOrganizationInvites();
  const accept = useAnswerAccountInvite("accept");
  const decline = useAnswerAccountInvite("decline");
  const busy = accept.isPending || decline.isPending;

  if (invites.rows.length === 0) return null;

  const columns: TableColumn<AccountOrganizationInvite>[] = [
    {
      title: "Organization",
      dataKey: "organization",
      cellElement: (invite) => (
        <span className="t-invite-cell" title={invite.organization.name}>
          {invite.organization.name}
        </span>
      ),
    },
    {
      title: "Role",
      dataKey: "role",
      cellElement: (invite) => cap(invite.role),
    },
    {
      title: "Expires",
      dataKey: "expiresAt",
      minWidth: "8.5rem",
      cellElement: (invite) => formatDateTime(invite.expiresAt),
    },
    {
      title: "Actions",
      cellElement: (invite) => (
        <Row size="sm">
          <Button
            size="sm"
            disabled={busy}
            onClick={() => accept.mutate(invite.id)}
          >
            Accept
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => decline.mutate(invite.id)}
          >
            Decline
          </Button>
        </Row>
      ),
    },
  ];

  return (
    <Card>
      <SectionHeader title="Organization invites" />
      <TableScroll>
        <Table<AccountOrganizationInvite>
          rows={invites.rows}
          columns={columns}
          maxHeight="20rem"
        />
      </TableScroll>
    </Card>
  );
};
