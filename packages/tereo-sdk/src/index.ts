// @tereo-io/sdk: what app services use to reach core. Start with
// `createCoreClient`. The request handler and its transport-level types are
// published separately, as `@tereo-io/sdk/handler` (src/handler.ts),
// because several of them share names with the SDK-level types below.

export { createCoreClient } from "./coreClient.js";
export type { CoreClient, CoreClientOptions } from "./coreClient.js";

// The compact objects responses embed beside the ids they return.
export type { OrgRef, RoleRef, ServiceRef, UserRef } from "./handler.js";

// --- Realtime --------------------------------------------------------------
// Also published alone as `@tereo-io/sdk/realtime`, which imports nothing.

export * from "./realtime.js";

// --- Outbox ----------------------------------------------------------------

export { OutboxClient } from "./clients/outbox.js";
export { outboxTableSql } from "./utils/outboxSchema.js";
export type { OutboxOptions, OutboxRow, SqlClient } from "./types/outbox.js";

// --- Provisioning ----------------------------------------------------------

export type {
  BrandingColorVariable,
  BrandingProfileProvisioning,
  BrandingProvisioning,
  BucketProvisioning,
  CustomRole,
  DevicesProvisioning,
  EventTypeProvisioning,
  GroupProvisioning,
  IntegrationProvisioning,
  LoginClientProvisioning,
  PermissionProvisioning,
  ProvisioningDocument,
  ServiceProvisioning,
  SystemRoleProvisioning,
  WebhookSubscription,
} from "./types/provisioning.js";

// --- Auth --------------------------------------------------------------------

export { parseTestToken } from "./utils/testTokens.js";
export { requestIdMiddleware } from "./utils/requestId.js";
export { authContextFromIntrospection } from "./utils/authContext.js";
export { hasPermission } from "./utils/permissions.js";
export {
  AccessTokenError,
  createAccessTokenVerifier,
} from "./utils/verifyAccessToken.js";
export type {
  AccessTokenClaims,
  AccessTokenErrorReason,
  AccessTokenVerifierOptions,
  TereoDeviceClaim,
} from "./utils/verifyAccessToken.js";
export {
  HttpError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
} from "./utils/errors.js";
export { AuthServiceClient } from "./clients/auth.js";
export { UsersClient } from "./clients/users.js";
export type {
  AuthServiceClientConfig,
  IntrospectionResponse,
  ActiveIntrospectionResponse,
  InactiveIntrospectionResponse,
  AuthServiceOrganization,
  AuthServiceOwnService,
  AuthServiceOwnServiceAccess,
  AuthServiceUser,
  AuthContext,
  OrganizationContext,
  UserType,
  PublicRouteConfig,
} from "./types/auth.js";

// --- Files -------------------------------------------------------------------

export { FileServiceClient } from "./clients/files.js";
export {
  startFileServiceCache,
  closeFileServiceCache,
} from "./utils/fileCache.js";
export type { FileServiceCacheOptions } from "./utils/fileCache.js";

// SDK-local types (bucket management + permissions) plus the object-level
// types re-exported from the request handler for convenience.
export type {
  FileServiceClientConfig,
  FileServiceBucketName,
  FileServiceObject,
  FileServiceObjectMetadata,
  UploadObjectInput,
  ListObjectsOptions,
  ListObjectsResponse,
  Bucket,
  CorsConfig,
  RateLimitConfig,
  ListBucketsOptions,
  ListBucketsResponse,
  CreateBucketInput,
  UpdateBucketInput,
  BucketPermission,
  ListBucketPermissionsOptions,
  ListBucketPermissionsResponse,
  GrantBucketPermissionInput,
  MyBucketPermissions,
} from "./types/files.js";

export type {
  ListPrefixesOptions,
  ListPrefixesResponse,
  PrefixEntry,
  PrefixObjectEntry,
  PrefixListEntry,
  ObjectVersion,
  ListObjectVersionsOptions,
  ListObjectVersionsResponse,
  RestoreObjectVersionResponse,
  PresignObjectInput,
  PresignObjectResponse,
  PresignOperation,
  RawUploadObjectInput,
  LifecyclePolicy,
  UpsertLifecyclePolicyInput,
  InitiateMultipartInput,
  InitiateMultipartResponse,
  UploadPartInput,
  UploadPartResponse,
  MultipartUploadInfo,
  MultipartPartInfo,
  CompleteMultipartInput,
  CompleteMultipartResponse,
} from "./handler.js";

// --- Webhooks ----------------------------------------------------------------

export { WebhookServiceClient } from "./clients/webhooks.js";
export { createWebhookVerifier } from "./utils/webhookVerify.js";
export type {
  DeviceEvent,
  DeviceEventData,
  DeviceEventOwner,
  DeviceEventType,
  DeviceMovedEventData,
  DeviceRemovedEventData,
  DeviceUpdatedEventData,
  WebhookServiceClientConfig,
  EmitEventParams,
  EmitEventResult,
  EmitBatchResult,
} from "./types/webhooks.js";

// --- Notifications -----------------------------------------------------------

export { NotificationsClient } from "./clients/notifications.js";
export type {
  Notification,
  NotificationAttachment,
  NotificationChannel,
  NotificationDelivery,
  NotificationInput,
  EmailAddress,
  EmailContent,
  EmailNotificationInput,
  EmailRecipient,
  SendNotificationInput,
  SendNotificationResult,
} from "./types/notifications.js";

// --- Guests ------------------------------------------------------------------

export { GuestsClient } from "./clients/guests.js";
export type { GuestChanges } from "./clients/guests.js";
export type {
  Guest,
  GuestInitialAccess,
  GuestListItem,
  GuestOptions,
  GuestRoleOption,
  GuestStatus,
  InviteGuestInput,
  InviteGuestResult,
  ListGuestsOptions,
  PaginatedGuests,
  PasswordSetupLink,
} from "./requests/auth/guests/types.js";

export type {
  ListUserReportsQuery,
  ReportsToUser,
  UserReport,
  UserReportsResult,
  UserReportsTo,
} from "./requests/auth/users/types.js";

// --- Organization invites ----------------------------------------------------

export {
  OrganizationInvitesClient,
  OrganizationsClient,
} from "./clients/organizations.js";
export type {
  CreateOrganizationInviteBody,
  CreatedOrganizationInvite,
  ListOrganizationInvitesQuery,
  OrganizationInvite,
  OrganizationInviteRole,
  OrganizationInviteStatus,
  PaginatedOrganizationInvites,
} from "./requests/auth/organizations/invites/types.js";

// --- Groups ------------------------------------------------------------------

export type {
  AddGroupMembersResult,
  CreateGroupBody,
  Group,
  GroupMember,
  GroupRole,
  GroupRolesResult,
  ListGroupMembersQuery,
  ListGroupsQuery,
  ListUserGroupsQuery,
  PaginatedGroupMembers,
  PaginatedGroupRoles,
  PaginatedGroups,
  SetGroupRolesResult,
  UpdateGroupBody,
  UserGroup,
  UserGroupsResult,
} from "./requests/auth/groups/types.js";

// --- Audit -------------------------------------------------------------------

export { AuditLogServiceClient } from "./clients/audit.js";
export type {
  AuditLogServiceClientConfig,
  AuditLogEntryInput,
  AuditLogResult,
  AuditLogReadResult,
  AuditLogActor,
  AuditLogBatchResult,
  AuditLogQueryResult,
  AuditLogQueryOptions,
  AuditLogEntityQueryOptions,
  QueryByEntityOrMetadataOptions,
  AuditLogAction,
  AuditLogWritableAction,
  AuditLogChanges,
  AuditLogMetadata,
} from "./types/audit.js";

// --- Updates -----------------------------------------------------------------

// Every update takes the resource's ETag (`If-Match`). The clients' `modify…`
// methods read, change and retry for you; `readModifyWrite` does the same for
// any `get…` and update pair, such as a group's from `@tereo-io/sdk/handler`.
export { readModifyWrite } from "./utils/modify.js";
export type {
  ChangeFn,
  Changes,
  ModifiableResource,
  ModifyOptions,
} from "./utils/modify.js";
export type {
  UpdateOptions,
  UpsertOptions,
  WithVersion,
} from "./utils/etag.js";
export type { ListPage, ListQuery } from "./utils/pages.js";

// --- Errors ------------------------------------------------------------------

export {
  RequestError,
  getOriginalStatus,
  getOriginalResponseData,
} from "./handler.js";
export type { RequestErrorMetadata } from "./handler.js";
export { InvalidAuditEntryError } from "./utils/auditSchemas.js";
export { InvalidRequestInputError } from "./utils/errors.js";
export { UnknownEventTypeError } from "./clients/webhooks.js";
