import { AdminProfileBodySchema } from "../../../../../utils/branding/schema.js";
import { assertBrandingAdmin } from "../../../../../utils/branding/access.js";
import { withTransaction } from "../../../../../utils/transaction.js";
import { profileView } from "../../../../../utils/branding/view.js";
import { assertIfMatch } from "../../../../../middleware/etag.js";
import { validateUser } from "../../../../../utils/auth.js";
import db from "../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  deleteProfileTx,
  invalidateAfterWrite,
  resolveImageRefs,
  saveProfileTx,
} from "../../../../../utils/branding/write.js";
import {
  validateBody,
  refuseQuery,
  refuseBody,
} from "../../../../../utils/validateReq.js";

const ACCESS = { canEdit: true, canManageGrants: false, canViewGrants: false };

export const getDefaultBranding = async (req: Request, res: Response) => {
  refuseQuery(req);
  assertBrandingAdmin(validateUser(req));
  res.json(await profileView(null, ACCESS));
};

export const putDefaultBranding = async (req: Request, res: Response) => {
  refuseQuery(req);
  const user = validateUser(req);
  assertBrandingAdmin(user);
  const values = await resolveImageRefs(
    validateBody(AdminProfileBodySchema, req)
  );
  await withTransaction(async (tx) => {
    await assertIfMatch(req, tx, () =>
      db.brandingProfiles.lockForWrite({ clientUuid: null }, tx)
    );
    return saveProfileTx(tx, { client: null }, values, user, null);
  });
  await invalidateAfterWrite();
  res.json(await profileView(null, ACCESS));
};

export const deleteDefaultBranding = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const user = validateUser(req);
  assertBrandingAdmin(user);
  await withTransaction((tx) => deleteProfileTx(tx, { client: null }, user));
  await invalidateAfterWrite();
  res.status(204).send();
};
