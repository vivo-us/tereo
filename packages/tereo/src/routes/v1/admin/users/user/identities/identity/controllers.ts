import { unlinkIdentity } from "../../../../../../../utils/identityProviders/identities.js";
import { validateUser } from "../../../../../../../utils/auth.js";
import { assertMayResetCredentials } from "../../guards.js";
import { UserIdentityParamsSchema } from "./schemas.js";
import type { Request, Response } from "express";
import {
  validateParams,
  refuseQuery,
  refuseBody,
} from "../../../../../../../utils/validateReq.js";

export const unlinkUserIdentity = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { id, identityId } = validateParams(UserIdentityParamsSchema, req);
  // Unlinking changes how the account is entered, as an identity invite does.
  await unlinkIdentity(auth, id, identityId, (tx) =>
    assertMayResetCredentials(auth, id, tx)
  );
  res.status(204).send();
};
