import { unlinkIdentity } from "../../../../../utils/identityProviders/identities.js";
import { validateUser } from "../../../../../utils/auth.js";
import { IdentityParamsSchema } from "./schemas.js";
import type { Request, Response } from "express";
import {
  validateParams,
  refuseQuery,
  refuseBody,
} from "../../../../../utils/validateReq.js";

export const unlinkOwnIdentity = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { id } = validateParams(IdentityParamsSchema, req);
  await unlinkIdentity(auth, auth.userId, id);
  res.status(204).send();
};
