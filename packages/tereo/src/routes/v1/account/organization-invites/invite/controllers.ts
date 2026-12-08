import { validateUser } from "../../../../../utils/auth.js";
import { MyInviteParamsSchema } from "./schemas.js";
import type { Request, Response } from "express";
import {
  acceptInviteInApp,
  declineInviteInApp,
} from "../../../../../utils/organizationInvites.js";
import {
  validateParams,
  refuseQuery,
  refuseBody,
} from "../../../../../utils/validateReq.js";

/** Joins the organization at the invite's role. */
export const postAccept = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { inviteId } = validateParams(MyInviteParamsSchema, req);
  res.json(await acceptInviteInApp(auth, inviteId));
};

export const postDecline = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { inviteId } = validateParams(MyInviteParamsSchema, req);
  res.json(await declineInviteInApp(auth, inviteId));
};
