import { requireCoreUi, requireRecentLogin } from "../middleware.js";
import { idempotent } from "../../../../middleware/idempotency.js";
import { Router } from "express";
import {
  getTotpStatus,
  initiateSetup,
  verifySetup,
  disableTotp,
  regenerateRecoveryCodes,
} from "./controllers.js";

const totpRouter = Router();

totpRouter.post(
  "/recovery-codes",
  requireCoreUi,
  requireRecentLogin,
  idempotent,
  regenerateRecoveryCodes
);

totpRouter.post("/setup/verify", requireCoreUi, idempotent, verifySetup);
totpRouter.post(
  "/setup",
  requireCoreUi,
  requireRecentLogin,
  idempotent,
  initiateSetup
);

totpRouter.get("/", getTotpStatus);
totpRouter.delete("/", requireCoreUi, requireRecentLogin, disableTotp);

export default totpRouter;
