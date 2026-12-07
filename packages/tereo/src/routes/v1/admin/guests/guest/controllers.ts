import { disconnectTokenSocketsTx } from "../../../../../utils/realtime.js";
import { formatAdminUser } from "../../../../../utils/transformers.js";
import { withTransaction } from "../../../../../utils/transaction.js";
import { GuestIdParamSchema, UpdateGuestSchema } from "./schemas.js";
import { assertIfMatch } from "../../../../../middleware/etag.js";
import { validateUser } from "../../../../../utils/auth.js";
import db from "../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  validateBody,
  validateParams,
  refuseQuery,
} from "../../../../../utils/validateReq.js";
import {
  getManagedGuest,
  guestOrganizationId,
  updateGuest as update,
} from "../../../../../utils/guests.js";

export const getGuest = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const { id } = validateParams(GuestIdParamSchema, req);
  const user = await getManagedGuest(auth, id);
  res.json({
    ...formatAdminUser(user),
    organizationId: await guestOrganizationId(id),
  });
};

export const updateGuest = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const { id } = validateParams(GuestIdParamSchema, req);
  const body = validateBody(UpdateGuestSchema, req);

  const { user, organizationId } = await withTransaction(async (tx) => {
    await assertIfMatch(req, tx, () => db.users.lockForSignInChange(id, tx));
    const updated = await update(tx, auth, id, body);
    await disconnectTokenSocketsTx(tx, updated.revokedJtis);
    return updated;
  });
  res.json({ ...formatAdminUser(user), organizationId });
};
