import { idempotent } from "../../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../../middleware/auth.js";
import { Router } from "express";
import {
  approveAccess,
  getService,
  regenerateSecret,
  revokeAccess,
  revokePreviousSecret,
  updateService,
} from "./controllers.js";

const router = Router({ mergeParams: true });

router.post(
  "/regenerate-secret",
  requirePermission("tereo.services.write"),
  idempotent,
  regenerateSecret
);
router.post(
  "/revoke-previous-secret",
  requirePermission("tereo.services.write"),
  idempotent,
  revokePreviousSecret
);
router.post(
  "/access/approve",
  requirePermission("tereo.services.access.write"),
  idempotent,
  approveAccess
);
router.post(
  "/access/revoke",
  requirePermission("tereo.services.access.write"),
  idempotent,
  revokeAccess
);

router.get("/", requirePermission("tereo.services.read"), getService);
router.patch("/", requirePermission("tereo.services.write"), updateService);

export default router;
