import { PERMISSIONS } from "../../../../../../definitions/permissions.js";
import { ifMatch, withEtag } from "../../../../../../middleware/etag.js";
import { idempotent } from "../../../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../../../middleware/auth.js";
import { Router } from "express";
import {
  deleteConnection,
  getConnection,
  setDefaultConnection,
  testConnection,
  updateConnection,
} from "./controllers.js";

const { READ, ADMIN } = PERMISSIONS.NOTIFICATIONS;

const router = Router({ mergeParams: true });

router.post(
  "/default",
  requirePermission(ADMIN),
  idempotent,
  setDefaultConnection
);
router.post("/test", requirePermission(ADMIN), idempotent, testConnection);

router.get("/", requirePermission(READ), withEtag, getConnection);
router.patch(
  "/",
  requirePermission(ADMIN),
  ifMatch(getConnection),
  updateConnection
);
router.delete("/", requirePermission(ADMIN), deleteConnection);

export default router;
