import { idempotent } from "../../../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../../../middleware/auth.js";
import { sendEmailVerification } from "./controllers.js";
import { Router } from "express";

const emailVerificationRouter = Router({ mergeParams: true });

emailVerificationRouter.post(
  "/",
  requirePermission("tereo.users.write"),
  idempotent,
  sendEmailVerification
);

export default emailVerificationRouter;
