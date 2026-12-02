import { requirePermission } from "../../../../../middleware/auth.js";
import { withEtag } from "../../../../../middleware/etag.js";
import { getPermission } from "./controllers.js";
import { Router } from "express";

const router = Router({ mergeParams: true });

router.get(
  "/",
  requirePermission("tereo.permissions.read"),
  withEtag,
  getPermission
);

export default router;
