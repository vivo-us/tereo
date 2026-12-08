import { getDefaultOrganizationId } from "../../../../../../../utils/defaultOrganization.js";
import { withTransaction } from "../../../../../../../utils/transaction.js";
import { emitTx, logAuditTx } from "../../../../../../../utils/outbox.js";
import { NotFoundError } from "../../../../../../../utils/errors.js";
import { validateUser } from "../../../../../../../utils/auth.js";
import { IdentityInviteParamsSchema } from "./schemas.js";
import db from "../../../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  validateParams,
  refuseQuery,
  refuseBody,
} from "../../../../../../../utils/validateReq.js";

export const withdrawIdentityInvite = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { id, providerId } = validateParams(IdentityInviteParamsSchema, req);

  const invite = await db.userIdentities.getInvite(id, providerId);
  if (!invite) throw new NotFoundError("Invite not found");
  const user = await db.users.get(id);

  await withTransaction(async (tx) => {
    if ((await db.userIdentities.deleteInvite(id, providerId, tx)) === 0) {
      throw new NotFoundError("Invite not found");
    }
    await logAuditTx(tx, {
      auth,
      action: "DELETE",
      entityType: "IdentityInvite",
      entityId: invite.id,
      entityName: user.email,
      metadata: { userId: id, providerId },
    });
    await emitTx(tx, {
      organizationId: getDefaultOrganizationId(),
      eventType: "tereo.auth.user.identity-invite-withdrawn",
      entityType: "IdentityInvite",
      entityId: invite.id,
      data: { userId: id, email: user.email, providerId },
    });
  });

  res.status(204).send();
};
