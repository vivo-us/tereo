import { assertMayResetCredentials, assertNotSystemUser } from "../guards.js";
import { getGuest, promoteGuest } from "../../../../../../utils/guests.js";
import { formatAdminUser } from "../../../../../../utils/transformers.js";
import { withTransaction } from "../../../../../../utils/transaction.js";
import { validateUser } from "../../../../../../utils/auth.js";
import { UserIdParamSchema } from "../schemas.js";
import type { Request, Response } from "express";
import {
  validateParams,
  refuseQuery,
  refuseBody,
} from "../../../../../../utils/validateReq.js";
import {
  disconnectTokenSocketsTx,
  notifyUserRolesChangedTx,
} from "../../../../../../utils/realtime.js";

export const promoteUser = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { id } = validateParams(UserIdParamSchema, req);
  assertNotSystemUser(id);
  await getGuest(id);

  const user = await withTransaction(
    async (tx) => {
      // The account keeps everything it holds, now with no expiry: the caller
      // must hold all of it, as for a credential reset.
      await assertMayResetCredentials(auth, id, tx);
      const { user, revokedJtis } = await promoteGuest(tx, auth, id);
      await disconnectTokenSocketsTx(tx, revokedJtis);
      await notifyUserRolesChangedTx(tx, id);
      return user;
    },
    { timeout: 30_000 }
  );
  res.json(formatAdminUser(user));
};
