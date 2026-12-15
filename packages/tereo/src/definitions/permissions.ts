import type { PermissionDefinition } from "./types.js";

// Core's permissions, named `tereo.<area>.<level>` (or
// `tereo.<area>.<sub-area>.<level>`) with a level from `read < write < archive
// < delete < admin`. Event types and permissions themselves are declared in
// code, so only their `read` permissions exist.
//
// Org-assignable (`orgAssignable: true`) are the permissions whose every use
// is confined to the token's organization: files' buckets, objects, grants
// and shares; webhooks' endpoints, deliveries and emitting; reading and
// writing audit entries. A role assigned within an organization grants only
// these. Everything that reaches past one organization stays global-only:
// `tereo.admin`; users, roles, permissions, clients, settings, services and
// integrations, which are platform-wide; `tereo.organizations.*`, whose holders bypass organization
// membership (`requireOrgRole`); and the per-area administrators
// `tereo.files.admin`, `tereo.webhooks.admin` and `tereo.audit.admin`, which act on
// any organization. `tereo.audit.delete` has no route yet, so it stays out
// until one shows its scope.

type Action = "read" | "write" | "archive" | "delete" | "admin";

function domainPermissions(
  domain: string,
  displayName: string,
  description: string,
  actions: Action[] = ["read", "write", "delete", "admin"],
  orgAssignable = false
): PermissionDefinition[] {
  return actions.map((action) => ({
    orgAssignable,
    name: `${domain}.${action}`,
    displayName: `${displayName} - ${action.charAt(0).toUpperCase() + action.slice(1)}`,
    description: `${
      action === "admin"
        ? "Full administrative access to"
        : action === "delete"
          ? "Permanently delete"
          : action === "archive"
            ? "Archive and restore"
            : action === "write"
              ? "Create and modify"
              : "View"
    } ${description.toLowerCase()}`,
  }));
}

function adminPermission(
  name: string,
  displayName: string,
  description: string
): PermissionDefinition {
  return { name, displayName, description };
}

const ALL_ACTIONS: Action[] = ["read", "write", "delete", "admin"];

/**
 * The superuser: every permission of core and of every app service. Held by
 * the `admin` role.
 */
export const SUPERUSER_PERMISSION = "tereo.admin";

const ADMIN_PERMISSION: PermissionDefinition = {
  name: SUPERUSER_PERMISSION,
  displayName: "Administrator",
  description: "Full administrative access to all system features",
};

const SERVICE_PERMISSIONS: PermissionDefinition[] = [
  {
    name: "tereo.services.read",
    displayName: "Read Services",
    description: "View services, their declarations and access",
  },
  {
    name: "tereo.services.write",
    displayName: "Write Services",
    description:
      "Add, rename, deactivate services and regenerate their secrets",
  },
  {
    name: "tereo.services.access.write",
    displayName: "Approve Service Access",
    description: "Approve or revoke services' access",
  },
];

// Integrations are platform-wide, whatever organization one is bound to.
const INTEGRATION_PERMISSIONS: PermissionDefinition[] = [
  adminPermission(
    "tereo.integrations.read",
    "Read Integrations",
    "View integrations, their roles and audiences"
  ),
  adminPermission(
    "tereo.integrations.write",
    "Write Integrations",
    "Add, rename, deactivate integrations, set their roles and audiences and regenerate their secrets"
  ),
  adminPermission(
    "tereo.integrations.admin",
    "Administer Integrations",
    "Full access to integrations"
  ),
];

// Branding is global: no organization can hold it.
const BRANDING_PERMISSIONS: PermissionDefinition[] = [
  adminPermission(
    "tereo.branding.read",
    "Read Branding",
    "View sign-in page branding profiles"
  ),
  adminPermission(
    "tereo.branding.write",
    "Write Branding",
    "Edit the sign-in branding of clients the user owns or holds a grant on, and manage their own clients' grants (the default needs tereo.branding.admin)"
  ),
  adminPermission(
    "tereo.branding.admin",
    "Administer Branding",
    "Full access to branding, including every client's profile, console branding and grants"
  ),
];

// Explicit set (not domainPermissions()) to preserve the exact names + action subsets the service enforces — settings is read/write only, no per-domain .admin wildcards.
const AUTH_SERVICE_PERMISSIONS: PermissionDefinition[] = [
  adminPermission(
    "tereo.users.read",
    "Read Users",
    "View user accounts and details"
  ),
  adminPermission(
    "tereo.users.write",
    "Write Users",
    "Create and modify user accounts"
  ),
  adminPermission(
    "tereo.users.delete",
    "Delete Users",
    "Delete user accounts and revoke sessions"
  ),
  adminPermission(
    "tereo.users.guests.read",
    "Read Guests",
    "View guest accounts and their expiry"
  ),
  adminPermission(
    "tereo.users.guests.write",
    "Write Guests",
    "Invite, extend and shorten guests, and issue their password setup links"
  ),
  adminPermission(
    "tereo.users.reports.write",
    "Write Reporting Lines",
    "Set and clear who each user reports to. Apps may let a user see the records of everyone who reports to them"
  ),
  adminPermission(
    "tereo.roles.read",
    "Read Roles",
    "View roles and their permissions"
  ),
  adminPermission(
    "tereo.roles.write",
    "Write Roles",
    "Create and modify roles"
  ),
  adminPermission(
    "tereo.roles.archive",
    "Archive Roles",
    "Archive and restore roles"
  ),
  adminPermission(
    "tereo.roles.delete",
    "Delete Roles",
    "Permanently delete roles and remove user assignments"
  ),
  adminPermission(
    "tereo.permissions.read",
    "Read Permissions",
    "View permissions"
  ),
  adminPermission("tereo.clients.read", "Read Clients", "View OAuth clients"),
  adminPermission(
    "tereo.clients.write",
    "Write Clients",
    "Create and modify OAuth clients"
  ),
  adminPermission(
    "tereo.clients.delete",
    "Delete Clients",
    "Delete OAuth clients"
  ),
  adminPermission(
    "tereo.clients.admin",
    "Administer Clients",
    "Manage OAuth clients owned by other users"
  ),
  adminPermission(
    "tereo.settings.read",
    "Read Settings",
    "View system settings"
  ),
  adminPermission(
    "tereo.settings.write",
    "Write Settings",
    "Modify system settings"
  ),
  adminPermission(
    "tereo.organizations.read",
    "Read Organizations",
    "View organizations"
  ),
  adminPermission(
    "tereo.organizations.write",
    "Write Organizations",
    "Create and modify organizations"
  ),
  adminPermission(
    "tereo.organizations.archive",
    "Archive Organizations",
    "Archive and restore organizations"
  ),
  adminPermission(
    "tereo.organizations.support.write",
    "Support Organizations",
    "Find and enter any active organization as support, without membership"
  ),
  adminPermission(
    "tereo.identity-providers.read",
    "Read Identity Providers",
    "View identity providers and their domains"
  ),
  adminPermission(
    "tereo.identity-providers.write",
    "Write Identity Providers",
    "Create and modify identity providers, their domains and default roles"
  ),
  ...domainPermissions(
    "tereo.groups",
    "Groups",
    "Groups of users and their roles",
    ["read", "write", "archive", "admin"]
  ),
];

const FILE_SERVICE_PERMISSIONS: PermissionDefinition[] = [
  adminPermission(
    "tereo.files.admin",
    "File Storage Administrator",
    "Full file storage access"
  ),
  ...domainPermissions(
    "tereo.files.buckets",
    "File Storage Buckets",
    "File storage buckets",
    ALL_ACTIONS,
    true
  ),
  ...domainPermissions(
    "tereo.files.objects",
    "File Storage Objects",
    "File storage objects",
    ALL_ACTIONS,
    true
  ),
  ...domainPermissions(
    "tereo.files.permissions",
    "File Storage Permissions",
    "File storage permissions",
    ALL_ACTIONS,
    true
  ),
  ...domainPermissions(
    "tereo.files.shares",
    "File Storage Shares",
    "Revocable, shareable file download links",
    ALL_ACTIONS,
    true
  ),
];

const AUDIT_LOG_PERMISSIONS: PermissionDefinition[] = [
  adminPermission(
    "tereo.audit.admin",
    "Audit Logs Administrator",
    "Full audit log access"
  ),
  ...domainPermissions(
    "tereo.audit",
    "Audit Logs",
    "audit logs",
    ["read", "write"],
    true
  ),
  ...domainPermissions("tereo.audit", "Audit Logs", "audit logs", ["delete"]),
];

const WEBHOOK_PERMISSIONS: PermissionDefinition[] = [
  adminPermission(
    "tereo.webhooks.admin",
    "Webhooks Administrator",
    "Full webhook access"
  ),

  ...domainPermissions(
    "tereo.webhooks",
    "Webhooks",
    "webhooks",
    ["read", "write", "archive", "delete"],
    true
  ),
  {
    name: "tereo.webhooks.events.write",
    displayName: "Webhooks - Emit",
    description: "Emit webhook events",
    orgAssignable: true,
  },
  {
    name: "tereo.webhooks.event-types.read",
    displayName: "Webhook Event Types - Read",
    description: "View webhook event types",
    orgAssignable: true,
  },
];

const NOTIFICATION_PERMISSIONS: PermissionDefinition[] = [
  {
    name: "tereo.notifications.write",
    displayName: "Notifications - Send",
    description: "Send notifications",
  },
  {
    name: "tereo.notifications.deliveries.read",
    displayName: "Notifications - Read",
    description: "View notification deliveries",
  },
  adminPermission(
    "tereo.notifications.admin",
    "Notifications Administrator",
    "Full notification access, including connections"
  ),
];

// Devices of every organization (docs/devices.md). An organization's owners
// and admins manage its own devices without them.
const DEVICE_PERMISSIONS: PermissionDefinition[] = [
  adminPermission(
    "tereo.devices.read",
    "Read Devices",
    "View every organization's enrolled devices"
  ),
  adminPermission(
    "tereo.devices.write",
    "Write Devices",
    "Enrol, rename, move, revoke and require re-enrolment of any organization's devices"
  ),
];

/** Every permission core declares. */
export const PERMISSION_CATALOG: PermissionDefinition[] = [
  ADMIN_PERMISSION,
  ...AUTH_SERVICE_PERMISSIONS,
  ...DEVICE_PERMISSIONS,
  ...SERVICE_PERMISSIONS,
  ...INTEGRATION_PERMISSIONS,
  ...BRANDING_PERMISSIONS,
  ...FILE_SERVICE_PERMISSIONS,
  ...WEBHOOK_PERMISSIONS,
  ...AUDIT_LOG_PERMISSIONS,
  ...NOTIFICATION_PERMISSIONS,
];

/**
 * Permission names enforced by `requirePermission` — the same names as
 * `PERMISSION_CATALOG` above, as constants for call sites.
 *
 * File operations also require a per-bucket grant on `BucketPermission`
 * (`canRead`/`canWrite`/`canDelete`) — see docs/files.md "Dual Permission Model".
 */
export const PERMISSIONS = {
  ADMIN: SUPERUSER_PERMISSION,

  // Buckets — bucket lifecycle & metadata
  buckets: {
    read: "tereo.files.buckets.read",
    write: "tereo.files.buckets.write",
    delete: "tereo.files.buckets.delete",
    admin: "tereo.files.buckets.admin",
  },

  // Objects — upload/download/list/delete
  objects: {
    read: "tereo.files.objects.read",
    write: "tereo.files.objects.write",
    delete: "tereo.files.objects.delete",
    admin: "tereo.files.objects.admin",
  },

  // Bucket permission grants (BucketPermission rows)
  permissions: {
    read: "tereo.files.permissions.read",
    write: "tereo.files.permissions.write",
    delete: "tereo.files.permissions.delete",
    admin: "tereo.files.permissions.admin",
  },

  // Revocable shareable download links
  shares: {
    read: "tereo.files.shares.read",
    write: "tereo.files.shares.write",
    delete: "tereo.files.shares.delete",
    admin: "tereo.files.shares.admin",
  },

  // Service-level admin (covers all of the above)
  admin: "tereo.files.admin",

  WEBHOOKS: {
    ADMIN: "tereo.webhooks.admin",
    READ: "tereo.webhooks.read",
    WRITE: "tereo.webhooks.write",
    ARCHIVE: "tereo.webhooks.archive",
    DELETE: "tereo.webhooks.delete",
    EMIT: "tereo.webhooks.events.write",
    EVENT_TYPES: {
      READ: "tereo.webhooks.event-types.read",
    },
  },

  CLIENTS: {
    READ: "tereo.clients.read",
    WRITE: "tereo.clients.write",
    DELETE: "tereo.clients.delete",
    ADMIN: "tereo.clients.admin",
  },

  NOTIFICATIONS: {
    SEND: "tereo.notifications.write",
    READ: "tereo.notifications.deliveries.read",
    ADMIN: "tereo.notifications.admin",
  },

  ORGANIZATIONS: {
    SUPPORT_ACCESS: "tereo.organizations.support.write",
  },

  DEVICES: {
    READ: "tereo.devices.read",
    WRITE: "tereo.devices.write",
  },

  INTEGRATIONS: {
    READ: "tereo.integrations.read",
    WRITE: "tereo.integrations.write",
    ADMIN: "tereo.integrations.admin",
  },

  BRANDING: {
    READ: "tereo.branding.read",
    WRITE: "tereo.branding.write",
    ADMIN: "tereo.branding.admin",
  },

  AUDIT_LOGS: {
    ADMIN: "tereo.audit.admin",
    READ: "tereo.audit.read",
    WRITE: "tereo.audit.write",
    DELETE: "tereo.audit.delete",
  },
} as const;
