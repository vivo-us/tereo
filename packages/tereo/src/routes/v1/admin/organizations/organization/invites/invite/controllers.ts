import { requireOrgRole } from "../../../../../../../utils/orgRoleAuth.js";
import { validateParams } from "../../../../../../../utils/validateReq.js";
import { NotFoundError } from "../../../../../../../utils/errors.js";
import { validateUser } from "../../../../../../../utils/auth.js";
import db from "../../../../../../../utils/db/index.js";
import { InviteParamsSchema } from "./schemas.js";
import type { Request, Response } from "express";
import {
  formatInvite,
  revokeInvite,
} from "../../../../../../../utils/organizationInvites.js";

export const getInvite = async (req: Request, res: Response) => {
  const params = validateParams(InviteParamsSchema, req);
  await requireOrgRole("admin", req, params.id);
  const invite = await db.organizationInvites.findById(params.inviteId);
  if (!invite || invite.organizationId !== params.id) {
    throw new NotFoundError("Invite not found");
  }
  res.json(formatInvite(invite));
};

export const postRevokeInvite = async (req: Request, res: Response) => {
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
