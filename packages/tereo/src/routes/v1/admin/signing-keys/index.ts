import { listSigningKeys, rotateSigningKeys } from "./controllers.js";
import { idempotent } from "../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../middleware/auth.js";
import { Router } from "express";

const signingKeysRouter = Router();

signingKeysRouter.post(
  "/rotate",
  requirePermission("tereo.settings.write"),
  idempotent,
  rotateSigningKeys
);

signingKeysRouter.get(
  "/",
  requirePermission("tereo.settings.read"),
  listSigningKeys
);

export default signingKeysRouter;
