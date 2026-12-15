import { useGroupAccess } from "@/features/auth-admin/components/groups/useGroupAuthority";
import { DevicesPanel } from "@/features/auth-admin/components/devices/DevicesPanel";
import useUserPermissions from "@/features/auth-admin/api/users/useUserPermissions";
import useUserTotpStatus from "@/features/auth-admin/api/users/useUserTotpStatus";
import SendVerificationEmailButton from "./buttons/SendVerificationEmailButton";
import useUserSessions from "@/features/auth-admin/api/users/useUserSessions";
import useUserGroups from "@/features/auth-admin/api/groups/useUserGroups";
import useUpdateUser from "@/features/auth-admin/api/users/useUpdateUser";
import RevokeAllSessionsButton from "./buttons/RevokeAllSessionsButton";
import useUserRoles from "@/features/auth-admin/api/users/useUserRoles";
import SendPasswordLinkButton from "./buttons/SendPasswordLinkButton";
import { UserStatusBadge, userTypeLabel } from "./UserStatusBadge";
import RevokeSessionButton from "./buttons/RevokeSessionButton";
import { UserConnectedAccounts } from "./UserConnectedAccounts";
import PromoteGuestButton from "./buttons/PromoteGuestButton";
import useUser from "@/features/auth-admin/api/users/useUser";
import { RateLimitField } from "@/components/RateLimitField";
import ManageRolesButton from "./buttons/ManageRolesButton";
import ExtendGuestButton from "./buttons/ExtendGuestButton";
import ReleaseScimButton from "./buttons/ReleaseScimButton";
import "@/features/auth-admin/components/groups/styles.css";
import UnlinkScimButton from "./buttons/UnlinkScimButton";
import ResetTotpButton from "./buttons/ResetTotpButton";
import useDocumentTitle from "@/hooks/useDocumentTitle";
import EditUserButton from "./buttons/EditUserButton";
import { PageHeader } from "@/components/PageHeader";
import { UserReportsCard } from "./UserReportsCard";
import { formatDateTime } from "@/utils/formatDate";
import { Link, useParams } from "react-router";
import useSettings from "@/hooks/useSettings";
import { useAuth } from "@/lib/auth";
import { etagOf } from "@/lib/etag";
import "./sessions.css";
import type {
  ScimExclusion,
  UserDetail as UserDetailData,
  UserManager,
} from "@/features/auth-admin/api/users/types";
import {
  Alert,
  Badge,
  BorderedSection,
  Button,
  Card,
  Centered,
  Col,
  EmptyState,
  ListCard,
  Page,
  Row,
  SectionHeader,
  Spinner,
  TagCard,
} from "@kosmeo-ui/react";

const ManagedNotice = ({
  manager,
  user,
  canUnlink,
}: {
  manager: UserManager;
  user: UserDetailData;
  canUnlink: boolean;
}) => {
  if (manager.kind === "scim") {
    return (
      <Alert variant="secondary">
        Managed by SCIM:{" "}
        <Link to={`/identity-providers/${manager.id}`} className="k-link">
          {manager.name}
        </Link>{" "}
        creates and updates this user, so its name and email cannot be edited
        here. Unlink it to take over.{" "}
        {canUnlink && (
          <UnlinkScimButton
            userId={user.id}
            email={user.email}
            providerName={manager.name}
          />
        )}
      </Alert>
    );
  }
  if (manager.kind === "system") {
    return (
      <Alert variant="secondary">
        Core&apos;s own system user. Core manages it, so it cannot be edited
        here.
      </Alert>
    );
  }
  const section = manager.kind === "integration" ? "integrations" : "services";
  return (
    <Alert variant="secondary">
      The account of the {manager.kind}{" "}
      <Link to={`/${section}/${manager.id}`} className="k-link">
        {manager.name}
      </Link>
      . Its status, roles and secret are managed there.
    </Alert>
  );
};

const ScimExcludedNotice = ({
  user,
  exclusion,
  canRelease,
}: {
  user: UserDetailData;
  exclusion: ScimExclusion;
  canRelease: boolean;
}) => (
  <Alert variant="secondary">
    Excluded from SCIM ({exclusion.name}). An admin unlinked this user, so the
    provider can neither update nor sign in as them.{" "}
    {canRelease && (
      <ReleaseScimButton
        userId={user.id}
        etag={etagOf(user)}
        email={user.email}
        providerName={exclusion.name}
      />
    )}
  </Alert>
);

export const UserDetail = () => {
  const { userId } = useParams<{ userId: string }>();

  const id = userId ?? "";
  const { hasPermission } = useAuth();
  // Core's /admin/users/:id routes: PATCH, PUT roles and TOTP reset need
  // tereo.users.write; revoking sessions and disabling TOTP need tereo.users.delete.
  const canWrite = hasPermission("tereo.users.write");
  const canDelete = hasPermission("tereo.users.delete");
  const canWriteGuests = hasPermission("tereo.users.guests.write");
  const canReadDevices = hasPermission("tereo.devices.read");
  const { canRead: canReadGroup } = useGroupAccess();

  const canReadSettings = hasPermission("tereo.settings.read");

  const { data: user, isLoading: userLoading } = useUser(id);
  const { data: settings } = useSettings({ enabled: canReadSettings });
  const updateUser = useUpdateUser();
  const { data: rolesData } = useUserRoles(id);
  const { data: groups } = useUserGroups(id);
  const { data: permissionsData } = useUserPermissions(id);
  const sessionsQuery = useUserSessions(id);
  const { data: totpStatus } = useUserTotpStatus(id);

  useDocumentTitle(user?.name || user?.email);

  if (userLoading) {
    return (
      <Page padded fillHeight>
        <Centered>
          <Spinner size="lg" />
        </Centered>
      </Page>
    );
  }

  if (!user) {
    return (
      <Page padded fillHeight>
        <EmptyState layout="block">User not found</EmptyState>
      </Page>
    );
  }

  // Core refuses to update, re-role, reset 2FA for or invite these accounts.
  // A SCIM-managed user keeps its status and roles here; only its name and
  // email are the provider's (the edit form disables them).
  const editable =
    canWrite && (!user.managedBy || user.managedBy.kind === "scim");
  const isGuest = user.userType === "guest";

  return (
    <Page padded fillHeight>
      <PageHeader
        title={user.email}
        subtitle={`User ID: ${user.id}`}
        actions={[
          ...(isGuest && canWriteGuests
            ? [
                <ExtendGuestButton key="extend" user={user} />,
                // A guest who has set a password gets a new link only
                // under tereo.users.write.
                ...(!user.hasPassword || canWrite
                  ? [<SendPasswordLinkButton key="link" user={user} />]
                  : []),
                ...(canWrite
                  ? [<PromoteGuestButton key="promote" user={user} />]
                  : []),
              ]
            : []),
          ...(editable &&
          user.userType !== "service_account" &&
          user.userType !== "device" &&
          !user.emailVerified
            ? [<SendVerificationEmailButton key="verify" userId={id} />]
            : []),
          ...(editable
            ? [
                // Users are deactivated (Edit → Status), never deleted.
                <EditUserButton key="edit" user={user} />,
                <ManageRolesButton key="roles" userId={id} />,
              ]
            : []),
        ]}
      />
      {user.managedBy && (
        <ManagedNotice
          manager={user.managedBy}
          user={user}
          canUnlink={canWrite}
        />
      )}
      {user.scimExcluded && (
        <ScimExcludedNotice
          user={user}
          exclusion={user.scimExcluded}
          // Core also needs a global admin: it hands the account back.
          canRelease={canWrite && hasPermission("tereo.admin")}
        />
      )}
      <Row>
        <Col>
          <ListCard
            listTitle="User Details"
            items={[
              { label: "Email", value: user.email },
              { label: "Name", value: user.name || "-" },
              { label: "Type", value: userTypeLabel(user.userType) },
              {
                label: "Status",
                value: <UserStatusBadge user={user} />,
              },
              ...(user.userType !== "service_account" &&
              user.userType !== "device"
                ? [
                    {
                      label: "Email status",
                      value: (
                        <Badge
                          size="sm"
                          subtle={true}
                          variant={user.emailVerified ? "success" : "warning"}
                        >
                          {user.emailVerified ? "Verified" : "Unverified"}
                        </Badge>
                      ),
                    },
                  ]
                : []),
              ...(isGuest && user.expiresAt
                ? [
                    {
                      label: "Access expires",
                      value: formatDateTime(user.expiresAt),
                    },
                  ]
                : []),
              ...(user.passwordChangeRequired
                ? [
                    {
                      label: "Password",
                      value: (
                        <Badge size="sm" subtle={true} variant="warning">
                          Must change at next sign-in
                        </Badge>
                      ),
                    },
                  ]
                : []),
              ...(user.userType === "human" && !user.hasPassword
                ? [
                    {
                      label: "Password",
                      value: (
                        <Badge size="sm" subtle={true} variant="warning">
                          No password
                        </Badge>
                      ),
                    },
                  ]
                : []),
              {
                label: "Created",
                value: formatDateTime(user.createdAt),
              },
              {
                label: "Updated",
                value: formatDateTime(user.updatedAt),
              },
            ]}
          />
          <Card>
            <h3>Rate limit</h3>
            <RateLimitField
              value={user.rateLimitPerSecond}
              readOnly={!editable}
              preAuthLimit={settings?.rateLimits?.preAuthPerSecond}
              onSave={async (rateLimitPerSecond) => {
                // The field resets whenever the limit read changes, so the
                // version shown is the one it edits.
                await updateUser.mutateAsync({
                  id,
                  etag: etagOf(user),
                  updateData: { rateLimitPerSecond },
                });
              }}
            />
          </Card>
          {canReadDevices && user.userType === "human" && (
            <Card>
              <DevicesPanel
                scope="admin"
                filter={{ "filter[ownerUserId]": id }}
                showOwner={false}
                canWrite={hasPermission("tereo.devices.write")}
              />
            </Card>
          )}
          <Card>
            <SectionHeader
              title="Active Sessions"
              actions={
                canDelete ? <RevokeAllSessionsButton userId={id} /> : undefined
              }
            />
            {sessionsQuery.rows.length ? (
              <ul className="t-sessions-list">
                {sessionsQuery.rows.map((session) => (
                  <li
                    key={session.id}
                    className={
                      session.isCurrent ? "t-session-current" : undefined
                    }
                  >
                    <BorderedSection>
                      <div className="t-session-header">
                        <div>
                          <div className="t-session-client">
                            {session.clientName}
                            {session.isCurrent && (
                              <Badge size="sm">Current</Badge>
                            )}
                          </div>
                          <Col size="sm">
                            <span>
                              Created:
                              {formatDateTime(session.createdAt)}
                            </span>
                            <span>
                              Expires:
                              {formatDateTime(session.expiresAt)}
                            </span>
                          </Col>
                        </div>
                        {!session.isCurrent && canDelete && (
                          <RevokeSessionButton userId={id} session={session} />
                        )}
                      </div>
                      {session.scopes.length > 0 && (
                        <div className="t-session-scopes">
                          {session.scopes.map((scope) => (
                            <Badge key={scope} size="sm" variant="secondary">
                              {scope}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </BorderedSection>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState>No active sessions</EmptyState>
            )}
            {sessionsQuery.hasNextPage && (
              <Button
                variant="secondary"
                size="sm"
                isLoading={sessionsQuery.isFetchingNextPage}
                onClick={() => sessionsQuery.fetchNextPage()}
              >
                Load more
              </Button>
            )}
          </Card>
        </Col>
        <Col>
          <ListCard
            listTitle="Two-Factor Authentication"
            items={[
              {
                label: "Status",
                value: totpStatus ? (
                  <Badge
                    size="sm"
                    subtle={true}
                    variant={totpStatus.totpEnabled ? "success" : "danger"}
                  >
                    {totpStatus.totpEnabled ? "Enabled" : "Not Enabled"}
                  </Badge>
                ) : (
                  <Spinner size="sm" />
                ),
              },
              ...(totpStatus &&
              totpStatus.totpEnabled &&
              totpStatus.totpEnabledAt
                ? [
                    {
                      label: "Enabled On",
                      value: formatDateTime(totpStatus.totpEnabledAt),
                    },
                  ]
                : []),
              ...(totpStatus && totpStatus.totpEnabled
                ? [
                    {
                      label: "Recovery Codes",
                      value: (
                        <>
                          {totpStatus.recoveryCodesRemaining} remaining
                          {totpStatus.recoveryCodesRemaining <= 2 && (
                            <Alert variant="warning" size="sm">
                              Low - the user can regenerate them
                            </Alert>
                          )}
                        </>
                      ),
                    },
                  ]
                : []),
              {
                label: "Required",
                value: totpStatus ? (
                  totpStatus.totpRequired ? (
                    "Yes"
                  ) : (
                    "No"
                  )
                ) : (
                  <Spinner size="sm" />
                ),
              },
            ]}
            footerButtons={
              totpStatus?.totpEnabled && editable ? (
                <Row>
                  <ResetTotpButton user={user} />
                </Row>
              ) : null
            }
          />
          {user.userType === "human" &&
            (!user.managedBy || user.managedBy.kind === "scim") && (
              <UserConnectedAccounts userId={id} email={user.email} />
            )}
          <Card>
            <SectionHeader title="Roles" />
            {rolesData?.roles.length ||
            rolesData?.groupRoles?.length ||
            rolesData?.orgGroupRoles?.length ? (
              <div className="t-role-chips">
                {rolesData?.roles.map((r) => (
                  <Badge key={`direct-${r.id}`} variant="primary">
                    {r.displayName} <span className="t-role-via">direct</span>
                  </Badge>
                ))}
                {rolesData?.groupRoles?.map((r) => (
                  <Badge key={`${r.group.id}-${r.id}`} variant="secondary">
                    {r.displayName}{" "}
                    <span className="t-role-via">via {r.group.name}</span>
                  </Badge>
                ))}
                {rolesData?.orgGroupRoles?.map((r) => (
                  <Badge key={`${r.group.id}-${r.id}`} variant="secondary">
                    {r.displayName}{" "}
                    <span className="t-role-via">
                      via {r.group.name}, in {r.organization.name} only
                    </span>
                  </Badge>
                ))}
              </div>
            ) : (
              <EmptyState>No roles assigned</EmptyState>
            )}
          </Card>
          <Card>
            <SectionHeader title="Groups" />
            {groups?.length ? (
              <div className="t-role-chips">
                {groups.map((g) => (
                  <Badge key={g.id} variant="secondary">
                    {canReadGroup(g) ? (
                      <Link
                        to={`/auth-admin/groups/${g.id}`}
                        className="k-link"
                      >
                        {g.name}
                      </Link>
                    ) : (
                      g.name
                    )}
                    {g.organization && (
                      <span className="t-role-via">
                        {" "}
                        ({g.organization.name})
                      </span>
                    )}
                    {g.archivedAt && (
                      <span className="t-role-via"> archived</span>
                    )}
                  </Badge>
                ))}
              </div>
            ) : (
              <EmptyState>Not in any group</EmptyState>
            )}
          </Card>
          <UserReportsCard user={user} />
          <TagCard
            title="Permissions"
            emptyText="No permissions"
            tags={permissionsData?.permissions.map((p) => p) || []}
            color="secondary"
          />
        </Col>
      </Row>
    </Page>
  );
};
