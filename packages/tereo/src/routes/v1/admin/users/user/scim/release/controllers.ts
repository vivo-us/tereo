import { releaseScimUser } from "../../../../../../../utils/scim/users.js";
import { assertIfMatch } from "../../../../../../../middleware/etag.js";
import { validateUser } from "../../../../../../../utils/auth.js";
import { UserIdParamSchema } from "../../schemas.js";
import type { Request, Response } from "express";
import {
  validateParams,
  refuseQuery,
  refuseBody,
} from "../../../../../../../utils/validateReq.js";

export const releaseUser = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { id } = validateParams(UserIdParamSchema, req);
  await releaseScimUser(auth, id, (tx, lock) => assertIfMatch(req, tx, lock));
  res.status(204).send();
};
