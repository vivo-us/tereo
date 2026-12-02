import { ifMatch, withEtag } from "../../../../../../middleware/etag.js";
import { requirePermission } from "../../../../../../middleware/auth.js";
import grantsRouter from "./grants/index.js";
import { Router } from "express";
import {
  deleteClientBranding,
  getClientBranding,
  putClientBranding,
} from "./controllers.js";

const router = Router({ mergeParams: true });

router.use("/grants", grantsRouter);
router.get(
  "/",
  requirePermission("tereo.branding.read"),
  withEtag,
  getClientBranding
);
router.put(
  "/",
  requirePermission("tereo.branding.write"),
  ifMatch(getClientBranding),
  putClientBranding
);
router.delete(
  "/",
  requirePermission("tereo.branding.write"),
  deleteClientBranding
);

export default router;
