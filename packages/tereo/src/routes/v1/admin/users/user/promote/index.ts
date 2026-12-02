import { idempotent } from "../../../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../../../middleware/auth.js";
import { promoteUser } from "./controllers.js";
import { Router } from "express";

const promoteRouter = Router({ mergeParams: true });

promoteRouter.post(
  "/",
  requirePermission("tereo.users.write"),
  idempotent,
  promoteUser
);

export default promoteRouter;
