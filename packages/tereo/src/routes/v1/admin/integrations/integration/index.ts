import { ifMatch, withEtag } from "../../../../../middleware/etag.js";
import { idempotent } from "../../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../../middleware/auth.js";
import { Router } from "express";
import {
  getIntegration,
  regenerateSecret,
  revokePreviousSecret,
  setAudiences,
  setRoles,
  updateIntegration,
} from "./controllers.js";

const router = Router({ mergeParams: true });

router.post(
  "/regenerate-secret",
  requirePermission("tereo.integrations.write"),
  idempotent,
  regenerateSecret
);
router.post(
  "/revoke-previous-secret",
  requirePermission("tereo.integrations.write"),
  idempotent,
  revokePreviousSecret
);
router.put(
  "/roles",
  requirePermission("tereo.integrations.write"),
  ifMatch(getIntegration),
  setRoles
);
router.put(
  "/audiences",
  requirePermission("tereo.integrations.write"),
  ifMatch(getIntegration),
  setAudiences
);

router.get(
  "/",
  requirePermission("tereo.integrations.read"),
  withEtag,
  getIntegration
);
router.patch(
  "/",
  requirePermission("tereo.integrations.write"),
  ifMatch(getIntegration),
  updateIntegration
);

export default router;
