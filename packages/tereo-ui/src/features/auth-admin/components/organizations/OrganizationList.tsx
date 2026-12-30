import useInfiniteOrganizations from "@/features/auth-admin/api/organizations/useInfiniteOrganizations";
import ArchiveRestoreOrganizationListButton from "./buttons/ArchiveRestoreOrganizationListButton";
import type { Organization } from "@/features/auth-admin/api/organizations/types";
import type { TableColumn, InfiniteScrollMenu } from "@kosmeo-ui/react";
import CreateOrganizationModal from "./modals/CreateOrganizationModal";
import { Badge, Page, Row, TableCellLink } from "@kosmeo-ui/react";
import { InfiniteList } from "@/components/InfiniteList";
import { ListEmpty } from "@/components/ListEmpty";
import { Link, useNavigate } from "react-router";
import { formatDate } from "@/utils/formatDate";
import { useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";

/**
 * Whether any row offers an action: archiving is offered only for an
 * inactive or already archived organization, so a list of active ones has
 * none and the Actions column would be empty.
 */
export const hasRowActions = (rows: Organization[], canArchive: boolean) =>
  canArchive && rows.some((org) => org.archivedAt !== null || !org.isActive);

export const OrganizationList = () => {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const {
    data,
    hasMore,
    isLoading,
    isLoadingMore,
    onQueryChange,
    loadMore,
    reload,
  } = useInfiniteOrganizations();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const showActions = hasRowActions(
    data,
    hasPermission("tereo.organizations.archive")
  );

  const columns: TableColumn<Organization>[] = useMemo(
    () => [
      {
        title: "Name",
        dataKey: "name",
        cellElement: (org) => (
          <Row size="sm" align="center" wrap>
            <TableCellLink as={Link} to={`/auth-admin/organizations/${org.id}`}>
              {org.name}
            </TableCellLink>
            {org.archivedAt !== null && (
              <Badge size="sm" variant="warning">
                Archived
              </Badge>
            )}
          </Row>
        ),
      },
      { title: "Slug", dataKey: "slug" },
      {
        title: "Members",
        dataKey: "memberCount",
        width: "7rem",
        align: "center",
      },
      {
        title: "Status",
        dataKey: "isActive",
        width: "7rem",
        align: "center",
        cellElement: (org) => (
          <Badge
            size="sm"
            subtle={true}
            variant={org.isActive ? "success" : "danger"}
          >
            {org.isActive ? "Active" : "Inactive"}
          </Badge>
        ),
      },
      {
        title: "Created",
        dataKey: "createdAt",
        cellElement: (org) => formatDate(org.createdAt),
      },
      ...(showActions
        ? [
            {
              title: "Actions",
              disableRowClick: true,
              width: "7rem",
              align: "center" as const,
              cellElement: (org: Organization) => (
                <ArchiveRestoreOrganizationListButton organization={org} />
              ),
            },
          ]
        : []),
    ],
    [showActions]
  );

  const menu: InfiniteScrollMenu = useMemo(
    () => ({
      title: "Organizations",
      titleAs: "h1",
      filters: [
        {
          type: "SEARCH",
          title: "Name",
          dataKey: "name",
        },
        {
          type: "SEARCH",
          title: "Slug",
          dataKey: "slug",
        },
        {
          type: "SEARCH",
          title: "Code",
          dataKey: "code",
        },
        {
          type: "SELECT",
          title: "Status",
          dataKey: "isActive",
          options: [
            { id: "true", name: "Active", selected: false },
            { id: "false", name: "Inactive", selected: false },
          ],
        },
        {
          type: "SELECT",
          title: "Archived",
          dataKey: "includeArchived",
          options: [{ id: "true", name: "Include archived", selected: false }],
        },
      ],
      sort: {
        sortDataKeys: [
          { dataKey: "id", displayName: "ID", selected: false },
          { dataKey: "name", displayName: "Name", selected: true },
          { dataKey: "slug", displayName: "Slug", selected: false },
          { dataKey: "createdAt", displayName: "Created", selected: false },
        ],
        sortDirection: "asc",
      },
    }),
    []
  );

  if (!hasPermission("tereo.organizations.read")) return null;

  return (
    <Page fillHeight maxWidth="none">
      <InfiniteList<Organization>
        menu={menu}
        data={data}
        hasMore={hasMore}
        isLoading={isLoading}
        isLoadingMore={isLoadingMore}
        onQueryChange={onQueryChange}
        onLoadMore={loadMore}
        columns={columns}
        onReload={reload}
        onAddNew={
          hasPermission("tereo.organizations.write")
            ? () => setShowCreateModal(true)
            : undefined
        }
        emptyMessage={
          <ListEmpty
            onCreate={
              hasPermission("tereo.organizations.write")
                ? () => setShowCreateModal(true)
                : undefined
            }
            createLabel="Create organization"
          >
            No organizations found
          </ListEmpty>
        }
        onRowClick={(org) => navigate(`/auth-admin/organizations/${org.id}`)}
        hideSelectColumn
      />
      <CreateOrganizationModal
        show={showCreateModal}
        onCreate={() => {
          setShowCreateModal(false);
          reload();
        }}
        onClose={() => setShowCreateModal(false)}
      />
    </Page>
  );
};
