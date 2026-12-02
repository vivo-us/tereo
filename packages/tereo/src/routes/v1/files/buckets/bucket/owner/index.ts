import { PERMISSIONS } from "../../../../../../definitions/permissions.js";
import { requirePermission } from "../../../../../../middleware/auth.js";
import { ifMatch } from "../../../../../../middleware/etag.js";
import { bucketVersion, getBucket } from "../controllers.js";
import { transferBucketOwnership } from "./controllers.js";
import { Router } from "express";

const ownerRouter = Router({ mergeParams: true });

ownerRouter.put(
  "/",
  requirePermission(PERMISSIONS.admin),
  ifMatch(getBucket, bucketVersion),
  transferBucketOwnership
);

export default ownerRouter;
