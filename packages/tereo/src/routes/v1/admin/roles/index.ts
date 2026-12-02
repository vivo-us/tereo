import { idempotent } from "../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../middleware/auth.js";
import { createRole, listRoles } from "./controllers.js";
import roleRouter from "./role/index.js";
import { Router } from "express";

const rolesRouter = Router();

rolesRouter.use("/:id", roleRouter);

rolesRouter.get("/", requirePermission("tereo.roles.read"), listRoles);
rolesRouter.post(
  "/",
  requirePermission("tereo.roles.write"),
  idempotent,
  createRole
);

export default rolesRouter;
