import { idempotentNoStore } from "../../../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../../../middleware/auth.js";
import { issueGuestPasswordSetupLink } from "./controllers.js";
import { Router } from "express";

const passwordSetupLinkRouter = Router({ mergeParams: true });

passwordSetupLinkRouter.post(
  "/",
  requirePermission("tereo.users.guests.write"),
  idempotentNoStore,
  issueGuestPasswordSetupLink
);

export default passwordSetupLinkRouter;
