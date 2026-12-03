import type { MemberRole, OrganizationMember } from "@/lib/types/organization";
import type { UserGroupRole } from "@/features/auth-admin/api/users/types";

export type { MemberRole, OrganizationMember };

export interface Organization {
  id: string;
  name: string;
  slug: string;
  code: string;
  isDefault: boolean;
  isActive: boolean;
  archivedAt: string | null;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateOrganizationInput {
  name: string;
  slug: string;
  code: string;
}

export interface UpdateOrganizationInput {
  name?: string;
  slug?: string;
  isActive?: boolean;
}

export interface AddMemberInput {
  userId: string;
  memberRole: MemberRole;
}

export interface UpdateMemberRoleInput {
  memberRole: MemberRole;
}

/** A role a member holds within one organization (custom roles only). */
export interface MemberOrgRole {
  id: string;
  name: string;
  displayName: string;
  expiresAt: string | null;
  via: { kind: "direct" };
}

export interface MemberOrgRolesResponse {
  organizationId: string;
  userId: string;
  /** Direct assignments only: the set the roles editor sends back. */
  roles: MemberOrgRole[];
  /** Held through the organization's groups; `PUT` never touches these. */
  groupRoles: UserGroupRole[];
}
