import { withTransaction } from "../../../../../../../utils/transaction.js";
import { validateUser } from "../../../../../../../middleware/auth.js";
import { NotFoundError } from "../../../../../../../utils/errors.js";
import { loadAuthorizedGroup } from "../../middleware.js";
import { MemberUserIdParamSchema } from "./schemas.js";
import type { Request, Response } from "express";
import {
  validateParams,
  refuseQuery,
  refuseBody,
} from "../../../../../../../utils/validateReq.js";
import {
  notifyGroupChangeTx,
  removeMembers,
} from "../../../../../../../utils/groups.js";

export const removeMember = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { group, grantable, callerOrgRole } = await loadAuthorizedGroup(
    req,
    "write"
  );
  const { userId } = validateParams(MemberUserIdParamSchema, req);

  await withTransaction(
    async (tx) => {
      const result = await removeMembers(
        { mode: "admin", auth, grantable, callerOrgRole },
        group.id,
        [userId],
        tx
      );
      if (result.removed.length === 0) {
        throw new NotFoundError("User is not a member of this group");
      }
      await notifyGroupChangeTx(tx, result);
    },
    { timeout: 30_000 }
  );

  res.status(204).send();
};
