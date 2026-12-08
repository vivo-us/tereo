import useResendOrganizationInvite from "@/features/auth-admin/api/organization-invites/useResendOrganizationInvite";
import useRevokeOrganizationInvite from "@/features/auth-admin/api/organization-invites/useRevokeOrganizationInvite";
import useOrganizationInvites from "@/features/auth-admin/api/organization-invites/useOrganizationInvites";
import "@/features/auth-admin/components/invite-cell.css";
import { TableScroll } from "@/components/TableScroll";
import type { TableColumn } from "@kosmeo-ui/react";
import { formatDateTime } from "@/utils/formatDate";
import { useMemo } from "react";
import type {
  InviteEmailStatus,
  OrganizationInvite,
} from "@/features/auth-admin/api/organization-invites/types";
import {
  Badge,
  Button,
  Col,
  Row,
  SectionHeader,
  Table,
} from "@kosmeo-ui/react";

interface PendingInvitesProps {
  orgId: string;
  /** Archived organizations are read-only. */
  canRevoke: boolean;
}

const EMAIL_STATUS: Record<
  InviteEmailStatus,
  { label: string; variant: "success" | "secondary" | "danger" }
> = {
  sent: { label: "Sent", variant: "success" },
  pending: { label: "Sending", variant: "secondary" },
  failed: { label: "Failed", variant: "danger" },
  unknown: { label: "Unknown", variant: "secondary" },
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const PendingInvites = ({ orgId, canRevoke }: PendingInvitesProps) => {
  const invites = useOrganizationInvites(orgId);
  const revoke = useRevokeOrganizationInvite(orgId);
  const resend = useResendOrganizationInvite(orgId);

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
        title: "Email",
        dataKey: "emailStatus",
        cellElement: (invite) => {
          if (!invite.emailStatus) return "Not emailed";
          const { label, variant } = EMAIL_STATUS[invite.emailStatus];
          return (
            <Badge size="sm" subtle={true} variant={variant}>
              {label}
            </Badge>
          );
        },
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
              width: "12rem",
              cellElement: (invite: OrganizationInvite) => (
                <Row size="sm">
                  {invite.emailed && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={resend.isPending}
                      onClick={() => resend.mutate(invite.id)}
                    >
                      Resend
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={revoke.isPending}
                    onClick={() => revoke.mutate(invite.id)}
                  >
                    Revoke
                  </Button>
                </Row>
              ),
            },
          ]
        : []),
    ],
    [canRevoke, revoke, resend]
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
