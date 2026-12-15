export type MemberRole = "owner" | "admin" | "member";

export interface OrganizationMember {
  id: string;
  memberRole: MemberRole;
  createdAt: string;
  user: {
    id: string;
    email: string;
    name: string | null;
    isActive: boolean;
    /** Present when the list was asked for devices too. */
    userType?: "human" | "service_account" | "guest" | "device";
  };
}
