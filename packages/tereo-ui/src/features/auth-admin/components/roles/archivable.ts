import type { Role } from "@/features/auth-admin/api/roles/types";

/**
 * Whether a role's row offers Archive or Restore. System and provisioned roles
 * never do, and core archives a role only once it is deactivated.
 */
export const canArchiveOrRestore = (role: Role): boolean =>
  !role.isSystem &&
  !role.provisioned &&
  (role.archivedAt !== null || !role.isActive);
