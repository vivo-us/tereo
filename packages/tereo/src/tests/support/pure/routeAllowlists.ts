import type { RouteMethod } from "./staticRoutes.js";

export type Allowlist = ReadonlyArray<readonly [RouteMethod, string, string]>;

/**
 * Routes that take no bearer token: open by design, or authenticated by
 * another credential (client credentials, a login session, a signature, a
 * share token). Neither the 401 nor the 403 case runs for them.
 */
export const PUBLIC: Allowlist = [
  [
    "post",
    "/oauth/device-authorization",
    "RFC 8628 device authorization: a public enrolment client and a DPoP proof, not a bearer token",
  ],
  [
    "post",
    "/oauth/register",
    "RFC 7591 registration with a DPoP-bound initial access token, not a bearer token",
  ],
  ...(["get", "put", "delete"] as const).map(
    (method) =>
      [
        method,
        "/oauth/register/:clientId",
        "RFC 7592 client management with a DPoP-bound registration access token, not a bearer token",
      ] as const
  ),
  [
    "get",
    "/scim/v2/ServiceProviderConfig",
    "SCIM connection token, not a bearer access token",
  ],
  [
    "get",
    "/scim/v2/ResourceTypes",
    "SCIM connection token, not a bearer access token",
  ],
  [
    "get",
    "/scim/v2/Schemas",
    "SCIM connection token, not a bearer access token",
  ],
  ["get", "/scim/v2/Users", "SCIM connection token, not a bearer access token"],
  [
    "post",
    "/scim/v2/Users",
    "SCIM connection token, not a bearer access token",
  ],
  [
    "get",
    "/scim/v2/Users/:id",
    "SCIM connection token, not a bearer access token",
  ],
  [
    "put",
    "/scim/v2/Users/:id",
    "SCIM connection token, not a bearer access token",
  ],
  [
    "patch",
    "/scim/v2/Users/:id",
    "SCIM connection token, not a bearer access token",
  ],
  [
    "delete",
    "/scim/v2/Users/:id",
    "SCIM connection token, not a bearer access token",
  ],
  [
    "get",
    "/scim/v2/Groups",
    "SCIM connection token, not a bearer access token",
  ],
  [
    "post",
    "/scim/v2/Groups",
    "SCIM connection token, not a bearer access token",
  ],
  [
    "get",
    "/scim/v2/Groups/:id",
    "SCIM connection token, not a bearer access token",
  ],
  [
    "put",
    "/scim/v2/Groups/:id",
    "SCIM connection token, not a bearer access token",
  ],
  [
    "patch",
    "/scim/v2/Groups/:id",
    "SCIM connection token, not a bearer access token",
  ],
  [
    "delete",
    "/scim/v2/Groups/:id",
    "SCIM connection token, not a bearer access token",
  ],
  ["get", "/health", "Dependency health; monitors send no token"],
  ["get", "/health/live", "Liveness probe; orchestrators send no token"],
  [
    "get",
    "/health/ready",
    "Readiness probe; load balancers and orchestrators send no token",
  ],
  [
    "get",
    "/.well-known/oauth-authorization-server",
    "OAuth server metadata (RFC 8414), read before a client holds a token",
  ],
  [
    "get",
    "/.well-known/openid-configuration",
    "OIDC discovery document, read before a client holds a token",
  ],
  [
    "get",
    "/.well-known/jwks.json",
    "Public signing keys that relying parties verify tokens with",
  ],
  [
    "get",
    "/oauth/branding",
    "Sign-in pages read branding before the user has a token",
  ],
  [
    "get",
    "/oauth/branding/assets/:file",
    "Branding images load on sign-in pages before the user has a token",
  ],
  [
    "get",
    "/oauth/authorize",
    "Starts the browser login; the user has no token yet",
  ],
  [
    "post",
    "/oauth/authorize",
    "Takes the login form's email and password; the user has no token yet",
  ],
  [
    "post",
    "/oauth/token",
    "OAuth token endpoint authenticates the client and the grant, not a bearer token",
  ],
  [
    "post",
    "/oauth/introspect",
    "Token introspection (RFC 7662) authenticates the calling client, not a bearer token",
  ],
  [
    "post",
    "/oauth/revoke",
    "Token revocation (RFC 7009) authenticates the calling client, not a bearer token",
  ],
  [
    "post",
    "/oauth/check-permission",
    "Authenticates the calling app service by its client credentials, not a bearer token",
  ],
  [
    "post",
    "/oauth/check-permission/batch",
    "Authenticates the calling app service by its client credentials, not a bearer token",
  ],
  [
    "get",
    "/oauth/consent",
    "Consent screen during login, keyed by the login session in the query",
  ],
  [
    "post",
    "/oauth/consent",
    "Consent decision during login, keyed by the login session token in the body",
  ],
  [
    "get",
    "/oauth/org-select",
    "Organization choice during login, keyed by the login session in the query",
  ],
  [
    "post",
    "/oauth/org-select/submit",
    "Organization choice during login, keyed by the login session token in the body",
  ],
  [
    "post",
    "/oauth/totp/verify",
    "Second login factor, keyed by the login session token",
  ],
  [
    "post",
    "/oauth/totp/recovery",
    "Recovery-code login factor, keyed by the login session token",
  ],
  [
    "post",
    "/oauth/totp/setup",
    "TOTP enrolment forced during login, keyed by the setup grant the login issued",
  ],
  [
    "post",
    "/oauth/totp/setup/verify",
    "Confirms TOTP enrolment during login with its setup token",
  ],
  [
    "post",
    "/oauth/password-change",
    "Forced password change during login, keyed by the change grant the login issued",
  ],
  [
    "get",
    "/oauth/end-session",
    "OIDC RP-initiated logout, identified by id_token_hint or client_id and the session cookie",
  ],
  [
    "post",
    "/oauth/end-session",
    "OIDC RP-initiated logout, identified by id_token_hint or client_id and the session cookie",
  ],
  [
    "get",
    "/oauth/end-session/confirm",
    "Confirms a logout with the confirm_token /oauth/end-session issued",
  ],
  [
    "post",
    "/oauth/end-session/confirm",
    "Confirms a logout with the confirm_token /oauth/end-session issued",
  ],
  [
    "get",
    "/oauth/upstream/providers",
    "Lists upstream identity providers for the login page, before sign-in",
  ],
  [
    "get",
    "/oauth/upstream/:slug/start",
    "Starts sign-in through an upstream identity provider; the user has no token yet",
  ],
  [
    "get",
    "/oauth/upstream/:slug/callback",
    "Upstream provider's redirect back, authenticated by its state and code",
  ],
  [
    "get",
    "/v1/setup/status",
    "Tells the admin UI whether to show first-run setup, before any user exists",
  ],
  [
    "post",
    "/v1/setup",
    "Creates the first admin; the setup token is the credential (404 once setup is done)",
  ],
  [
    "post",
    "/v1/password-setup/inspect",
    "Shows who a password setup link is for; the link's token is the credential (404 when unusable)",
  ],
  [
    "post",
    "/v1/organization-invites/inspect",
    "Shows what an invitation link is for; the link's token is the credential (404 when unusable)",
  ],
  [
    "post",
    "/v1/organization-invites/accept",
    "Accepts from an invitation link: signed in (a bearer token is optional) or creating the account; the link's token is the credential",
  ],
  [
    "post",
    "/v1/organization-invites/decline",
    "Declines from an invitation link; the link's token is the credential, a bearer token is optional",
  ],
  [
    "get",
    "/v1/password-reset/status",
    "Tells the sign-in page whether reset emails can be sent; before any sign-in",
  ],
  [
    "post",
    "/v1/password-reset",
    "Asks for a reset link by email; always 202, the address is the only input and the link goes to its owner",
  ],
  [
    "post",
    "/v1/email-verification/inspect",
    "Shows which address a verify link confirms; the link's token is the credential (404 when unusable)",
  ],
  [
    "post",
    "/v1/email-verification",
    "Confirms an address from a verify link; the link's token is the credential (404 when unusable)",
  ],
  [
    "post",
    "/v1/password-setup",
    "Sets a password from a setup link; the link's token is the credential (404 when unusable)",
  ],
  [
    "get",
    "/v1/files/signed/objects/:bucket/by-id/:id",
    "Presigned download, authenticated by the HMAC signature in its query",
  ],
  [
    "head",
    "/v1/files/signed/objects/:bucket/by-id/:id",
    "Presigned metadata probe, authenticated by the HMAC signature in its query",
  ],
  [
    "put",
    "/v1/files/signed/objects/:bucket/by-id/:id",
    "Presigned upload, authenticated by the HMAC signature in its query",
  ],
  [
    "get",
    "/v1/files/signed/archives/:id",
    "Presigned archive download, authenticated by the HMAC signature in its query",
  ],
  [
    "head",
    "/v1/files/signed/archives/:id",
    "Presigned archive probe, authenticated by the HMAC signature in its query",
  ],
  [
    "get",
    "/v1/files/shared/:token",
    "Share link, authenticated by its token in the path and its password if set",
  ],
  [
    "head",
    "/v1/files/shared/:token",
    "Share link probe, authenticated by its token in the path and its password if set",
  ],
  [
    "get",
    "/v1/files/shared/:token/:filename",
    "Share link with a filename, authenticated by its token in the path",
  ],
  [
    "head",
    "/v1/files/shared/:token/:filename",
    "Share link probe with a filename, authenticated by its token in the path",
  ],
  [
    "post",
    "/v1/files/shared/:token/unlock",
    "Exchanges a share's password for access, keyed by the share token in the path",
  ],
];

/**
 * Routes any signed-in user may call about themselves: a token with no
 * permissions passes, so only the 401 case runs. Some still answer 403 (a
 * recent login or the core UI client is required), which says nothing about
 * permissions.
 */
export const SIGNED_IN_ONLY: Allowlist = [
  [
    "get",
    "/oauth/userinfo",
    "OIDC userinfo returns the caller's own claims to any valid access token",
  ],
  [
    "post",
    "/oauth/userinfo",
    "OIDC userinfo returns the caller's own claims to any valid access token",
  ],
  ["get", "/v1/account/me", "The caller's own profile"],
  ["post", "/v1/account/password", "Changes the caller's own password"],
  [
    "post",
    "/v1/account/email-verification",
    "Emails the caller a link confirming their own address",
  ],
  ["get", "/v1/account/organizations", "Organizations the caller belongs to"],
  [
    "get",
    "/v1/account/organization-invites",
    "Invitations addressed to the caller's own email",
  ],
  [
    "post",
    "/v1/account/organization-invites/:inviteId/accept",
    "Accepts an invitation addressed to the caller's own email",
  ],
  [
    "post",
    "/v1/account/organization-invites/:inviteId/decline",
    "Declines an invitation addressed to the caller's own email",
  ],
  ["get", "/v1/account/totp", "The caller's own TOTP status"],
  [
    "delete",
    "/v1/account/totp",
    "Disables the caller's own TOTP; needs a recent login, not a permission",
  ],
  [
    "post",
    "/v1/account/totp/setup",
    "Starts the caller's own TOTP enrolment; needs a recent login, not a permission",
  ],
  [
    "post",
    "/v1/account/totp/setup/verify",
    "Confirms the caller's own TOTP enrolment",
  ],
  [
    "post",
    "/v1/account/totp/recovery-codes",
    "Regenerates the caller's own recovery codes; needs a recent login, not a permission",
  ],
  ["post", "/v1/account/photo", "Uploads the caller's own profile photo"],
  ["delete", "/v1/account/photo", "Removes the caller's own profile photo"],
  ["get", "/v1/account/sessions", "The caller's own sessions"],
  ["get", "/v1/account/devices", "The devices the caller owns"],
  ["get", "/v1/account/devices/:deviceId", "A device the caller owns"],
  [
    "patch",
    "/v1/account/devices/:deviceId",
    "Renames a device the caller owns",
  ],
  [
    "post",
    "/v1/account/devices/:deviceId/revoke",
    "Revokes a device the caller owns",
  ],
  [
    "get",
    "/v1/account/device-approvals/:userCode",
    "A device's enrolment request, by the code it shows; what the caller may enrol is decided per organization",
  ],
  [
    "post",
    "/v1/account/device-approvals/:userCode/approve",
    "Approves a device's enrolment: membership, the service's enrolPermission, or the organization's owner or admin tier decide",
  ],
  [
    "post",
    "/v1/account/device-approvals/:userCode/deny",
    "Denies a device's enrolment request, by the code it shows",
  ],
  ["delete", "/v1/account/sessions", "Revokes the caller's own sessions"],
  [
    "delete",
    "/v1/account/sessions/:sessionId",
    "Revokes one of the caller's own sessions",
  ],
  [
    "get",
    "/v1/account/identities",
    "The caller's own linked upstream identities",
  ],
  [
    "post",
    "/v1/account/identities",
    "Links an upstream identity to the caller; needs a recent login, not a permission",
  ],
  [
    "delete",
    "/v1/account/identities/:id",
    "Unlinks one of the caller's own upstream identities; needs a recent login",
  ],
  [
    "get",
    "/v1/account/service",
    "The service the caller's service-account user belongs to",
  ],
];

/**
 * Routes that authorize in their controller, not with `requirePermission`:
 * their 403 for a token without permissions comes from a check on the
 * resource (organization membership, a bucket grant) or on one of several
 * permissions. Only the status is asserted for them. Each one's OpenAPI
 * operation names the permission or grant in its Required permissions block.
 */
export const RESOURCE_SCOPED: Allowlist = [
  [
    "get",
    "/v1/admin/devices",
    "tereo.devices.read, or filter[organizationId] naming an organization whose owner or admin the caller is",
  ],
  [
    "get",
    "/v1/admin/devices/:deviceId",
    "tereo.devices.read (tereo.devices.write to change), or the owner or admin tier of the device's organization; a device the caller may not see is a 404",
  ],
  [
    "patch",
    "/v1/admin/devices/:deviceId",
    "tereo.devices.read (tereo.devices.write to change), or the owner or admin tier of the device's organization; a device the caller may not see is a 404",
  ],
  [
    "post",
    "/v1/admin/devices/:deviceId/revoke",
    "tereo.devices.read (tereo.devices.write to change), or the owner or admin tier of the device's organization; a device the caller may not see is a 404",
  ],
  [
    "post",
    "/v1/admin/devices/:deviceId/move",
    "tereo.devices.read (tereo.devices.write to change), or the owner or admin tier of the device's organization; a device the caller may not see is a 404",
  ],
  [
    "post",
    "/v1/admin/devices/:deviceId/require-reenrolment",
    "tereo.devices.read (tereo.devices.write to change), or the owner or admin tier of the device's organization; a device the caller may not see is a 404",
  ],
  [
    "get",
    "/v1/files/buckets/:name/my-permissions",
    "The caller's own access to the bucket; any grant on it, no role permission",
  ],
  [
    "get",
    "/v1/files/buckets/:name/objects",
    "Bucket read access (tereo.files.admin, or the role permission plus a grant on the bucket); a missing bucket is refused like an inaccessible one",
  ],
  [
    "get",
    "/v1/files/buckets/:name/objects/prefixes",
    "Bucket read access (tereo.files.admin, or the role permission plus a grant on the bucket); a missing bucket is refused like an inaccessible one",
  ],
  [
    "get",
    "/v1/files/buckets/:name/objects/*objectKey",
    "Bucket read access (tereo.files.admin, or the role permission plus a grant on the bucket); a missing bucket is refused like an inaccessible one",
  ],
  [
    "head",
    "/v1/files/buckets/:name/objects/*objectKey",
    "Bucket read access (tereo.files.admin, or the role permission plus a grant on the bucket); a missing bucket is refused like an inaccessible one",
  ],
  [
    "get",
    "/v1/files/buckets/:name/objects/by-key/*objectKey",
    "Bucket read access (tereo.files.admin, or the role permission plus a grant on the bucket); a missing bucket is refused like an inaccessible one",
  ],
  [
    "get",
    "/v1/files/buckets/:name/objects/by-id/:id",
    "Bucket read access (tereo.files.admin, or the role permission plus a grant on the bucket); a missing bucket is refused like an inaccessible one",
  ],
  [
    "get",
    "/v1/files/buckets/:name/objects/by-id/:id/versions",
    "Bucket read access (tereo.files.admin, or the role permission plus a grant on the bucket); a missing bucket is refused like an inaccessible one",
  ],
  [
    "get",
    "/v1/files/buckets/:name/objects/by-id/:id/versions/:versionId",
    "Bucket read access (tereo.files.admin, or the role permission plus a grant on the bucket); a missing bucket is refused like an inaccessible one",
  ],
  [
    "get",
    "/v1/files/buckets/:name/objects/by-id/:id/versions/:versionId/download",
    "Bucket read access (tereo.files.admin, or the role permission plus a grant on the bucket); a missing bucket is refused like an inaccessible one",
  ],
  [
    "get",
    "/v1/admin/groups",
    "tereo.groups.read, or without it an admin or owner of the organization named by organizationId; a caller with neither is refused",
  ],
  [
    "post",
    "/v1/admin/groups",
    "tereo.groups.write, or for a group in organizationId an admin or owner of that organization; a caller with neither is refused",
  ],
  [
    "get",
    "/v1/admin/groups/:id",
    "tereo.groups.read, or for an organization's group an admin or owner of its organization; a missing group is refused like an inaccessible one",
  ],
  [
    "patch",
    "/v1/admin/groups/:id",
    "tereo.groups.write, or for an organization's group an admin or owner of its organization; a missing group is refused like an inaccessible one",
  ],
  [
    "post",
    "/v1/admin/groups/:id/archive",
    "tereo.groups.archive, or for an organization's group an admin or owner of its organization; a missing group is refused like an inaccessible one",
  ],
  [
    "post",
    "/v1/admin/groups/:id/restore",
    "tereo.groups.archive, or for an organization's group an admin or owner of its organization; a missing group is refused like an inaccessible one",
  ],
  [
    "get",
    "/v1/admin/groups/:id/members",
    "tereo.groups.read, or for an organization's group an admin or owner of its organization; a missing group is refused like an inaccessible one",
  ],
  [
    "post",
    "/v1/admin/groups/:id/members",
    "tereo.groups.write, or for an organization's group an admin or owner of its organization; a missing group is refused like an inaccessible one",
  ],
  [
    "delete",
    "/v1/admin/groups/:id/members/:userId",
    "tereo.groups.write, or for an organization's group an admin or owner of its organization; a missing group is refused like an inaccessible one",
  ],
  [
    "get",
    "/v1/admin/groups/:id/roles",
    "tereo.groups.read, or for an organization's group an admin or owner of its organization; a missing group is refused like an inaccessible one",
  ],
  [
    "put",
    "/v1/admin/groups/:id/roles",
    "tereo.groups.write, or for an organization's group an admin or owner of its organization; a missing group is refused like an inaccessible one",
  ],
  [
    "delete",
    "/v1/admin/groups/:id/scim",
    "tereo.groups.write, or for an organization's group an admin or owner of its organization; a missing group is refused like an inaccessible one",
  ],
  [
    "get",
    "/v1/admin/groups/:id/scim/skipped-members",
    "tereo.groups.read, or for an organization's group an admin or owner of its organization; a missing group is refused like an inaccessible one",
  ],
  [
    "get",
    "/v1/notifications/:id",
    "One of two permissions, which requirePermission cannot express: tereo.notifications.write for the caller's own notifications, tereo.notifications.deliveries.read for any",
  ],
  [
    "get",
    "/v1/admin/organizations/:id",
    "requireOrgMember: tereo.organizations.read bypasses it, otherwise the caller must be a member of :id",
  ],
  [
    "patch",
    "/v1/admin/organizations/:id",
    "requireOrgMember: tereo.organizations.read bypasses it, otherwise the caller must be a member of :id",
  ],
  [
    "post",
    "/v1/admin/organizations/:id/archive",
    "requireOrgMember: tereo.organizations.read bypasses it, otherwise the caller must be a member of :id",
  ],
  [
    "post",
    "/v1/admin/organizations/:id/restore",
    "requireOrgMember: tereo.organizations.read bypasses it, otherwise the caller must be a member of :id",
  ],
  [
    "get",
    "/v1/admin/organizations/:id/members",
    "requireOrgMember: tereo.organizations.read bypasses it, otherwise the caller must be a member of :id",
  ],
  [
    "post",
    "/v1/admin/organizations/:id/members",
    "requireOrgMember: tereo.organizations.read bypasses it, otherwise the caller must be a member of :id",
  ],
  [
    "patch",
    "/v1/admin/organizations/:id/members/:userId",
    "requireOrgMember: tereo.organizations.read bypasses it, otherwise the caller must be a member of :id",
  ],
  [
    "delete",
    "/v1/admin/organizations/:id/members/:userId",
    "requireOrgMember: tereo.organizations.read bypasses it, otherwise the caller must be a member of :id",
  ],
  [
    "get",
    "/v1/admin/organizations/:id/members/:userId/roles",
    "requireOrgMember: tereo.organizations.read bypasses it, otherwise the caller must be a member of :id",
  ],
  [
    "put",
    "/v1/admin/organizations/:id/members/:userId/roles",
    "requireOrgMember: tereo.organizations.read bypasses it, otherwise the caller must be a member of :id",
  ],
  [
    "get",
    "/v1/admin/organizations/:id/invites",
    "requireOrgRole: tereo.organizations.write bypasses it, otherwise the caller must be an owner or admin of an active :id",
  ],
  [
    "post",
    "/v1/admin/organizations/:id/invites",
    "requireOrgRole: tereo.organizations.write bypasses it, otherwise the caller must be an owner or admin of an active :id",
  ],
  [
    "get",
    "/v1/admin/organizations/:id/invites/:inviteId",
    "requireOrgRole: tereo.organizations.write bypasses it, otherwise the caller must be an owner or admin of an active :id",
  ],
  [
    "post",
    "/v1/admin/organizations/:id/invites/:inviteId/revoke",
    "requireOrgRole: tereo.organizations.write bypasses it, otherwise the caller must be an owner or admin of an active :id",
  ],
  [
    "post",
    "/v1/admin/organizations/:id/invites/:inviteId/resend",
    "requireOrgRole: tereo.organizations.write bypasses it, otherwise the caller must be an owner or admin of an active :id",
  ],
];

/**
 * Endpoints of a published protocol. Their requests and responses follow the
 * RFC, not core's own conventions: no `Idempotency-Key`, no required
 * `If-Match`, no change to their error bodies (vivo-coding-standards 5.15,
 * "Standard protocols"). Every convention test skips them through this list.
 */
export const PROTOCOL: Allowlist = [
  ["get", "/.well-known/oauth-authorization-server", "RFC 8414 §3"],
  ["get", "/.well-known/openid-configuration", "OpenID Connect Discovery §4"],
  ["get", "/.well-known/jwks.json", "RFC 7517 §5"],
  ["get", "/oauth/authorize", "RFC 6749 §3.1"],
  ["post", "/oauth/authorize", "RFC 6749 §3.1"],
  ["post", "/oauth/token", "RFC 6749 §3.2"],
  ["post", "/oauth/introspect", "RFC 7662 §2"],
  ["post", "/oauth/revoke", "RFC 7009 §2"],
  ["post", "/oauth/device-authorization", "RFC 8628 §3.1"],
  ["post", "/oauth/register", "RFC 7591 §3"],
  ["get", "/oauth/register/:clientId", "RFC 7592 §2.1"],
  ["put", "/oauth/register/:clientId", "RFC 7592 §2.2"],
  ["delete", "/oauth/register/:clientId", "RFC 7592 §2.3"],
  ["get", "/oauth/userinfo", "OpenID Connect Core §5.3"],
  ["post", "/oauth/userinfo", "OpenID Connect Core §5.3"],
  ["get", "/oauth/end-session", "OpenID Connect RP-Initiated Logout §2"],
  ["post", "/oauth/end-session", "OpenID Connect RP-Initiated Logout §2"],
  ["get", "/scim/v2/ServiceProviderConfig", "RFC 7644 §4"],
  ["get", "/scim/v2/ResourceTypes", "RFC 7644 §4"],
  ["get", "/scim/v2/Schemas", "RFC 7644 §4"],
  ["get", "/scim/v2/Users", "RFC 7644 §3.4.2"],
  ["post", "/scim/v2/Users", "RFC 7644 §3.3"],
  ["get", "/scim/v2/Users/:id", "RFC 7644 §3.4.1"],
  ["put", "/scim/v2/Users/:id", "RFC 7644 §3.5.1"],
  ["patch", "/scim/v2/Users/:id", "RFC 7644 §3.5.2"],
  ["delete", "/scim/v2/Users/:id", "RFC 7644 §3.6"],
  ["get", "/scim/v2/Groups", "RFC 7644 §3.4.2"],
  ["post", "/scim/v2/Groups", "RFC 7644 §3.3"],
  ["get", "/scim/v2/Groups/:id", "RFC 7644 §3.4.1"],
  ["put", "/scim/v2/Groups/:id", "RFC 7644 §3.5.1"],
  ["patch", "/scim/v2/Groups/:id", "RFC 7644 §3.5.2"],
  ["delete", "/scim/v2/Groups/:id", "RFC 7644 §3.6"],
];

const ANONYMOUS_KEY =
  "Unauthenticated: an anonymous caller has no key scope, and the body holds a secret";

/**
 * Unauthenticated POSTs (not protocol endpoints) that take no
 * `Idempotency-Key`, deliberately: the idempotency store keys by caller, an
 * anonymous request has none, and the bodies hold passwords or one-time
 * tokens. Each is credentialed by a one-time token or safe to repeat.
 */
export const UNAUTHENTICATED_POSTS: Allowlist = [
  [
    "post",
    "/v1/setup",
    `${ANONYMOUS_KEY}; the single-use setup token makes a repeat a refusal`,
  ],
  [
    "post",
    "/v1/password-reset",
    `${ANONYMOUS_KEY}; the answer is the same for any address`,
  ],
  [
    "post",
    "/v1/password-setup/inspect",
    "Reads a one-time token; changes nothing",
  ],
  ["post", "/v1/password-setup", `${ANONYMOUS_KEY} (one-time token)`],
  [
    "post",
    "/v1/email-verification/inspect",
    "Reads a one-time token; changes nothing",
  ],
  ["post", "/v1/email-verification", `${ANONYMOUS_KEY} (one-time token)`],
  [
    "post",
    "/v1/organization-invites/inspect",
    "Reads a one-time token; changes nothing",
  ],
  [
    "post",
    "/v1/organization-invites/accept",
    `${ANONYMOUS_KEY}; a bearer token is optional, and the invitation answers once (a repeat is 409 invite_not_pending)`,
  ],
  [
    "post",
    "/v1/organization-invites/decline",
    `${ANONYMOUS_KEY}; a bearer token is optional, and the invitation answers once`,
  ],

  ...[
    "/oauth/consent",
    "/oauth/end-session/confirm",
    "/oauth/org-select/submit",
    "/oauth/password-change",
    "/oauth/totp/verify",
    "/oauth/totp/recovery",
    "/oauth/totp/setup",
    "/oauth/totp/setup/verify",
  ].map(
    (path) =>
      [
        "post",
        path,
        "A step of the OAuth sign-in: a browser form post credentialed by the login session cookie, not a bearer call",
      ] as const
  ),
  ...["/oauth/check-permission", "/oauth/check-permission/batch"].map(
    (path) =>
      [
        "post",
        path,
        "A read-only check under client credentials: repeating it changes nothing",
      ] as const
  ),
  [
    "post",
    "/v1/files/shared/:token/unlock",
    `${ANONYMOUS_KEY} (the share's password); a repeat unlocks again`,
  ],
];

/** Signed-in POSTs that don't run the `idempotent` middleware, and why. */
export const IDEMPOTENCY_EXEMPT: Allowlist = [
  [
    "post",
    "/v1/files/buckets/:name/multipart/:uploadId/complete",
    "Requires its own Idempotency-Key and stores the result in the completing transaction",
  ],
];

/**
 * Resource reads and updates outside the ETag / required `If-Match`
 * convention, and why.
 */
export const ETAG_EXEMPT: Allowlist = [
  [
    "get",
    "/v1/account/device-approvals/:userCode",
    "A pending enrolment request, read by the code a device shows; it is approved or denied, never updated",
  ],
  [
    "get",
    "/v1/audit/entries/entity/:entityType/:entityId",
    "An entity's audit history: a list, not one resource",
  ],
  [
    "get",
    "/v1/files/buckets/:name/multipart/:uploadId",
    "Lists an upload's parts: a list, not one resource",
  ],
  [
    "patch",
    "/v1/admin/organizations/:id/members/:userId",
    "A membership has no representation of its own to take an ETag from",
  ],
  [
    "put",
    "/v1/admin/organizations/:id/members/:userId/roles",
    "A membership has no representation of its own to take an ETag from",
  ],
  [
    "put",
    "/v1/files/buckets/:name/objects/*objectKey",
    "Object upload: If-Match is optional and compares the stored object's content ETag",
  ],
  [
    "put",
    "/v1/files/buckets/:name/multipart/:uploadId/parts/:partNumber",
    "A part of an unfinished upload: replaced wholesale, read by no one",
  ],
];
