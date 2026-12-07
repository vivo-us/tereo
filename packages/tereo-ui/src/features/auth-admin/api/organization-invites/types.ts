import type { MemberRole } from "@/lib/types/organization";

export type InviteStatus =
  "pending" | "accepted" | "declined" | "revoked" | "expired" | "replaced";

export interface OrganizationInvite {
  id: string;
  organizationId: string;
  email: string;
  role: MemberRole;
  status: InviteStatus;
  emailed: boolean;
  invitedBy: string;
  expiresAt: string;
  createdAt: string;
  respondedAt: string | null;
  acceptedUserId: string | null;
}

/** The create response: `link` is there only when core sent no email. */
export interface CreatedOrganizationInvite extends OrganizationInvite {
  link?: string;
}

/** An invite addressed to the signed-in user, with its organization. */
export interface AccountOrganizationInvite extends OrganizationInvite {
  organization: { id: string; name: string; slug: string };
}

export interface CreateOrganizationInviteInput {
  email: string;
  role: MemberRole;
}
