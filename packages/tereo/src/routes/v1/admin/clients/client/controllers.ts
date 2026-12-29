import { getDefaultOrganizationId } from "../../../../../utils/defaultOrganization.js";
import { UserType } from "../../../../../../prisma/generated/client/index.js";
import { invalidateAfterWrite } from "../../../../../utils/branding/write.js";
import { disconnectTokenSocketsTx } from "../../../../../utils/realtime.js";
import { assertIfMatch, lockRow } from "../../../../../middleware/etag.js";
import { wildcardUriProblems } from "../../../../../utils/redirectUris.js";
import { UpdateClientSchema, type UpdateClientInput } from "./schemas.js";
import { withTransaction } from "../../../../../utils/transaction.js";
import { generateClientSecret } from "../../../../../utils/crypto.js";
import { formatClient } from "../../../../../utils/transformers.js";
import { validateUser } from "../../../../../utils/auth.js";
import db from "../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import env from "../../../../../env.js";
import {
  LOGIN_CLIENT,
  loginClientConfig,
} from "../../../../../definitions/index.js";
import {
  validateBody,
  validateParams,
  refuseQuery,
  refuseBody,
} from "../../../../../utils/validateReq.js";
import {
  deleteLoginClientTx,
  withRetired,
} from "../../../../../utils/clients.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  ManagedByProvisioningError,
  NotFoundError,
  ValidationError,
} from "../../../../../utils/errors.js";
import {
  logAuditTx,
  computeChanges,
  emitTx,
} from "../../../../../utils/outbox.js";
import {
  ClientIdParamSchema,
  PUBLIC_CLIENT_ALLOWED_GRANTS,
} from "../schemas.js";
import {
  assertMayChangeAudience,
  canManageAllClients,
  verifyAudience,
  verifyScopes,
} from "../utils.js";

/**
 * A service's or an integration's client is managed with it, under
 * /admin/services or /admin/integrations.
 */
const refuseServiceClient = async (id: string) => {
  const owner = await db.services.getByClientId(id);
  if (owner) {
    throw new ConflictError(
      owner.kind === "integration"
        ? "This client belongs to an integration; manage it under /admin/integrations"
        : "This client belongs to a service; manage it under /admin/services"
    );
  }
};

const refuseProvisioned = (client: { provisioned: boolean }) => {
  if (client.provisioned) throw new ManagedByProvisioningError();
};

/**
 * The admin UI's client type, grant types and redirect URIs follow from
 * UI_BASE_URL and are set at every start (`loginClientConfig`); an edit would
 * only lock the UI out until the next one. Consent is always skipped for it
 * and its audience comes from its scopes, so those two have no effect. Its
 * redirect URIs stay exact: a wildcard would hand core's own client's codes
 * to any page it matched.
 * The scopes the UI signs in with are put back at every start too: more may
 * be added, none of those removed. Post-logout URIs stay on the UI's origin.
 */
const refuseLockedLoginClientFields = (body: UpdateClientInput) => {
  const locked = (
    [
      "redirectUris",
      "grantTypes",
      "clientType",
      "consentRequired",
      "wildcardRedirectUris",
      "audience",
    ] as const
  ).filter((field) => body[field] !== undefined);
  if (locked.length > 0) {
    throw new ConflictError(
      `The admin UI's login client fixes ${locked.join(", ")}; they cannot be edited`
    );
  }
  const scopes = body.scopes;
  const dropped = scopes
    ? loginClientConfig(env.UI_BASE_URL).scopes.filter(
        (scope) => !scopes.includes(scope)
      )
    : [];
  if (dropped.length > 0) {
    throw new ConflictError(
      `The admin UI signs in with the scopes ${dropped.join(", ")}; they cannot be removed from its login client`
    );
  }
  // The client skips consent and is trusted as core's own: a sign-out must
  // not hand the browser to another site.
  const uiOrigin = new URL(env.UI_BASE_URL).origin;
  const foreign = (body.postLogoutRedirectUris ?? []).filter(
    (uri) => new URL(uri).origin !== uiOrigin
  );
  if (foreign.length > 0) {
    throw new ConflictError(
      `The admin UI's login client returns from sign-out only to ${uiOrigin}; ${foreign.join(", ")} cannot be a post-logout redirect URI`
    );
  }
};

/**
 * A device's client signs in with its key alone (docs/devices.md): it has no
 * redirect URIs, so none, and no wildcard for them, can be set on it.
 */
const refuseDeviceRedirectFields = async (
  id: string,
  body: UpdateClientInput
) => {
  const fields = (
    ["redirectUris", "postLogoutRedirectUris", "wildcardRedirectUris"] as const
  ).filter((field) => body[field] !== undefined);
  if (fields.length === 0) return;
  if (await db.devices.findByClientRowId(id)) {
    throw new ConflictError(
      `A device's client has no redirect URIs; ${fields.join(", ")} cannot be edited`
    );
  }
};

const assertOwnerOrAdmin = (
  ownerId: string,
  user: ReturnType<typeof validateUser>,
  action: string
) => {
  if (ownerId !== user.userId && !canManageAllClients(user)) {
    throw new ForbiddenError(
      `Only the client's owner or a tereo.clients.admin can ${action} it`
    );
  }
};

export const getClient = async (req: Request, res: Response) => {
  refuseQuery(req);
  const user = validateUser(req);
  const params = validateParams(ClientIdParamSchema, req);

  const client = await db.clients.getWithRelations(params.id);
  assertOwnerOrAdmin(client.ownerId, user, "view");
  res.json(formatClient(client));
};

export const updateClient = async (req: Request, res: Response) => {
  refuseQuery(req);
  const user = validateUser(req);
  const params = validateParams(ClientIdParamSchema, req);
  await refuseServiceClient(params.id);
  const body = validateBody(UpdateClientSchema, req);

  const existingClient = await db.clients.get(params.id);
  assertOwnerOrAdmin(existingClient.ownerId, user, "update");
  refuseProvisioned(existingClient);
  if (existingClient.clientId === LOGIN_CLIENT.clientId) {
    refuseLockedLoginClientFields(body);
  }
  await refuseDeviceRedirectFields(params.id, body);
  if (body.scopes) await verifyScopes(body.scopes);
  const audience = body.audience && (await verifyAudience(body.audience));
  if (
    audience &&
    audience.join("\n") !== [...existingClient.audience].sort().join("\n")
  ) {
    assertMayChangeAudience(user);
  }

  // Validate ownership transfer
  if (body.ownerId && body.ownerId !== existingClient.ownerId) {
    const newOwner = await db.users.getFromBody(body.ownerId);
    if (newOwner.userType !== UserType.human) {
      throw new BadRequestError(
        "invalid_owner",
        "Only human users can own OAuth clients. Service accounts cannot be owners."
      );
    }
    if (!newOwner.isActive) {
      throw new BadRequestError(
        "invalid_owner",
        "An inactive user cannot own an OAuth client"
      );
    }
  }

  const effectiveClientType = body.clientType ?? existingClient.clientType;
  // A confidential client authenticates with its secret, so one switched
  // from public without a secret gets one, returned once as on create.
  const secret =
    body.clientType === "confidential" &&
    existingClient.clientType !== "confidential" &&
    !existingClient.clientSecret
      ? generateClientSecret()
      : null;
  const effectiveGrantTypes = body.grantTypes ?? existingClient.grantTypes;
  const effectiveRedirectUris =
    body.redirectUris ?? existingClient.redirectUris;

  // URIs this request adds are checked, and every URI when it turns
  // wildcardRedirectUris on or off. A `*` URI a client without the setting
  // stored before it existed stays a literal, and editing other fields
  // leaves it alone.
  const wildcardRedirectUris =
    body.wildcardRedirectUris ?? existingClient.wildcardRedirectUris;
  const settingChanged =
    wildcardRedirectUris !== existingClient.wildcardRedirectUris;
  const wildcardIssues = (
    ["redirectUris", "postLogoutRedirectUris"] as const
  ).flatMap((field) => {
    const uris = body[field] ?? existingClient[field];
    const checked = settingChanged
      ? uris
      : uris.filter((uri) => !existingClient[field].includes(uri));
    return wildcardUriProblems(checked, wildcardRedirectUris).map(
      (message) => ({ path: field, message })
    );
  });
  if (wildcardIssues.length > 0) {
    throw new ValidationError("Invalid wildcard redirect URIs", wildcardIssues);
  }

  if (effectiveClientType === "public") {
    const invalidGrants = effectiveGrantTypes.filter(
      (gt) => !PUBLIC_CLIENT_ALLOWED_GRANTS.includes(gt)
    );
    if (invalidGrants.length > 0) {
      throw new BadRequestError(
        "invalid_request",
        "Public clients can only use authorization_code and refresh_token grant types"
      );
    }
    if (effectiveRedirectUris.length === 0) {
      throw new BadRequestError(
        "invalid_request",
        "Public clients must have at least one redirect URI"
      );
    }
  }

  const client = await withTransaction(async (tx) => {
    await assertIfMatch(req, tx, () =>
      lockRow(tx, '"auth"."oauth_clients"', params.id)
    );
    const updated = await db.clients.update(
      {
        id: params.id,
        ...body,
        audience,
        ...(secret && { clientSecret: secret.hashedSecret }),
      },
      tx
    );
    await logAuditTx(tx, {
      auth: user,
      action: "UPDATE",
      entityType: "OAuthClient",
      entityId: updated.id,
      entityName: updated.name,
      // The API's view, never the secret hashes; a generated secret is
      // noted in metadata.
      changes: computeChanges(
        formatClient(existingClient),
        formatClient(updated)
      ),
      ...(secret && { metadata: { action: "secret_generated" } }),
    });
    await emitTx(tx, {
      organizationId: getDefaultOrganizationId(),
      eventType: "tereo.auth.client.updated",
      entityType: "OAuthClient",
      entityId: updated.id,
      data: formatClient(updated) as Record<string, unknown>,
    });
    return updated;
  });

  const full = await db.clients.getWithRelations(client.id);
  res.json(
    secret ? formatClient(full, true, secret.plainSecret) : formatClient(full)
  );
};

export const deleteClient = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const user = validateUser(req);
  const params = validateParams(ClientIdParamSchema, req);
  await refuseServiceClient(params.id);

  const existingClient = await db.clients.get(params.id);
  assertOwnerOrAdmin(existingClient.ownerId, user, "delete");
  refuseProvisioned(existingClient);
  // The admin UI signs in through it; without it nobody could.
  if (existingClient.clientId === LOGIN_CLIENT.clientId) {
    throw new ConflictError("The admin UI's login client cannot be deleted");
  }
  await withTransaction(async (tx) => {
    // The provisioning set brands it by client ID; with the client gone, the
    // next apply could not resolve it and core would not start.
    await db.brandingProfiles.lockForWrite({ clientUuid: params.id }, tx);
    const profile = await db.brandingProfiles.getByClientUuid(params.id, tx);
    if (profile?.provisioned) {
      throw new ManagedByProvisioningError(
        "This client's branding is managed by the provisioning file; remove it there and restart core first",
        { details: { provisionedFrom: profile.provisionedFrom } }
      );
    }
    await disconnectTokenSocketsTx(
      tx,
      await deleteLoginClientTx(tx, existingClient, user)
    );
  });
  // Its profile went with it; a client recreated under the same id is unbranded.
  await invalidateAfterWrite();

  res.status(204).send();
};

export const regenerateClientSecret = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const user = validateUser(req);
  const params = validateParams(ClientIdParamSchema, req);
  await refuseServiceClient(params.id);

  const client = await db.clients.get(params.id);
  assertOwnerOrAdmin(client.ownerId, user, "regenerate the secret of");
  refuseProvisioned(client);
  if (client.clientType === "public") {
    throw new BadRequestError(
      "invalid_request",
      "Cannot regenerate secret for public clients"
    );
  }

  const { plainSecret, hashedSecret } = generateClientSecret();

  const updated = await withTransaction(async (tx) => {
    // Locked, so a concurrent regeneration's secret is retired too.
    const current = await db.clients.lockRetiredSecrets(params.id, tx);
    if (!current) throw new NotFoundError("Client not found");
    const result = await db.clients.update(
      {
        id: params.id,
        clientSecret: hashedSecret,
        retiredSecretHashes: withRetired(
          current.retired_secret_hashes,
          current.client_secret
        ),
      },
      tx
    );
    await logAuditTx(tx, {
      auth: user,
      action: "UPDATE",
      entityType: "OAuthClient",
      entityId: result.id,
      entityName: result.name,
      metadata: {
        clientId: result.clientId,
        action: "secret_regenerated",
      },
    });
    await emitTx(tx, {
      organizationId: getDefaultOrganizationId(),
      eventType: "tereo.auth.client.secret-regenerated",
      entityType: "OAuthClient",
      entityId: result.id,
      data: { id: result.id, clientId: result.clientId, name: result.name },
    });
    return result;
  });

  const full = await db.clients.getWithRelations(updated.id);
  res.json(formatClient(full, true, plainSecret));
};
