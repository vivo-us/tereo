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
  regenerateSecret
);
router.post(
  "/revoke-previous-secret",
  requirePermission("tereo.services.write"),
  revokePreviousSecret
);
router.post(
  "/access/approve",
  requirePermission("tereo.services.access.write"),
  approveAccess
);
router.post(
  "/access/revoke",
  requirePermission("tereo.services.access.write"),
  revokeAccess
);

router.get("/", requirePermission("tereo.services.read"), getService);
router.patch("/", requirePermission("tereo.services.write"), updateService);

export default router;
