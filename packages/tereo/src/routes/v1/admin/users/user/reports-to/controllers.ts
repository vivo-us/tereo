import { hasPermission } from "../../../../../../utils/permissions.js";
import { assertIfMatch } from "../../../../../../middleware/etag.js";
import { ForbiddenError } from "../../../../../../utils/errors.js";
import { validateUser } from "../../../../../../utils/auth.js";
import db from "../../../../../../utils/db/index.js";
import { SetReportsToSchema } from "./schemas.js";
import { UserIdParamSchema } from "../schemas.js";
import type { Request, Response } from "express";
import { getUser } from "../controllers.js";
import {
  validateBody,
  validateParams,
  refuseQuery,
  refuseBody,
} from "../../../../../../utils/validateReq.js";
import {
  clearReportsTo,
  setReportsTo,
} from "../../../../../../utils/reportsTo.js";

/**
 * The user, whose ETag a reporting-line change matches, as `GET` shows it:
 * only to a caller with `tereo.users.read`. To one holding only
 * `tereo.users.reports.write` there is no version to match, and the change is
 * checked by the rest of its guard alone.
 */
/** Runs under `PUT`, so it reads the request's body no more than `getUser` does. */
export const getUserIfReadable = async (req: Request, res: Response) => {
  refuseQuery(req);
  if (!hasPermission(validateUser(req).permissions, "tereo.users.read")) {
    throw new ForbiddenError();
  }
  await getUser(req, res);
};

export const putReportsTo = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const { id } = validateParams(UserIdParamSchema, req);
  const { userId } = validateBody(SetReportsToSchema, req);
  res.json(
    await setReportsTo(auth, id, userId, undefined, (tx) =>
      assertIfMatch(req, tx, () => db.users.lockForSignInChange(id, tx))
    )
  );
};

export const deleteReportsTo = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { id } = validateParams(UserIdParamSchema, req);
  await clearReportsTo(auth, id);
  res.status(204).end();
};
