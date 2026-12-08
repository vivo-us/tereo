import { requireOrgRole } from "../../../../../../../utils/orgRoleAuth.js";
import { refundOrLog } from "../../../../../../../utils/rateLimit.js";
import { validateUser } from "../../../../../../../utils/auth.js";
import db from "../../../../../../../utils/db/index.js";
import { InviteParamsSchema } from "./schemas.js";
import type { Request, Response } from "express";
import {
  formatInvites,
  resendInvite,
  inviteNotFound,
  revokeInvite,
} from "../../../../../../../utils/organizationInvites.js";
import {
  organizationInviteAddress,
  organizationInviteInviter,
} from "../../../../../../../middleware/rateLimit.js";
import {
  validateParams,
  refuseQuery,
  refuseBody,
} from "../../../../../../../utils/validateReq.js";

export const getInvite = async (req: Request, res: Response) => {
  refuseQuery(req);
  const params = validateParams(InviteParamsSchema, req);
  await requireOrgRole("admin", req, params.id);
  const invite = await db.organizationInvites.findById(params.inviteId);
  if (!invite || invite.organizationId !== params.id) {
    throw inviteNotFound();
  }
  res.json((await formatInvites([invite]))[0]);
};

export const postRevokeInvite = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const params = validateParams(InviteParamsSchema, req);
  await requireOrgRole("admin", req, params.id);
  res.json(
    await revokeInvite({
      auth,
      organizationId: params.id,
      inviteId: params.inviteId,
    })
  );
};

export const postResendInvite = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const params = validateParams(InviteParamsSchema, req);
  const callerRole = await requireOrgRole("admin", req, params.id);

  res.json(
    await resendInvite({
      auth,
      organizationId: params.id,
      inviteId: params.inviteId,
      callerRole,
      // Each resend mails a stranger, so it spends what a create does, but
      // only once the invite is known to be resendable: a refusal sends
      // nothing and must not use up the address's allowance.
      spend: async (invite) => {
        await organizationInviteInviter.check(req);
        try {
          await organizationInviteAddress.check(
            req,
            `${params.id}:${invite.email}`
          );
        } catch (err) {
          // Nothing was sent, so the inviter keeps the point spent above.
          await refundOrLog(organizationInviteInviter, req);
          throw err;
        }
      },
    })
  );
};
