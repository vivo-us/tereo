import useInfiniteIdentityProviders from "@/features/auth-admin/api/identity-providers/useInfiniteIdentityProviders";
import type { IdentityProvider } from "@/features/auth-admin/api/identity-providers/types";
import CreateIdentityProviderModal from "./modals/CreateIdentityProviderModal";
import { TableScroll } from "@/components/TableScroll";
import type { TableColumn } from "@kosmeo-ui/react";
import { ListEmpty } from "@/components/ListEmpty";
import { Link, useNavigate } from "react-router";
import { useAuth } from "@/lib/auth";
import { useState } from "react";
import {
  Badge,
  Button,
  Centered,
  Page,
  SectionHeader,
  Spinner,
  Table,
  TableCellLink,
} from "@kosmeo-ui/react";

const columns: TableColumn<IdentityProvider>[] = [
  {
    title: "Name",
    dataKey: "displayName",
    cellElement: (p) => (
      <TableCellLink as={Link} to={`/auth-admin/identity-providers/${p.id}`}>
        {p.displayName}
      </TableCellLink>
    ),
  },
  {
    title: "Slug",
    dataKey: "slug",
    cellElement: (p) => <span className="k-mono">{p.slug}</span>,
  },
  { title: "Issuer", dataKey: "issuer" },
  {
    title: "Counts as MFA",
    dataKey: "countsAsMfa",
    width: "9rem",
    align: "center",
    cellElement: (p) => (p.countsAsMfa ? "Yes" : "No"),
  },
  {
    title: "Status",
    dataKey: "isActive",
    width: "7rem",
    align: "center",
    cellElement: (p) => (
      <Badge size="sm" subtle variant={p.isActive ? "success" : "danger"}>
        {p.isActive ? "Active" : "Inactive"}
      </Badge>
    ),
  },
];

export const IdentityProviderList = () => {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const query = useInfiniteIdentityProviders();
  const providers = query.data?.pages.flatMap((p) => p.data) ?? [];
  const [showCreateModal, setShowCreateModal] = useState(false);

  if (!hasPermission("tereo.identity-providers.read")) return null;

  return (
    <Page padded fillHeight>
      <SectionHeader
        as="h1"
        title="Identity Providers"
        subtitle="Let people sign in with an account from another provider, such as Google."
        actions={
          hasPermission("tereo.identity-providers.write") ? (
            <Button size="sm" onClick={() => setShowCreateModal(true)}>
              Add provider
            </Button>
          ) : undefined
        }
      />
      {query.isLoading ? (
        <Centered>
          <Spinner size="lg" />
        </Centered>
      ) : (
        <>
          <TableScroll>
            <Table
              columns={columns}
              rows={providers}
              rowKey={(p) => p.id}
              emptyMessage={
                <ListEmpty
                  onCreate={
                    hasPermission("tereo.identity-providers.write")
                      ? () => setShowCreateModal(true)
                      : undefined
                  }
                  createLabel="Add provider"
                >
                  No identity providers yet
                </ListEmpty>
              }
              onRowClick={(p) =>
                navigate(`/auth-admin/identity-providers/${p.id}`)
              }
            />
          </TableScroll>
          {query.hasNextPage && (
            <Button
              variant="secondary"
              size="sm"
              isLoading={query.isFetchingNextPage}
              onClick={() => query.fetchNextPage()}
            >
              Load more
            </Button>
          )}
        </>
      )}
      <CreateIdentityProviderModal
        show={showCreateModal}
        onCreate={(provider) => {
          setShowCreateModal(false);
          navigate(`/auth-admin/identity-providers/${provider.id}`);
        }}
        onClose={() => setShowCreateModal(false)}
      />
    </Page>
  );
};
