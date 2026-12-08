import { unlinkScimUser } from "../../../../../../utils/scim/users.js";
import { validateUser } from "../../../../../../utils/auth.js";
import { UserIdParamSchema } from "../schemas.js";
import type { Request, Response } from "express";
import {
  validateParams,
  refuseQuery,
  refuseBody,
} from "../../../../../../utils/validateReq.js";

export const unlinkUser = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { id } = validateParams(UserIdParamSchema, req);
  await unlinkScimUser(auth, id);
  res.status(204).send();
};
