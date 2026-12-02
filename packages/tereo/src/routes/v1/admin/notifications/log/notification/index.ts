import { PERMISSIONS } from "../../../../../../definitions/permissions.js";
import { idempotent } from "../../../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../../../middleware/auth.js";
import { getNotification, retryNotification } from "./controllers.js";
import { withEtag } from "../../../../../../middleware/etag.js";
import { Router } from "express";

const { READ, ADMIN } = PERMISSIONS.NOTIFICATIONS;

const router = Router({ mergeParams: true });

router.post("/retry", requirePermission(ADMIN), idempotent, retryNotification);
router.get("/", requirePermission(READ), withEtag, getNotification);

export default router;
