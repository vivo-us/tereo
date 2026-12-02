import { idempotentNoStore } from "../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../middleware/auth.js";
import serviceRouter from "./service/index.js";
import { Router } from "express";
import {
  createService,
  listServiceAccess,
  listServices,
} from "./controllers.js";

const servicesRouter = Router();

servicesRouter.get(
  "/access",
  requirePermission("tereo.services.read"),
  listServiceAccess
);

servicesRouter.use("/:id", serviceRouter);

servicesRouter.get("/", requirePermission("tereo.services.read"), listServices);
servicesRouter.post(
  "/",
  requirePermission("tereo.services.write"),
  idempotentNoStore,
  createService
);

export default servicesRouter;
