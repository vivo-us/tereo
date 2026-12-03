import { idempotentNoStore } from "../../../../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../../../../middleware/auth.js";
import { createScimToken, listScimTokens } from "./controllers.js";
import tokenRouter from "./token/index.js";
import { Router } from "express";

const router = Router({ mergeParams: true });

router.use("/:tokenId", tokenRouter);

router.get(
  "/",
  requirePermission("tereo.identity-providers.read"),
  listScimTokens
);
router.post(
  "/",
  requirePermission("tereo.identity-providers.write"),
  idempotentNoStore,
  createScimToken
);

export default router;
