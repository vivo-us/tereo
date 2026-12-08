import { formatOwnService } from "../../../../utils/transformers.js";
import { callerService } from "../../../../utils/callerService.js";
import { refuseQuery } from "../../../../utils/validateReq.js";
import { NotFoundError } from "../../../../utils/errors.js";
import { validateUser } from "../../../../utils/auth.js";
import type { Request, Response } from "express";
import db from "../../../../utils/db/index.js";

/** The calling service's own row and the access it holds. */
export const getOwnService = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const service = await callerService(auth);
  if (!service) throw new NotFoundError("This account belongs to no service");

  const access = await db.serviceAccess.listOwn(service.id);
  res.json(formatOwnService(service, access));
};
