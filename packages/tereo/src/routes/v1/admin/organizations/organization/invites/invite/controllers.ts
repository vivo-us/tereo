import { requireOrgRole } from "../../../../../../../utils/orgRoleAuth.js";
import { NotFoundError } from "../../../../../../../utils/errors.js";
import { validateUser } from "../../../../../../../utils/auth.js";
import db from "../../../../../../../utils/db/index.js";
import { InviteParamsSchema } from "./schemas.js";
import type { Request, Response } from "express";
import {
  formatInvite,
  revokeInvite,
} from "../../../../../../../utils/organizationInvites.js";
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
    throw new NotFoundError("Invite not found");
  }
  res.json(formatInvite(invite));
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
