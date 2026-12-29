import type { EventTypeDefinition } from "./types.js";

// Webhook event types core emits. Add a new event here AND at its emit site —
// `emitTx` rejects event types not listed.

const authEvents: EventTypeDefinition[] = [
  {
    eventType: "tereo.auth.organization.created",
    description: "Organization created",
  },
  {
    eventType: "tereo.auth.organization.updated",
    description: "Organization updated",
  },
  {
    eventType: "tereo.auth.organization.archived",
    description: "Organization archived",
  },
  {
    eventType: "tereo.auth.organization.restored",
    description: "Organization restored from the archive (still deactivated)",
  },
  {
    eventType: "tereo.auth.organization.member-added",
    description: "User added to an organization",
  },
  {
    eventType: "tereo.auth.organization.member-updated",
    description: "Organization member's role (owner/admin/member) changed",
  },
  {
    eventType: "tereo.auth.organization.member-removed",
    description: "User removed from an organization",
  },
  {
    eventType: "tereo.auth.organization.member-roles-changed",
    description: "Organization member's org-scoped role assignments changed",
  },
  {
    eventType: "tereo.auth.organization.support-access",
    description:
      "A user entered the organization through support access, without a membership",
  },
  {
    eventType: "tereo.auth.organization.invite-created",
    description:
      "Organization invite created (or sent again: the earlier one is revoked with reason replaced)",
  },
  {
    eventType: "tereo.auth.organization.invite-accepted",
    description:
      "Organization invite accepted; the person joined the organization",
  },
  {
    eventType: "tereo.auth.organization.invite-declined",
    description: "Organization invite declined by the invitee",
  },
  {
    eventType: "tereo.auth.organization.invite-revoked",
    description:
      "Organization invite revoked, or replaced by a newer one (reason replaced)",
  },
  {
    eventType: "tereo.auth.organization.invite-expired",
    description: "Organization invite passed its expiry without an answer",
  },
  { eventType: "tereo.auth.user.created", description: "User created" },
  { eventType: "tereo.auth.user.updated", description: "User profile updated" },
  {
    eventType: "tereo.auth.user.rate-limit-changed",
    description: "User rate limit changed",
  },
  {
    eventType: "tereo.auth.user.roles-changed",
    description: "User role assignments changed",
  },
  {
    eventType: "tereo.auth.user.reports-to-changed",
    description: "Who a user reports to was set, changed or cleared",
  },
  {
    eventType: "tereo.auth.user.password-changed",
    description: "User changed their own password",
  },
  {
    eventType: "tereo.auth.user.sessions-revoked",
    description:
      "Sessions of a user revoked: by the user, an admin, or core on a replayed token",
  },
  {
    eventType: "tereo.auth.user.recovery-codes-regenerated",
    description: "User regenerated their own TOTP recovery codes",
  },
  {
    eventType: "tereo.auth.user.totp-enabled",
    description: "User enabled TOTP (MFA) on their account",
  },
  {
    eventType: "tereo.auth.user.totp-disabled",
    description:
      "TOTP (MFA) disabled on a user's account, by the user or an admin",
  },
  {
    eventType: "tereo.auth.user.totp-reset",
    description:
      "An admin reset a user's TOTP (MFA): disabled, recovery codes deleted",
  },
  { eventType: "tereo.auth.group.created", description: "Group created" },
  {
    eventType: "tereo.auth.group.updated",
    description:
      "Group's slug, name, description or provisioning state changed",
  },
  { eventType: "tereo.auth.group.archived", description: "Group archived" },
  {
    eventType: "tereo.auth.group.restored",
    description: "Group restored from the archive",
  },
  {
    eventType: "tereo.auth.group.members-added",
    description: "Users added to a group (up to 1,000 per event)",
  },
  {
    eventType: "tereo.auth.group.members-removed",
    description: "Users removed from a group (up to 1,000 per event)",
  },
  {
    eventType: "tereo.auth.group.roles-changed",
    description: "Group's role set changed",
  },
  { eventType: "tereo.auth.role.created", description: "Role created" },
  { eventType: "tereo.auth.role.updated", description: "Role updated" },
  { eventType: "tereo.auth.role.archived", description: "Role archived" },
  {
    eventType: "tereo.auth.role.restored",
    description: "Role restored from the archive (still deactivated)",
  },
  {
    eventType: "tereo.auth.role.deleted",
    description: "Role permanently deleted (assignments removed)",
  },
  {
    eventType: "tereo.auth.role.permissions-changed",
    description: "Role permission set changed",
  },
  {
    eventType: "tereo.auth.role.user-removed",
    description: "User removed from role",
  },
  {
    eventType: "tereo.auth.client.created",
    description: "OAuth client created",
  },
  {
    eventType: "tereo.auth.client.updated",
    description: "OAuth client configuration updated",
  },
  {
    eventType: "tereo.auth.client.deleted",
    description: "OAuth client deleted",
  },
  {
    eventType: "tereo.auth.client.secret-regenerated",
    description: "OAuth client secret rotated",
  },
  {
    eventType: "tereo.auth.settings.updated",
    description: "System settings (TOTP policy) updated",
  },
  {
    eventType: "tereo.auth.identity-provider.created",
    description: "Identity provider created",
  },
  {
    eventType: "tereo.auth.identity-provider.updated",
    description: "Identity provider configuration updated",
  },
  {
    eventType: "tereo.auth.identity-provider.deactivated",
    description: "Identity provider deactivated",
  },
  {
    eventType: "tereo.auth.identity-provider.activated",
    description: "Identity provider reactivated",
  },
  {
    eventType: "tereo.auth.user.identity-linked",
    description: "Upstream identity linked to a user",
  },
  {
    eventType: "tereo.auth.user.identity-unlinked",
    description: "Upstream identity unlinked from a user",
  },
  {
    eventType: "tereo.auth.identity-provider.domain-created",
    description: "Email domain added to an identity provider",
  },
  {
    eventType: "tereo.auth.identity-provider.domain-updated",
    description:
      "Identity provider domain changed (domain, organization, roles, auto-accept or SSO-only)",
  },
  {
    eventType: "tereo.auth.identity-provider.domain-deleted",
    description: "Email domain removed from an identity provider",
  },
  {
    eventType: "tereo.auth.user.identity-invite-created",
    description:
      "An admin invited a user to link an identity at a provider (or renewed the invite)",
  },
  {
    eventType: "tereo.auth.user.identity-invite-withdrawn",
    description: "An admin withdrew a user's identity invite",
  },
  { eventType: "tereo.auth.guest.invited", description: "Guest invited" },
  {
    eventType: "tereo.auth.guest.extended",
    description: "Guest's expiry changed, or guest-assignable roles added",
  },
  {
    eventType: "tereo.auth.guest.promoted",
    description: "Guest promoted to a regular user",
  },
  {
    eventType: "tereo.auth.user.password-setup-link-issued",
    description: "A password setup link was issued for a user",
  },
  {
    eventType: "tereo.auth.user.password-set",
    description: "User set their password from a setup or reset link",
  },
  {
    eventType: "tereo.auth.user.password-reset-requested",
    description: "A password reset link was issued for a user",
  },
  {
    eventType: "tereo.auth.user.email-verification-sent",
    description: "An email verification link was sent to a user",
  },
  {
    eventType: "tereo.auth.user.email-verified",
    description: "A user's email address was verified",
  },
  {
    eventType: "tereo.auth.role.guest-assignable-changed",
    description: "Role marked or unmarked as assignable to guests",
  },
  {
    eventType: "tereo.auth.branding.updated",
    description: "Sign-in page branding profile created or changed",
  },
  {
    eventType: "tereo.auth.branding.deleted",
    description: "Sign-in page branding profile deleted",
  },
  {
    eventType: "tereo.auth.branding.grant-added",
    description: "User granted the right to edit a client's branding",
  },
  {
    eventType: "tereo.auth.branding.grant-revoked",
    description: "User's right to edit a client's branding revoked",
  },
];

const fileEvents: EventTypeDefinition[] = [
  { eventType: "tereo.files.bucket.created", description: "Bucket created" },
  { eventType: "tereo.files.bucket.updated", description: "Bucket updated" },
  {
    eventType: "tereo.files.bucket.owner-changed",
    description: "Bucket ownership transferred to another user",
  },
  {
    eventType: "tereo.files.bucket.deleted",
    description: "Bucket soft-deleted",
  },
  {
    eventType: "tereo.files.object.created",
    description: "Object uploaded for the first time",
  },
  {
    eventType: "tereo.files.object.updated",
    description: "Object overwritten",
  },
  {
    eventType: "tereo.files.object.deleted",
    description: "Object soft-deleted (or delete marker in versioned buckets)",
  },
  {
    eventType: "tereo.files.objects.bulk-deleted",
    description:
      "A bulk delete (by prefix or id list) soft-deleted N objects in one request",
  },
  {
    eventType: "tereo.files.object.version.created",
    description: "New object version created",
  },
  {
    eventType: "tereo.files.object.version.restored",
    description: "Prior version restored as current",
  },
  {
    eventType: "tereo.files.object.version.deleted",
    description:
      "A specific non-current version soft-deleted (its content is removed once nothing else holds it)",
  },
  {
    eventType: "tereo.files.objects.versions.purged",
    description:
      "An on-demand purge soft-deleted N non-current versions across a bucket",
  },
  {
    eventType: "tereo.files.permission.granted",
    description: "Bucket-level permission granted to a user",
  },
  {
    eventType: "tereo.files.permission.revoked",
    description: "Bucket-level permission revoked from a user",
  },
  {
    eventType: "tereo.files.multipart.initiated",
    description: "Multipart upload initiated",
  },
  {
    eventType: "tereo.files.multipart.completed",
    description: "Multipart upload completed",
  },
  {
    eventType: "tereo.files.multipart.aborted",
    description: "Multipart upload aborted or expired",
  },
  {
    eventType: "tereo.files.lifecycle.policy.updated",
    description: "Bucket lifecycle policy created or replaced",
  },
  {
    eventType: "tereo.files.lifecycle.policy.deleted",
    description: "Bucket lifecycle policy removed",
  },
  {
    eventType: "tereo.files.lifecycle.policy.applied",
    description:
      "Lifecycle sweep applied (soft-deletes, version purge, or hard-delete)",
  },
  {
    eventType: "tereo.files.share.created",
    description: "Share link created for an object or archive",
  },
  {
    eventType: "tereo.files.share.updated",
    description: "Share link updated (password, TTL, cap, filename, or note)",
  },
  {
    eventType: "tereo.files.share.revoked",
    description: "Share link revoked (soft); subsequent downloads return 404",
  },
  {
    eventType: "tereo.files.share.accessed",
    description:
      "Share link downloaded (gated by FILE_SERVICE_EMIT_SHARE_ACCESS_EVENTS; noisy)",
  },
];

/** Sent only by `POST /v1/webhooks/webhooks/:id/test`. */
export const TEST_EVENT_TYPE = "tereo.webhooks.test";

/**
 * Registered, but nothing may emit them and no endpoint may subscribe to
 * them: emit and endpoint create/update answer `400 reserved_event_type`.
 */
export const RESERVED_EVENT_TYPES: ReadonlySet<string> = new Set([
  TEST_EVENT_TYPE,
]);

const webhookEvents: EventTypeDefinition[] = [
  // Registered because a delivery's event type is a foreign key into the
  // registry, so test deliveries need the row.
  {
    eventType: TEST_EVENT_TYPE,
    description: "Test delivery sent on request to a single endpoint",
  },
  {
    eventType: "tereo.webhooks.endpoint.created",
    description: "Webhook endpoint created",
  },
  {
    eventType: "tereo.webhooks.endpoint.updated",
    description:
      "Webhook endpoint updated (URL, description, event types, custom headers or status)",
  },
  {
    eventType: "tereo.webhooks.endpoint.archived",
    description: "Webhook endpoint archived; it receives no deliveries",
  },
  {
    eventType: "tereo.webhooks.endpoint.restored",
    description: "Webhook endpoint restored from the archive",
  },
  {
    eventType: "tereo.webhooks.endpoint.deleted",
    description: "Webhook endpoint permanently deleted",
  },
  {
    eventType: "tereo.webhooks.endpoint.secret-rotated",
    description: "Webhook endpoint signing secret rotated",
  },
  {
    eventType: "tereo.webhooks.endpoint.previous-secret-revoked",
    description:
      "Webhook endpoint's previous signing secret revoked before its overlap ended",
  },
];

const serviceEvents: EventTypeDefinition[] = [
  { eventType: "tereo.service.created", description: "Service added" },
  {
    eventType: "tereo.service.updated",
    description: "Service renamed, deactivated or reactivated",
  },
  {
    eventType: "tereo.service.secret-regenerated",
    description: "Service client secret regenerated",
  },
  {
    eventType: "tereo.service.previous-secret-revoked",
    description:
      "Service's previous client secret revoked before its overlap ended",
  },
  {
    eventType: "tereo.service.declared",
    description: "A changed service declaration was applied",
  },
  {
    eventType: "tereo.service.access-approved",
    description: "Requested service access approved",
  },
  {
    eventType: "tereo.service.access-revoked",
    description: "Service access revoked",
  },
];

// Sent to the device's own service without tereo.devices.read
// (utils/webhookAccess.ts); anyone else needs it.
const deviceEvents: EventTypeDefinition[] = [
  {
    eventType: "tereo.auth.device.enrolled",
    description: "Device enrolled: approved by a person and registered",
  },
  {
    eventType: "tereo.auth.device.reenrolled",
    description: "Device re-enrolled with new keys, keeping its identity",
  },
  {
    eventType: "tereo.auth.device.keys-rotated",
    description: "Device replaced its registered keys",
  },
  {
    eventType: "tereo.auth.device.updated",
    description: "Device renamed",
  },
  {
    eventType: "tereo.auth.device.moved",
    description:
      "Device moved to another owner; says whether the app keeps its history and whether it must re-enrol",
  },
  {
    eventType: "tereo.auth.device.expired",
    description: "Device unused past its idle period; it must re-enrol",
  },
  {
    eventType: "tereo.auth.device.revoked",
    description: "Device revoked for good; its tokens no longer work",
  },
];

const integrationEvents: EventTypeDefinition[] = [
  { eventType: "tereo.integration.created", description: "Integration added" },
  {
    eventType: "tereo.integration.updated",
    description:
      "Integration renamed or reactivated, or its roles or audiences changed",
  },
  {
    eventType: "tereo.integration.deactivated",
    description: "Integration deactivated; its tokens were revoked",
  },
  {
    eventType: "tereo.integration.secret-regenerated",
    description: "Integration client secret regenerated",
  },
  {
    eventType: "tereo.integration.previous-secret-revoked",
    description:
      "Integration's previous client secret revoked before its overlap ended",
  },
];

const keyEvents: EventTypeDefinition[] = [
  {
    eventType: "tereo.signing-key.rotated",
    description:
      "JWT signing key rotated: a new kid is published and signs from activatesAt, the previous one is retired then",
  },
];

const notificationEvents: EventTypeDefinition[] = [
  {
    eventType: "tereo.notifications.sent",
    description: "Notification delivered to its provider",
  },
  {
    eventType: "tereo.notifications.failed",
    description: "Notification delivery failed for good, after its retries",
  },
  {
    eventType: "tereo.notifications.connection.created",
    description: "Notification connection created",
  },
  {
    eventType: "tereo.notifications.connection.updated",
    description: "Notification connection updated",
  },
  {
    eventType: "tereo.notifications.connection.deleted",
    description: "Notification connection deleted",
  },
];

// The permission that reads what an event carries, by event-type prefix; the
// first match wins, so a narrower prefix goes before the one it sits under. Platform-wide events are emitted under the default
// organization, so without these any member of it allowed to manage webhooks
// would receive every user, client and service change. File events are also
// checked against the bucket they name, and an organization's own group events
// are also read by its admins and owners (`utils/webhookAccess.ts`).
const READ_PERMISSIONS: [prefix: string, permission: string][] = [
  ["tereo.auth.organization.", "tereo.organizations.read"],
  ["tereo.auth.device.", "tereo.devices.read"],
  ["tereo.auth.guest.", "tereo.users.guests.read"],
  ["tereo.auth.group.", "tereo.groups.read"],
  ["tereo.auth.user.", "tereo.users.read"],
  ["tereo.auth.role.", "tereo.roles.read"],
  ["tereo.auth.client.", "tereo.clients.read"],
  ["tereo.auth.branding.grant-", "tereo.branding.admin"],
  ["tereo.auth.branding.", "tereo.branding.read"],
  ["tereo.auth.settings.", "tereo.settings.read"],
  ["tereo.auth.identity-provider.", "tereo.identity-providers.read"],
  ["tereo.files.bucket.", "tereo.files.buckets.read"],
  ["tereo.files.permission.", "tereo.files.permissions.read"],
  ["tereo.files.share.", "tereo.files.shares.read"],
  ["tereo.files.", "tereo.files.objects.read"],
  ["tereo.service.", "tereo.services.read"],
  ["tereo.integration.", "tereo.integrations.read"],
  ["tereo.signing-key.", "tereo.settings.read"],
  ["tereo.webhooks.endpoint.", "tereo.webhooks.read"],
  ["tereo.notifications.connection.", "tereo.notifications.admin"],
  ["tereo.notifications.", "tereo.notifications.deliveries.read"],
];

const withReadPermission = (e: EventTypeDefinition): EventTypeDefinition => {
  if (e.eventType === TEST_EVENT_TYPE) return e;
  const match = READ_PERMISSIONS.find(([prefix]) =>
    e.eventType.startsWith(prefix)
  );
  if (!match) {
    throw new Error(`No read permission for event type "${e.eventType}"`);
  }
  return { ...e, readPermission: match[1] };
};

export const EVENT_TYPES: EventTypeDefinition[] = [
  ...authEvents,
  ...fileEvents,
  ...webhookEvents,
  ...serviceEvents,
  ...integrationEvents,
  ...deviceEvents,
  ...keyEvents,
  ...notificationEvents,
].map(withReadPermission);
