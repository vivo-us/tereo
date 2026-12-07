import type { MemberRole } from "@/lib/types/organization";

/**
 * The roles a caller may invite at: a platform organizations writer or an
 * owner any role, an admin only admin or member (core's ceiling).
 */
export const inviteRoles = (
  canWrite: boolean,
  myRole: string | undefined
): MemberRole[] =>
  canWrite || myRole === "owner"
    ? ["owner", "admin", "member"]
    : myRole === "admin"
      ? ["admin", "member"]
      : [];
