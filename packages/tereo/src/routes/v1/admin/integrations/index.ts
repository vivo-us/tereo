import { createIntegration, listIntegrations } from "./controllers.js";
import { idempotent } from "../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../middleware/auth.js";
import integrationRouter from "./integration/index.js";
import { Router } from "express";

const integrationsRouter = Router();

integrationsRouter.use("/:id", integrationRouter);

integrationsRouter.get(
  "/",
  requirePermission("tereo.integrations.read"),
  listIntegrations
);
integrationsRouter.post(
  "/",
  requirePermission("tereo.integrations.write"),
  idempotent,
  createIntegration
);

export default integrationsRouter;
