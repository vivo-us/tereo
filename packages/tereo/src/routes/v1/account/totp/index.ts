import { idempotentNoStore } from "../../../../middleware/idempotency.js";
import { requireCoreUi, requireRecentLogin } from "../middleware.js";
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
  idempotentNoStore,
  regenerateRecoveryCodes
);

totpRouter.post("/setup/verify", requireCoreUi, idempotentNoStore, verifySetup);
totpRouter.post(
  "/setup",
  requireCoreUi,
  requireRecentLogin,
  idempotentNoStore,
  initiateSetup
);

totpRouter.get("/", getTotpStatus);
totpRouter.delete("/", requireCoreUi, requireRecentLogin, disableTotp);

export default totpRouter;
