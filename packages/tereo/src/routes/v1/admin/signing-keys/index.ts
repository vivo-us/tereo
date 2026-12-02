import { listSigningKeys, rotateSigningKeys } from "./controllers.js";
import { requirePermission } from "../../../../middleware/auth.js";
import { Router } from "express";

const signingKeysRouter = Router();

signingKeysRouter.post(
  "/rotate",
  requirePermission("tereo.settings.write"),
  rotateSigningKeys
);

signingKeysRouter.get(
  "/",
  requirePermission("tereo.settings.read"),
  listSigningKeys
);

export default signingKeysRouter;
