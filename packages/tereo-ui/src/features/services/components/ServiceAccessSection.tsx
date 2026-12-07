import useDecideServiceAccess from "@/features/services/api/useDecideServiceAccess";
import { TableScroll } from "@/components/TableScroll";
import type { TableColumn } from "@kosmeo-ui/react";
import { AccessStatusBadge } from "./StatusBadges";
import { AccessDecision } from "./AccessDecision";
import { AccessTarget } from "./AccessTarget";
import { useAuth } from "@/lib/auth";
import type {
  ServiceAccess,
  ServiceDetail,
} from "@/features/services/api/types";
import {
  BorderedSection,
  Button,
  Col,
  RowActions,
  Table,
} from "@kosmeo-ui/react";

interface ServiceAccessSectionProps {
  service: ServiceDetail;
  /** Core's own row: its access is not decided through the admin API. */
  readOnly: boolean;
}

const KIND_LABEL = { role: "Role", audience: "Audience" } as const;

export const ServiceAccessSection = ({
  service,
  readOnly,
}: ServiceAccessSectionProps) => {
  const { hasPermission } = useAuth();
  const canDecide = !readOnly && hasPermission("tereo.services.access.write");
  const approve = useDecideServiceAccess("approve");
  const revoke = useDecideServiceAccess("revoke");
  const busy = approve.isPending || revoke.isPending;

  const decide = (mutation: typeof approve, ids: string[]) =>
    mutation.mutate({ serviceId: service.id, ids });

  const columns: TableColumn<ServiceAccess>[] = [
    {
      title: "Kind",
      dataKey: "kind",
      width: "7rem",
      cellElement: (a) => KIND_LABEL[a.kind],
    },
    {
      title: "Target",
      dataKey: "target",
      cellElement: (a) => <AccessTarget access={a} />,
    },
    {
      title: "Status",
      dataKey: "status",
      width: "7rem",
      cellElement: (a) => <AccessStatusBadge status={a.status} />,
    },
    {
      title: "Decided",
      dataKey: "decidedAt",
      cellElement: (a) => <AccessDecision access={a} />,
    },
    {
      title: "Actions",
      width: "12rem",
      align: "right",
      hidden: !canDecide,
      cellElement: (a) => (
        <RowActions align="end">
          {a.status === "revoked" ? (
            <Button
              size="sm"
              variant="success"
              disabled={busy}
              onClick={() => decide(approve, [a.id])}
            >
              Re-approve
            </Button>
          ) : (
            <Button
              size="sm"
              variant="danger"
              disabled={busy}
              onClick={() => decide(revoke, [a.id])}
            >
              Revoke
            </Button>
          )}
        </RowActions>
      ),
    },
  ];

  return (
    <BorderedSection title="Access">
      <Col>
        <p className="k-help-text">
          Roles and audiences the provisioning document grants the service,
          approved while the document lists them. Revoking takes one away and
          revokes the service&apos;s current tokens, so its next call gets a
          token without it. A revoked item stays revoked while the document
          lists it, until re-approved here.
        </p>
        <TableScroll>
          <Table<ServiceAccess>
            columns={columns}
            rows={service.access}
            rowKey={(a) => a.id}
            emptyMessage="This service has been granted no access."
          />
        </TableScroll>
      </Col>
    </BorderedSection>
  );
};
