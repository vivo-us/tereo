import SendPasswordLinkButton from "@/features/auth-admin/components/users/buttons/SendPasswordLinkButton";
import InviteGuestModal from "@/features/auth-admin/components/organizations/modals/InviteGuestModal";
import ExtendGuestButton from "@/features/auth-admin/components/users/buttons/ExtendGuestButton";
import { UserStatusBadge } from "@/features/auth-admin/components/users/UserStatusBadge";
import useInfiniteGuests from "@/features/auth-admin/api/guests/useInfiniteGuests";
import type { GuestRow } from "@/features/auth-admin/api/guests/useInfiniteGuests";
import type { InfiniteScrollMenu, TableColumn } from "@kosmeo-ui/react";
import useAllOrganizations from "@/hooks/useAllOrganizations";
import { Page, Row, TableCellLink } from "@kosmeo-ui/react";
import { InfiniteList } from "@/components/InfiniteList";
import { ListEmpty } from "@/components/ListEmpty";
import { Link, useNavigate } from "react-router";
import { formatDate } from "@/utils/formatDate";
import { useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";

/**
 * Guests through the guest endpoints (tereo.users.guests.read), for guest managers
 * without tereo.users.read; core lists only the organizations they act in.
 */
export const GuestList = () => {
  const navigate = useNavigate();
  const { hasPermission, organizations } = useAuth();
  const {
    data,
    hasMore,
    isLoading,
    isLoadingMore,
    onQueryChange,
    loadMore,
    reload,
  } = useInfiniteGuests();
  const [showInvite, setShowInvite] = useState(false);

  const canReadUsers = hasPermission("tereo.users.read");
  const canWriteGuests = hasPermission("tereo.users.guests.write");
  // Core gives a guest who has set a password a new link only under
  // tereo.users.write.
  const canWriteUsers = hasPermission("tereo.users.write");
  // tereo.organizations.write invites into any organization; everyone else only
  // into one they belong to.
  const anyOrganization =
    hasPermission("tereo.organizations.write") &&
    hasPermission("tereo.organizations.read");
  const { data: allOrganizations } = useAllOrganizations({
    enabled: canWriteGuests && anyOrganization,
  });
  const inviteInto = anyOrganization
    ? (allOrganizations ?? [])
    : organizations.map(({ id, name }) => ({ id, name }));
  const canInvite =
    canWriteGuests && (anyOrganization || inviteInto.length > 0);
  const organizationNames = useMemo(
    () =>
      new Map(
        [...organizations, ...(allOrganizations ?? [])].map((o) => [
          o.id,
          o.name,
        ])
      ),
    [organizations, allOrganizations]
  );

  const columns: TableColumn<GuestRow>[] = useMemo(
    () => [
      {
        title: "Email",
        dataKey: "email",
        cellElement: (user) =>
          canReadUsers ? (
            <TableCellLink as={Link} to={`/auth-admin/users/${user.id}`}>
              {user.email}
            </TableCellLink>
          ) : (
            user.email
          ),
      },
      {
        title: "Name",
        dataKey: "name",
        cellElement: (user) => user.name || "-",
      },
      {
        title: "Organization",
        dataKey: "organizationId",
        cellElement: (user) =>
          user.organizationId
            ? (organizationNames.get(user.organizationId) ??
              user.organizationId)
            : "-",
      },
      {
        title: "Expires",
        dataKey: "expiresAt",
        cellElement: (user) =>
          user.expiresAt ? formatDate(user.expiresAt) : "-",
      },
      {
        title: "Status",
        dataKey: "status",
        width: "7rem",
        align: "center",
        cellElement: (user) => <UserStatusBadge user={user} />,
      },
      ...(canWriteGuests
        ? [
            {
              title: "Actions",
              width: "16rem",
              cellElement: (user: GuestRow) => (
                // Keeps clicks, the modals' included, off the row.
                <div onClick={(e) => e.stopPropagation()}>
                  <Row size="sm">
                    <ExtendGuestButton user={user} />
                    {(!user.hasPassword || canWriteUsers) && (
                      <SendPasswordLinkButton user={user} />
                    )}
                  </Row>
                </div>
              ),
            },
          ]
        : []),
    ],
    [canReadUsers, canWriteGuests, canWriteUsers, organizationNames]
  );

  const menu: InfiniteScrollMenu = useMemo(
    () => ({
      title: "Guests",
      titleAs: "h1",
      filters: [
        { type: "SEARCH", title: "Email", dataKey: "email" },
        {
          type: "SELECT",
          title: "Deactivated",
          dataKey: "isActive",
          options: [
            { id: "false", name: "Yes", selected: false },
            { id: "true", name: "No", selected: false },
          ],
        },
      ],
      sort: {
        sortDataKeys: [
          { dataKey: "email", displayName: "Email", selected: false },
          { dataKey: "createdAt", displayName: "Created", selected: false },
          { dataKey: "expiresAt", displayName: "Expires", selected: true },
        ],
        sortDirection: "asc",
      },
    }),
    []
  );

  return (
    <Page fillHeight maxWidth="none">
      <InfiniteList<GuestRow>
        menu={menu}
        data={data}
        hasMore={hasMore}
        isLoading={isLoading}
        isLoadingMore={isLoadingMore}
        onQueryChange={onQueryChange}
        onLoadMore={loadMore}
        columns={columns}
        onReload={reload}
        onAddNew={canInvite ? () => setShowInvite(true) : undefined}
        emptyMessage={
          <ListEmpty
            onCreate={canInvite ? () => setShowInvite(true) : undefined}
            createLabel="Invite guest"
          >
            No guests found
          </ListEmpty>
        }
        onRowClick={
          canReadUsers
            ? (u) => navigate(`/auth-admin/users/${u.id}`)
            : undefined
        }
        hideSelectColumn
      />
      <InviteGuestModal
        organizations={inviteInto}
        show={showInvite}
        onClose={() => setShowInvite(false)}
      />
    </Page>
  );
};
