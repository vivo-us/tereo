import { idempotent } from "../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../middleware/auth.js";
import identityProviderRouter from "./identity-provider/index.js";
import { Router } from "express";
import {
  createIdentityProvider,
  listIdentityProviders,
} from "./controllers.js";

const identityProvidersRouter = Router();

identityProvidersRouter.use("/:id", identityProviderRouter);

identityProvidersRouter.get(
  "/",
  requirePermission("tereo.identity-providers.read"),
  listIdentityProviders
);
identityProvidersRouter.post(
  "/",
  requirePermission("tereo.identity-providers.write"),
  idempotent,
  createIdentityProvider
);

export default identityProvidersRouter;
