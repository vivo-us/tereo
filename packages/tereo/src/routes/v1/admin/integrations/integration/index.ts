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
router.put("/roles", requirePermission("tereo.integrations.write"), setRoles);
router.put(
  "/audiences",
  requirePermission("tereo.integrations.write"),
  setAudiences
);

router.get("/", requirePermission("tereo.integrations.read"), getIntegration);
router.patch(
  "/",
  requirePermission("tereo.integrations.write"),
  updateIntegration
);

export default router;
