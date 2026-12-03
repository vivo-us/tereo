import type { Role, RolePermission } from "@/lib/types/role";
import type { OrgRef } from "@/lib/refs";

export type { Role, RolePermission };

export interface CreateRoleInput {
  name: string;
  displayName: string;
  description?: string;
  requires2fa?: boolean;
}

export interface UpdateRoleInput {
  name?: string;
  displayName?: string;
  description?: string;
  isActive?: boolean;
  requires2fa?: boolean;
  guestAssignable?: boolean;
}

export interface DuplicateRoleInput {
  name: string;
  displayName?: string;
  description?: string;
}

/** One direct assignment of a role: a user holding it in several scopes has one each. */
export interface RoleUser {
  /** The assignment's id. */
  id: string;
  userId: string;
  assignedAt: string;
  email: string;
  name: string | null;
  isActive: boolean;
  /** The organization the assignment is scoped to; null when global. */
  organizationId: string | null;
  organization: OrgRef | null;
  expiresAt: string | null;
}

/** A live group holding the role; its members hold it in the group's scope. */
export interface RoleGroup {
  id: string;
  slug: string;
  name: string;
  /** The group's organization; null for a global group. */
  organizationId: string | null;
  organization: OrgRef | null;
  createdAt: string;
  memberCount: number;
}
