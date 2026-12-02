import { PERMISSIONS } from "../../../../../../../../../../definitions/permissions.js";
import { idempotent } from "../../../../../../../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../../../../../../../middleware/auth.js";
import { withEtag } from "../../../../../../../../../../middleware/etag.js";
import { Router } from "express";
import {
  deleteObjectVersionById,
  downloadObjectVersionById,
  getObjectVersionById,
  restoreObjectVersionById,
} from "./controllers.js";

/**
 * Mounted at `/versions/:versionId` by the versions router. Inherits `:name`
 * (bucket), `:id` (object), and `:versionId` via mergeParams.
 */
const versionRouter = Router({ mergeParams: true });

versionRouter.post(
  "/restore",
  requirePermission(PERMISSIONS.objects.write),
  idempotent,
  restoreObjectVersionById
);
// `/download` must be declared BEFORE `/` so the literal segment isn't
// swallowed by the base version handler.
versionRouter.get("/download", downloadObjectVersionById);
versionRouter.get("/", withEtag, getObjectVersionById);
versionRouter.delete(
  "/",
  requirePermission(PERMISSIONS.objects.delete),
  deleteObjectVersionById
);

export default versionRouter;
