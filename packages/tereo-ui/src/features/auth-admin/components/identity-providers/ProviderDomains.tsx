import useDeleteProviderDomain from "@/features/auth-admin/api/identity-providers/useDeleteProviderDomain";
import useProviderDomains from "@/features/auth-admin/api/identity-providers/useProviderDomains";
import type { ProviderDomain } from "@/features/auth-admin/api/identity-providers/types";
import { faEdit, faTrash } from "@fortawesome/free-solid-svg-icons";
import { TableScroll } from "@/components/TableScroll";
import type { TableColumn } from "@kosmeo-ui/react";
import DomainModal from "./modals/DomainModal";
import { useAuth } from "@/lib/auth";
import { useState } from "react";
import "./styles.css";
import {
  Badge,
  Button,
  Card,
  ConfirmationModal,
  IconButton,
  Row,
  SectionHeader,
  Spinner,
  Table,
} from "@kosmeo-ui/react";

interface ProviderDomainsProps {
  providerId: string;
}

/** The email domains a provider serves, and what signing in from one does. */
export const ProviderDomains = ({ providerId }: ProviderDomainsProps) => {
  const { hasPermission } = useAuth();
  const canWrite = hasPermission("tereo.identity-providers.write");
  const domainsQuery = useProviderDomains(providerId);
  const domains = domainsQuery.data?.pages.flatMap((p) => p.data) ?? [];
  const deleteMutation = useDeleteProviderDomain();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ProviderDomain | null>(null);
  const [removing, setRemoving] = useState<ProviderDomain | null>(null);

  const columns: TableColumn<ProviderDomain>[] = [
    {
      title: "Domain",
      dataKey: "domain",
      cellElement: (d) => <span className="k-mono">{d.domain}</span>,
    },
    {
      title: "Organization",
      dataKey: "organization",
      cellElement: (d) => d.organization.name,
    },
    {
      title: "Default roles",
      dataKey: "roles",
      cellElement: (d) =>
        d.roles.length ? (
          <div className="t-idp-roles">
            {d.roles.map((r) => (
              <Badge key={r.id} size="sm" variant="secondary">
                {r.displayName}
              </Badge>
            ))}
          </div>
        ) : (
          <span className="k-muted-text">-</span>
        ),
    },
    {
      title: "Auto-accept",
      dataKey: "autoAccept",
      width: "8rem",
      align: "center",
      cellElement: (d) => (d.autoAccept ? "Yes" : "No"),
    },
    {
      title: "SSO-only",
      dataKey: "ssoOnly",
      width: "7rem",
      align: "center",
      cellElement: (d) => (d.ssoOnly ? "Yes" : "No"),
    },
    {
      title: "Actions",
      hidden: !canWrite,
      width: "8.5rem",
      align: "center",
      cellElement: (d) => (
        <Row inline size="sm">
          <IconButton
            icon={faEdit}
            title="Edit"
            aria-label="Edit"
            variant="secondary"
            size="sm"
            onClick={() => setEditing(d)}
          />
          <IconButton
            icon={faTrash}
            title="Remove"
            aria-label="Remove"
            variant="danger"
            size="sm"
            onClick={() => setRemoving(d)}
          />
        </Row>
      ),
    },
  ];

  return (
    <Card>
      <SectionHeader
        title="Domains"
        subtitle="Who may sign in through this provider, by email domain."
        actions={
          canWrite ? (
            <Button size="sm" onClick={() => setAdding(true)}>
              Add domain
            </Button>
          ) : undefined
        }
      />
      {domainsQuery.isLoading ? (
        <Spinner size="md" />
      ) : (
        <>
          <TableScroll>
            <Table
              columns={columns}
              rows={domains}
              rowKey={(d) => d.id}
              hover={false}
              emptyMessage="No domains. Only invited people can sign in through this provider."
            />
          </TableScroll>
          {domainsQuery.hasNextPage && (
            <Button
              variant="secondary"
              size="sm"
              isLoading={domainsQuery.isFetchingNextPage}
              onClick={() => domainsQuery.fetchNextPage()}
            >
              Load more
            </Button>
          )}
        </>
      )}
      <DomainModal
        providerId={providerId}
        show={adding}
        onClose={() => setAdding(false)}
      />
      {editing && (
        <DomainModal
          providerId={providerId}
          domain={editing}
          show
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmationModal
        show={!!removing}
        handleHide={() => setRemoving(null)}
        handleConfirm={() =>
          removing &&
          deleteMutation.mutate(
            { providerId, domainId: removing.id },
            { onSettled: () => setRemoving(null) }
          )
        }
        title="Remove Domain"
        body={`Remove ${removing?.domain}? People with that email domain are no longer accepted automatically or kept to this provider.`}
        confirmButtonText={deleteMutation.isPending ? "Removing..." : "Remove"}
      />
    </Card>
  );
};
