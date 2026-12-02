import { ifMatch, withEtag } from "../../../../../../middleware/etag.js";
import { requirePermission } from "../../../../../../middleware/auth.js";
import tokensRouter from "./tokens/index.js";
import { Router } from "express";
import {
  deleteScimConnection,
  getScimConnection,
  putScimConnection,
} from "./controllers.js";

const router = Router({ mergeParams: true });

router.use("/tokens", tokensRouter);

router.get("/", withEtag, getScimConnection);
router.put(
  "/",
  requirePermission("tereo.identity-providers.write"),
  ifMatch(getScimConnection),
  putScimConnection
);
router.delete(
  "/",
  requirePermission("tereo.identity-providers.write"),
  deleteScimConnection
);

export default router;
