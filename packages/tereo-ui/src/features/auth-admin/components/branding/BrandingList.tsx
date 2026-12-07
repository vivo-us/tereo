import useBrandingList from "@/features/auth-admin/api/branding/useBrandingList";
import type { BrandableClient } from "@/features/auth-admin/api/branding/types";
import { useStockColors } from "@/components/branding/useStockColors";
import { ProvisionedBadge } from "@/components/ProvisionedBadge";
import { TableScroll } from "@/components/TableScroll";
import { PageHeader } from "@/components/PageHeader";
import { formatDateTime } from "@/utils/formatDate";
import type { TableColumn } from "@kosmeo-ui/react";
import { ListEmpty } from "@/components/ListEmpty";
import { Link, useNavigate } from "react-router";
import { useAuth } from "@/lib/auth";
import { useState } from "react";
import "./styles.css";
import {
  Button,
  Centered,
  EmptyState,
  Modal,
  Page,
  Select,
  Spinner,
  Table,
  TableCellLink,
} from "@kosmeo-ui/react";

/** Core lists the clients without a profile that the caller may brand. */
const ClientPicker = ({
  clients,
  value,
  onChange,
}: {
  clients: BrandableClient[];
  value: string | undefined;
  onChange: (id: string | undefined) => void;
}) =>
  clients.length === 0 ? (
    <p>Every client you may brand already has branding.</p>
  ) : (
    <Select
      label="Client"
      placeholder="Choose a client"
      value={value}
      options={clients.map((c) => ({
        value: c.id,
        label: `${c.name} (${c.clientId})`,
      }))}
      onChange={onChange}
    />
  );

interface Row {
  key: string;
  name: string;
  to: string;
  clientId: string;
  provisioned?: boolean;
  updatedAt: string;
}

const columns: TableColumn<Row>[] = [
  {
    title: "Name",
    cellElement: (r) => (
      <>
        <TableCellLink as={Link} to={r.to}>
          {r.name}
        </TableCellLink>{" "}
        {r.provisioned && <ProvisionedBadge />}
      </>
    ),
  },
  { title: "Client ID", dataKey: "clientId" },
  { title: "Updated", dataKey: "updatedAt" },
];

export const BrandingList = () => {
  useStockColors();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const { data, isLoading, isError, refetch, isRefetching } = useBrandingList();
  const [picking, setPicking] = useState(false);
  const [chosen, setChosen] = useState<string | undefined>();

  if (!hasPermission("tereo.branding.read")) return null;

  if (isLoading) {
    return (
      <Page padded fillHeight>
        <Centered>
          <Spinner size="lg" />
        </Centered>
      </Page>
    );
  }

  if (isError && !data) {
    return (
      <Page padded fillHeight>
        <PageHeader title="Branding" />
        <EmptyState
          layout="block"
          action={
            <Button isLoading={isRefetching} onClick={() => refetch()}>
              Retry
            </Button>
          }
        >
          Could not load branding
        </EmptyState>
      </Page>
    );
  }

  const rows: Row[] = [
    ...(data?.default
      ? [
          {
            key: "default",
            name: "Default",
            to: "/auth-admin/branding/default",
            clientId: "—",
            provisioned: data.default.provisioned,
            updatedAt: data.default.updatedAt
              ? formatDateTime(data.default.updatedAt)
              : "—",
          },
        ]
      : []),
    ...(data?.clients ?? []).map((c) => ({
      key: c.id,
      name: c.name,
      to: `/auth-admin/branding/clients/${c.id}`,
      clientId: c.clientId,
      provisioned: c.provisioned,
      updatedAt: formatDateTime(c.updatedAt),
    })),
  ];
  const empty = !data?.default && !data?.clients.length;

  return (
    <Page padded fillHeight>
      <PageHeader
        title="Branding"
        subtitle="Sign-in page branding for the default and for individual clients"
        actions={[
          ...(hasPermission("tereo.branding.admin") && !data?.default
            ? [
                <Button
                  key="default"
                  variant="secondary"
                  onClick={() => navigate("/auth-admin/branding/default")}
                >
                  Set default branding
                </Button>,
              ]
            : []),
          ...(hasPermission("tereo.branding.write")
            ? [
                <Button
                  key="brand"
                  variant="secondary"
                  onClick={() => setPicking(true)}
                >
                  Brand a client…
                </Button>,
              ]
            : []),
        ]}
      />
      {empty ? (
        <ListEmpty
          onCreate={
            hasPermission("tereo.branding.admin")
              ? () => navigate("/auth-admin/branding/default")
              : undefined
          }
          createLabel="Set default branding"
        >
          No branding yet
        </ListEmpty>
      ) : (
        <TableScroll>
          <Table columns={columns} rows={rows} rowKey={(r) => r.key} />
        </TableScroll>
      )}
      <Modal
        show={picking}
        onClose={() => setPicking(false)}
        title="Brand a client"
        footerButtons={[
          <Button
            key="cancel"
            variant="secondary"
            onClick={() => setPicking(false)}
          >
            Cancel
          </Button>,
          <Button
            key="go"
            disabled={!chosen}
            onClick={() => navigate(`/auth-admin/branding/clients/${chosen}`)}
          >
            Continue
          </Button>,
        ]}
      >
        <ClientPicker
          clients={data?.brandable ?? []}
          value={chosen}
          onChange={setChosen}
        />
      </Modal>
    </Page>
  );
};
