import { requests } from "../handler.js";
import type {
  CreateOrganizationInviteBody,
  CreatedOrganizationInvite,
  ListOrganizationInvitesQuery,
  OrganizationInvite,
  PaginatedOrganizationInvites,
} from "../requests/auth/organizations/invites/types.js";

/**
 * Invitations to an organization. Needs `tereo.organizations.write`, or an
 * organization role of `admin` or `owner` held by the service's account.
 */
export class OrganizationInvitesClient {
  /**
   * Invites an email address with an organization role; the invitee accepts
   * before becoming a member. The result carries a one-time `link` only when
   * core could not email the invite (`emailed` is false).
   */
  async create(
    organizationId: string,
    body: CreateOrganizationInviteBody
  ): Promise<CreatedOrganizationInvite> {
    return await requests.auth.createOrganizationInvite(organizationId, body);
  }

  async list(
    organizationId: string,
    query: ListOrganizationInvitesQuery = {}
  ): Promise<PaginatedOrganizationInvites> {
    return await requests.auth.listOrganizationInvites(organizationId, query);
  }

  async get(
    organizationId: string,
    inviteId: string
  ): Promise<OrganizationInvite> {
    return await requests.auth.getOrganizationInvite(organizationId, inviteId);
  }

  /** Throws with 409 `invite_not_pending` when the invite is no longer pending. */
  async revoke(
    organizationId: string,
    inviteId: string
  ): Promise<OrganizationInvite> {
    return await requests.auth.revokeOrganizationInvite(
      organizationId,
      inviteId
    );
  }
}

/** Organization-side operations for an app service. */
export class OrganizationsClient {
  readonly invites = new OrganizationInvitesClient();
}
