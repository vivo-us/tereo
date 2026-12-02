import { ifMatch, withEtagOf } from "../../../../../../middleware/etag.js";
import { requirePermission } from "../../../../../../middleware/auth.js";
import tokensRouter from "./tokens/index.js";
import { Router } from "express";
import {
  deleteScimConnection,
  getScimConnection,
  putScimConnection,
  scimConnectionVersion,
} from "./controllers.js";

const router = Router({ mergeParams: true });

router.use("/tokens", tokensRouter);

router.get("/", withEtagOf(scimConnectionVersion), getScimConnection);
router.put(
  "/",
  requirePermission("tereo.identity-providers.write"),
  ifMatch(getScimConnection, scimConnectionVersion, { creates: true }),
  putScimConnection
);
router.delete(
  "/",
  requirePermission("tereo.identity-providers.write"),
  deleteScimConnection
);

export default router;
