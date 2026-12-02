import { idempotentNoStore } from "../../../../../middleware/idempotency.js";
import { ifMatch, withEtag } from "../../../../../middleware/etag.js";
import { requirePermission } from "../../../../../middleware/auth.js";
import { Router } from "express";
import {
  deleteClient,
  getClient,
  regenerateClientSecret,
  updateClient,
} from "./controllers.js";

const router = Router({ mergeParams: true });

router.post(
  "/regenerate-secret",
  requirePermission("tereo.clients.write"),
  idempotentNoStore,
  regenerateClientSecret
);

router.get("/", requirePermission("tereo.clients.read"), withEtag, getClient);
router.patch(
  "/",
  requirePermission("tereo.clients.write"),
  ifMatch(getClient),
  updateClient
);
router.delete("/", requirePermission("tereo.clients.delete"), deleteClient);

export default router;
