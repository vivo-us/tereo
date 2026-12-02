import { handleMulterErrors, requireBrandingEditor } from "./middleware.js";
import { idempotent } from "../../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../../middleware/auth.js";
import { uploadAsset } from "./controllers.js";
import { Router } from "express";

const router = Router();

router.post(
  "/",
  requirePermission("tereo.branding.write"),
  requireBrandingEditor,
  handleMulterErrors,
  idempotent,
  uploadAsset
);

export default router;
