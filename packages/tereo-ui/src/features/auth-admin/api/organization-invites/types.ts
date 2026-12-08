import type { MemberRole } from "@/lib/types/organization";

export type InviteStatus =
  "pending" | "accepted" | "declined" | "revoked" | "expired" | "replaced";

/** `pending` until delivered, then `sent` or `failed`; `unknown` when nothing says; null when the invite was not emailed. */
export type InviteEmailStatus = "pending" | "sent" | "failed" | "unknown";

/** An invite as its invitee sees it: the email's status is the inviter's. */
export interface InviteeOrganizationInvite {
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

/** An invite as the organization's admins see it. */
export interface OrganizationInvite extends InviteeOrganizationInvite {
  emailStatus: InviteEmailStatus | null;
}

/** The create response: `link` is there only when core sent no email. */
export interface CreatedOrganizationInvite extends OrganizationInvite {
  link?: string;
}

/** An invite addressed to the signed-in user, with its organization. */
export interface AccountOrganizationInvite extends InviteeOrganizationInvite {
  organization: { id: string; name: string; slug: string };
}

export interface CreateOrganizationInviteInput {
  email: string;
  role: MemberRole;
}
