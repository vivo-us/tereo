import { PERMISSIONS } from "../../../../../../definitions/permissions.js";
import { withTransaction } from "../../../../../../utils/transaction.js";
import { profileView } from "../../../../../../utils/branding/view.js";
import { hasPermission } from "../../../../../../utils/permissions.js";
import { assertIfMatch } from "../../../../../../middleware/etag.js";
import { ForbiddenError } from "../../../../../../utils/errors.js";
import { validateUser } from "../../../../../../utils/auth.js";
import db from "../../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  assertMayEditClientBranding,
  assertMayReadClientBranding,
  mayManageGrants,
  type BrandingUser,
} from "../../../../../../utils/branding/access.js";
import {
  deleteProfileTx,
  invalidateAfterWrite,
  resolveImageRefs,
  saveProfileTx,
} from "../../../../../../utils/branding/write.js";
import {
  validateBody,
  validateParams,
  refuseQuery,
  refuseBody,
} from "../../../../../../utils/validateReq.js";
import {
  BrandingClientParamsSchema,
  PutBrandingProfileSchema,
} from "./schemas.js";

const loadClient = async (req: Request) => {
  const { id } = validateParams(BrandingClientParamsSchema, req);
  return await db.clients.get(id);
};

const view = async (
  user: BrandingUser,
  client: Awaited<ReturnType<typeof loadClient>>
) => {
  let canEdit = true;
  try {
    await assertMayEditClientBranding(user, client);
  } catch (err) {
    if (!(err instanceof ForbiddenError)) throw err;
    canEdit = false;
  }
  // Listing grants needs only tereo.branding.read; adding and revoking need write.
  const canViewGrants = mayManageGrants(user, client);
  return await profileView(client, {
    canEdit,
    canManageGrants:
      canViewGrants &&
      hasPermission(user.permissions, PERMISSIONS.BRANDING.WRITE),
    canViewGrants,
  });
};

export const getClientBranding = async (req: Request, res: Response) => {
  refuseQuery(req);
  const user = validateUser(req);
  const client = await loadClient(req);
  await assertMayReadClientBranding(user, client);
  res.json(await view(user, client));
};

export const putClientBranding = async (req: Request, res: Response) => {
  refuseQuery(req);
  const user = validateUser(req);
  const client = await loadClient(req);
  await assertMayEditClientBranding(user, client);
  const values = await resolveImageRefs(
    validateBody(PutBrandingProfileSchema, req)
  );
  await withTransaction(async (tx) => {
    await assertIfMatch(req, tx, () =>
      db.brandingProfiles.lockForWrite({ clientUuid: client.id }, tx)
    );
    return saveProfileTx(tx, { client }, values, user, null);
  });
  await invalidateAfterWrite();
  res.json(await view(user, client));
};

export const deleteClientBranding = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const user = validateUser(req);
  const client = await loadClient(req);
  await assertMayEditClientBranding(user, client);
  await withTransaction((tx) => deleteProfileTx(tx, { client }, user));
  await invalidateAfterWrite();
  res.status(204).send();
};
