import { declineInviteWithToken } from "../../../../utils/organizationInvites.js";
import { validateBody, refuseQuery } from "../../../../utils/validateReq.js";
import { InviteTokenSchema } from "../schemas.js";
import type { Request, Response } from "express";

/** Turns the invitation down, signed in as its address or not signed in. */
export const postDecline = async (req: Request, res: Response) => {
  refuseQuery(req);
  const { token } = validateBody(InviteTokenSchema, req);
  res.json(await declineInviteWithToken(req.auth ?? null, token));
};
