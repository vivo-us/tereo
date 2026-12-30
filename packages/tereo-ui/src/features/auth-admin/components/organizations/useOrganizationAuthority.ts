import { inviteRoles } from "@/features/auth-admin/api/organization-invites/inviteRoles";
import { useAuth } from "@/lib/auth";

/**
 * What the viewer may do in an organization. Core lets
 * tereo.organizations.write, or the caller's role in this organization,
 * through: an owner may edit it, an admin or owner may manage its members.
 */
export const useOrganizationAuthority = (id: string) => {
  const { hasPermission, organizations } = useAuth();
  const myRole = organizations.find((o) => o.id === id)?.memberRole;
  const canWrite = hasPermission("tereo.organizations.write");
  const canManageMembers = canWrite || myRole === "owner" || myRole === "admin";

  return {
    /** Adding a member directly is tereo.organizations.write alone. */
    canAddMembers: canWrite,
    canEdit: canWrite || myRole === "owner",
    canManageMembers,
    /** Needs tereo.organizations.write or any membership here as well. */
    canInviteGuests:
      hasPermission("tereo.users.guests.write") &&
      (canWrite || myRole !== undefined),
    /** Inviting follows member management; the roles stop at the caller's own. */
    invitableRoles: inviteRoles(canWrite, myRole),
    /** Core lists an organization's groups to its admins too. */
    canSeeGroups: hasPermission("tereo.groups.read") || canManageMembers,
    canCreateGroups: hasPermission("tereo.groups.write") || canManageMembers,
  };
};
