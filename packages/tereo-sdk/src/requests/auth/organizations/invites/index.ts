import { tryHandleRequest } from "../../../../utils/tryHandleRequest.js";
import { toListPage } from "../../../../utils/pages.js";
import { CORE_CLIENT } from "../../../../handler.js";
import { urlPath } from "../../../paths.js";
import type {
  CreateOrganizationInviteBody,
  CreatedOrganizationInvite,
  ListOrganizationInvitesQuery,
  OrganizationInvite,
  PaginatedOrganizationInvites,
} from "./types.js";

export * from "./types.js";

type Params = Record<string, string | number | boolean>;

/** `status`, `email` and `role` travel as `filter[...]`; several values use the `in` operator. */
const listParams = ({
  status,
  email,
  emailContains,
  role,
  ...rest
}: ListOrganizationInvitesQuery): Params => {
  const params: Params = Object.fromEntries(
    Object.entries(rest).filter(([, value]) => value !== undefined)
  ) as Params;
  const setList = (field: string, value: string | string[] | undefined) => {
    if (value === undefined) return;
    if (Array.isArray(value)) {
      if (value.length === 0) return;
      params[`filter[${field}]`] = value.join(",");
      params[`filter[${field}_op]`] = "in";
    } else {
      params[`filter[${field}]`] = value;
    }
  };
  setList("status", status);
  setList("role", role);
  if (email !== undefined) params["filter[email]"] = email;
  else if (emailContains !== undefined) {
    params["filter[email]"] = emailContains;
    params["filter[email_op]"] = "contains";
  }
  return params;
};

export const createOrganizationInvite = async (
  organizationId: string,
  body: CreateOrganizationInviteBody
): Promise<CreatedOrganizationInvite> => {
  const res = await tryHandleRequest<CreatedOrganizationInvite>(
    {
      clientName: CORE_CLIENT,
      requestName: "core.organizations.invites.create",
      method: "POST",
      url: urlPath`/v1/admin/organizations/${organizationId}/invites`,
      data: body,
    },
    "AS_0123",
    `Failed to invite to organization ${organizationId}`
  );
  return res.data;
};

export const listOrganizationInvites = async (
  organizationId: string,
  query: ListOrganizationInvitesQuery = {}
): Promise<PaginatedOrganizationInvites> => {
  const res = await tryHandleRequest<PaginatedOrganizationInvites>(
    {
      clientName: CORE_CLIENT,
      requestName: "core.organizations.invites.list",
      method: "GET",
      url: urlPath`/v1/admin/organizations/${organizationId}/invites`,
      params: listParams(query),
    },
    "AS_0124",
    `Failed to list invites of organization ${organizationId}`
  );
  return toListPage(res.data);
};

export const getOrganizationInvite = async (
  organizationId: string,
  inviteId: string
): Promise<OrganizationInvite> => {
  const res = await tryHandleRequest<OrganizationInvite>(
    {
      clientName: CORE_CLIENT,
      requestName: "core.organizations.invites.get",
      method: "GET",
      url: urlPath`/v1/admin/organizations/${organizationId}/invites/${inviteId}`,
    },
    "AS_0125",
    `Failed to fetch invite ${inviteId}`
  );
  return res.data;
};

export const revokeOrganizationInvite = async (
  organizationId: string,
  inviteId: string
): Promise<OrganizationInvite> => {
  const res = await tryHandleRequest<OrganizationInvite>(
    {
      clientName: CORE_CLIENT,
      requestName: "core.organizations.invites.revoke",
      method: "POST",
      url: urlPath`/v1/admin/organizations/${organizationId}/invites/${inviteId}/revoke`,
    },
    "AS_0126",
    `Failed to revoke invite ${inviteId}`
  );
  return res.data;
};

export const resendOrganizationInvite = async (
  organizationId: string,
  inviteId: string
): Promise<OrganizationInvite> => {
  const res = await tryHandleRequest<OrganizationInvite>(
    {
      clientName: CORE_CLIENT,
      requestName: "core.organizations.invites.resend",
      method: "POST",
      url: urlPath`/v1/admin/organizations/${organizationId}/invites/${inviteId}/resend`,
    },
    "AS_0127",
    `Failed to resend invite ${inviteId}`
  );
  return res.data;
};
