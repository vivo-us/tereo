import { idempotent } from "../../../../middleware/idempotency.js";
import { resendEmailVerification } from "./controllers.js";
import { Router } from "express";

const emailVerificationRouter = Router();

emailVerificationRouter.post("/", idempotent, resendEmailVerification);

export default emailVerificationRouter;
