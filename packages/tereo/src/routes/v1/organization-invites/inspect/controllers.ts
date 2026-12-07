import { validateBody, refuseQuery } from "../../../../utils/validateReq.js";
import { inspectInvite } from "../../../../utils/organizationInvites.js";
import { InviteTokenSchema } from "../schemas.js";
import type { Request, Response } from "express";

/** Who invited whom to what, for the invitation page. Consumes nothing. */
export const postInspect = async (req: Request, res: Response) => {
  refuseQuery(req);
  const { token } = validateBody(InviteTokenSchema, req);
  res.json(await inspectInvite(token));
};
