import { PERMISSIONS } from "../../../../../../../../definitions/permissions.js";
import { requirePermission } from "../../../../../../../../middleware/auth.js";
import { Router } from "express";
import {
  ifMatch,
  withEtagOf,
} from "../../../../../../../../middleware/etag.js";
import {
  getShare,
  revokeShare,
  shareVersion,
  updateShare,
} from "./controllers.js";

const shareRouter = Router({ mergeParams: true });

shareRouter.get(
  "/",
  requirePermission(PERMISSIONS.shares.read),
  withEtagOf(shareVersion),
  getShare
);
shareRouter.patch(
  "/",
  requirePermission(PERMISSIONS.shares.write),
  ifMatch(getShare, shareVersion),
  updateShare
);
shareRouter.delete(
  "/",
  requirePermission(PERMISSIONS.shares.delete),
  revokeShare
);

export default shareRouter;
