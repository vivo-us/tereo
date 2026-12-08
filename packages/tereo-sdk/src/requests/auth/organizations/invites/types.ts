import type { ListPage, ListQuery } from "../../../../utils/pages.js";

export type OrganizationInviteRole = "owner" | "admin" | "member";

export type OrganizationInviteStatus =
  "pending" | "accepted" | "declined" | "revoked" | "expired" | "replaced";

/**
 * How an emailed invite's email is doing: `pending` until delivered, `sent`,
 * or `failed` once core gave up (use `resend`). `unknown` when an emailed
 * invite has no notification to read it from (it predates the link between
 * the two, or retention removed the notification). `null` when it was not
 * emailed.
 */
export type OrganizationInviteEmailStatus =
  "pending" | "sent" | "failed" | "unknown";

/** An invitation to join an organization, as the organization's staff see it. */
export interface OrganizationInvite {
  id: string;
  organizationId: string;
  /** Normalised: trimmed and lower-cased. */
  email: string;
  role: OrganizationInviteRole;
  /**
   * A pending invite past `expiresAt` still reads `pending` until the hourly
   * sweep marks it `expired`, but can no longer be accepted.
   */
  status: OrganizationInviteStatus;
  /** Whether core emailed the invite; decided once, at creation. */
  emailed: boolean;
  /** Delivery state of the email; `null` when `emailed` is false. */
  emailStatus: OrganizationInviteEmailStatus | null;
  /** The user who invited (a service's account for a client). */
  invitedBy: string;
  /** ISO-8601 timestamp. */
  expiresAt: string;
  /** ISO-8601 timestamp. */
  createdAt: string;
  /** ISO-8601 timestamp; null until the invitee or staff responded. */
  respondedAt: string | null;
  /** Set exactly when `status` is `accepted`. */
  acceptedUserId: string | null;
}

/** The invite as created. */
export interface CreatedOrganizationInvite extends OrganizationInvite {
  /**
   * The one-time link to hand to the invitee. Present only when no email
   * carried it (`emailed` is false), and only in this response.
   */
  link?: string;
}

export interface CreateOrganizationInviteBody {
  email: string;
  /** At most the caller's own organization role; `tereo.organizations.write` may offer any. */
  role: OrganizationInviteRole;
}

export interface ListOrganizationInvitesQuery extends ListQuery {
  sort?: "createdAt" | "email";
  /** One status, or several (any matches). */
  status?: OrganizationInviteStatus | OrganizationInviteStatus[];
  /** The address, exactly. Wins over `emailContains` when both are given. */
  email?: string;
  /** Part of the address, ignoring case. Ignored when `email` is set. */
  emailContains?: string;
  /** One role, or several (any matches). */
  role?: OrganizationInviteRole | OrganizationInviteRole[];
}

export type PaginatedOrganizationInvites = ListPage<OrganizationInvite>;
