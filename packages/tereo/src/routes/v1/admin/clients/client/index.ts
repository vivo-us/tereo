import { idempotent } from "../../../../../middleware/idempotency.js";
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
  idempotent,
  regenerateClientSecret
);

router.get("/", requirePermission("tereo.clients.read"), getClient);
router.patch("/", requirePermission("tereo.clients.write"), updateClient);
router.delete("/", requirePermission("tereo.clients.delete"), deleteClient);

export default router;
