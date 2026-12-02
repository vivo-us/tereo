/**
 * Core's permissions before they were named `tereo.<area>.<level>`, mapped to
 * their names now. The rename migration renames these rows in place, so every
 * grant survives; this table is kept only so provisioning can name the
 * replacement when a document still grants an old name. No old name is
 * accepted anywhere else.
 *
 * An action outside the `read < write < archive < delete < admin` ladder
 * (`services.approve`, `webhooks.emit`, …) became its own sub-area under its
 * old area, so no ladder now implies it and the area's `admin` still covers it.
 */
export const RENAMED_PERMISSIONS: Readonly<Record<string, string>> = {
  admin: "tereo.admin",

  "users.read": "tereo.users.read",
  "users.write": "tereo.users.write",
  "users.delete": "tereo.users.delete",
  "users.guests.read": "tereo.users.guests.read",
  "users.guests.write": "tereo.users.guests.write",
  "users.reports.write": "tereo.users.reports.write",

  "roles.read": "tereo.roles.read",
  "roles.write": "tereo.roles.write",
  "roles.archive": "tereo.roles.archive",
  "roles.delete": "tereo.roles.delete",

  "permissions.read": "tereo.permissions.read",

  "clients.read": "tereo.clients.read",
  "clients.write": "tereo.clients.write",
  "clients.delete": "tereo.clients.delete",
  "clients.admin": "tereo.clients.admin",

  "settings.read": "tereo.settings.read",
  "settings.write": "tereo.settings.write",

  "organizations.read": "tereo.organizations.read",
  "organizations.write": "tereo.organizations.write",
  "organizations.archive": "tereo.organizations.archive",
  "organizations.support-access": "tereo.organizations.support.write",

  "identity-providers.read": "tereo.identity-providers.read",
  "identity-providers.write": "tereo.identity-providers.write",

  "groups.read": "tereo.groups.read",
  "groups.write": "tereo.groups.write",
  "groups.archive": "tereo.groups.archive",
  "groups.admin": "tereo.groups.admin",

  "services.read": "tereo.services.read",
  "services.write": "tereo.services.write",
  "services.approve": "tereo.services.access.write",

  "integrations.read": "tereo.integrations.read",
  "integrations.write": "tereo.integrations.write",
  "integrations.admin": "tereo.integrations.admin",

  "branding.read": "tereo.branding.read",
  "branding.write": "tereo.branding.write",
  "branding.admin": "tereo.branding.admin",

  "file-service.admin": "tereo.files.admin",
  "file-service.buckets.read": "tereo.files.buckets.read",
  "file-service.buckets.write": "tereo.files.buckets.write",
  "file-service.buckets.delete": "tereo.files.buckets.delete",
  "file-service.buckets.admin": "tereo.files.buckets.admin",
  "file-service.objects.read": "tereo.files.objects.read",
  "file-service.objects.write": "tereo.files.objects.write",
  "file-service.objects.delete": "tereo.files.objects.delete",
  "file-service.objects.admin": "tereo.files.objects.admin",
  "file-service.permissions.read": "tereo.files.permissions.read",
  "file-service.permissions.write": "tereo.files.permissions.write",
  "file-service.permissions.delete": "tereo.files.permissions.delete",
  "file-service.permissions.admin": "tereo.files.permissions.admin",
  "file-service.shares.read": "tereo.files.shares.read",
  "file-service.shares.write": "tereo.files.shares.write",
  "file-service.shares.delete": "tereo.files.shares.delete",
  "file-service.shares.admin": "tereo.files.shares.admin",

  "webhooks.admin": "tereo.webhooks.admin",
  "webhooks.read": "tereo.webhooks.read",
  "webhooks.write": "tereo.webhooks.write",
  "webhooks.archive": "tereo.webhooks.archive",
  "webhooks.delete": "tereo.webhooks.delete",
  "webhooks.emit": "tereo.webhooks.events.write",
  "webhooks.event-types.read": "tereo.webhooks.event-types.read",

  "audit-logs.admin": "tereo.audit.admin",
  "audit-logs.read": "tereo.audit.read",
  "audit-logs.write": "tereo.audit.write",
  "audit-logs.delete": "tereo.audit.delete",

  "notifications.send": "tereo.notifications.write",
  "notifications.read": "tereo.notifications.deliveries.read",
  "notifications.admin": "tereo.notifications.admin",
};

/** The core release that renamed them, named in provisioning's error. */
export const RENAMED_IN = "0.9.0";
