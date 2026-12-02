import { ifMatch, withEtag } from "../../../../../middleware/etag.js";
import { requirePermission } from "../../../../../middleware/auth.js";
import { Router } from "express";
import {
  deleteDefaultBranding,
  getDefaultBranding,
  putDefaultBranding,
} from "./controllers.js";

const router = Router();

router.get(
  "/",
  requirePermission("tereo.branding.admin"),
  withEtag,
  getDefaultBranding
);
router.put(
  "/",
  requirePermission("tereo.branding.admin"),
  ifMatch(getDefaultBranding),
  putDefaultBranding
);
router.delete(
  "/",
  requirePermission("tereo.branding.admin"),
  deleteDefaultBranding
);

export default router;
