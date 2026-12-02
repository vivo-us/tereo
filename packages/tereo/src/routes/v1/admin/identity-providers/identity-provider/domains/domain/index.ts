import { requirePermission } from "../../../../../../../middleware/auth.js";
import { deleteDomain, getDomain, updateDomain } from "./controllers.js";
import { Router } from "express";

const router = Router({ mergeParams: true });

router.get("/", requirePermission("tereo.identity-providers.read"), getDomain);
router.patch(
  "/",
  requirePermission("tereo.identity-providers.write"),
  updateDomain
);
router.delete(
  "/",
  requirePermission("tereo.identity-providers.write"),
  deleteDomain
);

export default router;
