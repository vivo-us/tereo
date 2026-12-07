import { AcceptNewPersonSchema, AcceptSignedInSchema } from "../schemas.js";
import { validateBody } from "../../../../utils/validateReq.js";
import type { Request, Response } from "express";
import {
  acceptInviteAsNewPerson,
  acceptInviteWithToken,
} from "../../../../utils/organizationInvites.js";

/**
 * Joins the organization: as the signed-in caller (the invitation must be for
 * their address), or, with no sign-in, as a new person who creates their
 * account here.
 */
export const postAccept = async (req: Request, res: Response) => {
  if (req.auth) {
    const { token } = validateBody(AcceptSignedInSchema, req);
    res.json(await acceptInviteWithToken(req.auth, token));
    return;
  }
  res.json(
    await acceptInviteAsNewPerson(validateBody(AcceptNewPersonSchema, req))
  );
};
