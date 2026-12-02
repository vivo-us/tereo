import { ifMatch, withEtag } from "../../../../../middleware/etag.js";
import { requirePermission } from "../../../../../middleware/auth.js";
import { Router } from "express";
import {
  idempotent,
  idempotentNoStore,
} from "../../../../../middleware/idempotency.js";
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
  idempotentNoStore,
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

router.get("/", requirePermission("tereo.services.read"), withEtag, getService);
router.patch(
  "/",
  requirePermission("tereo.services.write"),
  ifMatch(getService),
  updateService
);

export default router;
