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
   *
   * Takes no idempotency key from the caller, and core never stores this
   * response (it can carry the one-time link), so nothing replays it. Do not
   * retry blindly: the SDK's own retries (429, 5xx, dropped connections) share
   * one automatic key, and if the first attempt succeeded and its answer was
   * lost, the retry is a `RequestError` with `coreCode`
   * `idempotency_response_not_stored`. A new call for the same address
   * replaces the pending invite (and emails again); to recover from a lost
   * answer, `list` the organization's invites by `email` first.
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

  /**
   * Sends a pending, emailed invite again with a new link (the old one stops
   * working); `expiresAt` is kept. Throws with 409 `invite_not_pending` when
   * the invite is no longer open, 409 `invite_not_emailed` when no email
   * carried it, and 429 at the same limits as `create`.
   */
  async resend(
    organizationId: string,
    inviteId: string
  ): Promise<OrganizationInvite> {
    return await requests.auth.resendOrganizationInvite(
      organizationId,
      inviteId
    );
  }
}

/** Organization-side operations for an app service. */
export class OrganizationsClient {
  readonly invites = new OrganizationInvitesClient();
}
