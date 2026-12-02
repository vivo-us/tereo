import { ifMatch, withEtag } from "../../../../../middleware/etag.js";
import { idempotent } from "../../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../../middleware/auth.js";
import { requireProvider } from "./middleware.js";
import domainsRouter from "./domains/index.js";
import scimRouter from "./scim/index.js";
import { Router } from "express";
import {
  activateIdentityProvider,
  deactivateIdentityProvider,
  getIdentityProvider,
  updateIdentityProvider,
} from "./controllers.js";

const router = Router({ mergeParams: true });

// Reading is the floor for everything below; routes that change something
// ask for tereo.identity-providers.write on top.
router.use(requirePermission("tereo.identity-providers.read"));
router.use(requireProvider);

router.use("/domains", domainsRouter);
router.use("/scim", scimRouter);

router.post(
  "/deactivate",
  requirePermission("tereo.identity-providers.write"),
  idempotent,
  deactivateIdentityProvider
);
router.post(
  "/activate",
  requirePermission("tereo.identity-providers.write"),
  idempotent,
  activateIdentityProvider
);

router.get("/", withEtag, getIdentityProvider);
router.patch(
  "/",
  requirePermission("tereo.identity-providers.write"),
  ifMatch(getIdentityProvider),
  updateIdentityProvider
);

export default router;
