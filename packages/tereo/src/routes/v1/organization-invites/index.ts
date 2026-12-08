import { refuseForeignOrigins } from "../../../middleware/originCheck.js";
import { optionalAuth } from "./middleware.js";
import inspectRouter from "./inspect/index.js";
import declineRouter from "./decline/index.js";
import acceptRouter from "./accept/index.js";
import { Router } from "express";
import {
  rateLimitGeneral,
  rateLimitPreAuth,
} from "../../../middleware/rateLimit.js";

// No authentication required: the invitation's token is the credential. A
// signed-in caller is recognized, for accepting as their own account.
const organizationInvitesRouter = Router();

// Before the limiters, which a refused request must not spend.
organizationInvitesRouter.use(
  refuseForeignOrigins,
  rateLimitPreAuth,
  optionalAuth,
  rateLimitGeneral
);

organizationInvitesRouter.use("/inspect", inspectRouter);
organizationInvitesRouter.use("/accept", acceptRouter);
organizationInvitesRouter.use("/decline", declineRouter);

export default organizationInvitesRouter;
