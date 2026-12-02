import { ifMatch, withEtag } from "../../../../../../../middleware/etag.js";
import { requirePermission } from "../../../../../../../middleware/auth.js";
import { deleteDomain, getDomain, updateDomain } from "./controllers.js";
import { Router } from "express";

const router = Router({ mergeParams: true });

router.get(
  "/",
  requirePermission("tereo.identity-providers.read"),
  withEtag,
  getDomain
);
router.patch(
  "/",
  requirePermission("tereo.identity-providers.write"),
  ifMatch(getDomain),
  updateDomain
);
router.delete(
  "/",
  requirePermission("tereo.identity-providers.write"),
  deleteDomain
);

export default router;
