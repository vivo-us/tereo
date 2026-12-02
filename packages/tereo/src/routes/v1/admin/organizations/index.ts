import { idempotent } from "../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../middleware/auth.js";
import organizationRouter from "./organization/index.js";
import { Router } from "express";
import {
  createOrganization,
  getDefaultOrganization,
  listOrganizations,
} from "./controllers.js";

const organizationsRouter = Router();

// Specific lookup routes must be registered before the catch-all /:id mount.
organizationsRouter.get(
  "/default",
  requirePermission("tereo.organizations.read"),
  getDefaultOrganization
);

organizationsRouter.use("/:id", organizationRouter);

organizationsRouter.get(
  "/",
  requirePermission("tereo.organizations.read"),
  listOrganizations
);
organizationsRouter.post(
  "/",
  requirePermission("tereo.organizations.write"),
  idempotent,
  createOrganization
);

export default organizationsRouter;
